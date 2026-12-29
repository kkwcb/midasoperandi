// node tests/meeting-endurance.mjs 60  (0 for a short smoke test)
// Build privately, exercise the real desktop bridge and scheduler, and keep
// the native window and tray off the player's desktop throughout the run.
import assert from 'node:assert/strict'
import {cp,mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {setTimeout as wait} from 'node:timers/promises'
import {build} from 'vite'
import { _electron as electron } from 'playwright-core'
import {offlineOptions} from './portable-electron.mjs'

const minutes=Number(process.argv[2]??60)
assert(Number.isInteger(minutes)&&minutes>=0&&minutes<=240)
const cycles=minutes?Math.max(1,Math.floor(minutes/2)):2
const qa=resolve('.qa')
await mkdir(qa,{recursive:true})
const root=await mkdtemp(join(qa,'meet-'))
const team=join(root,'team'),cli=join(root,'scripted-cli.mjs')
const source=path=>readFile(path,'utf8')
const read=async()=>JSON.parse(await source(join(team,'team.json')))
const sizes=[[1400,900],[800,600],[1152,768]]
const consent={confirmUsage:true,workspaceWrite:false}
const latencies=[]
let app,page,client,started,ids,profiles,history,errors=0,restarts=0,projects=0,totalAnswers=0
const seconds=()=>Math.round((Date.now()-started)/1000)
const world=async()=>app.evaluate(({app,BrowserWindow})=>({
  ...app.qa,hidden:!BrowserWindow.getAllWindows()[0].isVisible(),
}))
async function until(fn,reason){
  const end=Date.now()+20000
  while(Date.now()<end){
    if(await fn())return
    await wait(130)
  }
  throw Error('Timed out waiting for '+reason)
}

// Substitute only the OS-facing window and tray inside backgroundSession.
// The renderer still receives the actual desktop background flag and recap.
function hiddenControls(app,win){
  let visible=true
  return {
    window:{isVisible:()=>visible,isDestroyed:()=>win.isDestroyed(),isMinimized:()=>false,
      once:win.once.bind(win),off:win.off.bind(win),webContents:win.webContents,
      hide(){visible=false},show(){visible=true},focus(){}},
    Tray:class{on(){} setToolTip(){} setContextMenu(){} destroy(){}},
    Menu:{buildFromTemplate:()=>null},
  }
}
function isolate(app){
  if(process.platform==='darwin')app.setActivationPolicy('accessory')
  const state=app.qa={network:0,shown:0}
  app.on('browser-window-created',(_,win)=>win.on('show',()=>state.shown++))
  app.on('session-created',session=>session.webRequest.onBeforeRequest(
    {urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},
    (_,reply)=>{state.network++;reply({cancel:true})}))
  globalThis.fetch=async()=>{state.network++;throw Error('Offline test')}
}
function silentSpeech(){
  const synth=new EventTarget()
  const local={localService:true,lang:'en-US'}
  window.speechCalls=0
  synth.getVoices=()=>[local]
  synth.speak=()=>window.speechCalls++
  synth.cancel=()=>{}
  Object.defineProperty(window,'speechSynthesis',{value:synth})
  Object.defineProperty(window,'SpeechSynthesisUtterance',{value:class{constructor(text){this.text=text}}})
}
async function prepare(){
  for(const name of ['desktop','server','src','public','index.html','package.json','vite.config.js'])
    await cp(resolve(name),join(root,name),{recursive:true})
  await cp(resolve('tests/codex-fixture.mjs'),cli)
  const file=join(root,'desktop/main.mjs')
  let main=await source(file)
  function replace(before,after){
    assert.equal(main.split(before).length,2,'Update the hidden test host for '+before)
    main=main.replace(before,()=>after)
  }
  replace('const root=fileURLToPath',isolate.toString()+'\nisolate(app)\nconst root=fileURLToPath')
  replace('window:win,Tray,Menu,quit:', '...('+hiddenControls.toString()+')(app,win),quit:')
  replace("win.once('ready-to-show',()=>win.show())","app.qaWake=()=>background.show()")
  replace('onReturn:away=>send({state:engine.snapshot(),away})',
    'onReturn:away=>{app.qa.recap=away;send({state:engine.snapshot(),away})}')
  await writeFile(file,main)
  const {default:config}=await import(pathToFileURL(join(root,'vite.config.js')))
  await build({...config,root,configFile:false,envDir:false,cacheDir:join(root,'cache'),logLevel:'error'})
  const html=join(root,'dist/index.html')
  const content=await source(html)
  assert(content.includes('<head>'))
  await writeFile(html,content.replace('<head>',()=>'<head><script>('+silentSpeech.toString()+')()</script>'))
}

async function seed(){
  // Cover archive rollover on the engine even during a short smoke test.
  const {Engine}=await import(pathToFileURL(join(root,'server/engine.mjs')))
  const engine=new Engine({directory:team,probe:async()=>({available:true}),
    run:async job=>{
      assert(!job.write)
      return {reply:'Synthetic feedback',handoffNote:'Pilot',permissionRequest:''}
    }})
  try{
    const request=async(action,payload)=>(await engine.request(action,payload)).result
    engine.change(data=>Object.assign(data,{hideFinances:true,lowPower:true,onboarding:false,write:false}))
    const agents=engine.snapshot().agents
    ids=agents.map(a=>a.id)
    profiles=agents.map(a=>[a.id,a.role,a.temperament])
    assert.equal(ids.length,6)
    let previousId
    for(let i=0;i<14;i++){
      const id=await request('meetingCall',{previousId,invitees:ids})
      await request('meetingPresent',{id,round:0,recipients:ids.slice(0,2),text:'Synthetic note '+i,...consent})
      await until(()=>!engine.meetings.pending.size,'engine feedback')
      assert(engine.snapshot().meeting.rounds[0].answers.every(a=>a.status==='done'))
      await request('meetingEnd',{id})
      previousId=id
    }
    const s=engine.snapshot()
    history=[s.meeting,...s.meetingHistory].map(m=>m.id)
    assert.equal(history.length,13)
    assert.equal(s.tasks.length,0)
    assert(s.agents.every(a=>!a.memory.length))
    await writeFile(join(team,'workspace','sample.txt'),'Start')
    await request('watchStart',{agentId:ids[0],kind:'pulse',every:15,alert:'change'})
    await request('watchStart',{agentId:ids[1],kind:'workspace',every:60,alert:'change'})
    await until(()=>engine.snapshot().watches.every(w=>w.checks===1&&!w.error),'local watches')
  }finally{engine.close()}
  await mkdir(join(team,'desktop-data'),{recursive:true})
  await writeFile(join(team,'desktop-data','audio.json'),JSON.stringify({music:0,effects:0}))
}

async function launch(){
  const opts=offlineOptions(team,cli)
  Object.assign(opts.env,{HOME:team,TMPDIR:root+'/',USER:'qa'})
  app=await electron.launch({...opts,cwd:root,args:[...opts.args,'.']})
  page=await app.firstWindow({timeout:35000})
  page.on('pageerror',()=>errors++)
  page.on('crash',()=>errors++)
  await page.emulateMedia({reducedMotion:'reduce'})
  await until(()=>page.evaluate(()=>document.querySelectorAll('.party button').length===6),'party')
  await page.evaluate(()=>{
    const pending=new Map(),receiver=window.receiveSubrosa
    window.qaErrors=0
    window.receiveSubrosa=message=>{
      if(message.error)window.qaErrors++
      receiver(message)
      const reply=pending.get(message.id)
      if(reply){pending.delete(message.id);reply(message.result)}
    }
    window.ask=(action,payload)=>new Promise((resolve,reject)=>{
      const id='qa-'+crypto.randomUUID()
      const timer=setTimeout(()=>reject(Error('Command timeout '+action)),15000)
      pending.set(id,result=>{clearTimeout(timer);resolve(result)})
      window.subrosaDesktop.send({id,action,payload})
    })
  })
  client=await page.context().newCDPSession(page)
  await client.send('Performance.enable')
}
async function command(action,payload={}){
  const start=performance.now()
  const result=await page.evaluate(([action,payload])=>window.ask(action,payload),[action,payload])
  latencies.push(Math.round(performance.now()-start))
  assert.equal(await page.evaluate(()=>window.qaErrors),0,action)
  return result
}
async function press(name){
  await page.getByRole('button',{name,exact:true}).evaluate(button=>button.click(),undefined,{timeout:10000})
}
async function validate(){
  const state=await read()
  assert.deepEqual([state.meeting,...state.meetingHistory].map(m=>m.id),history)
  assert.deepEqual(state.agents.map(a=>[a.id,a.role,a.temperament]),profiles)
  assert(state.hideFinances&&!state.write&&!state.jobs.length)
  assert.equal(state.tasks.length,projects*3)
  assert(state.tasks.every(t=>t.status==='Done'&&t.credits?.length===1))
  assert.equal(state.tasks.filter(t=>t.project?.inputs?.length===2).length,projects)
  assert(state.meetingHistory.every(m=>m.rounds.length>0&&m.rounds.every(r=>r.answers.every(a=>a.status==='done'))))
  assert.equal(state.watches.length,2)
  for(const w of state.watches){
    assert(!w.paused&&!w.error&&!w.needsConsent)
    assert.equal(w.history.length,Math.min(48,w.checks))
    assert(w.history.every((h,i)=>!h.error&&(!i||w.history[i-1].at-h.at>=w.every*1000)))
  }
  const host=await world()
  assert(host.hidden)
  assert.equal(host.network+host.shown+errors,0)
  const ui=await page.evaluate(()=>({
    speech:window.speechCalls,errors:window.qaErrors,render:document.querySelectorAll('.renderer-error').length,
    webgl:document.querySelector('.diorama canvas').getContext('webgl2').isContextLost(),
  }))
  assert.deepEqual(ui,{speech:0,errors:0,render:0,webgl:false})
  return state
}
async function restart(){
  await app.close()
  app=null
  await launch()
  restarts++
  await validate()
}
async function cycle(n){
  const before=await validate()
  await app.evaluate(({BrowserWindow},size)=>BrowserWindow.getAllWindows()[0].setContentSize(...size),sizes[n%sizes.length])
  const id=await command('meetingCall',{previousId:before.meeting.id,invitees:ids})
  history=[id,...history.slice(0,12)]
  await press('Crew')
  await press('Join meeting')
  await until(()=>page.evaluate(()=>document.querySelectorAll('.seat-row .seated').length===6),'six seats')
  await command('meetingPresent',{id,round:0,recipients:ids,text:'Check the trial route '+n,...consent})
  await until(()=>page.evaluate(()=>document.querySelectorAll('.discussion-feed .meeting-answer.done').length===6),'panel feedback')
  await command('meetingPresent',{id,round:1,recipients:[ids[n%ids.length]],text:'What should we time?',...consent})
  await until(()=>page.evaluate(()=>document.querySelectorAll('.discussion-feed .meeting-answer .meeting-listen').length===7),'listen controls')
  const m=(await read()).meeting
  assert.deepEqual(m.rounds[1].answers.map(a=>a.agentId),[ids[n%ids.length]])
  assert(m.rounds.flatMap(r=>r.answers).every(a=>a.status==='done'&&a.text))
  totalAnswers+=7
  const roles=ids.slice(0,2).map((agentId,i)=>({agentId,role:i?'Observer':'Trial lead',instruction:'Test step '+i}))
  const planId=await command('meetingPlan',{id,roles})
  assert.equal((await read()).tasks.length,projects*3)
  const dispatch=n%3===0
  if(dispatch){
    const tasks=await command('meetingDispatch',{id,planId,...consent})
    assert.equal(tasks.length,2)
    await until(async()=>(await read()).tasks.every(t=>t.status==='Done'),'project tasks')
    await command('meetingCombine',{id,agentId:ids[0],...consent})
    projects++
  }
  await writeFile(join(team,'workspace','sample.txt'),'Revision '+n)
  const baseline=(await read()).watches
  assert.equal(await command('runInBackground'),true)
  assert(await page.evaluate(()=>document.documentElement.hasAttribute('data-background')))
  if(minutes)await wait(Math.max(0,started+(n+1)*minutes*60000/cycles-Date.now()))
  else await wait(dispatch?3500:500)
  await app.evaluate(({app})=>app.qaWake())
  await until(()=>page.evaluate(()=>!document.documentElement.hasAttribute('data-background')),'background return')
  const state=await validate()
  const recap=(await world()).recap
  if(minutes>=2){
    for(const w of state.watches)assert(w.checks>baseline.find(b=>b.id===w.id).checks,w.kind+' stalled')
    assert(recap.checks>0)
    assert(recap.alerts.includes(state.watches.find(w=>w.kind==='workspace').id))
  }
  if(dispatch)assert(recap.completed.includes(state.meeting.summaryId))
  await press('Crew')
  const progress=await page.locator('.crew-rank [role=progressbar]').getAttribute('aria-valuenow')
  assert.equal(progress,'0')
  assert.equal(await page.locator('.rank-shield').getAttribute('aria-label'),'Crew level '+(projects+1))
  if(n%5===0||n===cycles-1){
    await client.send('HeapProfiler.collectGarbage')
    const {metrics}=await client.send('Performance.getMetrics')
    const get=name=>metrics.find(m=>m.name===name)?.value
    console.log(JSON.stringify({cycle:n+1,seconds:seconds(),restarts,projects,totalAnswers,
      history:state.meetingHistory.length,tasks:state.tasks.length,checks:state.watches.map(w=>[w.kind,w.checks]),
      documents:get('Documents'),nodes:get('Nodes'),heapMiB:+(get('JSHeapUsedSize')/1048576).toFixed(2)}))
  }
}

try{
  process.env.TMPDIR=root+'/'
  await prepare()
  await seed()
  await launch()
  started=Date.now()
  console.log('Starting',cycles,'desktop meetings at',new Date(started).toISOString())
  for(let n=0;n<cycles;n++){
    if(n&&n%6===0)await restart()
    await cycle(n)
  }
  await restart()
  const end=await validate()
  assert.equal(end.meetingHistory.length,12)
  for(const w of end.watches)if(minutes)assert(w.checks>=Math.floor(minutes*60/w.every))
  latencies.sort((a,b)=>a-b)
  console.log(JSON.stringify({passed:true,seconds:seconds(),cycles,restarts,projects,totalAnswers,commands:latencies.length,
    p50:latencies[Math.floor(latencies.length/2)],p95:latencies[Math.floor(latencies.length*.95)],max:latencies.at(-1)}))
}finally{
  try{await app?.close()}finally{await rm(root,{recursive:true,force:true,maxRetries:6})}
}
