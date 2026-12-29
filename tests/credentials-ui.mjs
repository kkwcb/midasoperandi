// Mac desktop and a disposable mock keychain. Validate the actual safeStorage
// adapter and form without touching a real credential or account.
import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readdir } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { closeFixture, offlineOptions } from './portable-electron.mjs'

if(process.platform!=='darwin'){
  console.log('This test uses the macOS mock keychain. Use tests/vault.test.mjs on other systems.')
  process.exit(0)
}
const home=await mkdtemp(join(tmpdir(),'Subrosa credentials fixture '))
const options=offlineOptions(home)
const executablePath=resolve('release','MidasOperandi-darwin-'+process.arch,'Midas Operandi.app/Contents/MacOS/Midas Operandi')
const vault=join(home,'vault','integrations-midas.bin')
const generated=()=>['ghp',randomBytes(20).toString('hex')].join('_')
const first=generated(),second=generated(),sampleX=randomBytes(22).toString('hex')
let app,p
const errors=[]
const click=name=>p.getByRole('button',{name,exact:true}).click()
const verify=async()=>{
  const team=await readFile(join(home,'team.json'),'utf8')
  const text=await p.evaluate(()=>document.body.innerText)
  for(const value of [first,second,sampleX]){
    assert.ok(!team.includes(value)&&!text.includes(value),'A test value escaped secure storage.')
    if((await readdir(join(home,'vault'))).length)assert.ok(!(await readFile(vault)).includes(value))
  }
  assert.equal(await p.locator('.integration-form input').evaluateAll(inputs=>inputs.every(i=>!i.value)),true)
  assert.deepEqual(errors,[])
}
async function launch(capture=false){
  app=await electron.launch(process.argv.includes('--packaged')?{...options,executablePath}:{...options,args:[...options.args,'.']})
  p=await app.firstWindow({timeout:50000})
  p.setDefaultTimeout(12000)
  p.on('pageerror',()=>errors.push('Renderer error'))
  await p.locator('.party button').first().waitFor()
  assert(await app.evaluate(({app})=>app.commandLine.hasSwitch('use-mock-keychain')))
  assert.equal(await app.evaluate(({app})=>app.getName()),'Midas Operandi')
  await click('Settings')
  await click('Manage integrations')
  assert.equal(await p.locator('.integration-form').count(),0)
  await click('Polymarket US')
  await p.getByText('Checking secure storage…').waitFor({state:'hidden'})
  await p.locator('.integration-detail input[type=password],.integration-detail [role=status]').first().waitFor()
  const available=await p.locator('.integration-detail input[type=password]').count()
  if(!available)throw Error('Mock keychain was not available.')
  await p.waitForTimeout(300)
  if(capture)await p.screenshot({path:'.qa/desktop/key-setup.png'})
  await click('GitHub')
}
try{
  await mkdir('.qa/desktop',{recursive:true})
  await launch(true)
  const token=p.locator('.integration-form input')
  await token.fill(first)
  await click('Save securely')
  await p.getByText('Credentials saved.').waitFor()
  await verify()
  await app.close()
  app=null
  await launch()
  await p.getByText('Saved on this device').waitFor()
  await verify()
  await click('Replace')
  const input=p.locator('.integration-form input')
  assert.equal(await input.inputValue(),'')
  await input.fill(second)
  await click('Save replacement')
  await p.getByText('Credentials saved.').waitFor()
  await verify()
  await click('Remove')
  await click('Cancel')
  await click('Remove')
  await click('Confirm removal')
  await p.getByText('Removed from secure storage.').waitFor()
  await verify()
  assert.equal((await readdir(join(home,'vault'))).length,0)
  // No Start watch click. Exercise consent changes before any paid read.
  await click('X / Twitter')
  await input.fill(sampleX)
  await click('Save securely')
  await p.getByText('Credentials saved.').waitFor()
  await verify()
  await click('Set up watch')
  const consent=p.locator('.watch-consent input')
  const start=p.getByRole('button',{name:'Start watch',exact:true})
  await p.getByText('Manage X credentials',{exact:true}).waitFor()
  assert(await start.isDisabled())
  await consent.check()
  assert(await start.isEnabled())
  await p.getByLabel('Public handle').fill('@sample')
  assert(!await consent.isChecked())
  await consent.check()
  await click('Manage X credentials')
  await p.getByText('Saved on this device').waitFor()
  await p.locator('dialog').getByRole('button',{name:'Close',exact:true}).click()
  await p.getByText('Manage X credentials',{exact:true}).waitFor()
  assert(!await consent.isChecked())
  assert(await start.isDisabled())
  await click('Manage X credentials')
  await click('Remove')
  await click('Confirm removal')
  await p.getByText('Removed from secure storage.').waitFor()
  await p.locator('dialog').getByRole('button',{name:'Close',exact:true}).click()
  await p.getByText('Connect an X bearer token before starting paid reads.').waitFor()
  assert(await consent.isDisabled())
  assert(await start.isDisabled())
  assert.equal(JSON.parse(await readFile(join(home,'team.json'),'utf8')).watches?.length||0,0)
  assert.equal((await readdir(join(home,'vault'))).length,0)
  await verify()
  console.log('Passed isolated safeStorage form, saved flags across restart, replacement, removal and secret omission.')
}finally{
  await closeFixture(app,home)
}
