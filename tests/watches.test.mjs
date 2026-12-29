import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Engine } from '../server/engine.mjs'

const stock = {kind:'stock',query:'aapl',every:300}
const report = {kind:'codex',query:'Summarize recent work.',every:3600,confirmUsage:true}
const social = {kind:'x',query:'@sample',every:3600,confirmUsage:true}
const answer = reply => ({reply,memory:'',permissionRequest:'',handoffTo:'',handoffNote:''})
const reading = (metric,extra={}) => ({
  title:'Sample',metric,value:'$'+metric,source:'Local fixture',detail:'Sample reading',
  asOf:'2025-01-02T03:00:00.000Z',...extra,
})

async function waitFor(predicate) {
  for (let i=0;i<500;i++) {
    if (predicate()) return
    await delay(3)
  }
  assert.fail('Timed out waiting for the watch desk')
}

// A controllable wall clock, disposable state, synthetic CLI and a network
// tripwire. Only the workspace and team pulse checks use the built-in reader.
async function setup(t,{read,run,credential,online=true}={}) {
  const directory = mkdtempSync(join(tmpdir(),'subrosa-watches-'))
  const network = t.mock.method(globalThis,'fetch',async()=>{throw Error('Unexpected network call')})
  const events=[],calls=[]
  let now = Date.parse('2025-01-02T03:00:00Z')
  const options = {
    directory, probe:async()=>({available:online,detail:'Fixture'}), send:e=>events.push(e),
    run:async job=>{calls.push(job);return run ? run(job) : answer('Brief '+calls.length)},
    watchOptions:{clock:()=>now,read,credential},
  }
  let engine = new Engine(options)
  t.after(()=>{
    engine.close()
    rmSync(directory,{recursive:true,force:true})
    assert.equal(network.mock.callCount(),0)
  })
  const request = (action,payload)=>engine.request(action,payload)
  const snapshot = ()=>engine.snapshot()
  const {state:{agents}} = await request('get')
  const [owner,other] = agents.map(a=>a.id)
  const watch = id=>snapshot().watches.find(w=>w.id===id)
  const start = async spec=>(await request('watchStart',{agentId:owner,...spec})).result
  const tick = (seconds=0)=>{now+=seconds*1000;engine.desk.tick()}
  const checked = async (id,seconds=0)=>{
    const count=watch(id).checks
    tick(seconds)
    await waitFor(()=>watch(id).checks===count+1 && !watch(id).running)
    return watch(id)
  }
  const restart = async (secondsClosed=0)=>{
    engine.close()
    now+=secondsClosed*1000
    engine = new Engine(options)
    await request('get')
  }
  const saved = ()=>readFileSync(join(directory,'team.json'),'utf8')
  return {get engine(){return engine},request,snapshot,start,watch,tick,checked,restart,saved,
    owner,other,calls,events,clock:()=>now}
}

test('watch creation rejects invalid settings, stale owners and normalized duplicates without changing the desk',async t=>{
  const {start,snapshot,request,owner,other} = await setup(t,{read:async()=>reading(1)})
  for (const spec of [
    {...stock,kind:'constructor'},{...stock,kind:'__proto__'},{...stock,agentId:'missing'},
    {...stock,every:1},{...stock,every:'300'},{...stock,query:'aapl,msft'},
    {...stock,alert:'above',threshold:NaN},{...stock,alert:'above',threshold:'10'},
    {...stock,alert:'below',threshold:1e13},{kind:'pulse',every:15,alert:'below',threshold:1},
    {...report,confirmUsage:false},{...report,query:' '},{...report,query:'x'.repeat(1601)},
  ]) await assert.rejects(start(spec))
  assert.equal(snapshot().watches.length,0)
  const id=await start(stock)
  await assert.rejects(start({...stock,agentId:other,query:' AAPL '}),/already/)
  await assert.rejects(request('watchAssign',{id,agentId:owner}),/different/)
  await assert.rejects(request('watchAssign',{id,agentId:'missing'}),/active/)
  await assert.rejects(request('watchPause',{id:'missing'}),/not found/)
  assert.equal(snapshot().watches[0].query,'AAPL')
  assert.equal(snapshot().watches[0].agentId,owner)
})

test('periodic checks survive a restart, skip missed periods and bound retained history',async t=>{
  let counter=0
  const {start,checked,watch,tick,request,restart,clock,snapshot,other} =
    await setup(t,{online:false,read:async()=>reading(++counter)})
  const id=await start({...stock,alert:'off'})
  const first=await checked(id)
  assert.equal(first.lastAt,clock())
  assert.equal(first.nextAt,clock()+300_000)
  assert.equal(snapshot().agents[0].status,'Watching')
  tick(299)
  assert.equal(counter,1)
  await checked(id,1)
  await checked(id,7*86400)
  tick()
  assert.equal(counter,3)
  assert.equal(watch(id).nextAt,clock()+300_000)
  await request('watchPause',{id})
  await restart()
  tick(86400)
  assert.equal(watch(id).checks,3)
  assert.equal(watch(id).paused,true)
  await assert.rejects(request('watchRun',{id}),/Resume/)
  await request('watchAssign',{id,agentId:other})
  assert(watch(id).paused)
  await request('watchResume',{id})
  await checked(id)
  for (let i=0;i<48;i++) await checked(id,300)
  await restart()
  const w=watch(id)
  assert.equal(w.agentId,other)
  assert.equal(w.history.length,48)
  assert.equal(w.history[0].metric,52)
  assert.equal(w.history.at(-1).metric,5)
  assert.equal(w.unread,false)
  assert.equal(w.nextAt,clock()+300_000)
  assert.equal(w.running,false)
})

test('automatic scheduling starts due watches and makes room for a replacement at the limit',async t=>{
  const {start,request,snapshot,watch}=await setup(t,{read:async()=>reading(1)})
  const ids=[]
  for(let i=0;i<24;i++)ids.push(await start({...stock,query:'TEST'+i}))
  await assert.rejects(start(stock),/Remove a watch/)
  await waitFor(()=>snapshot().watches.every(w=>w.checks===1))
  await request('watchRemove',{id:ids[0]})
  const replacement=await start(stock)
  await waitFor(()=>watch(replacement).checks===1)
  assert.equal(snapshot().watches.length,24)
  assert.equal(watch(ids[0]),undefined)
})

test('alerts fire on threshold crossings and new failures, retaining the last good value',async t=>{
  const values=[8,10,11,9,12,null,null,13]
  const {start,request,checked,events,watch,restart}=await setup(t,{read:async()=>{
    const metric=values.shift()
    if (metric==null) throw Object.assign(Error('Private filesystem path'),{code:'ENOENT'})
    return reading(metric)
  }})
  const id=await start({...stock,alert:'above',threshold:10})
  assert(!(await checked(id)).unread)
  assert((await checked(id,300)).unread)
  await restart()
  assert(watch(id).unread)
  await request('watchSeen',{id})
  assert(!(await checked(id,300)).unread)
  assert(!(await checked(id,300)).unread)
  assert((await checked(id,300)).unread)
  const failed=await checked(id,300)
  assert.equal(failed.latest.metric,12)
  assert.equal(failed.paused,false)
  assert.doesNotMatch(failed.error,/Private/)
  await request('watchSeen',{id})
  assert(!(await checked(id,300)).unread)
  const recovered=await checked(id,300)
  assert.equal(recovered.error,'')
  assert.equal(recovered.latest.metric,13)
  assert.deepEqual(events.filter(e=>e.sound).map(e=>e.sound),['chat','chat','chat'])
})

test('only three providers overlap and stale runs cannot overwrite a handoff, pause or removal',async t=>{
  const pending=[]
  const {start,tick,request,watch,other,saved,engine}=await setup(t,{read:(w,signal)=>{
    const {promise,resolve}=Promise.withResolvers()
    pending.push({id:w.id,signal,resolve})
    return promise
  }})
  for (const query of ['A','B','C','D'])await start({...stock,query})
  tick()
  tick(3600)
  assert.equal(pending.length,3)
  assert.equal(new Set(pending.map(p=>p.id)).size,3)
  const [first,second,third]=pending
  await assert.rejects(request('watchRun',{id:first.id}),/in progress/)
  await request('watchAssign',{id:first.id,agentId:other})
  await request('watchPause',{id:second.id})
  await request('watchRemove',{id:third.id})
  assert(pending.every(p=>p.signal.aborted))
  tick()
  assert.equal(pending.length,4)
  for (const p of pending.slice(0,3))p.resolve(reading(42,{detail:'obsolete'}))
  pending[3].resolve(reading(1))
  await waitFor(()=>engine.desk.running.size===0)
  assert.equal(watch(first.id).checks,0)
  assert.equal(watch(second.id).paused,true)
  assert.equal(watch(third.id),undefined)
  assert.equal(watch(pending[3].id).checks,1)
  assert(!saved().includes('obsolete'))
})

test('simultaneous public checks save once and group notifications without losing alerts',async t=>{
  let reads=0
  const {start,tick,engine,events,snapshot,restart}=await setup(t,{read:async()=>reading(++reads)})
  for(let i=0;i<24;i++)await start({...stock,query:'S'+i,alert:'above',threshold:1})
  const saves=t.mock.method(engine.store,'save')
  events.length=0
  // Drain eight successive groups of three responses before the timeout.
  for(let i=0;i<8;i++){tick();await Promise.resolve()}
  assert.equal(reads,24)
  assert.equal(saves.mock.callCount(),1)
  assert.equal(events.filter(e=>e.state).length,2)
  assert.deepEqual(events.filter(e=>e.sound).map(e=>e.sound),['chat'])
  assert.deepEqual(events.at(-1).notice,{kind:'watch',watchIds:snapshot().watches.map(w=>w.id)})
  await restart()
  assert.equal(snapshot().watches.length,24)
  for(const w of snapshot().watches){
    assert.equal(w.checks,1)
    assert(w.unread&&w.history[0].alert&&!w.running)
  }
})

test('nearby due times stay batched across cycles without starting providers early or moving their clocks',async t=>{
  const reads=[]
  const {start,tick,watch,clock,engine}=await setup(t,{read:w=>{reads.push([w.id,clock()]);return reading(3)}})
  const a=await start({...stock,query:'A'})
  const b=await start({...stock,query:'B'})
  const at=clock()
  engine.change(data=>{data.watches.find(w=>w.id===b).nextAt+=4})
  const saves=t.mock.method(engine.store,'save')
  for(let i=0;i<3;i++){
    tick(i?299.996:0)
    await Promise.resolve()
    assert.equal(reads.length,i*2+1)
    assert.deepEqual(reads.at(-1),[a,at+i*300000])
    assert.equal(saves.mock.callCount(),i)
    tick(.004)
    await Promise.resolve()
    assert.deepEqual(reads.at(-1),[b,at+i*300000+4])
    assert.equal(saves.mock.callCount(),i+1)
    assert.equal(watch(b).lastAt-watch(a).lastAt,4)
    assert.equal(watch(b).nextAt-watch(a).nextAt,4)
  }
})

test('reminders wait for their deadline, follow the new owner and ring only once by default',async t=>{
  const {start,tick,watch,request,other,snapshot,events,restart,clock,calls}=await setup(t)
  const spec={kind:'reminder',every:60,query:'Private evening routine'}
  for(const query of [false,'','  ','abc\nabc','a'.repeat(161)])await assert.rejects(start({...spec,query}))
  const id=await start(spec)
  const deadline=clock()+60000
  assert.equal(watch(id).nextAt,deadline)
  assert.equal(watch(id).remaining,1)
  assert(!JSON.stringify(snapshot().agents).includes(spec.query))
  tick(24)
  await request('watchAssign',{id,agentId:other})
  assert.equal(watch(id).nextAt,deadline)
  await restart(25)
  tick(10)
  assert.equal(watch(id).checks,0)
  tick(1)
  await waitFor(()=>watch(id).paused)
  assert.equal(watch(id).history.length,1)
  assert.equal(watch(id).history[0].agentId,other)
  assert.equal(watch(id).latest.title,spec.query)
  assert.equal(watch(id).latest.source,'Local clock')
  assert.equal(watch(id).lastAlert.reason,'Reminder due')
  assert.deepEqual(events.filter(e=>e.notice).map(e=>e.notice),[{kind:'reminder',watchId:id,agentId:other}])
  await restart(3600)
  tick(86400)
  assert.equal(watch(id).checks,1)
  assert.equal(calls.length,0)
})

test('recurring reminders catch up once, resume after a fresh interval and count manual delivery',async t=>{
  const {start,tick,watch,request,events,restart,clock}=await setup(t)
  const id=await start({kind:'reminder',every:300,query:'Review the queue',remaining:3})
  await restart(3000)
  tick()
  await waitFor(()=>watch(id).checks===1)
  assert.equal(watch(id).nextAt,clock()+300000)
  await request('watchSeen',{id})
  await request('watchPause',{id})
  tick(2400)
  await request('watchResume',{id})
  tick(299)
  assert.equal(watch(id).checks,1)
  tick(1)
  await waitFor(()=>watch(id).checks===2)
  assert(watch(id).unread)
  await request('watchRun',{id})
  tick()
  await waitFor(()=>watch(id).checks===3)
  assert.equal(events.filter(e=>e.notice?.kind==='reminder').length,3)
  assert(watch(id).paused&&watch(id).remaining===0)
  await assert.rejects(request('watchRun',{id}),/limit/)
})

test('daily reminders keep the selected local time and silent reminders do not raise alerts',async t=>{
  const {start,tick,watch,clock,events}=await setup(t)
  const due=new Date(clock()+3600000)
  const dayTime=due.toTimeString().slice(0,5)
  const id=await start({kind:'reminder',every:86400,dayTime,query:'Start shift',alert:'off',remaining:null})
  assert.equal(watch(id).nextAt,+due)
  tick(3600)
  await waitFor(()=>watch(id).checks===1)
  assert.equal(watch(id).nextAt,+due+86400000)
  assert(!watch(id).unread&&!watch(id).paused)
  assert.equal(events.filter(e=>e.notice||e.sound).length,0)
})

test('an uneventful capped watch signals completion without inventing an alert or repeating after restart',async t=>{
  const {start,checked,events,watch,owner,tick,restart}=await setup(t,{read:async()=>reading(2)})
  const id=await start({...stock,remaining:2,alert:'above',threshold:8})
  await checked(id)
  assert(!events.some(event=>event.notice))
  const final=await checked(id,300)
  assert(final.paused&&!final.unread&&!final.history.some(row=>row.alert))
  assert.equal(events.at(-1).sound,'complete')
  assert.deepEqual(events.at(-1).notice,{kind:'watchDone',watchId:id,agentId:owner})
  await restart(7200)
  tick()
  assert.equal(watch(id).checks,2)
  const silent=await start({...stock,query:'MSFT',remaining:1,alert:'off'})
  await checked(silent)
  assert.equal(events.filter(event=>event.sound).length,1)
  const brief=await start({...report,remaining:1})
  await checked(brief)
  assert.deepEqual(events.filter(event=>event.notice).at(-1).notice,{kind:'watchDone',watchId:brief,agentId:owner})
})

test('a final error or threshold crossing sends only the watch alert',async t=>{
  const {start,checked,events}=await setup(t,{read:async w=>{
    if(w.query==='A')throw Error('Offline')
    return reading(42)
  }})
  for(const query of ['A','B']){
    const id=await start({...stock,query,remaining:1,alert:'above',threshold:20})
    const final=await checked(id)
    assert(final.unread&&final.paused)
    assert.equal(events.at(-1).notice.kind,'watch')
  }
  assert.deepEqual(events.filter(e=>e.sound).map(e=>e.sound),['chat','chat'])
})

test('slow providers cannot hold back completed readings indefinitely',async t=>{
  const slow=Promise.withResolvers()
  const {start,watch,tick,request,events}=await setup(t,{read:w=>w.query==='A'?slow.promise:reading(42)})
  const a=await start({...stock,query:'A'})
  const b=await start({...stock,query:'B',alert:'above',threshold:10})
  tick()
  await Promise.resolve()
  assert(watch(b).running)
  await assert.rejects(request('watchRun',{id:b}),/in progress/)
  await waitFor(()=>watch(b).checks===1)
  assert.equal(events.at(-1).notice.watchId,b)
  assert(watch(a).running&&!watch(b).running)
  slow.resolve(reading(12))
  await waitFor(()=>!watch(a).running)
  assert.equal(watch(a).checks,1)
})

test('a handoff, pause or termination invalidates a completed but unsaved reading',async t=>{
  const {start,request,tick,watch,owner,other,saved,engine}=await setup(t,{
    read:w=>w.query==='C'?new Promise(()=>{}):reading(1,{detail:'obsolete'})
  })
  await start({...stock,query:'C'})
  const a=await start({...stock,query:'A'})
  const b=await start({...stock,query:'B'})
  tick()
  await Promise.resolve()
  assert(watch(a).running&&watch(b).running)
  await request('watchAssign',{id:a,agentId:other})
  await request('watchPause',{id:b})
  const d=await start({...stock,query:'D'})
  tick()
  await Promise.resolve()
  assert(watch(d).running)
  await request('terminate',{agentId:owner})
  engine.close()
  assert.equal(watch(a).checks+watch(b).checks+watch(d).checks,0)
  assert(!saved().includes('obsolete'))
})

test('quitting during a burst saves ready results and cancels pending reads',async t=>{
  let signal
  const {start,watch,tick,restart}=await setup(t,{read:(w,s)=>{
    if(w.query==='A')return reading(21)
    signal=s
    return new Promise(()=>{})
  }})
  const a=await start({...stock,query:'A'})
  const b=await start({...stock,query:'B'})
  tick()
  await Promise.resolve()
  assert.equal(watch(a).checks,0)
  await restart()
  assert(signal.aborted)
  assert.equal(watch(a).checks,1)
  assert.equal(watch(a).latest.metric,21)
  assert.equal(watch(b).checks,0)
})

test('X needs an integration and explicit usage confirmation, then pauses on failures',async t=>{
  let connected=false
  const {start,request,checked,saved,snapshot}=await setup(t,{
    credential:async()=>connected?{token:'fixture-credential'}:undefined,
    read:async()=>{throw Error('Check credits.')},
  })
  await assert.rejects(start(social),/Connect X/)
  connected=true
  await assert.rejects(start({...social,confirmUsage:false}),/Confirm/)
  const id=await start(social)
  const w=await checked(id)
  assert(w.paused)
  assert.equal(w.nextAt,0)
  await assert.rejects(request('watchResume',{id}),/Confirm/)
  await request('watchResume',{id,confirmUsage:true})
  assert((await checked(id)).paused)
  assert(!JSON.stringify(snapshot()).includes('fixture-credential'))
  assert(!saved().includes('fixture-credential'))
})

test('a cold startup six days late triggers one check per active watch without replaying paid intervals',async t=>{
  const reads=[]
  const {start,request,calls,restart,clock,watch}=await setup(t,{
    credential:async()=>({token:'fixture'}),
    read:async w=>{reads.push(w.kind);return reading(1)},
  })
  const x=await start(social)
  const brief=await start(report)
  const paused=await start(stock)
  await request('watchPause',{id:paused})
  await waitFor(()=>watch(x).checks===1 && watch(brief).checks===1)
  await restart(6*86400)
  // No manual tick. Loading the team via get must restart the scheduler.
  await waitFor(()=>watch(x).checks>=2 && watch(brief).checks>=2)
  assert.equal(watch(x).nextAt,clock()+3600_000)
  assert.equal(watch(brief).nextAt,clock()+3600_000)
  assert.equal(watch(paused).checks,0)
  assert.deepEqual(reads,['x','x'])
  assert.equal(calls.length,2)
})

test('slow paid checks cannot overlap and schedule the next interval from completion',async t=>{
  const gate=Promise.withResolvers()
  let reads=0
  const {start,calls,clock,tick,watch}=await setup(t,{
    credential:async()=>({token:'fixture'}),
    read:async()=>{reads++;await gate.promise;return reading(2)},
    run:async()=>{await gate.promise;return answer('Completed')},
  })
  const x=await start(social)
  const brief=await start(report)
  await waitFor(()=>reads===1 && calls.length===1)
  tick(8*3600)
  tick()
  assert.equal(reads,1)
  assert.equal(calls.length,1)
  gate.resolve()
  await waitFor(()=>!watch(x).running && !watch(brief).running)
  for(const id of [x,brief]){
    assert.equal(watch(id).checks,1)
    assert.equal(watch(id).lastAt,clock())
    assert.equal(watch(id).nextAt,clock()+3600_000)
  }
})

test('relaunch during an X read cannot spend twice for the same interval',async t=>{
  const signals=[]
  const {start,restart,request,watch,clock,tick}=await setup(t,{
    credential:async()=>({token:'fixture'}),
    read:async(w,signal)=>{
      signals.push(signal)
      if(signals.length===1)await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))
      return reading(1)
    },
  })
  const id=await start(social)
  await waitFor(()=>signals.length===1)
  const due=clock()+3600_000
  await restart(5)
  tick()
  assert(signals[0].aborted)
  assert.equal(signals.length,1)
  assert.equal(watch(id).checks,0)
  assert.equal(watch(id).nextAt,due)
  await assert.rejects(request('watchRun',{id}),/Confirm/)
  tick(3595)
  await waitFor(()=>watch(id).checks===1)
  assert.equal(signals.length,2)
})

test('a paid read never starts if saving its reservation fails',async t=>{
  let reads=0
  const {start,engine,tick,events,watch}=await setup(t,{
    credential:async()=>({token:'fixture'}),
    read:async()=>{reads++;return reading(1)},
  })
  const id=await start(social)
  const save=t.mock.method(engine.store,'save',()=>{throw Error('Fixture disk full')})
  tick()
  assert.equal(reads,0)
  assert.equal(watch(id).running,false)
  assert.equal(watch(id).checks,0)
  assert.match(events.at(-1).error,/disk space/)
  save.mock.restore()
})

test('new post identifiers trigger alerts, but social content and release tags stay out of shared context',async t=>{
  let latestId='one'
  const {start,checked,request,owner,calls,snapshot}=await setup(t,{
    read:async()=>reading(1,{latestId,value:'UNTRUSTED_TAG',detail:'UNTRUSTED_BODY'}),
  })
  const feed=await start({kind:'bluesky',query:'sample.example',every:300})
  assert(!(await checked(feed)).unread)
  assert(!(await checked(feed,300)).unread)
  latestId='two'
  assert((await checked(feed,300)).unread)
  const github=await start({kind:'github',query:'sample/repo',every:900})
  assert.equal((await checked(github)).latest.value,'UNTRUSTED_TAG')
  await request('standup')
  await request('report',{agentId:owner})
  await request('message',{agentId:owner,text:'What are you working on?'})
  await waitFor(()=>calls.length===1)
  const {agents,standup}=snapshot()
  for(const record of [agents[0].messages,standup,calls[0].prompt])
    assert(!JSON.stringify(record).includes('UNTRUSTED_'),'Provider text leaked into team context')
})

test('watch summaries in roll call and status stay local across later model requests',async t=>{
  const {start,checked,request,owner,calls,snapshot}=await setup(t,{
    read:async()=>reading(125,{value:'EXTERNAL_VALUE',detail:'EXTERNAL_BODY'}),
  })
  await checked(await start(stock))
  await request('standup')
  await request('report',{agentId:owner})
  assert.match(snapshot().agents[0].messages.at(-1).text,/Monitoring/)
  await request('message',{agentId:owner,text:'Can you help?'})
  await waitFor(()=>calls.length===1)
  assert(!/EXTERNAL_|AAPL/.test(calls[0].prompt))
})

test('local workspace and pulse watches run without Codex or file contents',async t=>{
  const {engine,start,checked,saved,calls}=await setup(t,{online:false})
  const dir=engine.store.workspace
  writeFileSync(join(dir,'hidden-name.txt'),'private-contents')
  writeFileSync(join(dir,'.hidden'),'x')
  mkdirSync(join(dir,'nested'))
  writeFileSync(join(dir,'nested','ignored'),'x')
  await assert.rejects(start(report),/Connect Codex/)
  const id=await start({kind:'workspace',every:60})
  const first=await checked(id)
  assert.equal(first.latest.metric,1)
  assert.match(first.latest.detail,/16 bytes/)
  assert.doesNotMatch(saved(),/private-contents|hidden-name/)
  writeFileSync(join(dir,'hidden-name.txt'),'new')
  assert((await checked(id,60)).unread)
  const pulse=await start({kind:'pulse',every:15})
  assert.equal((await checked(pulse)).latest.metric,0)
  assert.equal(calls.length,0)
})

test('recurring reports are always read-only with isolated instructions and no memory or delegation side effects',async t=>{
  let reportCount=0
  const {request,owner,start,checked,calls,snapshot,watch,tick}=await setup(t,{
    read:async()=>reading(1,{detail:'untrusted-post',latestId:'post-1'}),
    run:async()=>({
      ...answer('Brief '+(++reportCount)),memory:'ignored-memory',handoffTo:'Cipher',
      handoffNote:'ignored-note',permissionRequest:'ignored-permission',
    }),
  })
  await request('settings',{write:true})
  await request('remember',{agentId:owner,text:'private-memory'})
  const feed=await start({kind:'bluesky',query:'@fixture.example',every:3600})
  await checked(feed)
  await request('standup')
  await request('report',{agentId:owner})
  const before=snapshot().agents[0]
  assert.doesNotMatch(JSON.stringify([snapshot().standup,before.messages]),/untrusted-post/)
  const id=await start(report)
  const first=await checked(id)
  assert.equal(first.latest.detail,'Brief 1')
  assert.equal(first.unread,false)
  tick(3599)
  assert(!watch(id).running)
  assert((await checked(id,1)).unread)
  assert.equal(calls.length,2)
  for (const job of calls) {
    assert.equal(job.write,false)
    assert.match(job.prompt,/read-only/)
    assert.doesNotMatch(job.prompt,/private-memory|untrusted-post|Brief 1|ignored-/)
    assert.deepEqual(JSON.parse(job.prompt.split('\n').at(-1)),{
      name:before.name,role:before.role,assignment:report.query,
    })
  }
  const after=snapshot()
  assert.deepEqual(after.agents[0].messages,before.messages)
  assert.deepEqual(after.agents[0].memory,before.memory)
  assert.equal(after.tasks.length,0)
  assert.equal(after.write,true)
  assert.equal(after.agents[0].status,'Watching')
})

test('a pending mission approval survives checks and its grant applies only to one mission step',async t=>{
  const {request,owner,start,checked,calls,snapshot}=await setup(t,{
    run:async job=>job.prompt.includes('recurring report') || job.write
      ? answer('Ready') : {...answer('Waiting'),permissionRequest:'Edit report.txt'},
  })
  const {result:taskId}=await request('assign',{agentId:owner,title:'Update the report'})
  await waitFor(()=>snapshot().tasks[0].status==='Permission')
  const {permissionId}=snapshot().tasks[0]
  const pulse=await start({kind:'pulse',every:15})
  assert.match((await checked(pulse)).latest.detail,/1 awaiting approval/)
  const id=await start(report)
  await checked(id)
  assert.equal(snapshot().agents[0].status,'Permission')
  assert.equal(snapshot().tasks[0].permissionId,permissionId)
  await request('approve',{agentId:owner,taskId,permissionId})
  await waitFor(()=>snapshot().tasks[0].status==='Done')
  await assert.rejects(request('watchRun',{id}),/Confirm/)
  await request('watchRun',{id,confirmUsage:true})
  await checked(id)
  assert.deepEqual(calls.map(j=>j.write),[false,false,true,false])
  assert.equal(snapshot().write,false)
  assert.equal(snapshot().tasks.length,1)
  assert.equal(snapshot().agents[0].status,'Watching')
})

test('queued reports never overlap or duplicate, and pausing a queued report leaves the active mission alone',async t=>{
  const gate=Promise.withResolvers()
  const {engine,request,owner,other,calls,start,tick,watch,snapshot}=await setup(t,{run:()=>gate.promise})
  await request('assign',{agentId:other,title:'Finish this first'})
  await waitFor(()=>calls.length===1)
  const id=await start(report)
  tick()
  tick(86400)
  assert.equal(calls.length,1)
  assert.equal(engine.store.data.jobs.length,2)
  assert.equal(engine.store.data.jobs[1].watchId,id)
  assert(watch(id).running)
  await assert.rejects(request('watchRun',{id}),/in progress/)
  await assert.rejects(request('stop',{agentId:owner}),/no longer pending/)
  await request('watchPause',{id})
  assert(!watch(id).running)
  assert(!calls[0].signal.aborted)
  assert.equal(engine.store.data.jobs.length,1)
  gate.resolve(answer('Completed the mission'))
  await waitFor(()=>snapshot().tasks[0].status==='Done')
  assert.equal(calls.length,1)
})

test('reassigning an active report cancels the previous owner and ignores late output',async t=>{
  const gate=Promise.withResolvers()
  const {engine,request,start,checked,tick,watch,calls,other,saved}=await setup(t,{
    run:job=>job.prompt.includes('"name":"Vega"') ? gate.promise : answer('Replacement report'),
  })
  const id=await start(report)
  tick()
  await waitFor(()=>calls.length===1)
  await request('watchAssign',{id,agentId:other})
  assert(calls[0].signal.aborted)
  gate.resolve(answer('obsolete report'))
  await waitFor(()=>!engine.active)
  assert.equal(watch(id).checks,0)
  assert(!saved().includes('obsolete report'))
  await assert.rejects(request('watchRun',{id}),/Confirm/)
  await request('watchRun',{id,confirmUsage:true})
  const w=await checked(id)
  assert.equal(w.history[0].agentId,other)
  assert.equal(w.latest.detail,'Replacement report')
})

test('termination stops checks and pending permissions, preserving prior readings for an explicit handoff',async t=>{
  const gate=Promise.withResolvers(), pending=Promise.withResolvers()
  let signal
  const {engine,request,start,tick,checked,watch,calls,owner,other,snapshot,saved}=await setup(t,{
    read:(w,s)=>{
      if (w.agentId===owner && w.checks) {signal=s;return pending.promise}
      return reading(5)
    },
    run:job=>job.prompt.includes('recurring report') ? gate.promise :
      {...answer('Need approval'),permissionRequest:'Write a note'},
  })
  const {result:taskId}=await request('assign',{agentId:owner,title:'Take notes'})
  await waitFor(()=>snapshot().tasks[0].status==='Permission')
  const {permissionId}=snapshot().tasks[0]
  const feed=await start(stock)
  await checked(feed)
  const id=await start(report)
  tick(300)
  await waitFor(()=>calls.length===2)
  await request('terminate',{agentId:owner})
  assert(signal.aborted && calls[1].signal.aborted)
  assert.equal(snapshot().tasks[0].status,'Blocked')
  await assert.rejects(request('approve',{agentId:owner,taskId,permissionId}),/no longer pending/)
  gate.resolve(answer('obsolete report'))
  pending.resolve(reading(7,{detail:'obsolete reading'}))
  await waitFor(()=>!engine.active)
  assert(!saved().includes('obsolete'))
  for (const w of [watch(feed),watch(id)]) {
    assert(w.paused && !w.running)
    assert.equal(w.nextAt,0)
    await assert.rejects(request('watchResume',{id:w.id}),/active agent/)
  }
  await request('watchAssign',{id:feed,agentId:other})
  assert(watch(feed).paused)
  await request('watchResume',{id:feed})
  const resumed=await checked(feed)
  assert.deepEqual(resumed.history.map(entry=>entry.agentId),[other,owner])
})

test('interrupted recurring work stays paused on restart and requires explicit resumption',async t=>{
  const gate=Promise.withResolvers()
  let first=true
  const {start,request,watch,checked,calls,restart,tick,snapshot}=await setup(t,{
    run:()=>first ? gate.promise : answer('Resumed'),
  })
  const messages=snapshot().agents[0].messages
  const id=await start(report)
  tick()
  await waitFor(()=>calls.length===1)
  await restart()
  assert(calls[0].signal.aborted)
  first=false
  gate.resolve(answer('obsolete report'))
  tick(86400)
  assert.equal(calls.length,1)
  assert(watch(id).paused)
  assert.match(watch(id).error,/interrupted/i)
  assert.deepEqual(snapshot().agents[0].messages,messages)
  await assert.rejects(request('watchResume',{id}),/Confirm/)
  await request('watchResume',{id,confirmUsage:true})
  assert.equal((await checked(id)).latest.detail,'Resumed')
})

test('a failed recurring report pauses until explicitly resumed, preserving the last successful brief',async t=>{
  let fail=false
  const {start,checked,tick,watch,calls,request,snapshot}=await setup(t,{
    run:async()=>{
      if(fail)throw Error('Codex usage limit reached.')
      return answer('a'.repeat(7000))
    },
  })
  const id=await start(report)
  assert.equal((await checked(id)).latest.detail.length,6000)
  fail=true
  const w=await checked(id,3600)
  assert.match(w.error,/usage limit/)
  assert(w.paused)
  assert.equal(w.latest.detail.length,6000)
  tick(86400)
  assert.equal(calls.length,2)
  assert(!watch(id).running)
  assert.equal(snapshot().agents[0].status,'Standby')
  fail=false
  await assert.rejects(request('watchResume',{id}),/Confirm/)
  await request('watchResume',{id,confirmUsage:true})
  assert.equal((await checked(id)).error,'')
})

function wallTime(at){
  const date=new Date(at)
  return [date.getHours(),date.getMinutes()].map(v=>String(v).padStart(2,'0')).join(':')
}

test('a daily schedule waits for its local minute across relaunch, pause, resume and a manual check',async t=>{
  const {start,clock,tick,request,restart,checked,watch}=await setup(t,{read:async()=>reading(1)})
  const due=clock()+120_000
  const id=await start({kind:'weather',query:'Chicago',every:86400,dayTime:wallTime(due),remaining:3})
  assert.equal(watch(id).nextAt,due)
  await restart(60)
  tick(59)
  assert.equal(watch(id).checks,0)
  assert.equal(watch(id).remaining,3)
  const tomorrow=new Date(due)
  tomorrow.setDate(tomorrow.getDate()+1)
  const first=await checked(id,1)
  assert.equal(first.nextAt,+tomorrow)
  assert.equal(first.remaining,2)
  await request('watchPause',{id})
  tick(60)
  await request('watchResume',{id})
  assert.equal(watch(id).nextAt,+tomorrow)
  await request('watchRun',{id})
  const manual=await checked(id)
  assert.equal(manual.nextAt,+tomorrow)
  assert.equal(manual.remaining,1)
  const final=await checked(id,(+tomorrow-clock())/1000)
  assert.equal(final.remaining,0)
  assert(final.paused&&!final.nextAt)
})

test('schedule edits validate options, preserve history and change only the requested schedule and alert settings',async t=>{
  const {start,request,checked,watch,clock,restart,tick,other}=await setup(t,{
    read:async w=>reading(w.checks?10:8,{unit:'USD'}),
  })
  for(const spec of [{dayTime:'08:15'},{remaining:0},{remaining:1001},{remaining:'9'}])
    await assert.rejects(start({...stock,...spec}))
  const id=await start({...stock,remaining:2})
  const first=await checked(id)
  const edit={id,every:900,alert:'above',threshold:10,remaining:3}
  for(const bad of [
    {every:10},{dayTime:'07:15'},{remaining:0},{remaining:1001},{remaining:1.5},
    {alert:'bad'},{threshold:'10'},{threshold:Infinity},
  ])await assert.rejects(request('watchEdit',{...edit,...bad}))
  assert.deepEqual(watch(id),first)
  await request('watchEdit',{...edit,kind:'codex',query:'Replace the assignment',agentId:other})
  const revised=watch(id)
  assert.deepEqual(revised.history,first.history)
  assert.deepEqual(revised.latest,first.latest)
  assert.equal(revised.agentId,first.agentId)
  assert.equal(revised.query,first.query)
  assert.equal(revised.kind,first.kind)
  assert.equal(revised.nextAt,clock()+900_000)
  assert.equal(revised.remaining,3)
  await restart()
  tick(899)
  assert.equal(watch(id).checks,1)
  const above=await checked(id,1)
  assert.equal(above.remaining,2)
  assert(above.unread&&above.history[0].alert)
  assert.match(above.history[0].reason,/At or above \$10\.00/)
  tick(20)
  await request('watchEdit',{id,every:900,alert:'off'})
  assert.equal(watch(id).nextAt,above.nextAt)
  assert.equal(watch(id).remaining,2)
  assert.equal(watch(id).threshold,null)
  await request('watchEdit',{id,every:900,alert:'off',remaining:null})
  assert.equal(watch(id).remaining,null)
  assert.equal((await checked(id,880)).remaining,null)
})

test('marking all alerts read persists across restarts without deleting reasons or restarting exhausted watches',async t=>{
  const {start,request,tick,snapshot,restart,events}=await setup(t,{read:async()=>reading(12,{unit:'USD'})})
  await request('watchReadAll')
  for(const query of ['AAPL','MSFT'])
    await start({...stock,query,alert:'above',threshold:10,remaining:1})
  tick()
  await waitFor(()=>snapshot().watches.every(w=>w.unread&&w.paused))
  const expected=snapshot().watches.map(w=>({...w,unread:false}))
  assert(expected.every(w=>w.history[0].reason&&w.remaining===0))
  await request('watchReadAll')
  assert.deepEqual(snapshot().watches,expected)
  await restart(86400)
  tick()
  assert.deepEqual(snapshot().watches,expected)
  assert.equal(events.filter(e=>e.sound==='chat').length,2)
})

test('failed and successful reads consume the limit before dispatch, then require a new limit and explicit resume',async t=>{
  const reservations=[]
  const {start,saved,request,watch,checked,tick,restart}=await setup(t,{read:async w=>{
    const row=JSON.parse(saved()).watches.find(row=>row.id===w.id)
    reservations.push([row.checks,row.remaining])
    if(!w.checks)throw Error('Temporary outage')
    return reading(42)
  }})
  const id=await start({...stock,remaining:2})
  const failed=await checked(id)
  assert.equal(failed.remaining,1)
  assert(!failed.paused)
  assert.equal(failed.history[0].reason,'Check failed')
  await restart()
  const final=await checked(id,300)
  assert.equal(final.history[0].reason,'Checks working again')
  assert.deepEqual(reservations,[[0,1],[1,0]])
  assert(final.paused&&!final.nextAt)
  await restart(86400)
  await assert.rejects(request('watchRun',{id}),/limit/)
  await assert.rejects(request('watchResume',{id}),/limit/)
  await request('watchEdit',{id,every:300,remaining:1,alert:'off'})
  tick(86400)
  assert(watch(id).paused)
  assert.equal(watch(id).checks,2)
  await request('watchResume',{id})
  const after=await checked(id)
  assert(after.paused&&after.remaining===0)
  assert.equal(after.history.length,3)
  assert.deepEqual(reservations,[[0,1],[1,0],[2,0]])
})

test('an in-flight watch cannot be edited and handing it off never refunds its last reservation',async t=>{
  const pending=Promise.withResolvers()
  let signal
  const {start,request,tick,watch,other,restart,saved}=await setup(t,{read:(_w,s)=>{
    signal=s
    return pending.promise
  }})
  const id=await start({...stock,remaining:1})
  tick()
  assert(watch(id).running)
  assert.equal(watch(id).remaining,0)
  await assert.rejects(request('watchEdit',{id,every:300,alert:'change',remaining:10}),/finish|pause/i)
  await request('watchAssign',{id,agentId:other})
  assert(signal.aborted)
  pending.resolve(reading(42,{detail:'Obsolete result'}))
  await restart(3600)
  tick()
  const w=watch(id)
  assert(w.paused&&!w.running&&!w.nextAt)
  assert.equal(w.agentId,other)
  assert.equal(w.remaining,0)
  assert.equal(w.checks,0)
  assert(!saved().includes('Obsolete result'))
  await assert.rejects(request('watchResume',{id}),/limit/)
})

test('active Codex and X edits require fresh approval, while a paused edit still requires approval on resume',async t=>{
  const reads=[]
  const {start,request,checked,watch,calls,clock,restart,tick}=await setup(t,{
    credential:async()=>({token:'fixture'}),read:async w=>{reads.push(w.id);return reading(1)},
  })
  for(const spec of [report,social]){
    const id=await start({...spec,remaining:4})
    const first=await checked(id)
    const due=clock()+3600_000
    const edit={id,every:86400,dayTime:wallTime(due),remaining:2,alert:'off'}
    for(const confirmUsage of [undefined,false,'true'])
      await assert.rejects(request('watchEdit',{...edit,confirmUsage}),/Confirm/)
    assert.deepEqual(watch(id),first)
    await request('watchEdit',{...edit,confirmUsage:true})
    await restart()
    tick()
    assert.equal(watch(id).nextAt,due)
    assert.equal(watch(id).remaining,2)
    assert.equal(watch(id).checks,1)
    await request('watchPause',{id})
    await request('watchEdit',{...edit,remaining:1})
    assert(watch(id).paused)
    await assert.rejects(request('watchResume',{id}),/Confirm/)
    await request('watchResume',{id,confirmUsage:true})
    assert.equal(watch(id).nextAt,due)
  }
  assert.equal(reads.length,1)
  assert.equal(calls.length,1)
  tick(3600)
  await waitFor(()=>calls.length===2&&reads.length===2&&!watch(reads[0]).running)
})

test('reopening midway through a paid X check consumes the reservation without replaying or exceeding the limit',async t=>{
  const signals=[]
  const {start,restart,tick,watch,clock,request}=await setup(t,{
    credential:async()=>({token:'fixture'}),
    read:async(w,signal)=>{
      signals.push(signal)
      await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))
      return reading(99)
    },
  })
  const id=await start({...social,remaining:2})
  tick()
  const due=clock()+3600_000
  await restart(5)
  tick()
  assert(signals[0].aborted)
  assert.equal(signals.length,1)
  assert.equal(watch(id).nextAt,due)
  assert.equal(watch(id).remaining,1)
  tick(3595)
  assert.equal(signals.length,2)
  assert.equal(watch(id).remaining,0)
  await restart(7*86400)
  tick()
  assert(signals[1].aborted)
  assert.equal(signals.length,2)
  assert(watch(id).paused&&!watch(id).nextAt)
  assert.equal(watch(id).remaining,0)
  assert.equal(watch(id).checks,0)
  await assert.rejects(request('watchResume',{id,confirmUsage:true}),/limit/)
})

test('a reserved Codex report cannot be edited mid-run or replayed after interruption',async t=>{
  const gate=Promise.withResolvers()
  const {start,tick,watch,request,restart,calls,saved}=await setup(t,{run:()=>gate.promise})
  const id=await start({...report,remaining:1})
  tick()
  await waitFor(()=>calls.length===1)
  const persisted=JSON.parse(saved())
  assert.equal(persisted.watches[0].remaining,0)
  assert.equal(persisted.jobs[0].watchId,id)
  await assert.rejects(request('watchEdit',{id,every:3600,alert:'off',remaining:1,confirmUsage:true}),/finish|pause/i)
  await restart(86400)
  assert(calls[0].signal.aborted)
  gate.resolve(answer('Canceled report'))
  tick()
  assert(watch(id).paused&&!watch(id).nextAt)
  assert.equal(watch(id).remaining,0)
  assert.equal(calls.length,1)
  assert.match(watch(id).error,/interrupted/i)
  assert(!saved().includes('Canceled report'))
})

test('changing a saved daily time or limit invalidates permission and malformed schedules are quarantined',async t=>{
  const d=await setup(t)
  const id=await d.start({...report,every:86400,dayTime:'09:15',remaining:5})
  const original=JSON.parse(d.saved())
  for(const change of [{dayTime:'09:16'},{remaining:6},{remaining:null}]){
    d.engine.store.save({...original,watches:[{...original.watches[0],...change}]})
    await d.restart()
    d.tick(86400)
    assert(d.watch(id).paused&&d.watch(id).needsConsent)
    assert.equal(d.calls.length,0)
  }
  for(const change of [{dayTime:'24:00'},{remaining:-1},{remaining:1001},{every:3600}]){
    d.engine.store.save({...original,watches:[{...original.watches[0],...change}]})
    await d.restart()
    assert.equal(d.watch(id),undefined)
    assert.equal(d.snapshot().unsupportedWatches,1)
  }
})

test('an earlier paid reservation cannot be replayed even when the approved count is later reset to the same number',async t=>{
  const d=await setup(t)
  const id=await d.start({...report,remaining:2})
  const stale=JSON.parse(d.saved())
  const first=await d.checked(id)
  assert.equal(first.remaining,1)
  await d.request('watchEdit',{id,every:3600,alert:'change',remaining:2,confirmUsage:true})
  await d.restart()
  assert.equal(d.watch(id).remaining,2)
  assert(!d.watch(id).paused)
  d.engine.store.save(stale)
  await d.restart(86400)
  d.tick()
  assert(d.watch(id).paused&&d.watch(id).needsConsent)
  assert.equal(d.engine.store.data.jobs.length,0)
  assert.equal(d.calls.length,1)
})

test('copying a full team and its grant file to another home does not authorize paid work there',async t=>{
  const d=await setup(t)
  const id=await d.start({...report,every:86400,dayTime:'09:15',remaining:5})
  const directory=mkdtempSync(join(tmpdir(),'subrosa-watch-copy-'))
  let copy
  t.after(()=>{try{copy?.close()}finally{rmSync(directory,{recursive:true,force:true})}})
  for(const file of ['team.json','watch-permissions.json']){
    const contents=readFileSync(join(d.engine.store.workspace,'..',file))
    writeFileSync(join(directory,file),contents,{mode:0o600})
  }
  let runs=0
  copy=new Engine({
    directory,probe:async()=>({available:true}),run:async()=>{runs++;return answer('Unexpected run')},
    watchOptions:{clock:()=>d.clock()+7*86400_000},
  })
  const {state}=await copy.request('get')
  copy.desk.tick()
  const [watch]=state.watches
  assert(watch.paused&&watch.needsConsent)
  assert.equal(watch.remaining,5)
  assert.equal(copy.store.data.jobs.length,0)
  assert.equal(runs,0)
  assert(!d.watch(id).paused)
})

test('a still-future daily check follows the local time zone after moving between launches',async t=>{
  const prior=process.env.TZ
  process.env.TZ='America/Chicago'
  t.after(()=>{if(prior===undefined)delete process.env.TZ;else process.env.TZ=prior})
  const d=await setup(t,{read:async()=>reading(42)})
  const id=await d.start({kind:'weather',query:'Chicago',every:86400,dayTime:'09:15',remaining:3})
  assert.equal(d.watch(id).nextAt,Date.parse('2025-01-02T15:15:00Z'))
  process.env.TZ='America/New_York'
  await d.restart()
  const due=Date.parse('2025-01-02T14:15:00Z')
  assert.equal(d.watch(id).nextAt,due)
  assert.equal(d.watch(id).remaining,3)
  d.tick((due-d.clock())/1000-1)
  assert.equal(d.watch(id).checks,0)
  const completed=await d.checked(id,1)
  assert.equal(completed.nextAt,Date.parse('2025-01-03T14:15:00Z'))
  assert.equal(completed.remaining,2)
  // Overdue appointments still catch up once, without replaying every day.
  await d.restart(3*86400)
  await waitFor(()=>d.watch(id).checks===2)
  d.tick()
  assert.equal(d.watch(id).remaining,1)
  assert.equal(d.watch(id).nextAt,Date.parse('2025-01-06T14:15:00Z'))
})

test('crash recovery records an interrupted final report reservation exactly once without starting Codex',async t=>{
  const d=await setup(t)
  const id=await d.start({...report,remaining:1})
  d.tick()
  // Capture both files synchronously with the final attempt queued. Restore
  // this pre-shutdown image to model a crash before Engine.close can run.
  const path=join(d.engine.store.workspace,'..','watch-permissions.json')
  const grants=readFileSync(path)
  const pending=JSON.parse(d.saved())
  assert.equal(pending.jobs[0].watchId,id)
  assert.equal(pending.watches[0].remaining,0)
  assert.equal(pending.watches[0].checks,0)
  d.engine.close()
  d.engine.store.save(pending)
  writeFileSync(path,grants,{mode:0o600})
  for(let launch=0;launch<2;launch++){
    await d.restart(86400)
    d.tick()
    const w=d.watch(id)
    assert(w.paused&&!w.running&&!w.nextAt)
    assert.equal(w.remaining,0)
    assert.equal(w.checks,1)
    assert.equal(w.history.length,1)
    assert.match(w.history[0].error,/Report interrupted/)
    assert.equal(d.engine.store.data.jobs.length,0)
    assert.equal(d.calls.length,0)
  }
})

test('pause all stops assigned providers and queued reports, leaves the current mission alone and persists',async t=>{
  const pending=Promise.withResolvers()
  const gate=Promise.withResolvers()
  let readSignal
  const {start,request,engine,clock,watch,snapshot,tick,calls,owner,other,restart}=await setup(t,{
    read:async(w,signal)=>{readSignal=signal;return pending.promise},run:()=>gate.promise,
  })
  await request('assign',{agentId:other,title:'Keep working through the pause'})
  await waitFor(()=>calls.length===1)
  const stockId=await start(stock)
  const reportId=await start(report)
  tick()
  assert(watch(reportId).running&&readSignal)
  await request('watchPauseAll')
  assert.equal(engine.store.data.jobs.length,1)
  assert(!calls[0].signal.aborted)
  assert(readSignal.aborted)
  assert(snapshot().watches.every(w=>w.paused&&!w.nextAt&&!w.running))
  pending.resolve(reading(12))
  gate.resolve(answer('Mission complete'))
  await waitFor(()=>snapshot().tasks[0].status==='Done')
  await restart(86400)
  assert(snapshot().watches.every(w=>w.paused&&w.checks===0))
  assert.equal(calls.length,1)
  await request('watchResume',{id:stockId})
  assert.equal(watch(stockId).nextAt,clock())
  assert.equal(watch(stockId).agentId,owner)
  assert(watch(reportId).paused)
})

test('pause all invalidates a billable schedule waiting on the keychain',async t=>{
  const gate=Promise.withResolvers()
  const {start,request,snapshot}=await setup(t,{credential:()=>gate.promise})
  const opening=start(social)
  await request('watchPauseAll')
  gate.resolve({token:'fixture'})
  await assert.rejects(opening,/paused/)
  assert.equal(snapshot().watches.length,0)
})
