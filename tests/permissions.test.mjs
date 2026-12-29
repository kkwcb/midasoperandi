import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Engine } from '../server/engine.mjs'
import { marketFiles } from '../server/connections.mjs'
import { watchPermissions } from '../server/watch-permissions.mjs'

const stock={kind:'stock',query:'AAPL',every:900}
const paid={kind:'x',query:'fixture',every:3600,confirmUsage:true}
const report={kind:'codex',query:'Summarize fixture progress.',every:3600,confirmUsage:true}
const reading={title:'Sample',source:'Fixture',metric:1,value:'$1',detail:'One',asOf:'2025-01-01T00:00:00.000Z'}
const now=Date.parse(reading.asOf)

function sandbox(t,{fetchX,close}={}) {
  const root=mkdtempSync(join(tmpdir(),'subrosa-permissions-'))
  const network=t.mock.method(globalThis,'fetch',fetchX|| (async()=>{throw Error('Unexpected request')}))
  t.after(()=>{
    try{close?.()}finally{rmSync(root,{recursive:true,force:true})}
    if(!fetchX)assert.equal(network.mock.callCount(),0)
  })
  return root
}

async function until(done) {
  for(let i=0;i<500;i++){
    if(done())return
    await delay(3)
  }
  assert.fail('Timed out waiting for the scheduler')
}

// Each fixture supplies its own team home and CLI. The real X reader is
// exercised only with intercepted fetch and disposable local credentials.
function desk(t,{fetchX,credential,failCLI=false}={}) {
  let engine
  const root=sandbox(t,{fetchX,close:()=>engine?.close()}), directory=join(root,'team')
  const reads=[],runs=[],events=[]
  const read=async w=>{reads.push(w.id);return reading}
  function open(home=directory){
    engine?.close()
    engine=new Engine({
      directory:home,probe:async()=>({available:true}),send:e=>events.push(e),
      run:async job=>{
        runs.push(job)
        if(failCLI)throw Error('Usage limit reached.')
        return {reply:'Fixture report.'}
      },
      watchOptions:{clock:()=>now,credential,read:fetchX?undefined:read},
    })
  }
  open()
  const [owner,other]=engine.snapshot().agents.map(a=>a.id)
  const command=(action,payload)=>engine.request(action,payload)
  const start=async spec=>(await command('watchStart',{...spec,agentId:owner})).result
  const team=(home=directory)=>JSON.parse(readFileSync(join(home,'team.json'),'utf8'))
  function restore(data,home=directory){
    engine.close()
    mkdirSync(home,{recursive:true})
    writeFileSync(join(home,'team.json'),JSON.stringify(data),{mode:0o600})
    open(home)
  }
  const watch=id=>engine.snapshot().watches.find(w=>w.id===id)
  const tick=()=>engine.desk.tick()
  return {get engine(){return engine},root,directory,open,restore,team,owner,other,watch,start,command,tick,reads,runs,events}
}

test('startup quarantines malformed and duplicate rows without discarding the original data or valid schedules',async t=>{
  const d=desk(t)
  const id=await d.start(stock)
  const saved=d.team(), [good]=saved.watches
  const bad=[null,42,{},structuredClone(good),...[
    {kind:'__proto__'},{kind:'constructor'},{kind:'unknown'},{every:1},{every:'900'},
    {query:'https://invalid.test'},{query:' aapl '},{checks:-1},{checks:0.5},{paused:1},
    {nextAt:'1'},{nextAt:-1},{history:{}},{checks:1,history:[null]},{latest:{value:{}}},
    {latest:{...reading,samples:'oops'}},{alert:'above',threshold:'0'},{alert:'other'},
  ].map((fields,i)=>({...good,id:randomUUID(),query:'X'+i,...fields}))]
  // Keep an unsupported source out of renderer state even when the user
  // later saves an update to another watch and then reopens the team.
  bad.push({...good,id:randomUUID(),kind:'future-source',query:'QUARANTINE_ONLY'})
  saved.watches.push(...bad)
  d.restore(saved)
  const first=await d.command('get')
  assert.equal(first.state.unsupportedWatches,bad.length)
  assert.deepEqual(first.state.watches.map(w=>w.id),[id])
  assert(!JSON.stringify(first.state).includes('QUARANTINE_ONLY'))
  d.tick()
  await until(()=>d.watch(id).checks===1)
  assert.deepEqual(d.reads,[id])
  assert.deepEqual(d.team().unsupportedWatches,bad)
  d.open()
  assert.equal(d.engine.snapshot().unsupportedWatches,bad.length)
  assert.equal(d.watch(id).paused,false)
})

test('startup limits restored rows and keeps orphaned schedules dormant until explicit handoff',async t=>{
  const d=desk(t)
  const id=await d.start(stock)
  const saved=d.team(), [original]=saved.watches
  saved.agents=saved.agents.filter(a=>a.id!==d.owner)
  for(let i=0;i<26;i++)saved.watches.push({...original,agentId:d.other,id:randomUUID(),query:'T'+i})
  d.restore(saved)
  const {state}=await d.command('get')
  assert.equal(state.watches.length,24)
  assert.equal(state.unsupportedWatches,3)
  assert(state.watches.every(w=>w.paused&&!w.nextAt))
  await assert.rejects(d.command('watchResume',{id,confirmUsage:true}),/active agent/)
  await d.command('watchAssign',{id,agentId:d.other})
  assert(d.watch(id).paused)
  d.tick()
  assert.equal(d.reads.length,0)
})

test('an invalid top-level watch collection stops startup without overwriting the team',async t=>{
  const d=desk(t)
  const saved={...d.team(),watches:{kind:'codex'}}
  assert.throws(()=>d.restore(saved),/invalid saved watches/i)
  assert.deepEqual(d.team(),saved)
  assert.equal(d.runs.length+d.reads.length,0)
})

test('copying a team into a different home never imports local permission to read a feed or run Codex',async t=>{
  const d=desk(t)
  const id=await d.start(stock), brief=await d.start(report)
  const copy=join(d.root,'copy')
  d.restore(d.team(),copy)
  await d.command('get')
  d.tick()
  for(const key of [id,brief]){
    const w=d.watch(key)
    assert(w.paused&&w.needsConsent&&!w.running)
    assert.equal(w.nextAt,0)
    await assert.rejects(d.command('watchResume',{id:key}),/Confirm/)
  }
  assert.equal(d.runs.length+d.reads.length,0)
  await d.command('watchAssign',{id:brief,agentId:d.other})
  await d.command('watchResume',{id,confirmUsage:true})
  d.open(copy)
  const {state}=await d.command('get')
  assert.equal(state.watches.find(w=>w.id===id).paused,false)
  assert(d.watch(brief).paused&&d.watch(brief).needsConsent)
  d.tick()
  await until(()=>d.watch(id).checks===1)
  assert.deepEqual(d.reads,[id])
  assert.equal(d.runs.length,0)
  assert.equal(d.team().watches.find(w=>w.id===id).checks,0)
})

test('a changed owner, channel, query, schedule, identifier or consent flag cannot inherit a grant',async t=>{
  const d=desk(t)
  await d.start(stock)
  const saved=d.team(), [original]=saved.watches
  for(const diff of [
    {agentId:d.other},{kind:'weather'},{query:'MSFT'},{every:3600},{id:randomUUID()},{needsConsent:true},
  ]){
    const altered={...original,...diff}
    d.restore({...saved,watches:[altered]})
    await d.command('get')
    d.tick()
    const w=d.watch(altered.id)
    assert(w?.paused&&w.needsConsent&&!w.nextAt,JSON.stringify(diff))
    assert.equal(d.reads.length,0)
  }
})

test('local handoff moves only the selected grant and removal prevents replay from a stale team backup',async t=>{
  const d=desk(t)
  const id=await d.start(stock)
  const before=d.team()
  await d.command('watchAssign',{id,agentId:d.other})
  const handed=d.team()
  d.open()
  assert.equal(d.watch(id).agentId,d.other)
  assert.equal(d.watch(id).paused,false)
  assert(!watchPermissions(d.directory).has(before.watches[0]))
  await d.command('watchRemove',{id})
  d.restore(handed)
  assert(d.watch(id).needsConsent&&d.watch(id).paused)
  d.tick()
  assert.equal(d.reads.length,0)
})

test('manual Codex runs and resuming a paused report both require explicit confirmation',async t=>{
  const d=desk(t)
  const id=await d.start(report)
  for(const confirmUsage of [undefined,false,'true',1])
    await assert.rejects(d.command('watchRun',{id,confirmUsage}),/Confirm/)
  await d.command('watchPause',{id})
  d.open()
  await assert.rejects(d.command('watchResume',{id}),/Confirm/)
  d.tick()
  assert.equal(d.engine.store.data.jobs.length,0)
  await d.command('watchResume',{id,confirmUsage:true})
  d.tick()
  await until(()=>d.watch(id).checks===1)
  assert.equal(d.runs.length,1)
  assert.equal(d.runs[0].write,false)
})

test('damaged or missing permission data fails closed, and an unwritable grant never activates a schedule',async t=>{
  const d=desk(t)
  const id=await d.start(report)
  const path=join(d.directory,'watch-permissions.json')
  const original=d.team()
  const saved=readFileSync(path,'utf8')
  assert(!saved.includes(report.query))
  for(const data of ['{','null','{"version":1,"grants":"wrong"}',undefined]){
    if(data===undefined)rmSync(path,{force:true})
    else writeFileSync(path,data,{mode:0o600})
    d.restore(original)
    assert(d.watch(id).paused&&d.watch(id).needsConsent)
    d.tick()
    assert(!d.engine.store.data.jobs.length)
  }
  mkdirSync(path)
  await assert.rejects(d.command('watchResume',{id,confirmUsage:true}),/permission|team folder/i)
  assert(d.watch(id).paused)
  d.tick()
  assert.equal(d.runs.length,0)
})

test('failed team save during restore cannot authorize the prior active row on next launch',async t=>{
  const d=desk(t)
  const id=await d.start(report)
  const copy=join(d.root,'copy')
  const original=d.team()
  d.restore(original,copy)
  assert(d.watch(id).paused&&d.watch(id).needsConsent)
  let betweenWrites
  const broken=t.mock.method(d.engine.store,'save',draft=>{
    const permissions=watchPermissions(copy)
    betweenWrites={saved:permissions.has(original.watches[0]),pending:permissions.has(draft.watches[0])}
    throw Error('No disk space')
  })
  await assert.rejects(d.command('watchResume',{id,confirmUsage:true}),/save the team|disk space/i)
  broken.mock.restore()
  assert.deepEqual(betweenWrites,{saved:false,pending:true})
  assert.deepEqual(d.team(copy),original)
  assert(!watchPermissions(copy).has(original.watches[0]))
  d.open(copy)
  await d.command('get')
  d.tick()
  assert(d.watch(id).paused&&d.watch(id).needsConsent)
  assert.equal(d.engine.store.data.jobs.length,0)
  assert.equal(d.runs.length,0)
})

for(const action of ['watchPause','terminate','X failure','Codex failure']){
  test(action+' revokes paid consent across restart and replay of an older active team file',async t=>{
    const codex=action==='Codex failure'
    const d=desk(t,{credential:async()=>({token:'fixture-token'}),failCLI:codex,
      fetchX:async()=>new Response(null,{status:402})})
    const id=await d.start(codex?report:paid)
    const saved=d.team()
    if(action==='watchPause')await d.command(action,{id})
    else if(action==='terminate')await d.command(action,{agentId:d.owner})
    else{
      d.tick()
      await until(()=>d.watch(id).paused)
      assert.match(d.watch(id).error,/credits|usage limit/i)
    }
    d.open()
    assert(d.watch(id).paused)
    if(action==='watchPause')assert.equal(d.watch(id).error,'')
    assert(!watchPermissions(d.directory).has(saved.watches[0]))
    d.restore(saved)
    assert(d.watch(id).paused&&d.watch(id).needsConsent)
    d.tick()
    assert.equal(d.engine.store.data.jobs.length,0)
  })
}

test('X checks require the approved credential channel on automatic and manual runs',async t=>{
  const calls=[]
  let vault
  const d=desk(t,{credential:async()=>vault,fetchX:async(url,init)=>{
    calls.push(init.headers.Authorization==='Bearer fixture-vault'?'vault':'file')
    return Response.json({data:{username:'fixture',protected:false}})
  }})
  writeFileSync(join(d.directory,'x-bearer.txt'),'fixture-file',{mode:0o600})
  const id=await d.start(paid)
  const original=d.team()
  assert.equal(d.watch(id).authorization,'file')
  vault={token:'fixture-vault'}
  d.open()
  await assert.rejects(d.command('watchRun',{id,confirmUsage:true}),/source changed/i)
  d.tick()
  await until(()=>d.watch(id).paused)
  assert.match(d.watch(id).error,/source changed/i)
  assert.equal(calls.length,0)
  await assert.rejects(d.command('watchResume',{id}),/Confirm/)
  await d.command('watchResume',{id,confirmUsage:true})
  d.tick()
  await until(()=>d.watch(id).checks===2)
  assert.deepEqual(calls,['vault'])
  assert.equal(d.watch(id).authorization,'vault')
  assert(!JSON.stringify(d.team()).includes('fixture-vault'))
  vault=undefined
  await assert.rejects(d.command('watchRun',{id,confirmUsage:true}),/source changed/i)
  d.restore(original)
  assert(d.watch(id).paused&&d.watch(id).needsConsent)
  d.tick()
  assert.deepEqual(calls,['vault'])
})

test('X persists the next interval before the request leaves the scheduler and never sends on save failure',async t=>{
  const attempts=[]
  const d=desk(t,{credential:async()=>({token:'fixture-token'}),fetchX:async(url,init)=>{
    const [record]=d.team().watches
    attempts.push({nextAt:record.nextAt,checks:record.checks,method:init.method,host:url.host})
    return Response.json({data:{username:'fixture',protected:false}})
  }})
  const id=await d.start(paid)
  const broken=t.mock.method(d.engine.store,'save',()=>{throw Error('No disk space')})
  d.tick()
  assert.match(d.events.at(-1).error,/disk space/i)
  assert.equal(attempts.length,0)
  broken.mock.restore()
  d.open()
  await d.command('get')
  await until(()=>d.watch(id).checks===1)
  assert.deepEqual(attempts,[{nextAt:now+3600_000,checks:0,method:'GET',host:'api.x.com'}])
  d.open()
  await d.command('get')
  d.tick()
  assert.equal(attempts.length,1)
  assert.equal(d.watch(id).running,false)
})

function markets(t) {
  const root=sandbox(t), directory=join(root,'team'), home=join(root,'home')
  mkdirSync(directory)
  mkdirSync(join(home,'polymarket-bot'),{recursive:true})
  const local=join(directory,'polymarket.env'), legacy=join(home,'polymarket-bot','.env')
  const policy=join(directory,'market-source.txt')
  const files=(isolated=false)=>marketFiles(directory,{isolated,home})
  const credentials=seed=>({keyId:randomUUID(),secretKey:Buffer.alloc(32,seed).toString('base64')})
  const keys={local:credentials(1),legacy:credentials(2),vault:credentials(3)}
  function install(source){
    const {keyId,secretKey}=keys[source]
    writeFileSync(source==='legacy'?legacy:local,
      'POLYMARKET_KEY_ID='+keyId+'\nPOLYMARKET_SECRET_KEY='+secretKey+'\n',{mode:0o600})
  }
  async function check(selection,expected,vault) {
    const attempts=[]
    const snapshot=await selection.read(vault,async(url,init)=>{
      const match=Object.entries(keys).find(([,key])=>key.keyId===init.headers['X-PM-Access-Key'])
      attempts.push([match?.[0],url.origin,init.method])
      return Response.json(url.pathname.endsWith('/balances')
        ? {balances:[{currency:'USD',currentBalance:'1.25',buyingPower:'1'}]}
        : {activities:[],eof:true})
    })
    // Empty trade history only requires balances and the first activity page.
    assert.deepEqual(attempts,expected?Array(2).fill([expected,'https://api.polymarket.us','GET']):[])
    const exposed=JSON.stringify([snapshot,selection.state()])
    for(const {keyId,secretKey} of Object.values(keys))assert(!exposed.includes(keyId)&&!exposed.includes(secretKey))
    assert(!exposed.includes(root))
    if(expected)assert.equal(snapshot.walletBalance,1.25)
    else if(vault===undefined)assert.equal(snapshot.disconnected,true)
    else assert.match(snapshot.warnings[0],/credentials/i)
  }
  return {local,legacy,policy,files,keys,install,check}
}

test('market preferences do not overwrite an earlier pending file or follow a linked selection',t=>{
  const {files,policy,install}=markets(t)
  install('legacy')
  writeFileSync(policy+'.tmp','preserve',{mode:0o600})
  const selection=files()
  selection.select('legacy')
  assert.equal(selection.state().active,'legacy')
  assert.equal(readFileSync(policy+'.tmp','utf8'),'preserve')
  if(process.platform!=='win32'){
    rmSync(policy)
    writeFileSync(policy+'.other','legacy',{mode:0o600})
    symlinkSync(policy+'.other',policy)
    assert.equal(selection.state().active,'off')
    selection.select('off')
    assert.equal(readFileSync(policy+'.other','utf8'),'legacy')
  }
})

test('market files require explicit legacy selection, persist off and honor vault precedence without fallback',async t=>{
  const {files,policy,keys,install,check}=markets(t)
  const selection=files()
  install('legacy')
  assert.deepEqual(selection.state(),{active:'off',local:false,legacy:true})
  await check(selection)
  install('local')
  assert.deepEqual(selection.state(),{active:'local',local:true,legacy:true})
  await check(selection,'local')
  selection.select('legacy')
  assert.equal(readFileSync(policy,'utf8').trim(),'legacy')
  await check(files(),'legacy')
  await check(files(),'vault',keys.vault)
  await check(files(),undefined,{token:'INVALID_VAULT'})
  selection.select('off')
  assert.deepEqual(files().state(),{active:'off',local:true,legacy:true})
  await check(files())
  await check(files(),'vault',keys.vault)
  files().select('local')
  await check(selection,'local')
})

test('an isolated team cannot use a saved legacy selection or a supplied path, even with both files present',async t=>{
  const {files,legacy,policy,install,check}=markets(t)
  install('local')
  install('legacy')
  files().select('legacy')
  const isolated=files(true)
  assert.deepEqual(isolated.state(),{active:'off',local:true,legacy:false})
  await check(isolated)
  for(const value of ['legacy',legacy,'../polymarket.env','constructor','__proto__',null,['local'],{source:'local'}])
    assert.throws(()=>isolated.select(value),/unavailable/i)
  assert.equal(readFileSync(policy,'utf8').trim(),'legacy')
  isolated.select('local')
  await check(isolated,'local')
  writeFileSync(policy,legacy)
  await check(files())
})

test('a missing, empty, oversized, linked or non-file market source stays disconnected without switching accounts',async t=>{
  const {files,legacy,local,install,check}=markets(t)
  const selection=files()
  install('local')
  install('legacy')
  selection.select('legacy')
  rmSync(legacy)
  const unavailable=async()=>{
    assert.equal(selection.state().active,'off')
    assert.throws(()=>selection.select('legacy'),/unavailable/i)
    await check(selection)
  }
  await unavailable()
  writeFileSync(legacy,'')
  await unavailable()
  writeFileSync(legacy,Buffer.alloc(64*1024+1))
  await unavailable()
  rmSync(legacy)
  mkdirSync(legacy)
  await unavailable()
  if(process.platform!=='win32'){
    rmSync(legacy,{recursive:true})
    symlinkSync(local,legacy)
    await unavailable()
  }
})

test('a whole profile copy into a new folder does not transfer active authorizations',async t=>{
  const d=desk(t)
  const id=await d.start(report)
  const copy=join(d.root,'copy')
  mkdirSync(copy)
  const file='watch-permissions.json'
  writeFileSync(join(copy,file),readFileSync(join(d.directory,file)))
  d.restore(d.team(),copy)
  await d.command('get')
  d.tick()
  assert(d.watch(id).paused&&d.watch(id).needsConsent)
  assert.equal(d.runs.length,0)
})
