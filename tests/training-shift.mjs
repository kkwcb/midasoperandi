// A full shift on the packaged 3D renderer with independent real-time timers.
// All sample sources are assigned through the UI. No accounts, Codex, API
// traffic, edits to user profiles or live market history are required.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { _electron as electron } from 'playwright-core'
import { types } from '../server/watch-types.mjs'
import { closeFixture, offlineOptions } from './portable-electron.mjs'

const minutes=Number(process.argv[2]??5)
assert(Number.isFinite(minutes)&&minutes>=0&&minutes<=1440)
const host=resolve('release','MidasOperandi-'+process.platform+'-'+process.arch)
const executablePath=join(host,process.platform==='darwin'?'Midas Operandi.app/Contents/MacOS/Midas Operandi':
  process.platform==='win32'?'Midas Operandi.exe':'Midas Operandi')
const directory=await mkdtemp(join(tmpdir(),'Subrosa training shift '))
const opts=offlineOptions(directory)
const sources=Object.keys(types).filter(k=>k!=='x')
const errors=[]
let app,p
const click=name=>p.getByRole('button',{name,exact:true}).click()
// A background alert appends the unread count to the tab's accessible name.
const openWatches=()=>p.locator('header nav').getByRole('button',{name:/^Watches(?:\s*\d+)?$/}).click()
const checkCanvas=async()=>{
  assert.equal(await p.locator('.renderer-error').count(),0)
  assert.equal(await p.evaluate(()=>document.querySelector('.diorama canvas').getContext('webgl2').isContextLost()),false)
  assert.equal(await p.evaluate(()=>performance.getEntriesByType('resource').some(r=>/^https?:/.test(r.name))),false)
  assert.deepEqual(errors,[])
}
const hide=hidden=>app.evaluate(({BrowserWindow},hidden)=>{
  const win=BrowserWindow.getAllWindows()[0]
  if(hidden)win.hide()
  else win.showInactive()
},hidden)
try {
  app=await electron.launch({...opts,cwd:directory,executablePath,args:[...opts.args,'--training']})
  p=await app.firstWindow({timeout:60000})
  p.on('pageerror',e=>errors.push(e.message))
  p.on('crash',()=>errors.push('crashed'))
  p.setDefaultTimeout(14000)
  await p.locator('.training-bar').waitFor()
  const scratch=resolve(await app.evaluate(({app})=>app.getPath('userData')),'..')
  assert(scratch.includes('subrosa-training-')&&scratch!==directory)
  const read=async()=>JSON.parse(await readFile(join(scratch,'team.json'),'utf8'))
  const original=await read()
  const perf=await p.context().newCDPSession(p)
  await perf.send('Performance.enable')
  await openWatches()
  for(const [i,kind] of sources.entries()){
    if(i)await click('Add watch')
    const name=kind==='codex'?'Practice report':types[kind].name
    await p.locator('.source-tile').getByText(name,{exact:true}).click()
    await p.getByLabel('Assigned agent').selectOption(original.agents[i%original.agents.length].id)
    await p.getByLabel(kind==='reminder'?'Remind every':'Check every').selectOption(String(types[kind].every[0]))
    if(kind==='codex')await p.getByLabel('Stop after').fill('4')
    if(kind==='reminder')await p.getByLabel('Stop after').fill('')
    await click('Start watch')
    if(kind==='reminder')await click('Remind now')
    await p.locator('.watch-history details').first().waitFor()
    await click('Back to watches')
  }
  assert.equal(await p.locator('.watch-row').count(),sources.length)
  await click('Close panel')
  await checkCanvas()
  const start=Date.now()
  const until=start+minutes*60000
  let prior=await read()
  const digest=async()=>{
    const state=await read()
    assert.deepEqual(await readdir(directory),[])
    assert.deepEqual(await readdir(join(scratch,'workspace')),[])
    assert.equal(state.watches.length,sources.length)
    assert.equal(state.agents.length,original.agents.length)
    assert.equal(new Set(state.watches.map(w=>w.agentId)).size,original.agents.length)
    for(const w of state.watches){
      const previous=prior.watches.find(item=>item.id===w.id)
      assert(w.checks>=previous.checks&&w.checks>0,w.kind)
      assert.equal(w.history.length,Math.min(w.checks,48))
      assert(!w.error&&w.history.every(h=>!h.error),w.kind+' failed')
      assert(w.kind==='codex'||w.latest.fixture===true)
      assert(w.paused===false||w.kind==='codex'&&w.remaining===0&&w.checks===4)
      if(!w.paused&&previous.nextAt+10000<Date.now())assert(w.checks>previous.checks,w.kind+' late')
    }
    prior=state
    const seconds=Math.round((Date.now()-start)/1000)
    const {metrics}=await perf.send('Performance.getMetrics')
    const number=name=>metrics.find(m=>m.name===name)?.value
    console.log(JSON.stringify({seconds,sources:state.watches.length,checks:state.watches.reduce((s,w)=>s+w.checks,0),
      reports:state.watches.find(w=>w.kind==='codex').checks,history:state.watches.reduce((s,w)=>s+w.history.length,0),
      documents:number('Documents'),nodes:number('Nodes'),heapMiB:Math.round(number('JSHeapUsedSize')/1048576)}))
  }
  await digest()
  await hide(true)
  while(Date.now()<until){
    await wait(Math.min(minutes>20?303000:65000,until-Date.now()))
    await digest()
  }
  await hide(false)
  await openWatches()
  await p.locator('.watch-row').first().waitFor()
  await p.locator('.watch-toggle button').last().click()
  if(minutes>1)await p.locator('.watch-event').first().waitFor()
  if(await p.getByRole('button',{name:'Mark all read'}).isEnabled())await click('Mark all read')
  await p.getByText('All caught up',{exact:true}).waitFor()
  await click('Pause all watches')
  await click('Confirm pause')
  await p.locator('.watch-toggle button').first().click()
  await p.getByText('0 active',{exact:true}).waitFor()
  assert((await read()).watches.every(w=>w.paused))
  await click('Close panel')
  await checkCanvas()
  assert.deepEqual(await readdir(directory),[])
  console.log('Passed full training desk, hidden scheduling, alerts, team pause and return to the 3D lair.')
}finally{
  await closeFixture(app,directory)
}
