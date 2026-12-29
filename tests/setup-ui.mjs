import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join,resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { closeFixture, offlineOptions } from './portable-electron.mjs'

const directory=await mkdtemp(join(tmpdir(),'Subrosa setup '))
const options=offlineOptions(directory)
const sample=join(directory,'scratch')
const packaged=process.argv.includes('--packaged')
const base=resolve('release','MidasOperandi-'+process.platform+'-'+process.arch)
const file=process.platform==='darwin'?'Midas Operandi.app/Contents/MacOS/Midas Operandi':process.platform==='win32'?'Midas Operandi.exe':'Midas Operandi'
const errors=[]
let app,p
const shot=name=>p.screenshot({path:'.qa/desktop/'+name+'.png'})
const click=name=>p.getByRole('button',{name,exact:true}).click()
const read=async()=>JSON.parse(await readFile(join(directory,'team.json'),'utf8'))
const resize=async(w,h)=>{
  await app.evaluate(({BrowserWindow},[w,h])=>BrowserWindow.getAllWindows()[0].setContentSize(w,h),[w,h])
  await p.waitForTimeout(300)
}
async function child(){
  // Capture only the single training process created by this disposable
  // instance. The test disposes of it even if a later assertion fails.
  await app.evaluate(()=>{
    const proto=process.getBuiltinModule('node:child_process').ChildProcess.prototype
    const spawn=proto.spawn
    proto.spawn=function(args){
      const value=spawn.call(this,args)
      if(args.args.includes('--training')){
        globalThis.scratchInstance=this
        proto.spawn=spawn
      }
      return value
    }
  })
  await click('Open training lair')
  for(let i=0;i<120;i++){
    const name=(await readdir(sample)).find(n=>n.startsWith('subrosa-training-'))
    if(name){
      const profile=await readFile(join(sample,name,'team.json'),'utf8').catch(()=>'')
      if(profile&&JSON.parse(profile).onboarding===false){
        assert.equal(await app.evaluate(()=>globalThis.scratchInstance?.exitCode===null),true)
        const other=JSON.parse(profile)
        assert.equal(other.agents.length,6)
        assert.notEqual(other.agents[0].id,(await read()).agents[0].id)
        return
      }
    }
    await delay(200)
  }
  assert.fail('No independent training session started')
}
try{
  await mkdir('.qa/desktop',{recursive:true})
  await mkdir(sample)
  Object.assign(options.env,{TMPDIR:sample,TEMP:sample,TMP:sample})
  app=await electron.launch({...options,...(packaged?{executablePath:join(base,file),cwd:directory}:
    {args:[...options.args,'.']})})
  p=await app.firstWindow({timeout:60000})
  p.setDefaultTimeout(12500)
  p.on('pageerror',error=>errors.push(error.message))
  await p.locator('.welcome').waitFor()
  await resize(1400,900)
  assert.equal(await p.locator('.welcome .primary').innerText(),'Open training lair')
  await shot('welcome-updated')
  await resize(800,600)
  assert.ok(await p.locator('.welcome').evaluate(el=>el.scrollHeight<=el.clientHeight+1))
  await shot('welcome-compact')
  await click('Meet Cipher')
  assert.equal(await p.locator('.identity h1').textContent(),'Cipher')
  const rejected=await p.locator('.composer textarea').evaluate(field=>{
    const transfer=new DataTransfer()
    transfer.setData('text/plain','ghp_'+'z'.repeat(30))
    return !field.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:transfer}))
  })
  assert.equal(rejected,true)
  await p.locator('.alert').filter({hasText:'Manage integrations'}).waitFor()
  await shot('key-warning')
  assert.equal(await p.locator('.composer textarea').inputValue(),'')
  await click('Dismiss')
  await click('Settings')
  assert.match(await p.locator('.check-result').textContent(),/CLI was not found/)
  assert.match(await p.locator('.codex-steps').textContent(),/codex login/)
  // Change only the isolated local setting while the team is idle. No
  // operating system notification is emitted or permission requested.
  const alerts=p.getByLabel('Show desktop alerts in the background')
  assert.equal(await alerts.isChecked(),false)
  if(await app.evaluate(({Notification})=>Notification.isSupported())){
    await alerts.check()
    await p.waitForFunction(()=>Array.from(document.querySelectorAll('label')).find(el=>
      el.innerText.includes('Show desktop alerts')).querySelector('input').checked)
    const prefs=async()=>JSON.parse(await readFile(join(directory,'desktop-data','alerts.json'),'utf8'))
    assert.deepEqual(await prefs(),{enabled:true})
    await alerts.uncheck()
    await p.waitForFunction(()=>!Array.from(document.querySelectorAll('label')).find(el=>
      el.innerText.includes('Show desktop alerts')).querySelector('input').checked)
    assert.deepEqual(await prefs(),{enabled:false})
  }
  assert.ok(await p.locator('.settings-dialog').evaluate(el=>el.scrollHeight<=el.clientHeight+1))
  await click('Quick start')
  await click('Explore the lair')
  await p.keyboard.press(process.platform==='darwin'?'Meta+k':'Control+k')
  const search=p.getByRole('combobox',{name:'Search commands'})
  await search.fill('Set a reminder')
  await search.press('Enter')
  assert.equal(await p.getByLabel('Remind every').inputValue(),'900')
  assert.equal(await p.getByLabel('Stop after').inputValue(),'1')
  await click('Close panel')
  assert.equal((await read()).watches?.length||0,0)
  await click('Cipher')
  await click('Duties')
  await click('Assign a watch')
  await click('Start team pulse')
  await p.locator('.watch-history details').first().waitFor()
  const {watches,agents}=await read()
  assert.equal(watches[0].agentId,agents[1].id)
  await p.locator('.watch-agent').click()
  await click('Duties')
  await resize(800,600)
  await shot('agent-duties')
  await p.locator('.duty-link').click()
  await click('Edit watch')
  await p.getByLabel('Checks left').fill('3')
  await click('Save changes')
  await p.getByText('3 checks left',{exact:true}).waitFor()
  await click('Manage integrations')
  await p.locator('.integration-sources li').first().waitFor()
  assert.equal(await p.locator('#integration-service').textContent(),'No key needed')
  assert.equal(await p.locator('.integration-sources b').first().textContent(),'Team pulse')
  assert.equal(await p.locator('.integration-sources b').filter({hasText:'Reminder'}).count(),1)
  assert.ok(await p.locator('.connections-dialog').evaluate(el=>el.scrollHeight<=el.clientHeight+1))
  assert.ok(await p.locator('.integration-detail').evaluate(el=>el.scrollHeight<=el.clientHeight+1))
  await shot('sources-small')
  await p.locator('.integration-sources button').filter({hasText:'Team pulse'}).click()
  await p.locator('.watch-history details').first().waitFor()
  await resize(1400,900)
  await click('Manage integrations')
  await click('No key needed')
  await p.waitForTimeout(250)
  await shot('sources')
  await p.locator('.integration-sources button').filter({hasText:'Exchange rates'}).click()
  assert.equal(await p.locator('.watch-create input[type=text]').inputValue(),'EUR/USD')
  assert.equal((await read()).watches.length,1)
  await click('Close panel')
  await click('Big Boss')
  await p.locator('.office-desk').waitFor()
  await p.waitForTimeout(550)
  await shot('office')
  await resize(800,600)
  await shot('office-small')
  await click('Schedule briefing')
  assert.equal(await p.getByLabel('Daily time').inputValue(),'09:00')
  await click('Start watch')
  await p.getByText('Daily at 09:00').waitFor()
  await click('Check now')
  await p.locator('.watch-history details').first().waitFor()
  const brief=(await read()).watches.find(w=>w.kind==='brief')
  assert.equal(brief.latest.value,'All clear')
  assert.equal(brief.latest.source,'Local team records')
  await shot('briefing-small')
  await resize(1400,900)
  await click('Close panel')
  await click('Command menu')
  await p.getByLabel('Search commands').fill('CEO office')
  await p.keyboard.press('Enter')
  await p.locator('.office-desk').waitFor()
  await p.locator('.office-staff button').filter({hasText:'Nova'}).click()
  await p.locator('.identity h1').filter({hasText:'Nova'}).waitFor()
  await click('Settings')
  await click('Quick start')
  await child()
  assert.equal((await read()).watches.length,2)
  assert.deepEqual(errors,[])
  console.log('Passed assignment from agent, integrations shortcuts, compact editing and separate training launch.')
} catch (error) {
  if(p&&!p.isClosed())await shot('setup-failure')
  throw error
} finally {
  if(app)await app.evaluate(async()=>{
    const instance=globalThis.scratchInstance
    if(instance?.exitCode===null){
      await new Promise(resolve=>{
        instance.once('exit',resolve)
        instance.kill()
        setTimeout(resolve,3000).unref()
      })
    }
  }).catch(()=>{})
  await closeFixture(app,directory)
}
