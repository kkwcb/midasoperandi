// Replace the OS directory picker with a temporary location. No account,
// user-selected directory, workspace content or system keychain is used.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { _electron as electron } from 'playwright-core'
import { closeFixture,offlineOptions } from './portable-electron.mjs'

const parent=await mkdtemp(join(tmpdir(),'Subrosa backup UI '))
const options=offlineOptions(join(parent,'team'))
let app
try{
  app=await electron.launch({...options,args:[...options.args,'.']})
  const p=await app.firstWindow({timeout:60000})
  p.setDefaultTimeout(12000)
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  const click=name=>p.getByRole('button',{name,exact:true}).click()
  await p.locator('.party button').first().waitFor()
  const picker=dir=>app.evaluate(({dialog},dir)=>{
    dialog.showOpenDialog=async()=>({canceled:!dir,filePaths:dir?[dir]:[]})
  },dir)
  await picker('')
  await click('Settings')
  await click('Choose backup location')
  await p.getByRole('button',{name:'Choose backup location'}).waitFor()
  assert.deepEqual(await readdir(parent),['team'])
  await picker(parent)
  await click('Choose backup location')
  const result=p.getByRole('status').filter({hasText:'RESTORE.txt'})
  await result.waitFor()
  const folder=(await readdir(parent)).find(name=>name.startsWith('Subrosa-'))
  assert(folder&&(await result.textContent()).includes(folder))
  const team=JSON.parse(await readFile(join(parent,folder,'team.json'),'utf8'))
  assert(team.agents.length===6&&team.hideFinances&&!team.write)
  await mkdir('.qa/desktop',{recursive:true})
  for(const [width,height] of [[1400,900],[800,600]]){
    await app.evaluate(({BrowserWindow},[w,h])=>BrowserWindow.getAllWindows()[0].setContentSize(w,h),[width,height])
    await p.waitForTimeout(150)
    assert(await result.evaluate(el=>el.getBoundingClientRect().bottom<=el.closest('.settings-scroll').getBoundingClientRect().bottom+1))
    await p.screenshot({path:'.qa/desktop/backup-'+width+'.png'})
  }
  await click('Done')
  await p.locator('.party button').first().waitFor()
  assert.deepEqual(errors,[])
  console.log('Desktop backup canceled cleanly and saved a separate private copy.')
}finally{await closeFixture(app,parent)}
