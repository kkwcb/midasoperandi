import test from 'node:test'
import assert from 'node:assert/strict'
import { alertReason } from '../server/watch-changes.mjs'

const metric=(metric,unit)=>({metric,unit})
const change=(kind,latest,result)=>alertReason({kind,alert:'change',latest},result)
const kinds=['stock','weather','crypto','fx','status','github','npm','news','pulse','workspace','bluesky','x','codex']
const unsafe='PRIVATE_DETAILS https://invalid.test/\n'

test('developer headlines and versions are compared but kept out of alerts',()=>{
  const item=(id,day)=>({latestId:id,detail:unsafe,posts:[{id,text:unsafe,at:'2026-01-'+day+'T00:00:00Z'}]})
  const a=item('10',10)
  assert.equal(change('news',a,item('11',11)),'New Hacker News story')
  assert.equal(change('news',a,item('9','09')),'')
  assert.equal(change('news',a,{latestId:'',posts:[]}),'')
  assert.equal(change('npm',{latestId:'1.2.1'},{latestId:'1.2.2',detail:unsafe}),'Published package version changed')
  assert.equal(change('npm',{latestId:'1.2.1'},{latestId:'1.2.1',detail:unsafe}),'')
})

test('the first reading, unchanged snapshots and disabled alerts are silent',()=>{
  for(const kind of kinds){
    const row={metric:1,unit:'USD',latestId:'one',value:'Sample',detail:'Same',asOf:'2025-01-01'}
    assert.equal(change(kind,null,row),'')
    assert.equal(change(kind,row,{...row,asOf:'2025-01-02'}),'')
    const off={kind,latest:row,alert:'off',threshold:0}
    assert.equal(alertReason(off,{metric:2,value:'Different',detail:'New',latestId:'two'}),'')
    assert.equal(alertReason(off,null,unsafe),'')
    assert.equal(alertReason({...off,error:unsafe},row),'')
  }
})

test('one alert per failure streak, recovery only for change alerts following a failed check',()=>{
  for(const kind of kinds){
    const watch={kind,alert:'change',history:[]}
    const expected=kind==='x'||kind==='codex'?'Check failed · Watch paused':'Check failed'
    assert.equal(alertReason(watch,null,unsafe),expected)
    const failed={...watch,error:unsafe,history:[{error:unsafe}]}
    assert.equal(alertReason(failed,null,'Another error'),'')
    assert.equal(alertReason(failed,{metric:1}),'Checks working again')
    assert.equal(alertReason({...watch,error:'Review consent'},null,unsafe),expected)
    assert.equal(alertReason({...failed,history:[]},{metric:1}),'')
    assert.equal(alertReason({...failed,history:[{error:''}]},{metric:1}),'')
  }
  const failed={kind:'stock',latest:metric(10),error:unsafe,alert:'above',threshold:10}
  assert.equal(alertReason(failed,metric(11)),'')
  assert.equal(alertReason({...failed,error:''},null,unsafe),'Check failed')
  assert.equal(alertReason({...failed,alert:'change'},metric(12)),'Price 10 → 12')
})

test('quote, rate and temperature changes show old and new readings with trusted units',()=>{
  for(const [kind,a,b,unit,expected] of [
    ['stock',12.25,15,'USD','Price $12.25 → $15.00'],
    ['stock',20,16.5,'GBp','Price 20 GBp → 16.5 GBp'],
    ['crypto',90000,90001,'USD','Price $90,000.00 → $90,001.00'],
    ['crypto',0.00123456,0.00123457,'USD','Price $0.00123456 → $0.00123457'],
    ['fx',1.01,1.02,'USD','Rate 1.01 USD → 1.02 USD'],
    ['fx',18.11,18.25,'ZAR','Rate 18.11 ZAR → 18.25 ZAR'],
    ['weather',-1.2,0,'°F','Temperature -1.2°F → 0°F'],
    ['stock',1,2,'XYZ','Price 1 → 2'],
    ['stock',1,2,unsafe,'Price 1 → 2'],
  ]){
    const old=Object.freeze({...metric(a,unit),value:unsafe})
    const next=Object.freeze({...metric(b,unit),value:unsafe})
    assert.equal(change(kind,old,next),expected)
  }
  const day={metric:44,detail:'Clear · Wind 4 mph · Precipitation 10%'}
  assert.equal(change('weather',day,{...day,detail:'Clear · Wind 7 mph'}),'')
  assert.equal(change('weather',day,{...day,detail:unsafe}),'Weather conditions changed')
  assert.equal(change('crypto',day,{...day,detail:unsafe}),'')
})

test('thresholds include equality, can fire on the first reading, and re-arm on return across the boundary',()=>{
  for(const [kind,unit,alert,threshold,outside,inside,expected] of [
    ['stock','USD','above',10,9,11,'Price $10.00 · At or above $10.00'],
    ['weather','°F','below',0,1,-1,'Temperature 0°F · At or below 0°F'],
    ['fx','JPY','below',120,121,119,'Rate 120 JPY · At or below 120 JPY'],
    ['crypto','USD','above',0.1,0.09,0.11,'Price $0.10 · At or above $0.10'],
  ]){
    const reason=(before,after)=>alertReason({kind,alert,threshold,latest:before==null?null:metric(before,unit)},metric(after,unit))
    assert.equal(reason(null,threshold),expected)
    assert.equal(reason(null,outside),'')
    assert.equal(reason(outside,threshold),expected)
    assert.equal(reason(threshold,inside),'')
    assert.equal(reason(inside,threshold),'')
    assert.equal(reason(inside,outside),'')
    assert(reason(outside,inside))
    for(const value of [null,undefined,'12',NaN,Infinity])assert.equal(reason(outside,value),'')
  }
})

test('public service notices distinguish outages, recovery, maintenance, incidents and affected components',()=>{
  const ok={metric:0,value:'Operational',latestId:'0/0/0/0/0'}
  const critical={metric:2,value:'Critical outage',latestId:'1/0/0/2/0'}
  const maintenance={...ok,value:'Maintenance',latestId:'0/0/0/0/1'}
  assert.equal(change('status',ok,critical),'Critical outage reported')
  assert.equal(change('status',critical,ok),'Service recovered')
  assert.equal(change('status',ok,maintenance),'Maintenance started')
  assert.equal(change('status',maintenance,ok),'Maintenance ended')
  assert.equal(change('status',critical,{...critical,metric:1}),'Impaired components 2 → 1')
  assert.equal(change('status',critical,{...critical,latestId:'2/0/0/2/0'}),'Open incidents 1 → 2')
  assert.equal(change('status',ok,{...ok,value:unsafe}),'Service status changed')
  assert.equal(change('status',ok,{...ok,detail:unsafe}),'')
})

test('GitHub distinguishes new pushes from releases, while old rows establish a push baseline silently',()=>{
  const release={latestId:'release:12',value:unsafe,metric:2}
  const current={...release,pushedAt:'2025-01-01T12:00:00Z'}
  assert.equal(change('github',release,current),'')
  assert.equal(change('github',current,{...current,pushedAt:'2025-01-01T12:01:00Z'}),'New GitHub push')
  assert.equal(change('github',current,{...current,latestId:'release:13',value:'tag'}),'New GitHub release')
  assert.equal(change('github',current,{...current,metric:3}),'Open issue and pull request count changed')
  assert.equal(change('github',current,{...current,value:'tag'}),'Release tag changed')
  const push={value:'2 stars',latestId:'push:2025-01-01T12:00:00Z'}
  assert.equal(change('github',push,{...push,latestId:'push:2025-01-01T12:00:01Z'}),'New GitHub push')
  assert.equal(change('github',push,{...push,value:'3 stars'}),'Star count changed')
})

test('pulse prioritizes waiting approvals, then completions and queue changes, while workspace reports counts or metadata changes',()=>{
  const base={latestId:'2/1/0/5'}
  assert.equal(change('pulse',base,{latestId:'1/1/1/6'}),'Awaiting approval 0 → 1')
  assert.equal(change('pulse',base,{latestId:'1/1/0/6'}),'Completed tasks 5 → 6')
  assert.equal(change('pulse',base,{latestId:'3/0/0/5'}),'Running jobs 2 → 3')
  assert.equal(change('pulse',base,{latestId:'2/2/0/5'}),'Queued jobs 1 → 2')
  assert.equal(change('pulse',base,{latestId:unsafe}),'Team activity changed')
  assert.equal(change('workspace',metric(5),metric(4)),'Visible files 5 → 4')
  assert.equal(change('workspace',{metric:5,latestId:'a'},{metric:5,latestId:unsafe}),'Workspace files changed')
})

test('only new social posts or changed reports alert, without redisplaying their contents',()=>{
  for(const kind of ['bluesky','x']){
    const post=(id,day)=>({id,text:unsafe,at:'2025-01-0'+day+'T00:00:00Z'})
    const row={latestId:'b',posts:[post('b',2),post('a',1)],detail:unsafe}
    assert.equal(change(kind,row,{...row,detail:'edited'}),'')
    assert.equal(change(kind,row,{latestId:'a',posts:[post('a',1)]}),'')
    assert.equal(change(kind,row,{latestId:'older',posts:[post('older',1)]}),'')
    assert.equal(change(kind,row,{latestId:'',posts:[]}),'')
    const reason=change(kind,row,{latestId:unsafe,posts:[post(unsafe,3)]})
    assert.equal(reason,kind==='bluesky'?'New original post on Bluesky':'New post on X')
  }
  assert.equal(change('codex',{detail:unsafe},{detail:unsafe}),'')
  assert.equal(change('codex',{detail:''},{detail:unsafe}),'Report updated')
})

test('unexpected input is never copied into notifications, even with extreme metrics',()=>{
  for(const kind of kinds){
    const current={title:unsafe,value:unsafe,latestId:unsafe,metric:Number.MAX_VALUE,unit:unsafe,detail:unsafe}
    const before={metric:-Number.MAX_VALUE,unit:unsafe}
    const reason=change(kind,before,current)
    assert.equal(typeof reason,'string')
    assert(reason.length<=100)
    assert.doesNotMatch(reason,/PRIVATE|invalid\.test|https:|\n/)
  }
})
