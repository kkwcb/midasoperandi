import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as wait} from 'node:timers/promises'
import {Engine} from '../server/engine.mjs'

const reply = (text, extra={})=>({reply:text, memory:'', handoffTo:'', handoffNote:'', ...extra})
const context = job=>JSON.parse(job.prompt.split('\n').at(-1))

function team(t, run=async()=>reply('Done'), options={}) {
  const directory = mkdtempSync(join(tmpdir(),'subrosa-roster-'))
  const file = join(directory,'team.json')
  let engine
  const open = ()=>{
    engine?.close()
    engine = new Engine({directory,probe:async()=>({available:true}),run,...options})
    return engine.snapshot()
  }
  t.after(()=>{engine.close();rmSync(directory,{recursive:true,force:true})})
  const initial = open()
  const idle = async()=>{
    for (let i=0;i<120;i++) {
      assert(!engine.closed)
      if (!engine.active && !engine.store.data.jobs.length) return engine.snapshot()
      await wait(5)
    }
    throw Error('Team did not return to idle')
  }
  return {file,initial,open,idle,request:(...args)=>engine.request(...args)}
}

test('v1 migration keeps every original agent and grants a single vacant or staffed desk across restarts',async t=>{
  const {initial,file,open,request}=team(t)
  assert.equal(initial.ceoName,'Big Boss')
  assert.deepEqual(initial.agents.map(a=>a.name),['Vega','Cipher','Nova','Atlas','Sterling','Rook'])
  assert.equal(initial.agents[4].id,initial.traderId)
  assert.match(initial.agents[4].messages[0].text,/Big Boss/)
  const legacy=JSON.parse(readFileSync(file,'utf8'))
  delete legacy.traderId
  delete legacy.archived
  legacy.version=1
  legacy.agents.pop()
  legacy.agents[4].memory.push({text:'Existing agent memory'})
  writeFileSync(file,JSON.stringify(legacy))
  const updated=open()
  assert.deepEqual(updated.agents.slice(0,5),legacy.agents)
  assert.equal(updated.agents.at(-2).name,'Sterling 2')
  assert.equal(updated.agents.at(-2).id,updated.traderId)
  assert.equal(updated.agents.at(-1).testOperative,true)
  assert.deepEqual(open(),updated)
  await request('fire',{agentId:updated.traderId})
  const vacant=open()
  assert.equal(vacant.traderId,'')
  assert.equal(vacant.agents.length,6)
  assert.equal(vacant.archived[0].id,updated.traderId)
  assert.equal(vacant.archived[0].status,'Terminated')
  await assert.rejects(request('setTrader',{agentId:updated.traderId}),/not found/)
  const newOwner=vacant.agents[0].id
  await request('setTrader',{agentId:newOwner})
  await assert.rejects(request('rehire',{agentId:updated.traderId}),/permanent/)
  assert.equal(open().traderId,newOwner)
  await request('fire',{agentId:newOwner})
  await assert.rejects(request('rehire',{agentId:newOwner}),/permanent/)
  assert.equal(open().traderId,'')
})

test('v2 upgrade adds exactly one test operative, respecting existing names and legacy HR records',async t=>{
  const {file,open,request}=team(t)
  const legacy=JSON.parse(readFileSync(file))
  legacy.version=2
  legacy.agents.pop()
  legacy.agents[0].name='ROOK'
  const exTrader=legacy.agents.pop()
  legacy.archived.push({...exTrader,status:'Fired',wasTrader:true,firedAt:new Date().toISOString()})
  legacy.traderId=''
  writeFileSync(file,JSON.stringify(legacy))
  const updated=open()
  assert.deepEqual(updated.agents.slice(0,-1),legacy.agents)
  assert.deepEqual(updated.archived,legacy.archived)
  assert.equal(updated.traderId,'')
  assert.equal(JSON.parse(readFileSync(file)).version,3)
  const testAgent=updated.agents.at(-1)
  assert.equal(testAgent.name,'Rook 2')
  assert.equal(testAgent.testOperative,true)
  assert.equal(testAgent.role,'Test operative')
  assert.deepEqual(open(),updated)
  const {state}=await request('rehire',{agentId:exTrader.id})
  assert.equal(state.traderId,exTrader.id)
  assert.equal(state.agents.at(-1).status,'Standby')
  assert.equal(state.agents.at(-1).firedAt,undefined)
  await request('terminate',{agentId:testAgent.id})
  const restarted=open()
  assert.equal(restarted.agents.some(a=>a.testOperative),false)
  assert.equal(restarted.archived[0].id,testAgent.id)
  assert.equal(restarted.archived[0].status,'Terminated')
  assert.ok(Date.parse(restarted.archived[0].terminatedAt))
  await assert.rejects(request('rehire',{agentId:testAgent.id}),/permanent/)
  await assert.rejects(request('spawn',testAgent),/terminated/)
  await assert.rejects(request('terminate',{agentId:testAgent.id}),/not found/)
  assert.deepEqual(open(),restarted)
})

test('full legacy roster receives a desk without overwriting any existing user profiles',async t=>{
  const {file,open,request}=team(t)
  const legacy=JSON.parse(readFileSync(file,'utf8'))
  delete legacy.traderId
  delete legacy.archived
  legacy.version=1
  legacy.agents.pop()
  for(let i=5;i<32;i++) legacy.agents.push({...legacy.agents[1],id:'agent'+i,name:'Agent '+i})
  writeFileSync(file,JSON.stringify(legacy))
  const updated=open()
  assert.deepEqual(updated.agents,legacy.agents)
  assert.equal(updated.traderId,legacy.agents[3].id)
  await request('fire',{agentId:updated.traderId})
  await request('spawn',{name:'Fifth',role:'Developer',temperament:'Cool',avatar:'2',color:'#ffffff'})
  await assert.rejects(request('spawn',{name:'Sixth'}),/full/)
  await assert.rejects(request('rehire',{agentId:updated.traderId}),/permanent/)
  assert.equal(open().archived[0].id,updated.traderId)
})

test('termination aborts active work, drops queued jobs, preserves history, and permits reassignment from archive',async t=>{
  const started=Promise.withResolvers()
  const calls=[],sounds=[]
  let aborted=false
  const {initial,request,idle,open}=team(t,async job=>{
    calls.push(context(job))
    if (context(job).assignment==='Draft') {
      started.resolve()
      await new Promise(resolve=>job.signal.addEventListener('abort',()=>{aborted=true;resolve()},{once:true}))
      return reply('Stale output',{memory:'Stale memory',handoffTo:'Cipher'})
    }
    return reply('Completed')
  },{send:msg=>{if (msg.sound) sounds.push(msg.sound)}})
  const [agentId,next] = initial.agents.map(a=>a.id)
  await request('remember',{agentId,text:'Persistent subject'})
  await request('message',{agentId,text:'Retain my conversation'})
  await idle()
  const {result:taskId}=await request('assign',{agentId,title:'Draft',nextAgentId:next})
  await started.promise
  const {result:queued}=await request('assign',{agentId,title:'More work'})
  await request('message',{agentId,text:'Unsent chat'})
  await request('assign',{agentId:next,title:'Unrelated'})
  const {result}=await request('fire',{agentId})
  assert.equal(result,agentId)
  const finished=await idle()
  assert(aborted)
  assert.deepEqual(calls.map(c=>c.assignment),['Retain my conversation','Draft','Unrelated'])
  assert.deepEqual(sounds,['chat','complete'])
  assert(!JSON.stringify(finished).includes('Stale'))
  assert.equal(finished.archived[0].currentJobId,'')
  assert.deepEqual(finished.tasks.map(t=>t.status),['Done','Blocked','Blocked'])
  await assert.rejects(request('message',{agentId,text:'Should fail'}),/not found/)
  await assert.rejects(request('retry',{taskId}),/terminated/)
  await assert.rejects(request('assign',{agentId:next,title:'Control',nextAgentId:agentId}),/not found/)
  await request('cancel',{taskId:queued})
  await request('handoff',{taskId,agentId:next,fromAgentId:agentId,note:'Resume the draft'})
  const state=await idle()
  assert.equal(state.tasks[2].agentId,next)
  assert.equal(state.tasks[2].status,'Done')
  assert.equal(calls.at(-1).assignment,'Resume the draft')
  assert(calls.at(-1).mission.handoffHistory.some(h=>h.text.includes('Vega → Cipher')))
  await assert.rejects(request('rehire',{agentId}),/permanent/)
  const restored=open()
  assert.equal(restored.archived.length,1)
  const former=restored.archived[0]
  assert.equal(former.id,agentId)
  assert.equal(former.status,'Terminated')
  assert.equal(former.memory[0].text,'Persistent subject')
  assert(former.messages.some(m=>m.text==='Retain my conversation'))
  await assert.rejects(request('rehire',{agentId}),/permanent/)
})

test('termination revokes pending and approved writes during the terminal walk, with no grant on reassignment',async t=>{
  const calls=[]
  const {initial,request,idle,open}=team(t,async job=>{
    calls.push(job.write)
    return reply('Need permission',{permissionRequest:'Save synthetic report'})
  },{travelMs:50})
  const agentId=initial.traderId
  const {result:taskId}=await request('assign',{agentId,title:'First'})
  await request('assign',{agentId,title:'Second'})
  const [second,first]=(await idle()).tasks
  await request('approve',{agentId,taskId,permissionId:first.permissionId})
  await new Promise(resolve=>setImmediate(resolve))
  const {state}=await request('fire',{agentId})
  assert(state.tasks.every(t=>t.status==='Blocked' && !t.permissionId && !t.permissionRequest))
  await idle()
  open()
  await assert.rejects(request('rehire',{agentId}),/permanent/)
  await assert.rejects(request('approve',{agentId,taskId:second.id,permissionId:second.permissionId}),/no longer pending/)
  await assert.rejects(request('retry',{taskId}),/terminated/)
  await request('handoff',{taskId,agentId:initial.agents[0].id})
  assert.equal((await idle()).tasks[1].status,'Permission')
  assert.deepEqual(calls,[false,false,false])
})

test('an interrupted named transfer requires manual reassignment and never reruns stale automatic instructions',async t=>{
  const calls=[]
  const release=Promise.withResolvers()
  const {initial,request,idle}=team(t,async job=>{
    calls.push(context(job))
    if(calls.length===1) await release.promise
    return reply('Completed draft',{handoffTo:'Cipher'})
  })
  const [agentId,missing,other] = initial.agents.map(a=>a.id)
  const {result:taskId}=await request('assign',{agentId,title:'Draft',nextAgentId:missing})
  await new Promise(resolve=>setImmediate(resolve))
  await request('fire',{agentId:missing})
  await assert.rejects(request('rehire',{agentId:missing}),/permanent/)
  release.resolve()
  const [task]=(await idle()).tasks
  assert.equal(task.status,'Blocked')
  assert.equal(task.nextAgentId,'')
  assert.equal(task.result,'Completed draft')
  assert.equal(calls.length,1)
  await request('handoff',{taskId,agentId:other,note:'Review'})
  const [done]=(await idle()).tasks
  assert.equal(done.status,'Done')
  assert.equal(done.agentId,other)
  assert.equal(calls[1].mission.previousResult,'Completed draft')
})

test('a terminated agent cannot accept an old automatic handoff',async t=>{
  const release=Promise.withResolvers()
  const {initial,request,idle}=team(t,async()=>{
    await release.promise
    return reply('Finished',{handoffTo:'Cipher'})
  })
  const [agentId,other]=initial.agents.map(a=>a.id)
  await request('assign',{agentId,title:'Assess',autoDelegate:true})
  await new Promise(resolve=>setImmediate(resolve))
  await request('fire',{agentId:other})
  await assert.rejects(request('rehire',{agentId:other}),/permanent/)
  release.resolve()
  const [task]=(await idle()).tasks
  assert.equal(task.agentId,agentId)
  assert.equal(task.status,'Done')
  assert.match(task.history.at(-1).text,/skipped/)
})

test('CEO and former speakers remain distinct, trading is reporting only, and the last agent is replaceable',async t=>{
  const jobs=[]
  const {initial,request,idle,open}=team(t,async job=>{
    jobs.push(job)
    return reply('OK')
  })
  await request('standup')
  await request('fire',{agentId:initial.agents[1].id})
  await request('message',{agentId:initial.traderId,text:'Report'})
  await idle()
  assert.match(jobs[0].prompt,/Address the CEO as Big Boss/)
  assert.match(jobs[0].prompt,/Never place trades/)
  assert.match(jobs[0].prompt,/staff the trading desk/)
  assert.equal(jobs[0].write,false)
  const prompt=context(jobs[0])
  assert(!prompt.teammates.some(a=>a.name==='Cipher'))
  assert.equal(prompt.teamDiscussion[0].from,'Big Boss')
  assert.equal(prompt.teamDiscussion[2].from,'Cipher')
  for(const agent of initial.agents.filter(a=>a.name!=='Cipher')) await request('fire',{agentId:agent.id})
  const remaining=open()
  assert.equal(remaining.agents.length,1)
  assert.equal(remaining.agents[0].name,'Reserve')
  assert.equal(remaining.agents[0].testOperative,undefined)
  assert.equal(remaining.archived.length,6)
  assert.equal(remaining.traderId,'')
  await request('fire',{agentId:remaining.agents[0].id})
  assert.equal(open().agents[0].name,'Reserve 2')
})
