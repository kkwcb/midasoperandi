import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, Notification, safeStorage, shell, Tray } from 'electron'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, readFileSync, statSync } from 'node:fs'
import { delimiter, join, resolve } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { createVault, hasLegacyMacVault } from './vault.mjs'
import { createAlerts } from './alerts.mjs'
import { backgroundSession } from './background.mjs'
import { portraitEncoder } from '../server/portrait-stream.mjs'
import { writePrivateJSON } from '../server/store.mjs'
import { saveBackup } from '../server/backup.mjs'
import { xConfigured } from '../server/social.mjs'
import { Engine } from '../server/engine.mjs'
import { createOllama } from '../server/ollama.mjs'
import { marketFiles } from '../server/connections.mjs'
import { trainingOptions, trainingMarket } from '../server/training.mjs'
import { teamHome, claimTeam } from '../server/host.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const index=join(root,'dist','index.html')
const pageURL=pathToFileURL(index).href
// A rehearsal never opens or even probes the player's real team or credentials.
const training=process.argv.includes('--training')
const directory=training?mkdtempSync(join(tmpdir(),'subrosa-training-')):teamHome()
if(training){
  app.commandLine.appendSwitch('disable-background-networking')
  app.once('quit',()=>{
    try{rmSync(directory,{force:true,recursive:true,maxRetries:3})}catch{/* OS temp directory may retain locked cache files. */}
  })
}
// Electron takes the Keychain name before ready. Keep the same selection for
// every read and write in this process, even after removing the last key.
const product='Midas Operandi'
const legacyMac=!training&&hasLegacyMacVault(directory)
app.setName(process.platform==='linux'||legacyMac?'Subrosa':product)
if(process.platform==='win32')app.setAppUserModelId('local.subrosa.electron')
function brandNativeMenu(menu){
  for(const item of menu?.items||[]){
    if(item.label?.includes('Subrosa'))item.label=item.label.replaceAll('Subrosa',product)
    if(item.submenu)brandNativeMenu(item.submenu)
  }
}
function prepareProfile(){
  try{
    const profile=join(directory,'desktop-data')
    mkdirSync(profile,{recursive:true,mode:0o700})
    app.setPath('userData',profile)
    return true
  }catch{
    dialog.showErrorBox('Unable to open the team','Midas Operandi needs a writable desktop-data directory in your team folder. Check access and available space. Preserve your team files before trying again.')
    return false
  }
}
if(process.platform!=='win32')process.env.PATH=[process.env.PATH,join(homedir(),'.local','bin'),
  '/opt/homebrew/bin','/usr/local/bin',...(process.platform==='darwin'?['/Applications/Codex.app/Contents/Resources']:[])].join(delimiter)

let win,engine,release,marketRead,vault,practice,background
const alertPath=join(directory,'desktop-data','alerts.json')
let enabled=false,failed=false
if(!training){
  try {enabled=JSON.parse(readFileSync(alertPath,'utf8')).enabled===true}
  catch { /* A new or unreadable preference stays disabled. */ }
}
const alerts=createAlerts({Notification,window:()=>win,onFailure:()=>{failed=true}})
function desktopAlerts(payload){
  const supported=alerts.supported()
  if(payload&&Object.hasOwn(payload,'enabled')){
    if(typeof payload.enabled!=='boolean'||payload.enabled&&!supported)throw Error('Desktop notifications are unavailable.')
    try{writePrivateJSON(alertPath,{enabled:payload.enabled})}
    catch{throw Error('Unable to save desktop notification settings.')}
    enabled=payload.enabled
    failed=false
    if(!enabled)alerts.clear()
  }
  return {supported,enabled,failed}
}
function launchTraining(){
  if(training||practice)throw Error('A training lair is already open.')
  // Pass only operating system startup settings, never API tokens or the
  // real team's location. Run a separate instance with its own session.
  const env={}
  for(const key of ['HOME','USER','LANG','LC_ALL','TMPDIR','TEMP','TMP','PATH','DISPLAY','XAUTHORITY',
    'XDG_RUNTIME_DIR','WAYLAND_DISPLAY','DBUS_SESSION_BUS_ADDRESS','SystemRoot','SystemDrive','ComSpec',
    'PATHEXT','USERPROFILE','APPDATA','LOCALAPPDATA','ProgramFiles']){
    if(process.env[key]!==undefined)env[key]=process.env[key]
  }
  const args=[...(app.isPackaged?[]:[root]),'--training','--quiet-training']
  practice=spawn(process.execPath,args,{env,stdio:'ignore',windowsHide:true,cwd:tmpdir()})
  practice.unref()
  const failure=()=>{practice=null;send({error:'Could not start a training lair. Reopen Midas Operandi and try again.'})}
  practice.once('error',failure)
  practice.once('exit',code=>{if(code)failure();else practice=null})
}
const preferencePath=join(directory,'desktop-data','audio.json')
function musicSettings(payload) {
  let value=payload
  const defaults={music:training&&process.argv.includes('--quiet-training')?0:.18,effects:.65}
  if(!payload){
    try{value=JSON.parse(readFileSync(preferencePath,'utf8'))}catch{return defaults}
  }
  const {music,effects}=value||{}
  if(![music,effects].every(v=>Number.isFinite(v)&&v>=0&&v<=1))return defaults
  if(payload){
    try{writePrivateJSON(preferencePath,{music,effects})}
    catch{throw Error('Could not save audio preferences. Check the team folder.')}
  }
  return {music,effects}
}
const market=training?null:marketFiles(directory)
function connections(status){
  const files=market.state()
  return {...status,files,legacy:{x:xConfigured(directory),polymarket:files.active!=='off'}}
}
async function marketSnapshot(){
  return market.read(await vault.get('polymarket'))
}
let view={encode:portraitEncoder()}
function send(message,full=false) {
  if(message.notice)background?.record(message.notice)
  if(win && !win.isDestroyed() && win.webContents.getURL()===pageURL)
    win.webContents.send('subrosa:response',{...view.encode(message,full),background:!!background?.active})
  if(!training&&enabled&&!failed&&message.notice)alerts.deliver(message.notice.kind)
}
async function portrait(){
  const {filePaths,canceled}=await dialog.showOpenDialog(win,{title:'Choose a portrait',properties:['openFile'],
    filters:[{name:'Image',extensions:['png','jpg','jpeg','webp']}]})
  if(canceled)return null
  const file=filePaths[0]
  const info=statSync(file)
  if(!info.isFile()||info.size>16*1024*1024)throw Error()
  const image=nativeImage.createFromBuffer(readFileSync(file))
  const {width,height}=image.getSize(),size=Math.min(width,height)
  if(!size)throw Error()
  return image.crop({x:Math.floor((width-size)/2),y:Math.floor((height-size)/2),width:size,height:size})
    .resize({width:256,height:256,quality:'best'}).toDataURL()
}
let choosingBackup=false
async function backup(){
  if(choosingBackup)throw Error()
  choosingBackup=true
  try{
    const {filePaths,canceled}=await dialog.showOpenDialog(win,{
      title:'Choose a private location for your unencrypted team backup',
      buttonLabel:'Save private backup',properties:['openDirectory','createDirectory']
    })
    if(canceled||!filePaths.length)return null
    return saveBackup(engine.store,filePaths[0])
  }finally{choosingBackup=false}
}
async function dispatch(event, request) {
  if(!engine || event.sender!==win?.webContents || event.senderFrame!==event.sender.mainFrame ||
      event.senderFrame?.url!==pageURL || typeof request?.id!=='string'||typeof request?.action!=='string')return
  const {id,action,payload}=request
  const origin=view
  function reply(message,full=false){
    if(origin===view)return send(message,full)
    // A picker or vault prompt can outlive the requesting document. A new
    // page can see committed changes but never the previous command's reply.
    if(engine&&message.state)send({state:engine.snapshot()})
  }
  try{
    if(action==='financePrivacy'){
      const response=await engine.request(action,payload)
      marketRead=null
      return reply({id,...response})
    }
    if(action==='markets'&&(background?.active||engine.store.data.hideFinances===true))return reply({id,result:{masked:true}})
    if(action==='openTraining'){
      launchTraining()
      return reply({id,result:true})
    }
    if(training){
      if(action==='markets')return reply({id,result:trainingMarket()})
      if(['marketSource','connections','connectService','forgetService','showWorkspace','portrait','desktopAlerts','teamBackup'].includes(action))
        throw Error('Accounts and personal files are unavailable during training.')
    }
    if(action==='desktopAlerts')return reply({id,result:desktopAlerts(payload)})
    if(action==='runInBackground'){
      if(training)throw Error('Finish training before using background mode.')
      return reply({id,result:background.hide()})
    }
    if(action==='audioGet'||action==='audioSet')
      return reply({id,result:musicSettings(action==='audioSet'?payload:undefined)})
    if(action==='marketSource'){
      market.select(payload?.source)
      marketRead=null
      return reply({id,result:connections(await vault.status())})
    }
    if(action==='connections')return reply({id,result:connections(await vault.status())})
    if(action==='connectService'||action==='forgetService'){
      const provider=payload?.provider
      if(provider==='polymarket'&&action==='forgetService')market.select('off')
      const change=()=>action==='connectService'?vault.save(provider,payload.credentials):vault.remove(provider)
      const result=provider==='x'?await engine.desk.changeXCredentials(change):await change()
      if(provider==='polymarket')marketRead=null
      return reply({id,result:connections(result),state:engine.snapshot()})
    }
    if(action==='showWorkspace'){
      if(await shell.openPath(engine.store.workspace))throw Error()
      return reply({id,result:true})
    }
    if(action==='portrait')return reply({id,result:await portrait()})
    if(action==='teamBackup')return reply({id,result:await backup()})
    if(action==='markets'){
      const pending=marketRead??=marketSnapshot()
      try{
        const result=await pending
        return reply({id,result:marketRead===pending?result:{disconnected:true}})
      }finally{if(marketRead===pending)marketRead=null}
    }
    reply({id,...await engine.request(action,payload)},action==='get')
  }catch(error){
    const message=({portrait:'Could not read that image. Try a smaller PNG or JPEG.',
      teamBackup:'Could not save the backup. Choose a writable location outside your team folder and check free space.',
      showWorkspace:'Cannot open the team workspace.',markets:'Unable to refresh the trading board.'})[action]
    reply({id,error:message||error.message||'Request failed.'})
  }
}

async function start(){
  await app.whenReady()
  app.setAboutPanelOptions({applicationName:product})
  if(legacyMac)brandNativeMenu(Menu.getApplicationMenu())
  try {
    release=claimTeam(directory)
    if(!training)vault=createVault({directory,safeStorage,legacyMac})
    const backend=training?trainingOptions():{localAI:createOllama(),watchOptions:{credential:provider=>vault.get(provider)}}
    engine=new Engine({directory,send,travelMs:2600,...backend})
  } catch (error) {
    const storage=/^(Unsupported or damaged team|Invalid saved watches|Team file missing)/.test(error.message)
    dialog.showErrorBox('Unable to open the team',storage?
      'Midas Operandi could not safely open the saved team. Preserve the team folder and review the saved files before restoring a backup.':
      'Close other copies of Midas Operandi, then check the team folder and try again.')
    return app.quit()
  }
  win=new BrowserWindow({
    ...(process.platform==='darwin'?{}:{icon:join(root,'dist','subrosa.png')}),
    title:product,width:1400,height:900,minWidth:800,minHeight:600,useContentSize:true,
    backgroundColor:'#0c1123',show:false,autoHideMenuBar:true,
    webPreferences:{preload:resolve(root,'desktop','preload.cjs'),contextIsolation:true,sandbox:true,
      nodeIntegration:false,webSecurity:true,webviewTag:false,partition:'subrosa-session',
      autoplayPolicy:'no-user-gesture-required',devTools:!app.isPackaged}
  })
  win.removeMenu()
  const size=process.platform==='darwin'?18:24
  background=backgroundSession({
    window:win,Tray,Menu,quit:()=>app.quit(),
    team:()=>engine.store.data,
    onReturn:away=>send({state:engine.snapshot(),away}),
    icon:()=>nativeImage.createFromPath(join(root,'dist','subrosa.png')).resize({width:size,height:size})
  })
  const web=win.webContents
  web.on('did-start-loading',()=>{view={encode:portraitEncoder()}})
  if(training){
    web.on('page-title-updated',event=>event.preventDefault())
    win.setTitle('Midas Operandi · Training lair · Sample data')
    web.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},
      (_details,reply)=>reply({cancel:true}))
  }
  web.setWindowOpenHandler(()=>({action:'deny'}))
  web.on('will-navigate',event=>event.preventDefault())
  web.on('will-attach-webview',event=>event.preventDefault())
  web.session.setPermissionRequestHandler((_wc,_name,reply)=>reply(false))
  web.session.setPermissionCheckHandler(()=>false)
  web.session.on('will-download',event=>event.preventDefault())
  ipcMain.on('subrosa:command',dispatch)
  win.once('ready-to-show',()=>win.show())
  win.on('closed',()=>{win=null;app.quit()})
  // Use the same canonical local URL as the strict IPC origin check. loadFile
  // escapes some directory names differently, including brackets and %.
  await win.loadURL(pageURL)
}
if(!prepareProfile()||!app.requestSingleInstanceLock())app.quit()
else {
  app.on('second-instance',()=>background?.show())
  app.on('activate',()=>{if(background?.active)background.show()})
  app.once('before-quit',()=>{
    alerts.clear()
    background?.clear()
    try{engine?.close()}finally{release?.();engine=null}
  })
  start().catch(()=>{dialog.showErrorBox('Midas Operandi','Unable to load the game. Check the desktop build.');app.quit()})
}
