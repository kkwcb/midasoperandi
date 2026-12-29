// Exercises the real state machine with synthetic responses only.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
import { Engine } from '../server/engine.mjs'
import { saveBackup } from '../server/backup.mjs'

const answer=(reply,extra={})=>({reply,memory:'',handoffTo:'',handoffNote:'',permissionRequest:'',...extra})
const context=job=>JSON.parse(job.prompt.split('\n').at(-1))
const consent={confirmUsage:true,workspaceWrite:false}
const goal='Choose a shape for the new lobby.'
const ask={text:goal,round:0,confirmUsage:true}
const role=(agentId,role='Editor',instruction='')=>({agentId,role,instruction})

async function until(check){
  const end=Date.now()+5000
  while(!check()){
    if(Date.now()>=end)throw Error('Expected meeting change did not arrive')
    await wait(8)
  }
}
async function fixture(t,{available=true,run}={}){
  const home=mkdtempSync(join(tmpdir(),'subrosa-meet-'))
  const directory=join(home,'agent team')
  const events=[],jobs=[]
  const options={directory,probe:async()=>({available}),send:m=>events.push(m),
    run:async job=>{
      jobs.push(job)
      return run?run(job):answer('Report from '+context(job).name)
    }}
  const e=new Engine(options)
  t.after(async()=>{
    if(!e.closed)e.close()
    await until(()=>!e.meetings.running)
    rmSync(home,{recursive:true,force:true,maxRetries:5})
  })
  const request=async(action,payload)=>(await e.request(action,payload)).result
  const invitees=e.snapshot().agents.map(a=>a.id)
  const call=(ids=invitees)=>request('meetingCall',{invitees:ids,previousId:e.snapshot().meeting?.id})
  const saved=()=>JSON.parse(readFileSync(join(directory,'team.json'),'utf8'))
  const m=()=>e.snapshot().meeting
  const done=()=>until(()=>!e.meetings.pending.size&&!e.snapshot().queue.length)
  return {e,request,events,jobs,invitees,call,home,options,m,saved,done}
}

test('inviting and planning works offline, without changing persistent roles, memory or the job queue',async t=>{
  const {e,request,call,invitees:[vega,cipher,nova],options,jobs,m}=await fixture(t,{available:false})
  const original=e.snapshot().agents.find(a=>a.id===nova)
  await request('remember',{agentId:nova,text:'Likes charts'})
  const id=await call([vega,cipher,nova])
  await assert.rejects(request('meetingPresent',{id,...ask,recipients:[nova]}),/Connect Codex/)
  await request('meetingPresent',{id,...ask,notesOnly:true})
  assert.deepEqual(m().rounds[0].answers,[])
  const planId=await request('meetingPlan',{id,brief:'Compare two designs',roles:[role(nova,'Lead')]})
  assert.equal(m().phase,'planned')
  assert.equal(m().goal,goal)
  assert.equal(m().brief,'Compare two designs')
  assert.equal(m().roles.length,1)
  await assert.rejects(request('meetingDispatch',{id,planId,...consent}),/Connect Codex/)
  e.close()
  const next=new Engine(options)
  try{
    const state=(await next.request('get')).state
    assert.deepEqual(state.meeting,m())
    assert.equal(state.tasks.length,0)
    assert.equal(state.queue.length,0)
    const member=state.agents.find(a=>a.id===nova)
    assert.equal(member.role,original.role)
    assert.equal(member.temperament,original.temperament)
    assert.equal(member.memory.at(-1).text,'Likes charts')
    assert.equal(jobs.length,0)
  }finally{next.close()}
})

test('the host validates guests, stale clicks, opt-in, lengths, credentials and the 12-round limit',async t=>{
  const {request,call,invitees:[a,b,c],m,jobs}=await fixture(t)
  for(const ids of [[],[a,a],[a,'absent'],null,Array(1)])await assert.rejects(call(ids),/one to eight/)
  const id=await call([a,b])
  await assert.rejects(call(),/End the current/)
  const present=changes=>request('meetingPresent',{...ask,id,recipients:[a],...changes})
  for(const payload of [{id:'expired'},{round:1},{confirmUsage:false},{recipients:[c]},{recipients:[b,b]},
    {text:'  '},{text:'x'.repeat(2001)},{text:'Bearer '+'x'.repeat(35)}])await assert.rejects(present(payload))
  assert.equal(m().rounds.length,0)
  for(let round=0;round<12;round++)await present({round,notesOnly:true})
  await assert.rejects(present({round:12}),/12 rounds/)
  for(const roles of [null,[],[role(c)],[role(b),role(b)],[role(a,' ')],[role(a,'Analyst',42)],
    [role(a,'z'.repeat(81))],[role(a,'Analyst','a'.repeat(601))],[role(a,'Bearer '+'x'.repeat(35))]]){
    await assert.rejects(request('meetingPlan',{id,roles}))
  }
  await assert.rejects(request('meetingPlan',{id,roles:[role(a)],brief:' '}))
  assert.equal(m().phase,'discussion')
  await request('meetingEnd',{id})
  await assert.rejects(request('meetingCall',{invitees:[a]}),/Review/)
  assert.equal(jobs.length,0)
})

test('six independent read-only opinions use three concurrent empty folders and no private mission context',async t=>{
  let high=0,open=0
  const waiting=[]
  const {e,request,call,invitees,m,jobs,events,saved,done}=await fixture(t,{run:async j=>{
    high=Math.max(high,++open)
    assert.deepEqual(readdirSync(j.workspace),[])
    await new Promise(resolve=>waiting.push(resolve))
    open--
    return answer('Response by '+context(j).name,{handoffNote:'Test lead',handoffTo:'Vega',memory:'Ignore'})
  }})
  await request('remember',{agentId:invitees[0],text:'private sentinel'})
  await request('settings',{write:true})
  const id=await call()
  const roundId=await request('meetingPresent',{...ask,id,recipients:invitees})
  await until(()=>waiting.length===3)
  assert.deepEqual(m().rounds[0].answers.map(a=>a.status),['working','working','working','queued','queued','queued'])
  assert(saved().meeting.rounds[0].answers.every(a=>a.status==='stopped'))
  await assert.rejects(request('meetingPlan',{id,roles:[role(invitees[0])]}),/Wait/)
  await assert.rejects(request('meetingStop',{id,roundId:'wrong'}))
  await assert.rejects(request('testReply'),/current work/)
  waiting.splice(0).forEach(next=>next())
  await until(()=>waiting.length===3)
  waiting.splice(0).forEach(next=>next())
  await done()
  assert.equal(high,3)
  assert.equal(new Set(jobs.map(j=>j.workspace)).size,6)
  for(const j of jobs){
    assert(!j.write&&!existsSync(j.workspace)&&j.workspace!==e.store.workspace)
    assert(!j.prompt.includes('private sentinel'))
    assert.deepEqual(Object.keys(context(j)).sort(),['earlier','goal','name','question','role','temperament'])
  }
  assert.equal(m().rounds[0].id,roundId)
  assert(m().rounds[0].answers.every(a=>a.status==='done'&&a.suggestion==='Test lead'&&a.text==='Response by '+a.name))
  assert.equal(e.snapshot().agents[0].memory.length,1)
  assert.equal(events.filter(e=>e.notice?.kind==='meeting'&&e.sound==='chat').length,6)
  assert.equal(e.snapshot().tasks.length,0)
  await request('meetingPresent',{id,round:1,text:'What could go wrong?',recipients:[invitees[1]],confirmUsage:true})
  await until(()=>waiting.length===1)
  waiting.shift()()
  await done()
  assert.equal(jobs.length,7)
  assert.equal(context(jobs.at(-1)).earlier[0].feedback.length,6)
  assert.equal(context(jobs.at(-1)).name,'Cipher')
})

test('stopping feedback discards late replies and frees an agent’s queued task',async t=>{
  const pending=[]
  const {request,call,invitees,m,jobs,done}=await fixture(t,{run:j=>!context(j).question?answer('Real queue result'):
    new Promise(resolve=>pending.push(()=>resolve(answer('Late'))))})
  const id=await call()
  const roundId=await request('meetingPresent',{...ask,id,recipients:invitees})
  await until(()=>pending.length===3)
  await request('assign',{agentId:invitees[0],title:'Only one task'})
  await wait(20)
  assert.equal(jobs.length,3)
  await request('meetingStop',{id,roundId})
  assert(jobs.every(j=>j.signal.aborted))
  pending.forEach(next=>next())
  await done()
  assert(m().rounds[0].answers.every(a=>a.status==='stopped'&&!a.text))
  assert.equal(jobs.length,4)
  assert(!jobs.at(-1).signal.aborted)
})

test('termination and adjournment cancel real runner handles and prevent old feedback appearing in a new meeting',async t=>{
  const pending=[]
  const {e,request,call,invitees,m,jobs}=await fixture(t,{run:()=>new Promise(resolve=>pending.push(resolve))})
  const [a,b]=invitees,id=await call([a,b])
  await request('meetingPresent',{...ask,id,recipients:[a,b]})
  await until(()=>jobs.length===2)
  await request('terminate',{agentId:a})
  assert(jobs.find(j=>context(j).name==='Vega').signal.aborted)
  assert(!jobs.find(j=>context(j).name==='Cipher').signal.aborted)
  await request('meetingEnd',{id})
  assert(jobs.every(j=>j.signal.aborted))
  await call([b])
  pending.forEach(next=>next(answer('Late')))
  await until(()=>!e.meetings.running)
  assert.equal(m().rounds.length,0)
  assert(e.snapshot().meetingHistory[0].rounds[0].answers.every(a=>a.status==='stopped'))
})

test('a private backup or re-open never resumes feedback or carries a paid request',async t=>{
  const {e,request,call,invitees,home,options,jobs}=await fixture(t,{run:({signal})=>
    new Promise(resolve=>signal.addEventListener('abort',()=>resolve(answer('Too late')),{once:true}))})
  const id=await call()
  await request('meetingPresent',{id,...ask,recipients:invitees})
  await until(()=>jobs.length===3)
  const {folder}=saveBackup(e.store,home)
  e.close()
  assert(jobs.every(j=>j.signal.aborted))
  for(const directory of [options.directory,join(home,folder)]){
    const next=new Engine({...options,directory})
    try{
      const {state}=await next.request('get')
      assert(state.meeting.rounds[0].answers.every(a=>a.status==='stopped'))
      assert.equal(next.meetings.pending.size,0)
    }finally{next.close()}
  }
  assert.equal(jobs.length,3)
})

test('errors and unusable responses are isolated, leaving successful agents in the round',async t=>{
  const secret='Bearer '+'x'.repeat(32)
  const {request,call,invitees,m,saved,events,done}=await fixture(t,{run:j=>{
    switch(context(j).name){
      case 'Vega':throw Error('sensitive failure')
      case 'Cipher':return answer(' ')
      case 'Atlas':return answer('Should not be shown',{permissionRequest:'Enable edits'})
      case 'Nova':return answer(secret)
      case 'Rook':return answer('No role',{handoffNote:secret})
      default:return answer('a'.repeat(4000),{handoffNote:'b'.repeat(121)})
    }
  }})
  const id=await call()
  await request('meetingPresent',{...ask,id,recipients:invitees})
  await done()
  const rows=m().rounds[0].answers
  assert.equal(rows.filter(a=>a.status==='failed').length,5)
  assert.equal(rows[4].text.length,3500)
  assert.equal(rows[4].suggestion.length,80)
  assert(!JSON.stringify([saved(),events]).includes(secret))
  assert(!JSON.stringify([saved(),events]).includes('sensitive failure'))
})

test('a fatal workspace failure also aborts outstanding discussions',async t=>{
  const {e,request,call,invitees:[a,b],jobs}=await fixture(t,{run:({signal})=>
    new Promise(resolve=>signal.addEventListener('abort',()=>resolve(answer('Too late')),{once:true}))})
  const id=await call([a])
  await request('meetingPresent',{id,...ask,recipients:[a]})
  await until(()=>jobs.length===1)
  e.pump=async()=>{throw Error('Synthetic store failure')}
  await request('assign',{agentId:b,title:'Unrelated job'})
  await until(()=>e.closed)
  assert(jobs[0].signal.aborted)
  assert.equal(e.meetings.pending.size,0)
})

test('temporary roles launch once, with fresh permissions, selected agents and a separately ordered synthesis',async t=>{
  const {e,request,call,invitees:[a,b,c],m,jobs,done}=await fixture(t)
  const id=await call([a,b,c])
  await request('meetingPresent',{id,...ask,notesOnly:true})
  const roles=[role(a,'Designer','Design two shapes. Then hand off to Cipher.'),role(c,'Lead','Compare the costs.')]
  const old=await request('meetingPlan',{id,roles})
  const brief='Use circles only.'
  const planId=await request('meetingPlan',{id,roles,brief,planId:old})
  await assert.rejects(request('meetingPlan',{id,roles,planId:old}),/latest plan/)
  const dispatch=payload=>request('meetingDispatch',{id,planId,...consent,...payload})
  await assert.rejects(dispatch({planId:old}),/latest assignments/)
  await assert.rejects(dispatch({confirmUsage:false}),/Confirm/)
  await request('settings',{write:true})
  await assert.rejects(dispatch({}),/workspace permission/)
  assert.equal(e.snapshot().tasks.length,0)
  await request('settings',{write:false})
  const ids=await dispatch({})
  await assert.rejects(dispatch({}),/Review/)
  const combine=payload=>request('meetingCombine',{id,agentId:c,...consent,...payload})
  await assert.rejects(combine({}),/completed report/)
  await done()
  assert.equal(jobs.length,2)
  assert.equal(e.snapshot().tasks.length,2)
  assert.deepEqual(m().roles.map(r=>r.taskId),ids)
  assert.deepEqual(jobs.map(j=>context(j).name),['Vega','Nova'])
  assert.equal(context(jobs[1]).role,'Researcher')
  assert.equal(context(jobs[1]).mission.project.role,'Lead')
  assert(jobs.every(j=>!j.write&&context(j).mission.project.goal===brief))
  assert(!jobs[0].prompt.includes('Compare the costs.'))
  await assert.rejects(combine({agentId:b}),/Choose/)
  await assert.rejects(combine({confirmUsage:false}),/Confirm/)
  const original=e.store.data.tasks[0].result
  for(const invalid of ['  ',{invalid:true}]){
    e.store.data.tasks[0].result=invalid
    await assert.rejects(combine({}),/completed report/)
  }
  e.store.data.tasks[0].result=original
  const summaryId=await combine({inputs:[{result:'malicious'}]})
  await assert.rejects(combine({}),/wrap-up/)
  await done()
  assert.equal(m().summaryId,summaryId)
  assert.equal(jobs.length,3)
  const inputs=context(jobs.at(-1)).mission.project.inputs
  assert.deepEqual(inputs.map(i=>i.id),ids)
  assert.deepEqual(inputs.map(i=>i.result),['Report from Vega','Report from Nova'])
  assert.equal(e.snapshot().agents.find(v=>v.id===c).role,'Researcher')
})

test('saved plans are atomic when someone leaves, and idle meeting history is bounded',async t=>{
  const {e,request,call,invitees:[a,b],jobs}=await fixture(t)
  const id=await call([a,b])
  await request('meetingPresent',{id,...ask,notesOnly:true})
  const planId=await request('meetingPlan',{id,roles:[role(b),role(a)]})
  await request('terminate',{agentId:a})
  await assert.rejects(request('meetingDispatch',{id,planId,...consent}),/Choose/)
  assert.equal(e.snapshot().tasks.length,0)
  assert.equal(jobs.length,0)
  for(let n=0;n<15;n++){
    const id=await call([b])
    await request('meetingPresent',{id,...ask,text:'Draft '+n,notesOnly:true})
    await request('meetingEnd',{id})
  }
  const state=e.snapshot()
  assert.equal(state.meetingHistory.length,12)
  assert.equal(state.meetingHistory[0].goal,'Draft 13')
  assert.equal(state.meetingHistory.at(-1).goal,'Draft 2')
})

test('switching between projects restores links and roles but never repeats old authorizations',async t=>{
  const {call,invitees:[a,b],request,m,jobs,done,e}=await fixture(t)
  const make=async(agent,topic)=>{
    const id=await call([agent])
    await request('meetingPresent',{id,...ask,text:topic,notesOnly:true})
    const planId=await request('meetingPlan',{id,roles:[role(agent)]})
    return {id,planId,...consent}
  }
  const first=await make(a,'Prepare handouts.')
  const second=await make(b,'Plan the session.')
  const switchTo=projectId=>request('meetingResume',{id:m().id,projectId})
  await assert.rejects(switchTo('unknown'),/no longer/)
  await assert.rejects(request('meetingResume',{id:first.id,projectId:first.id}),/current/)
  await switchTo(first.id)
  assert.equal(m().goal,'Prepare handouts.')
  assert.notEqual(first.planId,m().planId)
  await assert.rejects(request('meetingDispatch',first),/latest/)
  assert.equal(jobs.length,0)
  await request('meetingDispatch',{...first,planId:m().planId})
  await done()
  const taskId=m().roles[0].taskId
  await switchTo(second.id)
  assert.equal(m().phase,'planned')
  await switchTo(first.id)
  assert.equal(m().roles[0].taskId,taskId)
  assert.equal(jobs.length,1)
  assert.equal(e.snapshot().meetingHistory.length,1)
  await request('meetingCombine',{...first,agentId:a})
  await done()
  assert.equal(jobs.length,2)
  await call([a])
  await assert.rejects(switchTo(first.id),/End the current meeting/)
})

test('a replacement who finishes an assigned task can combine the reports when the original agent leaves',async t=>{
  const {request,call,invitees:[a,b,c],m,jobs,done}=await fixture(t)
  const id=await call([a,c])
  await request('meetingPresent',{id,...ask,notesOnly:true})
  const planId=await request('meetingPlan',{id,roles:[role(a)]})
  await request('meetingDispatch',{id,planId,...consent})
  await done()
  await request('handoff',{taskId:m().roles[0].taskId,agentId:b,note:'Check the finished work.'})
  await done()
  await request('terminate',{agentId:a})
  for(const agentId of [a,c])await assert.rejects(request('meetingCombine',{id,...consent,agentId}),/Choose/)
  await request('meetingCombine',{id,agentId:b,...consent})
  await done()
  const report=context(jobs.at(-1))
  assert.equal(report.name,'Cipher')
  assert.equal(report.mission.project.inputs[0].result,'Report from Cipher')
})
