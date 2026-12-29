// Exercise a fresh window, including progress during replay and while the
// market data is hidden. No player accounts, credentials or CLI are used.
import assert from 'node:assert/strict'
import { mkdtemp, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { _electron as electron } from 'playwright-core'
import { closeFixture, offlineOptions } from './portable-electron.mjs'

const directory=await mkdtemp(join(tmpdir(),'subrosa-guide-'))
const options=offlineOptions(directory)
const errors=[]
let app,p
const click=name=>p.getByRole('button',{name,exact:true}).click()
const step=name=>p.locator('.training .welcome-link').filter({hasText:name}).click()
const waitFor=text=>p.getByText(text,{exact:true}).first().waitFor()
async function launch(){
  app=await electron.launch({...options,args:[...options.args,'.','--training','--quiet-training']})
  p=await app.firstWindow()
  p.setDefaultTimeout(18000)
  p.on('pageerror',error=>errors.push(error.message))
  await p.locator('.training').waitFor()
}
async function progress(count){
  const meter=p.getByRole('progressbar',{name:'Exercises completed'})
  await waitFor(count+' of 4 complete')
  assert.equal(await meter.getAttribute('aria-valuenow'),String(count))
  assert.equal(await p.locator('.training-check').count(),count)
  assert.equal(await p.locator('.training-meter .earned').count(),count)
}
async function inspect(count){
  for(const size of [[1400,900],[800,600]]){
    await app.evaluate(({BrowserWindow},dims)=>BrowserWindow.getAllWindows()[0].setContentSize(...dims),size)
    await p.waitForTimeout(300)
    await progress(count)
    const drawer=p.locator('.training')
    const results=await drawer.evaluate(node=>[innerWidth,innerHeight,node.scrollHeight-node.clientHeight,node.scrollWidth-node.clientWidth])
    assert.deepEqual(results,[...size,0,0])
    await drawer.screenshot({path:'.qa/training/guide-'+count+'-'+size[0]+'.png'})
  }
}
try{
  await launch()
  await inspect(0)
  await click('Settings')
  await p.getByLabel('Hide balances and trades').check()
  await click('Done')
  await click('Expand funding board')
  await waitFor('Balances and trades hidden')
  await click('Close board')
  await progress(0)
  await step('Inspect the trading desk')
  await p.locator('.trading-room').waitFor()
  await click('Training guide')
  await progress(0)
  await click('Expand funding board')
  await click('Show balances and trades')
  await p.locator('.ledger .wallet-balance').filter({hasText:'651,380'}).waitFor()
  await click('Close board')
  await progress(1)
  await step('Trigger a weather alert')
  await waitFor('68°F')
  await click('Training guide')
  await progress(1)
  await step('Trigger a weather alert')
  await click('Check now')
  await waitFor('71°F')
  // The exercise should stay complete even when the player removes this
  // watch before revisiting the guide, then starts the exercise again.
  await click('Remove watch')
  await p.locator('.watch-confirm .primary').click()
  await p.locator('.watch-history').waitFor({state:'hidden'})
  await click('Training guide')
  await progress(2)
  await step('Trigger a weather alert')
  await waitFor('68°F')
  await click('Training guide')
  await progress(2)
  await click('Start training mission')
  await waitFor('Review request')
  await progress(2)
  await click('Review request')
  await click('Allow once')
  await p.locator('.task-list button').filter({hasText:'Done'}).waitFor()
  await click('Training guide')
  await inspect(3)
  await click('Replay')
  await waitFor('Review request')
  await progress(3)
  await click('Review request')
  assert.equal(await p.locator('.task-list button').count(),2)
  await click('Deny')
  await click('Training guide')
  await step('Run a security drill')
  await p.locator('.staff-row').filter({hasText:'Rook'}).getByText('Mark').click()
  await click('Cancel')
  await click('Training guide')
  await progress(3)
  await step('Run a security drill')
  await p.locator('.staff-row').filter({hasText:'Rook'}).getByText('Mark').click()
  await click('Confirm termination')
  await click('Training guide')
  await inspect(4)
  const flags=await p.evaluate(()=>[sessionStorage,localStorage].map(store=>
    Object.entries(store).filter(([key])=>key.startsWith('subrosa:training:')).map(([,value])=>value)))
  assert.deepEqual(flags,[['1','1','1'],[]])
  await app.close()
  app=null
  await launch()
  await progress(0)
  assert.deepEqual(await readdir(directory),[])
  assert.deepEqual(errors,[])
  console.log('Passed guide progress, hidden ledger, alert and handoff replay, security drill and clean restart.')
} finally {
  await closeFixture(app,directory)
}
