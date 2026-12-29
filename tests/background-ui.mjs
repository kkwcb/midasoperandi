// A disposable team, actual tray and real app window. Capture only the menu
// this isolated desktop creates so its callback can be exercised directly.
import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdtemp, readFile } from 'node:fs/promises'
import { join,resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
import { closeFixture,offlineOptions } from './portable-electron.mjs'

const directory=await mkdtemp(join(tmpdir(),'Subrosa tray test '))
const options=offlineOptions(directory)
const packaged=process.argv.includes('--packaged')
const host=resolve('release','MidasOperandi-'+process.platform+'-'+process.arch)
const executablePath=join(host,process.platform==='darwin'?'Midas Operandi.app/Contents/MacOS/Midas Operandi':
  process.platform==='win32'?'Midas Operandi.exe':'Midas Operandi')
const errors=[]
const read=async()=>JSON.parse(await readFile(join(directory,'team.json'),'utf8'))
let app
async function until(predicate){
  const deadline=Date.now()+24000
  while(!await predicate()){
    if(Date.now()>deadline)throw Error('Background state did not arrive')
    await wait(150)
  }
}
try{
  app=await electron.launch(packaged?{...options,executablePath}:{...options,args:[...options.args,'.']})
  const p=await app.firstWindow({timeout:60000})
  p.setDefaultTimeout(13000)
  p.on('pageerror',e=>errors.push(e.message))
  const click=name=>p.getByRole('button',{name,exact:true}).click()
  await click('Start team pulse')
  await p.locator('.watch-history details').first().waitFor()
  await click('Close panel')
  const inspect=()=>app.evaluate(({BrowserWindow})=>{
    const win=BrowserWindow.getAllWindows()[0]
    return {visible:win.isVisible(),muted:win.webContents.isAudioMuted(),tray:!!globalThis.sampleTray&&!globalThis.sampleTray.isDestroyed()}
  })
  const before=await inspect()
  assert(before.visible&&!before.tray)
  // The page can stay visible to Chromium even when the OS hides the
  // window. Check actual 3D drawing across the tray transition.
  await p.evaluate(()=>{
    const gl=document.querySelector('.diorama canvas').getContext('webgl2')
    window.draws=0
    for(const key of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced']){
      const draw=gl[key].bind(gl)
      gl[key]=(...args)=>{window.draws++;return draw(...args)}
    }
  })
  const draws=()=>p.evaluate(()=>window.draws)
  await until(async()=>await draws()>0)
  await app.evaluate(({Tray})=>{
    const previous=Tray.prototype.setContextMenu
    Tray.prototype.setContextMenu=function(menu){
      globalThis.sampleTray=this
      globalThis.sampleMenu=menu
      return previous.call(this,menu)
    }
  })
  await click('Settings')
  await click('Run in background')
  await until(async()=>!(await inspect()).visible)
  assert.deepEqual(await inspect(),{visible:false,muted:true,tray:true})
  await p.locator('html[data-background]').waitFor({state:'attached'})
  const resting=await draws()
  const masked=await p.evaluate(()=>new Promise(resolve=>{
    window.subrosaDesktop.receive(({id,result})=>{if(id==='test-market')resolve(result?.masked)})
    window.subrosaDesktop.send({id:'test-market',action:'markets'})
  }))
  assert.equal(masked,true)
  const count=(await read()).watches[0].checks
  await until(async()=>(await read()).watches[0].checks>count)
  assert.deepEqual(await inspect(),{visible:false,muted:true,tray:true})
  assert.equal(await draws(),resting)
  await app.evaluate(()=>{
    globalThis.sampleMenu.items.find(item=>item.label==='Show lair').click()
  })
  await until(async()=>(await inspect()).visible)
  assert.deepEqual(await inspect(),before)
  await p.locator('html[data-background]').waitFor({state:'detached'})
  await until(async()=>await draws()>resting)
  await p.locator('.settings-dialog').waitFor({state:'hidden'})
  await p.locator('.away-dot').waitFor()
  await click('Big Boss')
  const summary=p.getByRole('region',{name:'While you were away'})
  await summary.waitFor()
  await p.locator('.away-dot').waitFor({state:'detached'})
  assert(Number(await summary.locator('.office-link b').innerText())>0)
  for(const size of [[1400,900],[800,600]]){
    await app.evaluate(({BrowserWindow},[w,h])=>BrowserWindow.getAllWindows()[0].setContentSize(w,h),size)
    await wait(550)
    assert(await summary.evaluate(el=>el.scrollWidth<=el.clientWidth&&el.getBoundingClientRect().bottom<=innerHeight))
    await p.screenshot({path:'.qa/desktop/away-'+size[0]+'.png'})
  }
  await summary.getByRole('button',{name:/Watch checks/}).click()
  await p.locator('.watch-history details').first().waitFor()
  await click('Big Boss')
  await click('Dismiss summary')
  assert.equal(await summary.count(),0)
  await click('Watches')
  assert.equal(await p.locator('.watch-row').count(),1)
  assert.deepEqual(errors,[])
  console.log('Real tray, mute, hidden pulse, summary, return to report and audio restoration passed.')
}finally{await closeFixture(app,directory)}
