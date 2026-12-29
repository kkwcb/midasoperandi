// Five local, synthetic missions. Verify recognition after reopening a team
// and check the selected final report without changing the system clipboard.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { _electron as electron } from 'playwright-core'
import { Engine } from '../server/engine.mjs'
import { closeFixture, offlineOptions } from './portable-electron.mjs'

const directory=await mkdtemp(join(tmpdir(),'Subrosa service records '))
const opts=offlineOptions(directory)
const reply='The relay is back online. All three listening posts checked in.\n\nNext shift\n• Review the overnight log with Vega.\n• Give Atlas a copy of the map.'
const run=async()=>({reply,memory:'',handoffTo:'',handoffNote:'',permissionRequest:''})
const errors=[]
let app
try{
  const engine=new Engine({directory,probe:async()=>({available:true}),run})
  try{
    const {state:{agents}}=await engine.request('get')
    engine.change(data=>{data.onboarding=false;data.hideFinances=true})
    for(const title of ['Check the gate','Survey the island','Count the sharks','Audit the decoys'])
      await engine.request('assign',{agentId:agents[0].id,title})
    await engine.request('assign',{agentId:agents[0].id,nextAgentId:agents[1].id,title:'Inspect the midnight relay'})
    for(let i=0;i<500&&engine.store.data.jobs.length;i++)await wait(10)
    assert(engine.store.data.tasks.every(t=>t.status==='Done'))
  }finally{engine.close()}
  await mkdir('.qa/desktop',{recursive:true})
  app=await electron.launch({...opts,args:[...opts.args,'.']})
  const page=await app.firstWindow({timeout:60000})
  page.setDefaultTimeout(11000)
  page.on('pageerror',e=>errors.push(e.message))
  const click=name=>page.getByRole('button',{name,exact:true}).click()
  const shot=name=>page.screenshot({path:'.qa/desktop/'+name+'.png'})
  for(const [width,height] of [[1400,900],[800,600]]){
    await app.evaluate(({BrowserWindow},[w,h])=>BrowserWindow.getAllWindows()[0].setContentSize(w,h),[width,height])
    await page.locator('.party button').first().waitFor()
    for(const [agent,count] of [['Vega',3],['Cipher',2],['Nova',0]]){
      await page.locator('.party').getByRole('button',{name:agent,exact:true}).click()
      if(count)await click('View service record')
      else await click('Profile')
      await page.locator('.service-record').waitFor()
      assert.equal(await page.locator('.service-record li.earned').count(),count)
      assert(await page.locator('.details,.profile-actions,.profile-actions button').evaluateAll(
        nodes=>nodes.every(el=>el.scrollWidth<=el.clientWidth+1)))
      if(count){
        await page.waitForFunction(()=>document.activeElement.matches('.service-record'))
        await page.waitForTimeout(420)
        assert(await page.locator('.service-record').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
        if(agent==='Vega')await shot('service-'+width)
      }
      await click('Close panel')
    }
    await page.locator('header nav button').filter({hasText:'Missions'}).click()
    await page.locator('.final-report').waitFor()
    assert.match(await page.locator('.report-team').textContent(),/Vega, Cipher/)
    await shot('final-report-'+width)
    await click('Select text')
    assert.equal(await page.evaluate(()=>getSelection().toString()),reply)
    await page.locator('.history summary').click()
    assert(await page.locator('.event').first().isVisible())
    assert(await page.locator('.task-content').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
    await page.locator('header nav button').filter({hasText:'Lair'}).click()
    assert.deepEqual(errors,[])
  }
  console.log('Service medals, teamwork, final report, exact text selection and mission log passed.')
}finally{await closeFixture(app,directory)}
