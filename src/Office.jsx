import React,{useEffect,useState} from 'react'
import {briefingStats,dailyBrief} from '../server/briefing.mjs'
import {Button,Dot,Portrait,Tool} from './Shared'
import Icon from './Icon'
import './office.css'

function AwaySummary({away:r,data,open,select,dismissAway}){
  const from=new Date(r.started),to=new Date(r.ended)
  const date=from.toDateString()===to.toDateString()?{}:{day:'numeric',month:'short'}
  const span=new Intl.DateTimeFormat([],{hour:'numeric',minute:'2-digit',...date})
  const agent=data.agents.find(a=>a.id===r.agentId)
  const row=(icon,label,n,action,title)=>n>0&&<button onClick={action} title={title}
    className="office-link" disabled={!action}>
    <Icon name={icon}/><span>{label}</span><b>{n}</b>{action&&<Icon name="next"/>}</button>
  function tasks(label,icon,ids){
    const taskId=ids.find(id=>data.tasks.some(t=>t.id===id))
    return row(icon,label,ids.length,taskId?()=>open('Missions',{taskId}):null,
      ids.length>1?'Open the first mission':'Open mission')
  }
  const watchId=r.checked.length===1&&data.watches.some(w=>w.id===r.checked[0])?r.checked[0]:null
  return <section className="away-summary" aria-label="While you were away">
    <div><h2>While you were away</h2><Tool label="Dismiss summary" icon="x" onClick={dismissAway}/></div>
    <p>{to<from?span.format(to):span.formatRange(from,to)}</p>
    {tasks('Approval requested','assign',r.requests)}
    {tasks('Missions blocked','Missions',r.blocked)}
    {tasks('Missions completed','check',r.completed)}
    {row('radio','Watches with alerts',r.alerts.length,()=>open('Watches',{alerts:true}))}
    {row('Watches','Watch checks',r.checks,()=>open('Watches',watchId?{id:watchId}:undefined))}
    {row('report','Direct replies',r.replies,agent?()=>select(agent):null,'Open the latest conversation')}
    {row('Standup','Standup replies',r.standup,()=>open('Standup'))}
    {row('Standup','Meeting feedback',r.feedback,()=>open('meeting'))}
  </section>
}

export default function Office({data,open,select,visit,away,dismissAway}){
  const [now,update]=useState(Date.now)
  useEffect(()=>{
    const id=setInterval(()=>update(Date.now()),30000)
    return ()=>clearInterval(id)
  },[])
  const stats=briefingStats(data,now)
  const gathering=['gathering','discussion'].includes(data.meeting?.phase)
  const planned=['planned','assigned'].includes(data.meeting?.phase)
  const summary=dailyBrief(data,now)
  const scheduled=data.watches.find(w=>w.kind==='brief')
  const blocked=data.tasks.find(t=>t.status==='Blocked')
  const attention=data.watches.find(w=>w.kind!=='brief'&&(w.error||w.needsConsent||!data.agents.some(a=>a.id===w.agentId)))
  const action=(icon,title,n,run,urgent)=><button className={'office-link'+(urgent?' urgent':'')} onClick={run}>
    <Icon name={icon}/><span>{title}</span><b>{n}</b><Icon name="next"/></button>
  return <aside className="office-desk" aria-label="CEO briefing">
    <div className="office-head"><Icon name="crown"/><b>Big Boss</b>
      <time>{new Date(now).toLocaleDateString([],{weekday:'short',month:'short',day:'numeric'})}</time></div>
    <h1>CEO briefing</h1>
    {away&&<AwaySummary {...{away,data,open,select,dismissAway}}/>}
    <section className={'office-brief'+(stats.review?' attention':'')}>
      <h2><Icon name={stats.review?'Missions':'check'}/>{summary.value}</h2>
      <p>{summary.detail.split('\n')[0]}</p>
      <Button icon="radio" onClick={()=>open('Watches',scheduled?{id:scheduled.id}:{kind:'brief'})}>
        {scheduled?'Open briefing watch':'Schedule briefing'}
      </Button>
    </section>
    <div className="office-volume">
      <div><strong>{stats.completed24h}</strong>Done in 24h</div>
      <div><strong>{stats.working}</strong>Running</div>
      <div><strong>{stats.queued}</strong>Queued</div>
    </div>
    <div className="office-actions">
      {action('Standup',gathering?'Return to meeting':planned?'Team plan':'Call meeting',
        gathering?data.meeting.invitees.length+' invited':planned?data.meeting.roles.length+' roles':'',()=>open('meeting'))}
      {action('assign','Requests for approval',stats.permissions,()=>open('Missions'),stats.permissions)}
      {action('Missions','Blocked missions',stats.blocked,()=>open('Missions',{taskId:blocked?.id}),stats.blocked)}
      {action('radio','Watch alerts',stats.unreadWatches,()=>open('Watches',{alerts:true}),stats.unreadWatches)}
      {attention&&action('Watches','Watches to check',stats.failedWatches+stats.consentWatches+stats.unownedWatches,()=>open('Watches',{id:attention.id}),true)}
      {stats.trader==='vacant'&&action('trade','Staff trading desk','Vacant',()=>visit('trading'),true)}
    </div>
    <h2>Summon an agent <span>{stats.idle} available</span></h2>
    <div className="office-staff">
      {data.agents.map(a=><button key={a.id} onClick={()=>select(a,'office')} title={a.name+' · '+a.role}>
        <Portrait agent={a}/><span><b>{a.name}</b><Dot status={a.status}/>{a.status}</span>
      </button>)}
    </div>
  </aside>
}
