import test from 'node:test'
import assert from 'node:assert/strict'
import { briefingStats, dailyBrief } from '../server/briefing.mjs'
import { alertReason } from '../server/watch-changes.mjs'

const now=Date.parse('2025-01-03T12:00:00Z')
const day=86400_000
const stamp=at=>({at:new Date(at).toISOString()})
const completed=at=>({status:'Done',agentId:'a',history:[stamp(now-2*day),stamp(at)]})
const team=()=>({
  agents:['a','b','c','d','e'].map(id=>({id,status:'Standby'})),
  traderId:'c',tasks:[],watches:[],
})

test('an idle crew gets one local next step and a compact watch reading',()=>{
  const data=team()
  const brief=dailyBrief(data,now)
  assert.equal(brief.title,'CEO briefing')
  assert.equal(brief.value,'All clear')
  assert.equal(brief.metric,0)
  assert.equal(brief.source,'Local team records')
  assert.equal(brief.asOf,'2025-01-03T12:00:00.000Z')
  assert.match(brief.detail,/^Start Team pulse in Watches/)
  assert.match(brief.detail,/5 agents · 0 mission owners · 5 available · Trader on standby/)
  assert.match(brief.detail,/0 active watches · 0 paused/)
  assert.doesNotMatch(brief.detail,/[:;]/)
  assert(brief.latestId.length>0&&brief.latestId.length<=512)
  assert(brief.detail.length<360)
})

test('mission throughput counts terminal Done entries once in the last 24 hours and identifies unreliable dates',()=>{
  const data=team()
  data.tasks=[
    completed(now),completed(now-day+1),completed(now-day),completed(now-day-1),
    {...completed(now-20),history:[stamp(now-day),stamp(now-500),stamp(now-20)]},
    {...completed(now-1),status:'Canceled'},{...completed(now-1),status:'Queued'},
    completed(now+1),{status:'Done',history:[]},{status:'Done',history:[stamp(now-1)]},
    {status:'Done',history:[stamp(now-1),{at:'2024-02-31T12:00:00Z'}]},
    {status:'Done',history:[stamp(now-1),{at:'yesterday'}]},
  ]
  const stats=briefingStats(data,now)
  assert.equal(stats.completed24h,3)
  assert.equal(stats.undated,5)
  assert.equal(stats.queued,1)
  assert.equal(stats.owners,1)
  assert.equal(stats.review,0)
  assert.match(dailyBrief(data,now).detail,/3 missions finished in 24h · 5 without a verified time/)
})

test('the review count deduplicates overlapping blockers and watch issues and prioritizes permission requests',()=>{
  const data=team()
  data.tasks=[
    {status:'Working',agentId:'a'},{status:'Queued',agentId:'a'},
    {status:'Permission',agentId:'b'},{status:'Blocked',agentId:'former'},completed(now-500),
  ]
  data.watches=[
    {kind:'weather',agentId:'d'},
    {kind:'stock',agentId:'c',paused:true,error:'failed',unread:true},
    {kind:'x',agentId:'former',paused:true,error:'former owner'},
    {kind:'codex',agentId:'a',paused:true,error:'restored',needsConsent:true},
    {kind:'workspace',agentId:'a',paused:true,remaining:0},
    {kind:'brief',agentId:'e',paused:true,error:'ignored',unread:true},
  ]
  const original=structuredClone(data)
  assert.deepEqual(briefingStats(data,now),{
    review:5,completed24h:1,undated:0,working:1,queued:1,blocked:1,permissions:1,unowned:1,
    agents:5,owners:2,peakLoad:2,idle:2,trader:'idle',
    activeWatches:1,pausedWatches:4,failedWatches:1,unownedWatches:1,consentWatches:1,unreadWatches:1,
  })
  const brief=dailyBrief(data,now)
  assert.equal(brief.metric,5)
  assert.equal(brief.value,'5 to review')
  assert.match(brief.detail,/^Review 1 permission request in Missions\. Hand off 1 mission without an owner\./)
  assert.match(brief.detail,/1 running · 1 queued · 1 blocked · 1 awaiting approval/)
  assert.match(brief.detail,/1 active watch · 4 paused · 1 unassigned · 1 awaiting consent · 1 failed · 1 unread/)
  assert(brief.detail.length<420)
  assert.deepEqual(data,original)
})

test('next actions cover desk staffing, queued work distribution, active work and unavailable owners',()=>{
  const data=team()
  data.traderId='former'
  data.archived=[{id:'former',status:'Terminated'}]
  const vacant=dailyBrief(data,now)
  assert.equal(vacant.metric,1)
  assert.match(vacant.detail,/^Assign an agent to the trading desk\./)
  assert.match(vacant.detail,/Trading desk vacant/)
  data.traderId='c'
  data.tasks=[{agentId:'c',status:'Working'},{agentId:'c',status:'Queued'}]
  assert.match(dailyBrief(data,now).detail,/^Hand off a queued mission to an available agent/)
  assert.equal(briefingStats(data,now).trader,'busy')
  data.tasks[1].agentId='a'
  assert.match(dailyBrief(data,now).detail,/^Check progress at the next standup/)
  data.tasks[1].status='Blocked'
  assert.match(dailyBrief(data,now).detail,/^Check blocked work/)
  data.agents=[]
  assert.match(dailyBrief(data,now).detail,/^Recruit an agent in HR/)
})

test('owner, consent, source and unread notices are actionable, while voluntary pauses stay quiet',()=>{
  const data=team()
  for(const [fields,action] of [
    [{agentId:'former',paused:true},/^Reassign 1 watch\./],
    [{needsConsent:true,paused:true},/^Review saved watches/],
    [{error:'offline'},/^Check failed sources/],
    [{unread:true},/^Read the latest watch alerts/],
  ]){
    data.watches=[{agentId:'c',kind:'pulse',...fields}]
    const brief=dailyBrief(data,now)
    assert.equal(brief.metric,1)
    assert.match(brief.detail,action)
  }
  data.watches=[{kind:'pulse',agentId:'c',paused:true,remaining:0}]
  assert.equal(dailyBrief(data,now).metric,0)
  assert.equal(briefingStats(data,now).trader,'idle')
})

test('briefs ignore themselves, reordered records and clock ticks until a meaningful change occurs',()=>{
  const data=team()
  data.tasks=[completed(now-day+1000)]
  data.watches=[{agentId:'d',kind:'weather',checks:1}]
  const baseline=dailyBrief(data,now)
  const watch={kind:'brief',alert:'change',latest:baseline}
  data.agents[0].status='Watching'
  data.agents.reverse()
  data.watches[0].checks++
  data.watches.unshift({agentId:'a',kind:'brief',unread:true,latest:baseline,error:'ignored'})
  assert.deepEqual(dailyBrief(data,now),baseline)
  assert.equal(alertReason(watch,dailyBrief(data,now+999)),'')
  const expired=dailyBrief(data,now+1000)
  assert.equal(expired.metric,baseline.metric)
  assert.notEqual(alertReason(watch,expired),'')
  data.watches[1].unread=true
  assert.equal(dailyBrief(data,now+1001).metric,1)
})

test('only aggregate data reaches the reading and no sensitive content is accessed or sent',t=>{
  const network=t.mock.method(globalThis,'fetch',()=>assert.fail('Unexpected request'))
  const data=team()
  const privateText='UNTRUSTED_RECORD'
  data.agents[0].name=privateText
  data.tasks=[{status:'Permission',agentId:'a',title:privateText,permissionRequest:privateText}]
  data.watches=[{kind:'stock',agentId:'c',query:privateText,error:privateText}]
  function hide(obj,fields){
    for(const field of fields)Object.defineProperty(obj,field,{get(){assert.fail('Unexpected private read')}})
  }
  hide(data,['markets','wallet','balances','credentials','standup','jobs','archived'])
  hide(data.agents[0],['messages','memory','activity','role'])
  hide(data.tasks[0],['result','step','activity','history'])
  hide(data.watches[0],['latest','history','lastAlert'])
  const output=JSON.stringify([briefingStats(data,now),dailyBrief(data,now)])
  assert(!output.includes(privateText))
  assert.equal(network.mock.callCount(),0)
})
