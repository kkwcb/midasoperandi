// Offline desktop check. No account, CLI or model is needed for downtime.
import assert from 'node:assert/strict'
import {mkdtemp,readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {_electron as electron} from 'playwright-core'
import {closeFixture,offlineOptions} from './portable-electron.mjs'

const directory=await mkdtemp(join(tmpdir(),'Midas break room '))
const options=offlineOptions(directory)
const folder=resolve('release','MidasOperandi-'+process.platform+'-'+process.arch)
const executablePath=join(folder,process.platform==='darwin'?'Midas Operandi.app/Contents/MacOS/Midas Operandi':
  process.platform==='win32'?'Midas Operandi.exe':'Midas Operandi')
const read=()=>readFile(join(directory,'team.json'),'utf8')
let app
try{
  app=await electron.launch(process.argv.includes('--packaged')?{...options,executablePath}:{...options,args:[...options.args,'.']})
  const p=await app.firstWindow({timeout:60000})
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('Unexpected request')})
  const click=name=>p.getByRole('button',{name,exact:true}).click()
  const resize=(w,h)=>app.evaluate(({BrowserWindow},[w,h])=>BrowserWindow.getAllWindows()[0].setContentSize(w,h),[w,h])
  const shot=name=>p.screenshot({path:'.qa/desktop/'+name+'.png'})
  p.setDefaultTimeout(35000)
  await click('Explore the lair')
  await p.locator('.welcome').waitFor({state:'hidden'})
  const before=await read()
  const {agents,traderId}=JSON.parse(before)
  await p.locator('.room-pick').click()
  await click('Break room')
  await p.locator('.break-room').waitFor()
  await p.bringToFront()
  await shot('break-arrival')
  const bubble=p.locator('.coffee-talk')
  await bubble.waitFor().catch(async err=>{
    await shot('break-failure')
    console.error('Break room',await p.evaluate(()=>[document.visibilityState,document.querySelector('.spawn')?.textContent]),errors)
    throw err
  })
  const first=await bubble.locator('b').innerText()
  assert(agents.some(a=>a.name===first&&a.id!==traderId))
  async function fits(){
    assert(await bubble.evaluate(node=>{
      const b=node.getBoundingClientRect(),stage=node.parentElement.getBoundingClientRect()
      return b.x>=stage.x&&b.right<=stage.right&&b.y>=stage.y&&b.bottom<=stage.bottom
    }))
    assert(await p.locator('header').evaluate(h=>h.scrollWidth<=h.clientWidth+1&&
      h.querySelector('.brand span').getBoundingClientRect().right<h.querySelector('nav').getBoundingClientRect().left))
  }
  await shot('break-room')
  await fits()
  await resize(800,600)
  await p.waitForFunction(first=>{
    const node=document.querySelector('.coffee-talk')
    return !node.hidden&&node.querySelector('b').innerText!==first
  },first)
  await p.waitForTimeout(250)
  await shot('break-room-small')
  await fits()
  const answer=await bubble.locator('span').innerText()
  await click('Next topic')
  await p.waitForFunction(answer=>{
    const node=document.querySelector('.coffee-talk')
    return !node.hidden&&node.querySelector('span').innerText!==answer
  },answer)
  assert.equal(before,await read())
  await click('Call meeting')
  await click('Gather team (6)')
  await bubble.waitFor({state:'hidden'})
  await p.getByText('6/6 seated',{exact:true}).waitFor()
  assert.deepEqual(errors,[])
  assert.equal(JSON.parse(await read()).tasks.length,0)
  console.log('Two different speakers, wide and compact bubbles, unchanged team and six seats on recall passed.')
}finally{await closeFixture(app,directory)}
