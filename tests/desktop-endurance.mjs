// Exercise the actual distributed app over time. Background readings must
// continue with the window hidden. No external CLI, keyring or account.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { _electron as electron } from 'playwright-core'
import { closeFixture, offlineOptions } from './portable-electron.mjs'

const minutes=Number(process.argv[2]||3)
assert(Number.isFinite(minutes)&&minutes>=0&&minutes<=1440,'Pass 0 for a smoke test or up to 1440 minutes')
const base=resolve('release','MidasOperandi-'+process.platform+'-'+process.arch)
const executablePath=join(base,process.platform==='darwin'?'Midas Operandi.app/Contents/MacOS/Midas Operandi':
  process.platform==='win32'?'Midas Operandi.exe':'Midas Operandi')
const team=await mkdtemp(join(tmpdir(),'Subrosa long game '))
const options=offlineOptions(team,resolve('tests/codex-fixture.mjs'))
const read=async()=>JSON.parse(await readFile(join(team,'team.json'),'utf8'))
const start=Date.now()
const errors=[]
let app,p,client
const click=name=>p.getByRole('button',{name,exact:true}).click()
const nav=page=>p.locator('header nav button').filter({hasText:page}).click()
const wait=selector=>p.locator(selector).first().waitFor()
const sizes=[[1400,900],[800,600],[1152,768],[1650,980]]
async function launch(){
  app=await electron.launch({...options,executablePath,cwd:team})
  p=await app.firstWindow({timeout:60000})
  p.on('pageerror',e=>errors.push(e.message))
  p.on('crash',()=>errors.push('renderer crashed'))
  p.setDefaultTimeout(25000)
  await wait('.party button')
  assert.equal(await p.locator('.connection .Standby').count(),1)
  client=await p.context().newCDPSession(p)
  await client.send('Performance.enable')
}
async function hidden(value){
  await app.evaluate(({BrowserWindow},hide)=>{
    const win=BrowserWindow.getAllWindows()[0]
    if(hide)win.hide()
    else win.showInactive()
  },value)
}
async function verify(round){
  await wait('.diorama canvas')
  assert.equal(await p.locator('.party button').count(),6)
  assert.equal(await p.locator('.renderer-error').count(),0)
  assert.equal(await p.evaluate(()=>document.querySelector('.diorama canvas').getContext('webgl2').isContextLost()),false)
  assert.deepEqual(errors,[])
  const {tasks,watches}=await read()
  assert(tasks.length>0&&tasks.every(t=>t.status==='Done'))
  assert(tasks.every(t=>t.credits?.some(c=>c.agentId===t.agentId)))
  if(round>=2)assert(tasks.some(t=>t.credits.some(c=>c.shared)))
  assert(watches.length===2&&watches.every(w=>!w.paused&&!w.error&&w.checks>0&&w.history.length<=48))
  await client.send('HeapProfiler.collectGarbage')
  const {metrics}=await client.send('Performance.getMetrics')
  const value=name=>metrics.find(m=>m.name===name)?.value
  console.log(JSON.stringify({round,seconds:Math.round((Date.now()-start)/1000),tasks:tasks.length,
    pulse:watches.find(w=>w.kind==='pulse').checks,workspace:watches.find(w=>w.kind==='workspace').checks,
    docs:value('Documents'),nodes:value('Nodes'),heapMiB:Math.round(value('JSHeapUsedSize')/1048576)}))
}
async function mission(round){
  await nav('Missions')
  await click('Assign task')
  await p.locator('dialog textarea').fill(round%3===0?'Create mock-report.txt':'Prepare briefing '+round)
  // One step with role-limited permission, or two agents in sequence.
  if(round%3!==0)await p.locator('dialog select').last().selectOption({index:1})
  await p.locator('dialog').getByRole('button',{name:'Assign task'}).click()
  await wait('.inspector')
  await nav('Missions')
  if(round%3===0)await click('Allow once')
  await p.locator('.task-list button').first().filter({hasText:'Done'}).waitFor()
}
try{
  await launch()
  await click('Start team pulse')
  await wait('.watch-history details')
  await click('Back to watches')
  await click('Add watch')
  await p.locator('.source-tile').filter({hasText:/^Workspace/}).click()
  await click('Start watch')
  await wait('.watch-history details')
  let lowPower=false
  for(let round=0;;round++){
    if(round&&round%10===0){
      await app.close()
      app=null
      await launch()
      assert.equal(await p.locator('.welcome').count(),0)
    }
    if(round%10===0){
      await click('Settings')
      const toggle=p.getByLabel('Low power mode')
      assert.equal(await toggle.isChecked(),lowPower)
      lowPower=!lowPower
      await toggle.setChecked(lowPower)
      await click('Done')
      assert.equal((await read()).lowPower,lowPower)
    }
    await app.evaluate(({BrowserWindow},size)=>BrowserWindow.getAllWindows()[0].setContentSize(...size),sizes[round%sizes.length])
    await writeFile(join(team,'workspace','notes.txt'),'Update '+round)
    if(round%2===0)await mission(round/2)
    else await nav('Missions')
    for(let i=0;i<3;i++){
      await wait('.task-list button')
      await nav('Lair')
      await wait('.diorama canvas')
      await nav('Missions')
    }
    await nav('Standup')
    if(round%3===0)await click('Roll call')
    await nav('Watches')
    await p.locator('.watch-row').filter({hasText:/^Workspace/}).click()
    if(round%4===1){
      await click('Pause')
      await click('Resume')
    }
    await click('Close panel')
    await verify(round)
    if(Date.now()-start>=minutes*60_000)break
    const before=await read()
    const span=minutes>15?120_000:65500
    await hidden(true)
    await delay(span)
    const after=await read()
    for(const w of before.watches){
      const checked=after.watches.find(v=>v.id===w.id)
      assert(checked.checks>w.checks,w.kind+' stopped in background')
    }
    await hidden(false)
  }
  console.log('Passed packaged navigation, approvals, handoffs, background schedules and rendering.')
}finally{
  await closeFixture(app,team)
}
