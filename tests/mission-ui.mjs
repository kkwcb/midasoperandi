// Run with node tests/mission-ui.mjs. Only generated missions and mock IPC
// enter this offline renderer. No desktop engine, profiles or accounts.
import assert from 'node:assert/strict'
import { copyFile, mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import { _electron as electron } from 'playwright-core'
import { closeFixture, offlineOptions } from './portable-electron.mjs'

const output = resolve('.qa/mission-tests')
await mkdir(output,{recursive:true})
const directory = await mkdtemp(join(output,'fixture-'))
const main = join(directory,'main.cjs')
const errors = []
let app

function syntheticTeam() {
  const crew = ['Vega','Nova','Baroness of the Midnight Council','Jet'].map((name,i)=>({
    id:String(i),name,role:i===2?'Chief atmospheric analyst for the hidden observatory':'Analyst',
    avatar:String(i),color:['#514288','#225277','#993055','#346665'][i],status:i===3?'Fired':'Standby'
  }))
  const tasks = Array.from({length:126},(_,i)=>({
    id:String(i), agentId:String(i===64?2:i%4), title:i===45?'Nightfall '+'M'.repeat(1990):
      'Operation '+(i%2?'Nightfall':'Aurora')+' · '+i+' · Review the weather over Moon Bay',
    activity:'Reading the latest forecast.',
    status:i===64||i===114?'Permission':i===8?'Working':i%4===3?'Done':['Queued','Blocked','Done','Canceled','Done'][i%5],
    permissionId:'request-'+i,permissionRequest:'Save the forecast summary to the team workspace.',
    history:Array.from({length:18},()=>({text:'Received a fresh weather report.',at:1700000000000}))
  }))
  const state = {agents:crew.slice(0,3),archived:crew.slice(3),codex:{training:true},watches:[],tasks}
  state.queue=['8','5','0'].map((taskId,i)=>({id:'job-'+taskId,taskId,position:i+1,startedAt:i?0:Date.now()-3_720_000}))
  window.update = (i,changes)=>{
    Object.assign(tasks[i],changes)
    window.receiveSubrosa({state:structuredClone(state)})
  }
  window.resizeQueue = count=>{
    state.tasks=tasks.slice(0,count)
    window.receiveSubrosa({state:structuredClone(state)})
  }
  window.exitTraining = ()=>{
    state.codex.training=false
    window.receiveSubrosa({state:structuredClone(state)})
  }
  window.calls=[]
  window.webkit = {messageHandlers:{subrosa:{postMessage:({id,action,payload})=>{
    if (action!=='get' && action!=='audioGet') {
      window.calls.push({action,...payload})
      const status = {retry:'Queued',approve:'Working',deny:'Blocked',cancel:'Canceled',handoff:'Queued'}[action]
      if(action==='runNext'){
        const [step]=state.queue.splice(2,1)
        state.queue.splice(1,0,step)
        state.queue.forEach((job,i)=>job.position=i+1)
      }else if(!status)throw Error('Unexpected action '+action)
      else tasks[payload.taskId].status=status
      if(action==='handoff')tasks[payload.taskId].agentId=payload.agentId
    }
    window.receiveSubrosa({id,state:structuredClone(state)})
  }}}}
}

try {
  await build({
    entryPoints:['src/main.jsx'],bundle:true,outdir:directory,loader:{'.woff2':'dataurl','.png':'dataurl'},
    plugins:[{name:'offline',setup(builder){
      builder.onResolve({filter:/^\/agents\.png$/},()=>({path:resolve('public/agents.png')}))
      builder.onLoad({filter:/Lair\.jsx$/},()=>({contents:"import './diorama.css'; export default function Lair(){return null}"}))
    }}]
  })
  await copyFile('public/eye.png',join(directory,'eye.png'))
  await writeFile(join(directory,'index.html'),`<!doctype html><meta charset="utf-8">
    <link rel="stylesheet" href="main.css"><div id="root"></div>
    <script>(${syntheticTeam})()</script><script src="main.js"></script>`)
  await writeFile(main,`
    const {app,BrowserWindow}=require('electron')
    app.setPath('userData',__dirname)
    app.whenReady().then(()=>{
      const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,backgroundThrottling:false}})
      win.loadFile(require('node:path').join(__dirname,'index.html'))
    })`)
  const options=offlineOptions(directory)
  app=await electron.launch({...options,args:[...options.args,main]})
  const page=await app.firstWindow()
  const session=await page.context().newCDPSession(page)
  page.setDefaultTimeout(5000)
  page.on('pageerror',e=>errors.push(e.message))
  const rows=page.locator('.task-list button')
  const missions=page.locator('nav button').filter({hasText:'Missions'})
  const input=page.getByRole('searchbox')
  const click=name=>page.getByRole('button',{name,exact:true}).click()
  const filter=label=>page.locator('.mission-filters button').filter({hasText:label}).click()
  const current=async id=>{
    assert.match(await page.locator('.mission h2').innerText(),new RegExp(' · '+id+' · '))
    assert.equal(await rows.locator('b').count(),await rows.count())
    assert.equal(await page.locator('.task-list [aria-pressed=true] b').textContent(),await page.locator('.mission h2').textContent())
  }
  await missions.click()
  await page.evaluate(()=>document.fonts.ready)
  for(const [width,height] of [[1920,1080],[1400,900],[800,600]]) {
    await session.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
    await current(64)
    const metrics=await page.evaluate(()=>{
      const bounds=selector=>document.querySelector(selector).getBoundingClientRect()
      const selected=bounds('.task-list [aria-pressed=true]'),list=bounds('.task-list')
      return {
        width:innerWidth,height:innerHeight,listHeight:Math.round(list.height),listTop:list.y,selectedTop:selected.y,
        visible:selected.top>=list.top-1 && selected.bottom<=list.bottom+1,
        overflow:Array.from(document.querySelectorAll('html,.mission-filters button,.team-title,.mission,.task-content,.task-head,.task-list,.mission-search,.task-buttons'))
          .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className)
      }
    })
    console.log(metrics)
    assert.deepEqual([metrics.width,metrics.height,metrics.overflow],[width,height,[]])
    const decision=await page.locator('.permission-review').boundingBox()
    const footer=await page.locator('.task-buttons').boundingBox()
    assert.ok(decision.y+decision.height<=footer.y)
    await page.screenshot({path:join(output,'queue-'+width+'.png')})
    assert.ok(metrics.visible)
  }
  assert.equal(await rows.count(),126)
  await filter('Canceled')
  assert.equal(await rows.count(),17)
  await filter('Done')
  assert.equal(await rows.count(),67)
  await input.fill('Jet')
  await missions.click()
  await current(64)
  assert.equal(await input.inputValue(),'')
  assert.equal(await rows.count(),126)
  await page.locator('.task-list,.task-content').evaluateAll(elements=>elements.forEach(el=>el.scrollTop=500))
  await missions.click()
  await current(64)
  assert.equal(await page.locator('.task-content').evaluate(el=>el.scrollTop),0)
  await filter('Approvals')
  assert.equal(await rows.count(),2)
  assert.match(await page.locator('.permission-review').textContent(),/Training never edits/)
  await click('Allow once')
  await current(64)
  assert.deepEqual(await page.evaluate(()=>window.calls),[{action:'approve',taskId:'64',agentId:'2',permissionId:'request-64'}])
  await filter('In progress')
  assert.ok(await rows.count()>2)
  assert.ok((await rows.locator('div > span').allTextContents()).every(s=>/Working|Queued/.test(s)))
  await rows.filter({hasText:' · 8 · '}).click()
  const elapsed=page.locator('time.job-time')
  assert.match(await elapsed.innerText(),/^1:02:\d\d$/)
  const previous=await elapsed.innerText()
  await page.waitForFunction(t=>document.querySelector('time.job-time').innerText!==t,previous)
  await rows.filter({hasText:' · 0 · '}).click()
  await page.getByText('#3 in queue').waitFor()
  await page.screenshot({path:join(output,'prioritize.png')})
  await click('Run next')
  await page.getByText('Up next').waitFor()
  await page.getByText('#2 in queue').waitFor()
  assert.deepEqual(await page.evaluate(()=>window.calls.at(-1)),{action:'runNext',jobId:'job-0',activeId:'job-8',taskId:'0'})
  await rows.filter({hasText:' · 64 · '}).click()
  await input.fill('  bAroNess ')
  await current(64)
  await input.fill('unmatched')
  assert.equal(await rows.count(),0)
  assert.equal(await page.locator('.task-buttons').count(),0)
  await click('Clear filters')
  await current(64)
  await input.fill('NiGHtFaLL')
  await filter('Blocked')
  await rows.first().click()
  await current(1)
  await click('Retry')
  await current(1)
  assert.equal(await input.inputValue(),'NiGHtFaLL')
  assert.equal(await page.locator('.task-list [aria-pressed=true] .dot.Queued').count(),1)
  await input.press('Escape')
  assert.equal(await input.inputValue(),'')
  await filter('In progress')
  await page.locator('.task-list,.task-content').evaluateAll(elements=>elements.forEach(el=>el.scrollTop=500))
  await page.evaluate(()=>window.update(1,{status:'Working'}))
  assert.deepEqual(await page.locator('.task-list,.task-content').evaluateAll(elements=>elements.map(el=>el.scrollTop)),[500,500])
  await page.evaluate(()=>window.update(1,{status:'Permission'}))
  await current(1)
  assert.equal(await rows.count(),126)
  const review=await page.locator('.permission-review').boundingBox()
  assert.ok(review.y>0 && review.y+review.height<600)
  await click('Deny')
  await current(1)
  await filter('Blocked')
  await click('Cancel')
  await click('Cancel task')
  await current(1)
  assert.equal(await page.locator('.task-list [aria-pressed=true] .dot.Canceled').count(),1)
  await input.fill('MMMM')
  assert.equal(await rows.count(),1)
  assert.equal(await page.locator('.task-content').evaluate(el=>el.scrollWidth<=el.clientWidth),true)
  await click('Clear search')
  await input.fill('Jet')
  assert.equal(await page.locator('.owner:disabled').count(),1)
  assert.equal(await page.getByText('Run again',{exact:true}).count(),0)
  await click('Hand off')
  await page.locator('dialog select').selectOption('0')
  await click('Hand off task')
  await current(3)
  assert.equal(await page.locator('.owner strong').innerText(),'Vega')
  assert.equal(await input.inputValue(),'')
  await missions.click()
  await current(114)
  await page.evaluate(()=>window.exitTraining())
  assert.match(await page.locator('.permission-review').textContent(),/workspace settings unchanged/)
  await page.evaluate(()=>window.resizeQueue(3))
  assert.equal(await input.count(),0)
  assert.equal(await rows.count(),3)
  await page.evaluate(()=>window.resizeQueue(0))
  await page.getByText('No missions yet').waitFor()
  assert.deepEqual(errors,[])
  console.log('Mission queue passed')
} finally {
  await closeFixture(app,directory)
}
