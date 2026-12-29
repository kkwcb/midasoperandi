// Check the real desktop IPC stream with two local schedules due together.
import assert from 'node:assert/strict'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron } from 'playwright-core'
import { Engine } from '../server/engine.mjs'
import { closeFixture,offlineOptions } from './portable-electron.mjs'

const directory=await mkdtemp(join(tmpdir(),'Subrosa alert test '))
const opts=offlineOptions(directory)
const avatar='data:image/png;base64,'+(await readFile('dist/subrosa.png')).toString('base64')
const errors=[]
let app
try{
  const engine=new Engine({directory,probe:async()=>({available:false})})
  try{
    const {state:{agents}}=await engine.request('get')
    await engine.request('watchStart',{kind:'pulse',agentId:agents[0].id,every:15})
    await engine.request('watchStart',{kind:'workspace',agentId:agents[1].id,every:60})
    engine.change(data=>{
      data.onboarding=false
      data.hideFinances=true
      data.agents[0].avatar=avatar
      for(const w of data.watches){
        w.nextAt=Date.now()+3500
        w.latest={title:'Fixture',value:'1',metric:1,latestId:'1/0/0/0',
          detail:'Offline baseline',asOf:new Date().toISOString(),source:'Sample'}
      }
    })
  }finally{engine.close()}
  app=await electron.launch({...opts,args:[...opts.args,'.']})
  const p=await app.firstWindow({timeout:60000})
  p.setDefaultTimeout(12000)
  p.on('pageerror',e=>errors.push(e.message))
  const portrait=p.locator('.party .portrait img').first()
  async function verify(){
    assert.equal(await portrait.getAttribute('src'),avatar)
    assert(await portrait.evaluate(async img=>{await img.decode();return img.naturalWidth>0}))
    assert.deepEqual(errors,[])
  }
  await verify()
  const review=p.getByRole('button',{name:'Review watch alerts'})
  await review.waitFor()
  assert.match(await review.textContent(),/2 watch alerts/)
  await verify()
  await review.click()
  await p.getByText('2 unread',{exact:true}).waitFor()
  assert.equal(await p.locator('.watch-event.unread').count(),2)
  await p.getByRole('button',{name:'Mark all read'}).click()
  await p.getByText('All caught up',{exact:true}).waitFor()
  // A canceled directory picker can return after a document reload. Its
  // response must not reach a later instance even with the same request id.
  await app.evaluate(({dialog})=>{
    dialog.showOpenDialog=()=>new Promise(resolve=>{
      globalThis.finishPicker=()=>resolve({canceled:true,filePaths:[]})
    })
  })
  await p.evaluate(()=>window.subrosaDesktop.send({id:'reused',action:'teamBackup'}))
  assert(await app.evaluate(()=>typeof globalThis.finishPicker==='function'))
  await p.reload()
  await verify()
  await p.evaluate(()=>{
    window.responses=[]
    window.subrosaDesktop.receive(m=>{if(m.id==='reused')window.responses.push(m.result)})
  })
  await app.evaluate(()=>globalThis.finishPicker())
  await p.evaluate(()=>window.subrosaDesktop.send({id:'reused',action:'audioGet'}))
  await p.waitForFunction(()=>window.responses.some(r=>Number.isFinite(r?.music)))
  assert.equal(await p.evaluate(()=>window.responses.length),1)
  const state=JSON.parse(await readFile(join(directory,'team.json'),'utf8'))
  assert(state.watches.every(w=>w.checks===1&&!w.unread&&w.history[0].alert))
  assert.equal(state.agents[0].avatar,avatar)
  console.log('Both alerts, one notice, mark read, custom portraits and reload passed.')
}finally{await closeFixture(app,directory)}
