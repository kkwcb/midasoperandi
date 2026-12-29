// Wall-clock integration run for the maximum number of simultaneous watches.
// Uses training fixtures only. Exercise automatic timers, day-time scheduling,
// finite reports, handoffs, reading failures, revocation and repeated launches.
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { Engine } from '../server/engine.mjs'
import { trainingOptions } from '../server/training.mjs'
import { types } from '../server/watch-types.mjs'

const duration=Number(process.argv[2]||5)
assert(duration>=1&&duration<=1440)
let network=0
globalThis.fetch=()=>{network++;throw Error('No network fixture was expected')}
const directory=mkdtempSync(join(tmpdir(),'subrosa-full-desk-'))
const started=Date.now()
const end=started+duration*60_000
const at=new Date(started+3*60_000)
const clock=at.toTimeString().slice(0,5)
let restarts=0,engine,failures=0,checks=0,alerts=0,handovers=0,round=0
const errors=[]
const state=()=>engine.snapshot()
const command=(action,payload)=>engine.request(action,payload)
const read=id=>state().watches.find(w=>w.id===id)
async function launch(){
  const backend=trainingOptions({stepMs:5})
  const provider=backend.watchOptions.read
  backend.watchOptions.read=async(w,signal)=>{
    checks++
    if(w.kind==='status'&&w.query==='npm'&&w.checks%5===1){
      failures++
      throw Error('Planned provider failure')
    }
    return provider(w,signal)
  }
  engine=new Engine({directory,...backend,send:message=>{
    if(message.sound)alerts++
    if(message.error)errors.push(message.error)
  }})
  await command('get')
}
async function until(predicate){
  const timeout=Date.now()+10000
  while(!predicate()){
    if(Date.now()>timeout)throw Error('Scheduler did not finish its pending checks')
    await wait(25)
  }
}
function summary(){
  const {watches}=state()
  const known=kind=>watches.filter(w=>w.kind===kind)
  console.log(JSON.stringify({elapsed:Math.round((Date.now()-started)/1000),restarts,handovers,
    watches:watches.length,checks,alerts,failures,histories:watches.reduce((n,w)=>n+w.history.length,0),
    hourly:known('codex').find(w=>!w.dayTime)?.checks,daily:known('codex').find(w=>w.dayTime)?.checks,
    rssMiB:Math.round(process.memoryUsage.rss()/1048576),bytes:statSync(join(directory,'team.json')).size}))
}
try{
  await launch()
  const ids=state().agents.map(a=>a.id)
  let assign=0
  const create=async(kind,query,extra={})=>(await command('watchStart',{
    kind,query,agentId:ids[assign++%ids.length],every:types[kind].every[0],confirmUsage:true,...extra
  })).result
  const pulse=await create('pulse')
  const workspace=await create('workspace')
  const hourly=await create('codex','Write the sample shift report.',{remaining:3})
  const daily=await create('codex','Review the sample approvals.',{every:86400,dayTime:clock,remaining:1})
  const stock=await create('stock','AAPL',{alert:'above',threshold:185})
  await create('stock','MSFT',{alert:'below',threshold:184})
  await create('weather','Chicago, IL')
  await create('weather','London')
  await create('fx','EUR/USD')
  await create('bluesky','bsky.app')
  await create('github','sample/demo')
  for(const symbol of ['BTC','ETH','LTC','XRP','SOL','ADA'])await create('crypto',symbol)
  for(const name of ['github','cloudflare','claude','discord','npm','reddit','vercel'])await create('status',name)
  await until(()=>state().watches.filter(w=>w.checks).length>=23)
  let lastPulse=-1,lastWorkspace=-1
  do {
    const current=state()
    assert.equal(current.watches.length,24)
    assert.equal(current.unsupportedWatches,0)
    assert.deepEqual(errors,[])
    assert.equal(network,0)
    assert(read(pulse).checks>lastPulse)
    assert(read(workspace).checks>lastWorkspace)
    lastPulse=read(pulse).checks
    lastWorkspace=read(workspace).checks
    for(const w of current.watches){
      assert(!w.needsConsent)
      assert(w.history.length===Math.min(w.checks,48))
      assert(!w.error||w.error==='Planned provider failure')
      assert(w.kind==='codex'||w.latest?.fixture===true)
      if(w.paused)assert(w.remaining===0&&w.kind==='codex')
    }
    if(round%4===1){
      const owner=ids[(ids.indexOf(read(stock).agentId)+1)%ids.length]
      await command('watchAssign',{id:stock,agentId:owner})
      await command('watchRun',{id:stock})
      handovers++
    }
    if(round%5===2)await command('watchReadAll')
    if(round%6===3){
      await until(()=>state().watches.every(w=>!w.running))
      const history=state().watches.map(w=>w.checks)
      engine.close()
      await launch()
      restarts++
      assert.deepEqual(state().watches.map(w=>w.checks),history)
    }
    if(round%5===0)summary()
    round++
    await wait(61000)
  }while(Date.now()<end)
  await until(()=>state().watches.every(w=>!w.running))
  if(duration>=4)assert(read(daily).checks===1&&read(daily).paused)
  if(duration>=121)assert(read(hourly).checks===3&&read(hourly).remaining===0&&read(hourly).paused)
  assert.equal(network,0)
  assert.deepEqual(errors,[])
  summary()
  console.log('Full desk endurance checks passed.')
}finally{
  engine?.close()
  rmSync(directory,{force:true,recursive:true})
}
