// Run with node tests/presets-ui.mjs. Only synthetic users and mock IPC.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import { _electron as electron } from 'playwright-core'
import { closeFixture, offlineOptions } from './portable-electron.mjs'

const output=resolve('.qa/presets-ui')
await mkdir(output,{recursive:true})
const directory=await mkdtemp(join(output,'fixture-'))
const fixture=`
  import React from 'react'
  import ReactDOM from 'react-dom'
  import Dialogs from './src/Dialogs'
  import {connect} from './src/bridge'
  import './src/style.css'
  import './src/empire.css'
  import './src/game.css'
  const root=document.getElementById('root')
  const agents=['Vega','Nova','M'.repeat(32)].map((name,i)=>({
    name,id:String(i),role:i===2?'Q'.repeat(80):'Analyst',temperament:'Methodical',color:'#6dbcf6',avatar:String(i)
  }))
  const tasks=[{id:'task',agentId:'0',title:'W'.repeat(2000)}]
  const noop=()=>{}
  connect(noop,noop)
  let count=0
  window.calls=[]
  window.webkit={messageHandlers:{subrosa:{postMessage:({id,action,payload})=>{
    const result=action==='portrait'?document.createElement('canvas').toDataURL():'0'
    window.calls.push({action,payload})
    window.receiveSubrosa({id,result,state:{agents,codex:{available:true}}})
  }}}}
  window.show=(name,props,training)=>{
    const data={agents,tasks,write:false,codex:{training,available:true}}
    ReactDOM.render(<Dialogs key={++count} data={data} agent={agents[0]} modal={{name,...props}}
      report={noop} open={noop} select={noop} close={()=>ReactDOM.unmountComponentAtNode(root)}/>,root)
  }
`
const errors=[]
let app
try {
  await build({
    stdin:{contents:fixture,loader:'jsx',resolveDir:process.cwd()},
    bundle:true,outfile:join(directory,'form.js'),loader:{'.woff2':'dataurl','.png':'dataurl'},
    plugins:[{name:'offline',setup(builder){
      builder.onResolve({filter:/^\/agents\.png$/},()=>({path:resolve('public/agents.png')}))
    }}]
  })
  await writeFile(join(directory,'index.html'),`<!doctype html><meta charset="utf-8">
    <link rel="stylesheet" href="form.css"><div id="root"></div><script src="form.js"></script>`)
  const main=join(directory,'main.cjs')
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
  page.setDefaultTimeout(4500)
  page.on('pageerror',e=>errors.push(e.message))
  await page.waitForFunction(()=>!!window.show)
  const show=(name,props={},training=false)=>page.evaluate(args=>window.show(...args),[name,props,training])
  const button=name=>page.getByRole('button',{name,exact:true})
  const click=name=>button(name).click()
  const value=selector=>page.locator(selector).inputValue()
  const last=()=>page.evaluate(()=>window.calls.at(-1))
  const dimensions=async(name,width)=>{
    const metrics=await page.evaluate(async()=>{
      await document.fonts.ready
      const dialog=document.querySelector('dialog')
      const bounds=dialog.getBoundingClientRect()
      const footer=document.querySelector('.form-actions').getBoundingClientRect()
      return {width:innerWidth,height:innerHeight,dialog:Math.round(bounds.height),
        visible:bounds.top>=0 && bounds.bottom<=innerHeight && footer.bottom<=bounds.bottom,
        excess:dialog.scrollHeight-dialog.clientHeight,
        overflow:[...document.querySelectorAll('dialog,.field,.suggestions,.mission-examples,.form-actions,.avatars,button,textarea')]
          .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className)}
    })
    console.log(name,metrics)
    await page.screenshot({path:join(output,name+'-'+width+'.png')})
    assert.equal(metrics.width,width)
    assert.ok(metrics.visible && metrics.excess<=1)
    assert.deepEqual(metrics.overflow,[])
  }
  const text=page.locator('textarea')
  const handoff='dialog label:last-of-type select'
  for(const [width,height] of [[1920,1080],[1400,900],[800,600]]) {
    await session.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    await show('spawn')
    assert.equal(await value('#name'),'')
    assert.equal(await value('#role'),'Operative')
    await click('Kaida')
    await click('Analyst')
    assert.equal(await value('#name'),'Kaida')
    assert.match(await value('#temperament'),/Curious/)
    assert.equal(await button('Avatar 3').getAttribute('aria-pressed'),'true')
    await dimensions('spawn',width)
    await show('assign')
    assert.equal(await text.inputValue(),'')
    assert.ok(await button('Assign task').isDisabled())
    await click('Quality check')
    await dimensions('assign',width)
  }
  for(const name of ['Workspace review','Plan','CEO brief','Quality check','Incident drill']) {
    await click(name)
    assert.equal(await button(name).getAttribute('aria-pressed'),'true')
    assert.match(await text.inputValue(),/leave files unchanged/)
    assert.equal(await value(handoff),'')
    assert.ok(await text.evaluate(el=>el.scrollHeight<=el.clientHeight+1))
    await text.fill((await text.inputValue())+' Hand off to Nova.')
    assert.match(await page.locator('dialog').textContent(),/After this step, Nova/)
    await text.fill('')
  }
  await text.fill('Review this. Hand off to Nova for validation.')
  assert.ok(await button('Plan').isDisabled())
  assert.match(await page.locator('dialog').textContent(),/After this step, Nova/)
  await text.fill('')
  await page.locator(handoff).selectOption('1')
  await click('Plan')
  await text.press('End')
  await text.pressSequentially(' Add owner roles.')
  assert.ok(await button('Quality check').isDisabled())
  assert.deepEqual(await page.evaluate(()=>window.calls),[])
  const title=await text.inputValue()
  await click('Assign task')
  assert.deepEqual(await last(),{action:'assign',payload:{title,agentId:'0',nextAgentId:'1',autoDelegate:false,noHandoff:false}})
  const draft='Summarize the weather update. Hand off to Nova.'
  await show('assign',{draft})
  assert.equal(await text.inputValue(),draft)
  assert.equal(await value(handoff),'none')
  assert.equal(await page.locator('.mission-examples').count(),0)
  await click('Assign task')
  assert.equal((await last()).payload.noHandoff,true)
  await show('handoff',{draft,taskId:'task'})
  assert.equal(await text.inputValue(),'')
  assert.equal(await page.locator('.mission-examples').count(),0)
  await page.locator('dialog select').selectOption('2')
  await dimensions('handoff',800)
  await show('assign',{},true)
  assert.equal(await page.locator('.mission-examples').count(),0)
  await show('spawn',{},true)
  assert.equal(await button('Upload portrait').count(),0)
  await dimensions('training',800)
  await show('spawn')
  await click('Kaida')
  await click('Bold')
  await click('Gold')
  await click('Avatar 7')
  await click('Reviewer')
  assert.equal(await button('Avatar 7').getAttribute('aria-pressed'),'true')
  await click('Upload portrait')
  await page.locator('.preview img').waitFor()
  await click('Engineer')
  assert.equal(await page.locator('.preview img').count(),1)
  await page.locator('#role').fill('Art director')
  assert.ok(await button('Analyst').isDisabled())
  await click('Spawn agent')
  const {avatar,...profile}=(await last()).payload
  assert.match(avatar,/^data:image\/png/)
  assert.deepEqual(profile,{name:'Kaida',role:'Art director',temperament:'Bold',color:'#ffc252'})
  await show('edit')
  assert.equal(await page.locator('.role-starters').count(),0)
  assert.deepEqual(errors,[])
  console.log('Recruit and mission starters passed')
} finally {
  await closeFixture(app,directory)
}
