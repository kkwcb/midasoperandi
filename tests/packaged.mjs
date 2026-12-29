// Launch the actual distributable from outside the checkout. No CLI, credentials
// or remote watches. The first local watch must make it to the team on disk.
import { _electron as electron } from 'playwright-core'
import { cp, mkdtemp, mkdir, readFile, realpath, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { closeFixture, offlineOptions } from './portable-electron.mjs'

const original=resolve('release','MidasOperandi-'+process.platform+'-'+process.arch)
// Exercise the desktop's exact file URL and authenticated command channel
// after a player moves the folder. Brackets and percent signs used to leave
// the app stuck at "Opening the lair" even though the page loaded.
const folder=await mkdtemp(resolve('release','Player [100%] '))
const mac=process.platform==='darwin'
const executablePath=join(folder,mac?'Midas Operandi.app/Contents/MacOS/Midas Operandi':
  process.platform==='win32'?'Midas Operandi.exe':'Midas Operandi')
const archive=join(folder,mac?'Midas Operandi.app/Contents/Resources/app.asar':'resources/app.asar')
const directory=await realpath(await mkdtemp(join(tmpdir(),'Subrosa packaged ')))
const options=offlineOptions(directory)
const allowMissingWebGL=process.argv.includes('--allow-missing-webgl')
let app
try {
  await cp(original,folder,{recursive:true,verbatimSymlinks:true})
  app=await electron.launch({...options,executablePath,cwd:directory})
  const p=await app.firstWindow({timeout:60_000})
  p.setDefaultTimeout(35_000)
  let pageErrors=0
  p.on('pageerror',()=>pageErrors++)
  await p.locator('.welcome').waitFor()
  const info=await app.evaluate(({app,BrowserWindow})=>{
    const prefs=BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences()
    return {
      packaged:app.isPackaged,archive:app.getAppPath(),profile:app.getPath('userData'),name:app.getName(),
      sandbox:prefs.sandbox && !app.commandLine.hasSwitch('no-sandbox'),
      isolated:prefs.contextIsolation && !prefs.nodeIntegration && !prefs.devTools,
    }
  })
  assert.ok(info.packaged && info.sandbox && info.isolated,'Expected an isolated packaged window')
  if(mac)assert.equal(info.name,'Midas Operandi','A new team should use the branded Keychain service')
  assert.equal(await realpath(info.archive),await realpath(archive))
  assert.equal(await realpath(info.profile),await realpath(join(directory,'desktop-data')))
  assert.deepEqual(await p.evaluate(()=>[
    location.protocol,navigator.onLine,typeof window.require,typeof window.process,typeof window.subrosaDesktop?.send,
  ]),['file:',false,'undefined','undefined','function'])
  assert.equal(await p.locator('.connection .Blocked').count(),1)
  assert.equal(await p.locator('.party button').count(),6)
  await p.locator('.brand svg').waitFor()
  assert.equal(await p.locator('.brand').textContent(),'Midas Operandi')
  await p.waitForFunction(()=>[...document.images].every(i=>i.complete && i.naturalWidth>0))

  const fallback=await p.locator('.renderer-error').count()
  if (fallback) {
    assert.ok(allowMissingWebGL,'The 3D view failed to initialize')
    const capable=await p.evaluate(()=>!!document.createElement('canvas').getContext('webgl2',{
      antialias:true,powerPreference:'high-performance',
    }))
    assert.equal(capable,false,'The game failed despite WebGL 2 support')
    console.log('WebGL 2 unavailable on this host. Testing the desktop controls without the 3D view.')
  } else {
    const canvas=await p.locator('.diorama canvas').evaluate(node=>{
      const gl=node.getContext('webgl2')
      return !!gl && !gl.isContextLost() && gl.drawingBufferWidth>0 && gl.drawingBufferHeight>0
    })
    assert.ok(canvas,'Missing 3D canvas')
  }
  if (!process.env.CI) {
    await mkdir('.qa/desktop',{recursive:true})
    await p.screenshot({path:'.qa/desktop/packaged-welcome.png'})
  }
  await p.getByRole('button',{name:'Start team pulse'}).click()
  await p.locator('.watch-history details').first().waitFor()
  await p.getByRole('button',{name:'Pause',exact:true}).click()
  await p.getByRole('button',{name:'Resume',exact:true}).waitFor()
  const team=JSON.parse(await readFile(join(directory,'team.json'),'utf8'))
  assert.equal(team.watches.length,1)
  assert.equal(team.watches[0].kind,'pulse')
  assert.ok(team.watches[0].checks>=1 && team.watches[0].paused)
  assert.equal(team.watches[0].error,'')
  assert.equal(await p.evaluate(()=>performance.getEntriesByType('resource').some(r=>/^https?:/.test(r.name))),false)
  assert.equal(pageErrors,0)
  console.log('Verified relocated packaged desktop, isolated profile, offline startup and local watch persistence.')
} finally {
  try { await closeFixture(app,directory) }
  finally { await rm(folder,{recursive:true,force:true,maxRetries:8,retryDelay:150}) }
}
