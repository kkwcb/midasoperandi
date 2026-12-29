// Real wall-clock soak. Temporary local team, two built-in offline checks,
// simulated inference, periodic handoff, pause, restart and history checks.
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { Engine } from '../server/engine.mjs'

const minutes=Number(process.argv[2]||5)
assert.ok(Number.isFinite(minutes)&&minutes>=1&&minutes<=24*60,'Choose a duration of 1 to 1440 minutes')
const directory=mkdtempSync(join(tmpdir(),'subrosa-endurance-'))
const start=Date.now()
const errors=[]
let engine,updates=0,restarts=0
function open(){
  return new Engine({
    directory,probe:async()=>({available:true}),
    send:m=>{if(m.error)errors.push(m.error);updates++},
    run:async()=>({reply:'Local fixture complete.',memory:'',permissionRequest:'',handoffTo:'',handoffNote:''})
  })
}
const report=()=>console.log(JSON.stringify({elapsed:Math.round((Date.now()-start)/1000),updates,restarts,
  checks:engine.snapshot().watches.map(w=>w.checks),history:engine.snapshot().watches.map(w=>w.history.length),
  rssMiB:Math.round(process.memoryUsage.rss()/1048576),bytes:statSync(join(directory,'team.json')).size}))
try{
  engine=open()
  let {state:{agents}}=await engine.request('get')
  const {result:pulse}=await engine.request('watchStart',{agentId:agents[0].id,kind:'pulse',every:15})
  await engine.request('watchStart',{agentId:agents[1].id,kind:'workspace',every:60})
  const folder=engine.store.workspace
  let prev=[0,0],round=0
  while(Date.now()-start<minutes*60000){
    writeFileSync(join(folder,'status.txt'),'Sample '+round)
    if(round%5===0)await engine.request('assign',{agentId:agents[2].id,title:'Prepare a local update',nextAgentId:agents[3].id})
    if(round%7===3){
      await engine.request('watchPause',{id:pulse})
      await engine.request('watchAssign',{id:pulse,agentId:agents[round%2?2:0].id})
      await engine.request('watchResume',{id:pulse})
    }
    await delay(61000)
    const {watches,tasks}=engine.snapshot()
    assert.equal(watches.length,2)
    assert.ok(tasks.every(t=>t.status==='Done'))
    assert.deepEqual(errors,[])
    for(const [i,w] of watches.entries()){
      assert.ok(!w.error && !w.paused && w.latest)
      assert.ok(w.checks>prev[i])
      assert.ok(w.history.length>0&&w.history.length<=48)
      prev[i]=w.checks
    }
    if(round%9===4){
      engine.close()
      engine=open()
      await engine.request('get')
      restarts++
      assert.deepEqual(engine.snapshot().watches.map(w=>w.checks),prev)
    }
    if(round%5===0)report()
    round++
  }
  report()
  console.log('Endurance checks passed.')
}finally{engine?.close();rmSync(directory,{recursive:true,force:true})}
