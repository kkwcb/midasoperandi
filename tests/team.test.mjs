import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as wait} from 'node:timers/promises'
import {Engine} from '../server/engine.mjs'
import {serviceRecord} from '../server/service.mjs'

const answer = (reply, extra={})=>({reply,memory:'',handoffTo:'',handoffNote:'',...extra})
const probe = async()=>({available:true,detail:'Fixture'})
const context = job=>JSON.parse(job.prompt.split('\n').at(-1))

async function setup(t,run,check=probe,options={}) {
  const directory = mkdtempSync(join(tmpdir(),'subrosa-team-'))
  const engine = new Engine({directory,probe:check,run,...options})
  t.after(()=>{engine.close();rmSync(directory,{recursive:true,force:true})})
  const {state:{agents}}=await engine.request('get')
  const ids = agents.map(a=>a.id)
  return {directory,engine,ids,request:engine.request.bind(engine)}
}
async function idle(engine) {
  for(let i=0;i<100;i++){
    if(engine.closed) throw Error('unexpected engine shutdown')
    if(!engine.store.data.jobs.length && !engine.active) return engine.snapshot()
    await wait(5)
  }
  throw Error('queue did not drain')
}

test('private memory, conversation and profile survive restart and are used in the right prompts',async t=>{
  const prompts=[]
  const run = async job=>{
    prompts.push(context(job))
    return answer('A personal reply',{memory:'A lasting fact'})
  }
  const {directory,engine,ids:[agentId,other],request}=await setup(t,run)
  await request('edit',{agentId,name:'Lumen',role:'Writer',temperament:'Assertive',avatar:'6',color:'#ffffff'})
  await request('remember',{agentId,text:'Use Celsius'})
  await request('message',{agentId,text:'Remember my project'})
  await idle(engine)
  engine.close()
  if(process.platform!=='win32')assert.equal(statSync(join(directory,'team.json')).mode&0o777,0o600)
  const restored=new Engine({directory,probe,run})
  t.after(()=>restored.close())
  await restored.request('message',{agentId,text:'What do you recall?'})
  await restored.request('message',{agentId:other,text:'Your own instructions?'})
  const {agents}=await idle(restored)
  assert.equal(prompts[1].role,'Writer')
  assert.equal(prompts[1].temperament,'Assertive')
  assert.equal(prompts[1].name,'Lumen')
  assert.deepEqual(prompts[1].privateMemory,['Use Celsius','A lasting fact'])
  assert(prompts[1].priorMessages.some(m=>m.text==='Remember my project'))
  assert.deepEqual(prompts[2].privateMemory,[])
  assert(!prompts[2].priorMessages.some(m=>m.text==='Remember my project'))
  assert.equal(agents[0].memory.length,2)
  await restored.request('forget',{agentId,memoryId:agents[0].memory[0].id})
  assert.equal(restored.snapshot().agents[0].memory.length,1)
})

test('low power is opt-in and persists without changing other settings',async t=>{
  const {engine,request,directory}=await setup(t,async()=>answer('Done'))
  const {state:before}=await request('welcomeComplete')
  assert.equal(before.lowPower,false)
  await assert.rejects(request('lowPower',{enabled:'true'}),/power/)
  assert.deepEqual((await request('lowPower',{enabled:true})).state,{...before,lowPower:true})
  engine.close()
  const restored=new Engine({directory,probe})
  try{
    assert.equal((await restored.request('get')).state.lowPower,true)
    assert.equal((await restored.request('lowPower',{enabled:false})).state.lowPower,false)
  }finally{restored.close()}
})

test('medals count delivered steps, deduplicate reruns and survive a blocked retry and restart',async t=>{
  let fail=false
  const {engine,ids,request,directory}=await setup(t,async()=>{
    if(fail)throw Error('Fixture outage')
    return answer('Delivered')
  })
  const [first,second,other]=ids
  const {result:taskId}=await request('assign',{agentId:first,nextAgentId:second,title:'Check the figures'})
  let state=await idle(engine)
  for(const id of [first,second])assert.deepEqual(serviceRecord(state.tasks,id),{missions:1,shared:1})
  assert.deepEqual(serviceRecord(state.tasks,other),{missions:0,shared:0})
  await request('retry',{taskId})
  await idle(engine)
  for(let n=0;n<4;n++)await request('assign',{agentId:second,title:'Briefing '+n})
  state=await idle(engine)
  assert.deepEqual(serviceRecord(state.tasks,second),{missions:5,shared:1})
  fail=true
  await request('retry',{taskId})
  state=await idle(engine)
  assert.equal(state.tasks.find(t=>t.id===taskId).status,'Blocked')
  assert.deepEqual(serviceRecord(state.tasks,second),{missions:5,shared:1})
  engine.close()
  const restored=new Engine({directory,probe})
  try{
    const {state}=await restored.request('get')
    assert.deepEqual(serviceRecord(state.tasks,first),{missions:1,shared:1})
    assert.deepEqual(serviceRecord(state.tasks,second),{missions:5,shared:1})
  }finally{restored.close()}
})

test('manual transfers and permission requests give no credit until an agent finishes a step',async t=>{
  const {engine,ids,request}=await setup(t,async job=>job.prompt.includes('Vega wants')?
    answer('Waiting',{permissionRequest:'Write a file'}):answer('Done'))
  const [first,second,third]=ids
  const {result:taskId}=await request('assign',{agentId:first,title:'First'})
  await request('handoff',{taskId,agentId:second})
  let state=await idle(engine)
  assert.deepEqual(serviceRecord(state.tasks,first),{missions:0,shared:0})
  assert.deepEqual(serviceRecord(state.tasks,second),{missions:1,shared:0})
  // Older records lack credit information. Preserve the known finisher
  // even when that mission is reopened and given to someone else.
  engine.change(data=>{delete data.tasks[0].credits})
  await request('handoff',{taskId,agentId:third})
  await idle(engine)
  await request('assign',{agentId:first,title:'Vega wants a note'})
  state=await idle(engine)
  assert.equal(state.tasks[0].status,'Permission')
  assert.deepEqual(serviceRecord(state.tasks,first),{missions:0,shared:0})
  assert.deepEqual(serviceRecord(state.tasks,second),{missions:1,shared:0})
  assert.deepEqual(serviceRecord(state.tasks,third),{missions:1,shared:0})
})

test('agent-initiated handoffs share results, notes and history across workspace steps with a two-hop limit',async t=>{
  const calls=[]
  const {engine,ids,request}=await setup(t,async job=>{
    const c=context(job)
    calls.push(c)
    assert(job.write)
    return answer('Output from '+c.name,{handoffTo:['Cipher','Nova','Atlas'][calls.length-1],handoffNote:'Review '+c.name})
  })
  await request('settings',{write:true})
  await request('assign',{agentId:ids[0],title:'Write a brief and check it',autoDelegate:true})
  const {tasks:[task]}=await idle(engine)
  assert.deepEqual(calls.map(c=>c.name),['Vega','Cipher','Nova'])
  assert.equal(calls[1].mission.previousResult,'Output from Vega')
  assert.equal(calls[1].assignment,'Review Vega')
  assert(calls[2].mission.handoffHistory.some(h=>h.text.includes('Vega → Cipher')))
  assert.equal(task.agentId,ids[2])
  assert.equal(task.result,'Output from Nova')
  assert.equal(task.status,'Done')
  assert.match(task.history.at(-1).text,/skipped/)
})

test('unauthorized or cyclic model handoffs cannot change ownership',async t=>{
  const {engine,ids,request}=await setup(t,async job=>answer('Ready',{handoffTo:context(job).name==='Vega'?'Cipher':'Vega'}))
  for (const title of ['Check the type','Do not delegate to Cipher','Pass to Ciphertext']) {
    await request('assign',{agentId:ids[0],title})
    const {tasks:[mission]}=await idle(engine)
    assert.equal(mission.agentId,ids[0])
  }
  await request('assign',{agentId:ids[0],title:'Hand off to Cipher for review'})
  assert.equal((await idle(engine)).tasks[0].agentId,ids[1])
  await request('assign',{agentId:ids[0],title:'Choose a reviewer',autoDelegate:true})
  assert.equal((await idle(engine)).tasks[0].agentId,ids[1])
})

test('explicit instructions route once by id, even without a suggested handoff or after a rename',async t=>{
  const calls=[]
  const {engine,ids,request}=await setup(t,async job=>{
    calls.push(context(job).name)
    return answer('Work product')
  })
  const title='Check this, then hand off to Nova for review'
  await request('assign',{agentId:ids[0],title})
  await request('edit',{agentId:ids[2],name:'Editor',role:'Writer',temperament:'Calm',avatar:'2',color:'#00ffff'})
  const {tasks:[task]}=await idle(engine)
  assert.equal(task.agentId,ids[2])
  assert.deepEqual(calls,['Vega','Editor'])
  assert.equal(task.nextAgentId,'')
  for(const text of ['Don’t hand off to Editor', 'If necessary hand off to Editor', 'Hand off to EditorTwo']){
    await request('assign',{agentId:ids[0],title:text})
    assert.equal((await idle(engine)).tasks[0].agentId,ids[0])
  }
  await request('assign',{agentId:ids[0],title:'Hand off to Editor',noHandoff:true})
  assert.equal((await idle(engine)).tasks[0].agentId,ids[0])
})

test('the queue exposes step timing and allows a waiting mission to move without interrupting the runner',async t=>{
  let release,start
  const active=new Promise(resolve=>start=resolve)
  const gate=new Promise(resolve=>release=resolve)
  const order=[]
  const {engine,ids,request}=await setup(t,async job=>{
    order.push(context(job).assignment)
    if(order.length===1){start();await gate}
    return answer('Finished')
  })
  const first=Date.now()
  await request('message',{agentId:ids[0],text:'Private message'})
  await active
  const {result:a}=await request('assign',{agentId:ids[1],title:'Research'})
  const {result:b,state:{queue}}=await request('assign',{agentId:ids[2],title:'Urgent review'})
  assert.deepEqual(queue.map(j=>j.position),[1,2,3])
  assert.deepEqual(queue.map(j=>j.taskId),['',a,b])
  assert(queue[0].startedAt>=first&&queue[0].startedAt<=Date.now())
  assert.equal(queue[2].startedAt,0)
  assert.deepEqual(Object.keys(queue[0]).sort(),['id','position','startedAt','taskId'])
  const action={taskId:b,jobId:queue[2].id,activeId:queue[0].id}
  for(const wrong of [{activeId:'old'},{jobId:'old'},{taskId:a}]){
    await assert.rejects(request('runNext',{...action,...wrong}),/queue changed/)
  }
  const {state}=await request('runNext',action)
  assert.equal(state.queue[0].startedAt,queue[0].startedAt)
  assert.deepEqual(state.queue.map(j=>j.taskId),['',b,a])
  assert.match(state.tasks[0].history.at(-1).text,/Big Boss/)
  await assert.rejects(request('runNext',action),/queue changed/)
  assert.deepEqual(order,['Private message'])
  release()
  assert.deepEqual((await idle(engine)).queue,[])
  assert.deepEqual(order,['Private message','Urgent review','Research'])
})

test('manual transfer while working discards late output, stale transfers and private memory',async t=>{
  let started
  const ready=new Promise(resolve=>started=resolve)
  const {engine,ids,request}=await setup(t,async job=>{
    if(context(job).name==='Vega'){
      job.onProgress('Checking files')
      started()
      await new Promise(resolve=>job.signal.addEventListener('abort',resolve,{once:true}))
      return answer('Stale work',{memory:'Stale memory'})
    }
    return answer(context(job).assignment)
  })
  const {result:taskId}=await request('assign',{agentId:ids[0],title:'Go'})
  await ready
  const {state}=await request('report',{agentId:ids[0]})
  assert.match(state.agents[0].messages.at(-1).text,/Checking files/)
  await request('handoff',{taskId,fromAgentId:ids[0],agentId:ids[1],note:'Finish today'})
  await assert.rejects(request('handoff',{taskId,fromAgentId:ids[0],agentId:ids[2]}),/owner changed/)
  const done=await idle(engine)
  assert.equal(done.tasks[0].result,'Finish today')
  assert(!JSON.stringify(done).includes('Stale'))
})

test('chat and team briefings stay read-only, shared conversation flows into missions',async t=>{
  const jobs=[]
  const {engine,ids,request}=await setup(t,async job=>{
    jobs.push(job)
    return answer('Present '+context(job).name)
  })
  await request('settings',{write:true})
  await request('standup')
  assert.equal(jobs.length,0)
  await request('standup',{text:'Keep the release small'})
  await request('message',{agentId:ids[3],text:'Recap'})
  await request('assign',{agentId:ids[2],title:'Write a summary'})
  await idle(engine)
  assert.deepEqual(jobs.map(j=>j.write),[...ids.map(()=>false),false,true])
  assert(context(jobs.at(-1)).teamDiscussion.some(m=>m.text==='Keep the release small'))
  assert(context(jobs.at(-1)).teamDiscussion.some(m=>m.text==='Present Cipher'))
})

test('offline missions and interrupted work persist until explicit retry',async t=>{
  let online=false
  const {directory,engine,ids,request}=await setup(t,async()=>answer('Finished'),
    async()=>({available:online,detail:'Offline'}))
  const {result:taskId,state}=await request('assign',{agentId:ids[0],title:'Draft'})
  assert.equal(state.tasks[0].status,'Blocked')
  online=true
  await request('probe')
  await request('retry',{taskId})
  // A forced exit would leave this queued job on disk.
  assert.equal(JSON.parse(readFileSync(join(directory,'team.json'))).jobs.length,1)
  clearImmediate(engine.scheduled)
  const restored = new Engine({directory,probe,run:async()=>answer('Recovered')})
  t.after(()=>restored.close())
  assert.equal(restored.snapshot().tasks[0].status,'Blocked')
  await restored.request('retry',{taskId})
  assert.equal((await idle(restored)).tasks[0].result,'Recovered')
  // Do not let the old simulated process overwrite the recovered state.
  engine.store.data.jobs=[]
})

test('turning off writes stops the current writer and downgrades queued steps', async t=>{
  let started
  const ready = new Promise(resolve => started=resolve)
  const modes=[]
  const {engine,request,ids}=await setup(t,async job=>{
    modes.push(job.write)
    if(modes.length===1){
      started()
      await new Promise(resolve=>job.signal.addEventListener('abort',resolve,{once:true}))
    }
    return answer('Result')
  })
  await request('settings',{write:true})
  await request('assign',{agentId:ids[0],title:'First'})
  await request('assign',{agentId:ids[1],title:'Second'})
  await ready
  await request('settings',{write:false})
  const {tasks}=await idle(engine)
  assert.deepEqual(modes,[true,false])
  assert.equal(tasks[1].status,'Blocked')
  assert.equal(tasks[1].result,'')
  assert.equal(tasks[0].status,'Done')
})

test('approval resumes exactly one owner and step, preserving the handoff chain and read-only default', async t=>{
  const calls=[], events=[]
  const permissionRequest='Write the brief to notes.md'
  const {engine,request,ids:[first,agentId,last]}=await setup(t,async job=>{
    calls.push(job)
    if(calls.length===1) return answer('Outline',{handoffTo:'Cipher',handoffNote:'Save the outline'})
    if(calls.length===2) return answer('Need approval',{permissionRequest,handoffTo:'Atlas'})
    if(calls.length===3) return answer('Saved',{handoffTo:'Nova',handoffNote:'Review notes.md'})
    return answer('Reviewed')
  },probe,{send:event=>events.push(event)})
  const {result:taskId}=await request('assign',{agentId:first,title:'Draft notes',autoDelegate:true})
  const pending=await idle(engine)
  const [task]=pending.tasks
  assert.equal(task.status,'Permission')
  assert.equal(task.agentId,agentId)
  assert.equal(task.result,'Outline')
  assert.equal(task.permissionRequest,permissionRequest)
  assert.ok(task.permissionId)
  assert.equal(pending.agents[1].status,'Permission')
  assert.match(calls[1].prompt,/Set permissionRequest/)
  assert.deepEqual(events.filter(e=>e.sound).map(e=>e.sound),['permission'])
  assert.equal(events.at(-1).state.tasks[0].permissionRequest,permissionRequest)
  await request('report',{agentId})
  assert.match(engine.snapshot().agents[1].messages.at(-1).text,/permission/)
  await assert.rejects(request('retry',{taskId}),/permission/)
  await assert.rejects(request('approve',{taskId,agentId:first}),/no longer pending/)
  await assert.rejects(request('approve',{taskId,agentId}),/no longer pending/)
  await assert.rejects(request('deny',{taskId,agentId,permissionId:'stale'}),/no longer pending/)
  const decision={taskId,agentId,permissionId:task.permissionId}
  await request('approve',decision)
  await assert.rejects(request('approve',decision),/no longer pending/)
  const done=await idle(engine)
  assert.equal(done.write,false)
  assert.equal(done.tasks[0].status,'Done')
  assert.equal(done.tasks[0].permissionRequest,'')
  assert.equal(done.tasks[0].agentId,last)
  assert.deepEqual(calls.map(job=>job.write),[false,false,true,false])
  assert.equal(context(calls[2]).assignment,'Save the outline')
  assert.equal(context(calls[2]).mission.previousResult,'Outline')
  assert.equal(context(calls[2]).mission.approvedChange,permissionRequest)
  assert.equal(context(calls[3]).assignment,'Review notes.md')
  assert(!context(calls[3]).mission.approvedChange)
  assert.deepEqual(events.filter(e=>e.sound).map(e=>e.sound),['permission','complete'])
  assert.equal(events.at(-1).state.tasks[0].status,'Done')
})

test('denial, cancellation, retry and manual handoff invalidate stale permission decisions', async t=>{
  const modes=[], sounds=[]
  const {engine,request,ids:[agentId,next]}=await setup(t,async job=>{
    modes.push(job.write)
    return answer('Waiting',{permissionRequest:'Write release.md'})
  },probe,{send:({sound})=>{if(sound) sounds.push(sound)}})
  const {result:taskId}=await request('assign',{agentId,title:'Save release notes',nextAgentId:next})
  const pending=(await idle(engine)).tasks[0]
  const decision={taskId,agentId,permissionId:pending.permissionId}
  assert.equal(pending.status,'Permission')
  assert.equal(pending.agentId,agentId)
  const {state}=await request('deny',decision)
  assert.equal(state.tasks[0].status,'Blocked')
  assert.equal(state.tasks[0].permissionRequest,'')
  assert.match(state.tasks[0].activity,/denied/)
  await request('retry',{taskId})
  await idle(engine)
  await assert.rejects(request('approve',decision),/no longer pending/)
  await request('cancel',{taskId})
  assert.equal(engine.snapshot().tasks[0].permissionId,'')
  await assert.rejects(request('approve',{taskId,agentId}),/no longer pending/)
  await request('retry',{taskId})
  await idle(engine)
  await request('handoff',{taskId,fromAgentId:agentId,agentId:next,note:'Write a shorter summary'})
  const transferred=(await idle(engine)).tasks[0]
  assert.equal(transferred.agentId,next)
  assert.equal(transferred.status,'Permission')
  await assert.rejects(request('approve',{taskId,agentId}),/no longer pending/)
  await request('deny',{taskId,agentId:next,permissionId:transferred.permissionId})
  assert.deepEqual(modes,[false,false,false,false])
  assert.deepEqual(sounds,['permission','permission','permission','permission'])
})

test('pending requests survive restart, interrupted approvals never auto-run or carry over to retry', async t=>{
  const calls=[]
  const run=async job=>{
    calls.push(job.write)
    return answer('Need workspace access',{permissionRequest:'Save notes.md'})
  }
  const {engine,directory,request,ids:[agentId]}=await setup(t,run)
  const {result:taskId}=await request('assign',{agentId,title:'Save notes'})
  const {permissionId}=(await idle(engine)).tasks[0]
  engine.close()
  const restored=new Engine({directory,probe,run})
  t.after(()=>restored.close())
  const {state}=await restored.request('get')
  assert.equal(state.tasks[0].permissionId,permissionId)
  assert.equal(state.agents[0].status,'Permission')
  await restored.request('approve',{taskId,agentId,permissionId})
  assert.equal(restored.store.data.jobs[0].write,true)
  restored.close()
  const interrupted=new Engine({directory,probe,run})
  t.after(()=>interrupted.close())
  assert.equal(interrupted.snapshot().tasks[0].status,'Blocked')
  assert.deepEqual(calls,[false])
  await interrupted.request('retry',{taskId})
  assert.equal((await idle(interrupted)).tasks[0].status,'Permission')
  assert.deepEqual(calls,[false,false])
})

test('only successful chat and standup answers sound, never progress, roll calls or failures', async t=>{
  const events=[]
  const {engine,request,ids:[agentId]}=await setup(t,async job=>{
    job.onProgress('Planning next steps')
    if(context(job).assignment==='Fail') throw Error('offline')
    return answer('Reply',{permissionRequest:'Ignored outside missions'})
  },probe,{send:event=>events.push(event)})
  await request('standup')
  await request('report',{agentId})
  await request('message',{agentId,text:'Hello'})
  await request('standup',{text:'Discuss'})
  await request('assign',{agentId,title:'Fail'})
  await request('message',{agentId,text:'Fail'})
  const state=await idle(engine)
  assert.equal(state.tasks[0].status,'Blocked')
  assert.deepEqual(events.filter(e=>'sound' in e).map(e=>e.sound),Array(state.agents.length+1).fill('chat'))
  assert(events.every(e=>e.state && !('sound' in e.state)))
})

test('the walk precedes mission execution, can be interrupted and never delays chat', async t=>{
  const calls=[], events=[]
  const {engine,request,ids:[agentId]}=await setup(t,async job=>{
    calls.push(context(job).assignment)
    return answer('Finished')
  },probe,{travelMs:40,send:({state,sound})=>events.push(sound||state.agents[0].activity)})
  const {result:taskId}=await request('assign',{agentId,title:'Canceled'})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(engine.snapshot().tasks[0].activity,'Walking to terminal')
  assert.deepEqual(calls,[])
  await request('cancel',{taskId})
  await request('message',{agentId,text:'Hello'})
  await request('assign',{agentId,title:'Finish'})
  await idle(engine)
  assert.deepEqual(calls,['Hello','Finish'])
  assert.deepEqual(events,[
    'Walking to terminal · Canceled',
    'Starting Codex · Direct message','chat',
    'Walking to terminal · Finish','Starting Codex · Finish','complete',
  ])
})

test('handing off during an approved walk revokes the grant before the runner starts', async t=>{
  const calls=[], sounds=[]
  const {engine,request,ids:[agentId,next]}=await setup(t,async job=>{
    calls.push([context(job).name,job.write])
    return calls.length===1 ? answer('Waiting',{permissionRequest:'Edit notes.md'}) : answer('Reviewed')
  },probe,{travelMs:20,send:({sound})=>{if(sound) sounds.push(sound)}})
  const {result:taskId}=await request('assign',{agentId,title:'Save notes'})
  const {permissionId}=(await idle(engine)).tasks[0]
  await request('approve',{taskId,agentId,permissionId})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(engine.snapshot().tasks[0].activity,'Walking to terminal')
  await request('handoff',{taskId,fromAgentId:agentId,agentId:next,note:'Review instead'})
  assert.equal((await idle(engine)).tasks[0].status,'Done')
  assert.deepEqual(calls,[['Vega',false],['Cipher',false]])
  assert.deepEqual(sounds,['permission','complete'])
})

test('an invalid or duplicate profile leaves the stored team unchanged',async t=>{
  const {directory,request}=await setup(t,async()=>answer('Unused'))
  const stateFile=join(directory,'team.json')
  const before=readFileSync(stateFile)
  const profile={name:'vega',temperament:'Calm',role:'Designer',avatar:'1',color:'#f0f0f0'}
  await assert.rejects(request('spawn',profile),/already in use/)
  await assert.rejects(request('spawn',{...profile,name:'Raven',avatar:'file:///tmp/photo.png'}),/portrait/)
  assert.deepEqual(readFileSync(stateFile),before)
})

test('live reply check is isolated, cancellable and leaves the team unchanged',async t=>{
  const calls=[]
  const {engine,directory,request}=await setup(t,async job=>{
    calls.push(job)
    if(calls.length===1) await new Promise(resolve=>job.signal.addEventListener('abort',resolve,{once:true}))
    return answer('SUBROSA_READY',{memory:'Do not save'})
  })
  const before=readFileSync(join(directory,'team.json'))
  const {state}=await request('testReply')
  assert(state.codex.checking)
  for(let i=0;i<50&&!calls.length;i++) await wait(5)
  assert.equal(calls.length,1)
  await request('cancelTest')
  for(let i=0;i<50&&engine.check;i++) await wait(5)
  assert(!engine.snapshot().codex.tested)
  await request('testReply')
  for(let i=0;i<50&&engine.check;i++) await wait(5)
  assert(engine.snapshot().codex.tested)
  assert(!engine.snapshot().codex.checking)
  for(const call of calls) {
    assert(!call.write)
    assert(!call.workspace.startsWith(directory))
    assert.doesNotMatch(call.prompt,/Vega|Cipher|Big Boss|Sterling|Director|privateMemory/)
    assert.throws(()=>statSync(call.workspace),{code:'ENOENT'})
  }
  assert.deepEqual(readFileSync(join(directory,'team.json')),before)
})

test('quitting with an active and queued mission preserves partial files and waits for explicit retry',async t=>{
  let markRunning
  const running=new Promise(resolve=>{markRunning=resolve})
  const {directory,engine,ids,request}=await setup(t,async job=>{
    markRunning(job.signal)
    await new Promise(resolve=>job.signal.addEventListener('abort',resolve,{once:true}))
    return answer('Late result after quit')
  })
  const {result:first}=await request('assign',{agentId:ids[0],title:'Prepare a draft'})
  const signal=await running
  const {result:second}=await request('assign',{agentId:ids[1],title:'Check the draft'})
  const file=join(engine.snapshot().workspace,'draft.txt')
  writeFileSync(file,'partial')
  assert.equal(engine.snapshot().queue.length,2)
  engine.close()
  assert(signal.aborted)
  let runs=0
  const reopened=new Engine({directory,probe,run:async()=>{runs++;return answer('Reviewed')}})
  t.after(()=>reopened.close())
  const {state}=await reopened.request('get')
  assert.equal(state.queue.length,0)
  assert.equal(runs,0)
  assert.equal(readFileSync(file,'utf8'),'partial')
  for(const [i,id] of [first,second].entries()){
    const task=state.tasks.find(task=>task.id===id)
    assert.equal(task.agentId,ids[i])
    assert.equal(task.status,'Blocked')
    assert.match(task.activity,/partial work/)
  }
  await reopened.request('retry',{taskId:first})
  const done=await idle(reopened)
  assert.equal(runs,1)
  assert.equal(done.tasks.find(task=>task.id===first).status,'Done')
  assert.equal(done.tasks.find(task=>task.id===second).status,'Blocked')
})
