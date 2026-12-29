import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { backgroundSession,trackBackground } from '../desktop/background.mjs'

function setup({muted=false,platform='win32',fail=false,team,onReturn}={}){
  const trays=[]
  class Tray extends EventEmitter{
    constructor(){super();trays.push(this)}
    setToolTip(text){this.tip=text}
    setContextMenu(menu){
      if(fail)throw Error('No tray')
      this.menu=menu
    }
    destroy(){this.destroyed=true}
  }
  const window=new EventEmitter()
  Object.assign(window,{
    visible:true,focused:true,quits:0,
    isDestroyed:()=>false,isVisible:()=>window.visible,isMinimized:()=>false,
    show(){this.visible=true;this.emit('show')},
    hide(){this.visible=false;this.focused=false},
    focus(){this.focused=true},
    webContents:{isAudioMuted:()=>muted,setAudioMuted:value=>{muted=value}}
  })
  const background=backgroundSession({window,Tray,Menu:{buildFromTemplate:menu=>menu},platform,team,onReturn,
    icon:()=>({}),quit:()=>window.quits++})
  return {background,window,trays}
}

test('background work is session-only, restores sound and destroys obsolete menu actions',()=>{
  const {background,window,trays}=setup()
  assert(!background.active&&window.visible)
  assert(background.hide()&&background.hide())
  assert.equal(trays.length,1)
  assert(!window.visible&&background.active&&window.webContents.isAudioMuted())
  const [open,,quit]=trays[0].menu
  assert.equal(open.label,'Show lair')
  assert.equal(quit.label,'Quit Midas Operandi')
  trays[0].emit('click')
  assert(window.visible&&window.focused&&trays[0].destroyed&&!background.active)
  assert(!window.webContents.isAudioMuted())
  background.hide()
  open.click()
  quit.click()
  assert(background.active&&!window.visible&&!window.quits)
  trays[1].menu.at(-1).click()
  assert.equal(window.quits,1)
  background.clear()
  assert(trays[1].destroyed&&!background.active)
  assert.equal(window.listenerCount('show'),0)
})

test('a notification or menu can restore an already muted app without changing its audio preference',()=>{
  const {background,window,trays}=setup({muted:true,platform:'darwin'})
  background.hide()
  trays[0].emit('click')
  assert(background.active)
  trays[0].menu[0].click()
  assert(window.visible&&window.webContents.isAudioMuted())
  background.hide()
  window.show()
  assert(window.visible&&trays[1].destroyed&&!background.active)
  assert(window.webContents.isAudioMuted())
})

test('a failed tray never strands a hidden window',()=>{
  const {background,trays,window}=setup({fail:true})
  assert.throws(()=>background.hide(),/minimize/)
  assert(window.visible&&!window.webContents.isAudioMuted())
  assert(!background.active&&trays[0].destroyed)
})

test('a background summary counts long shifts once and omits text and old alerts',()=>{
  const data={tasks:[{id:'r',status:'Queued'},{id:'c',status:'Working'},{id:'b',status:'Queued'},
      {id:'old',status:'Permission',title:'private mission'}],
    watches:[{id:'p',checks:44,lastAlert:{at:8,reason:'private trigger'}},
      {id:'x',checks:1,query:'private topic'},{id:'unchanged',checks:3}]}
  const work=trackBackground(data,10)
  assert.equal(work.finish(data,11),null)
  work.record({kind:'chat',agentId:'a'})
  work.record({kind:'chat',agentId:'b',text:'private reply'})
  work.record({kind:'standup'})
  work.record({kind:'watch',watchIds:['x','p']})
  data.watches[0].checks+=500
  Object.assign(data.watches[1],{checks:11,lastAlert:{at:11,reason:'private alert'}})
  data.tasks[0].status='Permission'
  data.tasks[1].status='Done'
  data.tasks[2].status='Blocked'
  assert.deepEqual(work.finish(data,12),{started:10,ended:12,replies:2,agentId:'b',standup:1,
    checks:510,checked:['p','x'],alerts:['x'],requests:['r'],blocked:['b'],completed:['c']})
})

test('an unattended meeting returns a count without topics or participant details',()=>{
  const team={tasks:[]}
  const work=trackBackground(team,10)
  work.record({kind:'meeting',agentId:'hidden',meetingId:'private',text:'Unpublished idea'})
  work.record({kind:'meeting',agentId:'other'})
  const recap=work.finish(team,20)
  assert.equal(recap.feedback,2)
  assert.equal(recap.replies,0)
  assert.doesNotMatch(JSON.stringify(recap),/hidden|private|other|Unpublished/)
})

test('restoring delivers a summary once, never after a canceled tray or on quit',()=>{
  const reports=[]
  const data={tasks:[]}
  const {background,window,trays}=setup({team:()=>data,onReturn:r=>reports.push(r)})
  background.record({kind:'chat',agentId:'unrelated'})
  background.hide()
  background.hide()
  background.record({kind:'standup'})
  trays[0].menu[0].click()
  window.show()
  assert.equal(reports.length,1)
  assert.equal(reports[0].standup,1)
  assert.equal(reports[0].replies,0)
  background.hide()
  window.show()
  assert.equal(reports[1],null)
  background.hide()
  background.clear()
  window.show()
  assert.equal(reports.length,2)
  const fail=setup({team:()=>data,onReturn:()=>assert.fail(),fail:true})
  assert.throws(()=>fail.background.hide(),/minimize/)
  fail.window.show()
})
