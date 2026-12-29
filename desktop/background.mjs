// Keep counters and local links only. A long shift can exceed the 48-entry
// watch history, so count by the lifetime check total, not by visible rows.
export function trackBackground(data,started=Date.now()){
  const watches=new Map((data.watches||[]).map(w=>[w.id,{checks:w.checks,alert:w.lastAlert?.at}]))
  const missions=new Map(data.tasks.map(t=>[t.id,t.status]))
  let replies=0,agentId,standup=0,feedback=0
  return {
    record(notice){
      if(notice?.kind==='chat'){replies++;agentId=notice.agentId}
      if(notice?.kind==='standup')standup++
      if(notice?.kind==='meeting')feedback++
    },
    finish(team,ended=Date.now()){
      const report={started,ended,replies,agentId,standup,checks:0,checked:[],alerts:[],
        requests:[],blocked:[],completed:[]}
      for(const w of team.watches||[]){
        const before=watches.get(w.id)
        const checks=w.checks-(before?.checks??0)
        if(checks<=0)continue
        report.checks+=checks
        report.checked.push(w.id)
        if(w.lastAlert&&w.lastAlert.at!==before?.alert)report.alerts.push(w.id)
      }
      for(const t of team.tasks){
        if(missions.get(t.id)===t.status)continue
        if(t.status==='Permission')report.requests.push(t.id)
        if(t.status==='Blocked')report.blocked.push(t.id)
        if(t.status==='Done')report.completed.push(t.id)
      }
      if(feedback)report.feedback=feedback
      return replies||standup||feedback||report.checks||report.requests.length||report.blocked.length||report.completed.length
        ?report:null
    }
  }
}

// A deliberate, session-only action. The ordinary close button still quits.
// Create the return path before hiding or muting anything.
export function backgroundSession({window,Tray,Menu,icon,quit,team,onReturn,platform=process.platform}){
  let current
  function clear(){
    if(!current)return
    const {tray,muted}=current
    current=null
    window.off('show',restored)
    if(!window.isDestroyed())window.webContents.setAudioMuted(muted)
    tray.destroy()
  }
  function restored(){
    const work=current?.work
    clear()
    if(work)onReturn(work.finish(team()))
  }
  function show(){
    if(window.isDestroyed())return
    if(window.isMinimized())window.restore()
    window.show()
    restored()
    window.focus()
  }
  function hide(){
    if(current)return true
    if(window.isDestroyed()||!window.isVisible())throw Error('Return to the lair before hiding it.')
    try{
      const muted=window.webContents.isAudioMuted()
      const tray=new Tray(icon())
      current={tray,muted}
      const active=action=>()=>{if(current?.tray===tray)action()}
      const open=active(show)
      tray.setToolTip('Midas Operandi is working in the background')
      tray.setContextMenu(Menu.buildFromTemplate([
        {label:'Show lair',click:open},
        {type:'separator'},
        {label:'Quit Midas Operandi',click:active(quit)}
      ]))
      // A Mac menu bar click opens the menu. Leave it open so Quit also
      // remains accessible. A primary click can restore on other desktops.
      if(platform!=='darwin')tray.on('click',open)
      if(team&&onReturn)current.work=trackBackground(team())
      window.once('show',restored)
      window.webContents.setAudioMuted(true)
      window.hide()
      return true
    }catch{
      clear()
      throw Error('Could not start background mode. Leave the lair open or minimize the window.')
    }
  }
  return {hide,show,clear,record:notice=>current?.work?.record(notice),get active(){return !!current}}
}
