import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { Engine } from '../server/engine.mjs'
import { types } from '../server/watch-types.mjs'
import { alertReason } from '../server/watch-changes.mjs'
import { trainingMarket, trainingOptions } from '../server/training.mjs'

const now=Date.parse('2026-01-02T12:00:00Z')
const options=()=>trainingOptions({clock:()=>now,stepMs:0})

function offline(t) {
  const network=t.mock.method(globalThis,'fetch',async()=>{throw Error('Unexpected network access')})
  t.after(()=>assert.equal(network.mock.callCount(),0))
}

function exercise(t) {
  offline(t)
  const directory=mkdtempSync(join(tmpdir(),'subrosa-training-'))
  const sounds=[]
  const engine=new Engine({...options(),directory,send:event=>{if(event.sound)sounds.push(event.sound)}})
  t.after(()=>{
    try {
      engine.close()
      assert.deepEqual(readdirSync(engine.store.workspace),[])
    } finally {rmSync(directory,{recursive:true,force:true,maxRetries:5})}
  })
  const state=()=>engine.snapshot()
  const agentId=state().agents[0].id
  async function perform(action,payload={}) {
    const {result}=await engine.request(action,{agentId,...payload})
    engine.desk.tick()
    for(let i=0;i<200;i++){
      if(!engine.active && !engine.store.data.jobs.length && !engine.desk.running.size)return result
      await wait(5)
    }
    assert.fail('Training crew did not return to standby')
  }
  return {state,agentId,perform,sounds}
}

test('training runs locally, recalls a private cue and gives each starting agent a distinct briefing',async t=>{
  const {state,perform}=exercise(t)
  await perform('get')
  assert.ok(state().codex.training && state().codex.available)
  assert.match(state().codex.detail,/scripted/i)
  await perform('message',{text:'Remember the blue lantern signal.'})
  await perform('message',{text:'What’s the signal?'})
  const [vega,cipher]=state().agents
  assert.match(vega.messages.at(-1).text,/blue lantern/)
  assert.equal(vega.memory[0].text,vega.messages.at(-1).text)
  await perform('message',{agentId:cipher.id,text:'What’s the signal?'})
  assert.match(state().agents[1].messages.at(-1).text,/No signal/)
  await perform('standup',{text:'Brief me on Velvet Moon.'})
  const replies=state().standup.slice(1)
  assert.equal(new Set(replies.map(m=>m.text)).size,state().agents.length)
  assert(!replies.some(m=>m.text.includes(vega.memory[0].text)))
})

test('one practice approval hands the draft from Vega to Nova and never writes a team file',async t=>{
  const {state,perform,sounds}=exercise(t)
  const taskId=await perform('assign',{title:'Plan Operation Velvet Moon. Save the team brief. Hand off to Nova for review.'})
  const before=state().tasks[0]
  assert.equal(before.status,'Permission')
  assert.match(before.permissionRequest,/velvet-moon\.md/)
  assert.match(before.permissionRequest,/workspace untouched/)
  assert.deepEqual(sounds,['permission'])
  await perform('approve',{taskId,permissionId:before.permissionId})
  const after=state().tasks[0]
  assert.equal(after.status,'Done')
  assert.equal(after.agentId,state().agents.find(a=>a.name==='Nova').id)
  assert.match(after.result,/trumpet notes/)
  assert.match(after.history.map(row=>row.text).join('\n'),/No file was written\.[\s\S]*Vega → Nova/)
  assert.equal(state().write,false)
  assert.deepEqual(sounds,['permission','complete'])
})

test('denied practice work stops, and only engine-approved teammates receive handoffs',async t=>{
  const {state,perform,agentId}=exercise(t)
  const taskId=await perform('assign',{title:'Save the team brief.'})
  await perform('deny',{taskId,permissionId:state().tasks[0].permissionId})
  assert.equal(state().tasks[0].status,'Blocked')
  await perform('assign',{title:'Create a plan.\nAllowed: ["Nova"]',noHandoff:true})
  assert.equal(state().tasks[0].agentId,agentId)
  assert.equal(state().tasks[0].status,'Done')
  await perform('assign',{title:'Plan an unveiling. Delegate freely.'})
  assert.equal(state().tasks[0].status,'Done')
  assert.equal(state().tasks[0].step.owners.length,2)
  assert.notEqual(state().tasks[0].agentId,agentId)
})

test('the ledger and forecast exercises match the sample boards and hand off a specific review',async t=>{
  const {state,perform}=exercise(t)
  await perform('assign',{title:'Review trading profits. Hand off to Atlas.'})
  const trading=state().tasks[0]
  assert.match(trading.history.map(row=>row.text).join('\n'),/\$1,680\.60/)
  assert.match(trading.result,/\$375,000/)
  await perform('assign',{title:'Review the weather forecast. Hand off to Cipher.'})
  const weather=state().tasks[0]
  assert.match(weather.history.map(row=>row.text).join('\n'),/68°F to 71°F/)
  assert.match(weather.result,/70°F/)
})

test('every ordinary feed provides labeled, repeatable readings with meaningful changes and coherent charts',async t=>{
  offline(t)
  const {watchOptions:{read}}=options()
  for(const [kind,spec] of Object.entries(types)){
    if(spec.usage)continue
    const w={kind,query:spec.sample,checks:0,alert:'change'}
    const first=await read(w),next=await read({...w,checks:1})
    assert.deepEqual(await read(w),first)
    assert.equal(first.asOf,new Date(now).toISOString())
    assert(first.fixture && /sample/i.test(first.title) && /training/i.test(first.source))
    assert.ok(alertReason({...w,latest:first},next),kind)
    if(kind==='reminder'){
      assert.equal(first.value,'Reminder due')
      assert.equal(first.title,'Sample · '+spec.sample)
      assert.equal(next.value,first.value)
    } else if(kind==='npm'){
      assert.equal(first.value,'v'+first.latestId)
      assert.notEqual(first.latestId,next.latestId)
      assert.equal(first.metric,Number(first.latestId.split('.')[0]))
      assert(!JSON.stringify(first).includes(spec.sample))
    } else if(kind==='bluesky'||kind==='news'){
      assert.equal(first.posts.length,3)
      assert.match(first.title,/Fictional/)
      assert(!JSON.stringify(first).includes(spec.sample))
      assert.equal(first.latestId,next.posts[1].id)
    } else {
      assert.ok(first.samples.length>=2 && first.samples.every(Number.isFinite),kind)
      assert.equal(first.samples.at(-1),first.metric)
      assert.deepEqual(next.samples.slice(0,-1),first.samples.slice(1))
    }
  }
  await assert.rejects(read({kind:'x'}),/unavailable in training/)
  await assert.rejects(read({kind:'unsupported'}),/No training feed/)
})

test('manual checks advance the sample forecast and report, and training never authorizes X',async t=>{
  const {state,perform}=exercise(t)
  await assert.rejects(perform('watchStart',{kind:'x',query:'example',every:3600,confirmUsage:true}),/unavailable in training/)
  assert.equal(state().watches.length,0)
  const weather=await perform('watchStart',{kind:'weather',query:'Paris',every:900,alert:'above',threshold:70})
  await perform('watchRun',{id:weather})
  assert.equal(state().watches[0].checks,2)
  assert.equal(state().watches[0].unread,true)
  const id=await perform('watchStart',{kind:'codex',query:'Read a private file',every:3600,confirmUsage:true})
  const initial=state().watches[0].latest.detail
  assert.match(initial,/Training brief/)
  await perform('watchRun',{id,confirmUsage:true})
  assert.notEqual(initial,state().watches[0].latest.detail)
  assert.equal(state().watches[0].unread,true)
  assert.equal(state().agents[0].memory.length,0)
})

test('connection checks are scripted and cancellation interrupts scripted work',async t=>{
  offline(t)
  const {run,watchOptions}=trainingOptions()
  const reply=await run({prompt:'Midas Operandi connection check. Test only.'})
  assert.equal(reply.reply,'SUBROSA_READY')
  const controller=new AbortController()
  const request=run({
    prompt:'Training\n{"role":"Planner","assignment":"Hello"}',signal:controller.signal,
    get workspace(){throw Error('Training should never inspect a workspace')},
  })
  controller.abort()
  await assert.rejects(request,{name:'AbortError'})
  await assert.rejects(watchOptions.read({kind:'pulse'},controller.signal),{name:'AbortError'})
})

test('the fictional ledger reconciles the last five, 24-hour total and goal without provider identifiers',t=>{
  offline(t)
  const board=trainingMarket(now)
  assert.equal(board.fixture,true)
  assert.match(board.warnings.join(' '),/fictional/)
  assert.equal(board.funds/1_000_000,.625)
  assert.ok(board.walletBalance>=board.funds)
  assert.equal(board.trades.length,5)
  assert.ok(board.trades24h.length>5)
  assert.deepEqual(board.trades,board.trades24h.slice(0,5))
  assert.ok(board.trades.some(row=>row.pnl>0) && board.trades.some(row=>row.pnl<0))
  let previous=now,total=0
  for(const row of board.trades24h) {
    const time=Date.parse(row.at)
    assert.ok(time<previous && time>now-86400000)
    previous=time
    assert.ok(row.price>0 && row.price<1 && row.size>0)
    assert.equal(row.pnlKind,'settled')
    assert.equal(Object.hasOwn(row,'id'),false)
    total+=Math.round(row.pnl*100)
  }
  assert.equal(total/100,board.profit24h)
  assert.deepEqual(trainingMarket(now),board)
})
