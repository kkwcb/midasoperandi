// Derived from a team snapshot only. Keep the result suitable for a room
// display and watch history, with no mission, agent or provider text.
const rows=value=>Array.isArray(value)?value:[]
const day=86_400_000
const open=new Set(['Queued','Working','Permission','Blocked'])
const count=(n,label,plural=label+'s')=>n+' '+(n===1?label:plural)

// The first entry records assignment. Done missions end in a timestamped
// response or a handoff notice from the same completion. Count each current
// Done mission once, never an earlier attempt on a reopened mission.
function completionTime(task){
  const history=rows(task.history)
  const stamp=history.at(-1)?.at
  if(history.length<2||typeof stamp!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(stamp))return NaN
  const at=Date.parse(stamp)
  if(!Number.isFinite(at)||new Date(at).toISOString().slice(0,19)!==stamp.slice(0,19))return NaN
  return at
}

export function briefingStats(data,now=Date.now()){
  const load=new Map(), busy=new Set()
  for(const a of rows(data.agents)){
    if(typeof a?.id!=='string'||!a.id||a.status==='Terminated'||a.status==='Fired')continue
    load.set(a.id,0)
    if(a.status==='Working'||a.status==='Queued')busy.add(a.id)
  }
  let completed24h=0,undated=0,working=0,queued=0,blocked=0,permissions=0,unowned=0,review=0
  for(const task of rows(data.tasks)){
    if(task?.status==='Done'){
      const at=completionTime(task)
      if(!Number.isFinite(at)||at>now)undated++
      else if(at>now-day)completed24h++
      continue
    }
    if(!open.has(task?.status))continue
    if(task.status==='Working')working++
    if(task.status==='Queued')queued++
    if(task.status==='Blocked')blocked++
    if(task.status==='Permission')permissions++
    const assigned=load.has(task.agentId)
    if(assigned){
      load.set(task.agentId,load.get(task.agentId)+1)
      busy.add(task.agentId)
    }else unowned++
    if(!assigned||task.status==='Blocked'||task.status==='Permission')review++
  }

  let activeWatches=0,pausedWatches=0,failedWatches=0,unownedWatches=0,consentWatches=0,unreadWatches=0
  for(const w of rows(data.watches)){
    if(!w||typeof w.kind!=='string'||w.kind==='brief')continue
    const assigned=load.has(w.agentId)
    if(!w.paused&&assigned&&!w.needsConsent){
      activeWatches++
      busy.add(w.agentId)
    }else pausedWatches++
    // An owner or consent notice can occupy the same field as a feed error.
    if(!assigned)unownedWatches++
    else if(w.needsConsent)consentWatches++
    else if(w.error)failedWatches++
    if(w.unread)unreadWatches++
    if(!assigned||w.needsConsent||w.error||w.unread)review++
  }
  const trader=!load.has(data.traderId)?'vacant':busy.has(data.traderId)?'busy':'idle'
  if(trader==='vacant')review++
  const loads=[...load.values()]
  return {
    review,completed24h,undated,working,queued,blocked,permissions,unowned,
    agents:load.size,owners:loads.filter(n=>n>0).length,peakLoad:Math.max(0,...loads),idle:load.size-busy.size,trader,
    activeWatches,pausedWatches,failedWatches,unownedWatches,consentWatches,unreadWatches,
  }
}

function priorities(s){
  if(!s.agents)return 'Recruit an agent in HR.'
  const actions=[]
  if(s.permissions)actions.push('Review '+count(s.permissions,'permission request')+' in Missions.')
  if(s.unowned)actions.push('Hand off '+count(s.unowned,'mission')+' without an owner.')
  if(s.blocked)actions.push('Check blocked work before retrying.')
  if(s.unownedWatches)actions.push('Reassign '+count(s.unownedWatches,'watch','watches')+'.')
  if(s.consentWatches)actions.push('Review saved watches before resuming them.')
  if(s.failedWatches)actions.push('Check failed sources in Watches.')
  if(s.unreadWatches)actions.push('Read the latest watch alerts.')
  if(s.trader==='vacant')actions.push('Assign an agent to the trading desk.')
  if(actions.length)return actions.slice(0,2).join(' ')
  if(s.idle&&s.peakLoad>1&&s.queued)return 'Hand off a queued mission to an available agent.'
  if(!s.owners&&!s.activeWatches)return s.pausedWatches?'Review paused watches before resuming any.':
    'Start Team pulse in Watches for a local status check.'
  if(!s.owners&&s.idle)return 'Assign a mission to an available agent.'
  return 'Check progress at the next standup.'
}

export function dailyBrief(data,now=Date.now()){
  const s=briefingStats(data,now)
  const missions=[
    count(s.completed24h,'mission')+' finished in 24h',s.undated&&s.undated+' without a verified time',
    s.working+' running',s.queued+' queued',s.blocked+' blocked',s.permissions+' awaiting approval',
  ]
  const crew=[
    count(s.agents,'agent'),count(s.owners,'mission owner'),s.peakLoad>1&&'Busiest owner has '+s.peakLoad,
    s.idle+' available',s.trader==='vacant'?'Trading desk vacant':s.trader==='idle'?'Trader on standby':'Trader busy',
  ]
  const watches=[
    count(s.activeWatches,'active watch','active watches'),s.pausedWatches+' paused',
    s.unownedWatches&&s.unownedWatches+' unassigned',s.consentWatches&&s.consentWatches+' awaiting consent',
    s.failedWatches&&s.failedWatches+' failed',s.unreadWatches&&s.unreadWatches+' unread',
  ]
  const lines=[missions,crew,watches].map(parts=>parts.filter(Boolean).join(' · '))
  return {
    title:'CEO briefing',value:s.review?s.review+' to review':'All clear',
    detail:[priorities(s),...lines].join('\n'),source:'Local team records',asOf:new Date(now).toISOString(),
    metric:s.review,latestId:Object.values(s).join('/'),
  }
}
