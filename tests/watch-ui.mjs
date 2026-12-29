// Real keyboard events and watch commands in a disposable, offline rehearsal.
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron } from 'playwright-core'
import { closeFixture, offlineOptions } from './portable-electron.mjs'

const directory=await mkdtemp(join(tmpdir(),'subrosa-watch-'))
const options=offlineOptions(directory)
const errors=[]
let app,p
const button=name=>p.getByRole('button',{name,exact:true})
const click=name=>button(name).click()
const key=k=>p.keyboard.press(k)
const focused=async node=>assert(await node.evaluate(el=>document.activeElement===el))
const hidden=node=>node.waitFor({state:'hidden'})
async function inspectDraft(field,typed){
  const guard=p.locator('dialog.discard-draft[open]')
  await field.fill(typed)
  await key('Escape')
  await guard.waitFor()
  await focused(button('Keep editing'))
  await key('Escape')
  await hidden(guard)
  await focused(field)
  assert.equal(await field.inputValue(),typed)
  await key('Escape')
  await click('Discard draft')
  await hidden(field)
}
try{
  app=await electron.launch({...options,args:[...options.args,'.','--training','--quiet-training']})
  p=await app.firstWindow()
  p.setDefaultTimeout(15000)
  p.on('pageerror',e=>errors.push(e.message))
  await p.locator('.training').waitFor()
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(800,600))
  await p.locator('.party button').first().click()
  const rooms=p.locator('.room-pick')
  await rooms.focus()
  await key('Enter')
  await key('Tab')
  await focused(p.locator('.room-list button').first())
  await key('Escape')
  await hidden(p.locator('.room-list'))
  await focused(rooms)
  await p.locator('.inspector').waitFor()

  const instructions=p.locator('#task-instructions')
  await click('Assign task')
  await instructions.focus()
  await key('Escape')
  await hidden(instructions)
  await click('Assign task')
  await inspectDraft(instructions,'Prepare a rehearsal summary')
  await click('Watches')
  const weather=p.locator('.source-tile').filter({hasText:'Weather'})
  await weather.click()
  await inspectDraft(p.locator('.watch-create input[type=text]'),'Training town')

  await click('Start team pulse')
  await p.locator('.watch-history details').first().waitFor()
  await click('Follow Vega')
  await click('Back to Team pulse')
  await click('Pause')
  await click('Back to watches')
  await click('Add watch')
  await weather.click()
  await p.getByLabel('Stop after').fill('1')
  await click('Start watch')
  const recap=p.getByRole('region',{name:'Watch recap'})
  await recap.waitFor()
  assert.deepEqual(await recap.locator('.watch-totals b').allTextContents(),['1','0','0'])
  assert(await button('Resume').isDisabled())
  assert(await button('Check now').isDisabled())
  // The same operative owns both checks. Return to the originating report.
  await click('Follow Vega')
  await click('Back to Weather')
  await recap.waitFor()
  await click('Draft follow-up')
  assert.match(await instructions.inputValue(),/Temperature in °F = 68/)
  await key('Escape')
  await hidden(instructions)
  assert.deepEqual(errors,[])
  console.log('Watch follow, recap, keyboard focus and draft protection passed.')
}finally{await closeFixture(app,directory)}
