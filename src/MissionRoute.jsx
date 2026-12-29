import React, {useLayoutEffect, useRef, useState} from 'react'
import {Button, Dot, Portrait} from './Shared'
import Icon from './Icon'
import JobTime from './JobTime'
import {retired} from './mission-route.mjs'
import './mission-route.css'

export function MissionPortrait({route:{owner,from,next}}) {
  if(!next && !from) return <Portrait agent={owner}/>
  const title = next ? 'Next in line · '+next.name : 'Handoff from '+from.name
  return <span className={'route-pair'+(next?' planned':'')} role="img" aria-label={title} title={title}>
    <Portrait agent={next||from}/>
    <Portrait agent={owner}/>
  </span>
}

function Agent({agent, select, label, current, icon}) {
  const inactive = retired(agent)
  const detail = inactive ? agent.status : agent.role
  const title = [agent.name, detail, label].join(' · ')
  return <button type="button" className={'route-person'+(current?' owner':'')}
    aria-label={(inactive?'':'Open ')+title} title={title} disabled={inactive} onClick={()=>select(agent)}>
    <span className="route-frame">
      <Portrait agent={agent}/>
      {icon && <span className="route-emblem"><Icon name={icon} size="1em"/></span>}
    </span>
    <span className="route-copy">
      <span className="route-label">{label}</span>
      <strong>{agent.name}</strong>
      <span className="route-role">{detail}</span>
    </span>
  </button>
}

function Link({planned=false}) {
  return <span aria-hidden="true" className={'route-link'+(planned?' planned':'')}>
    <i/><Icon name="next" size="1.1em"/>
    <span><Icon name={planned?'clock':'handoff'} size="1.05em"/>{planned?'Planned':'Handed off'}</span>
  </span>
}

export default function MissionRoute({task,route,select,job,upNext,runNext,disabled,focusRequest}) {
  const {owner,from,next,others,contributors,credits} = route
  const [expanded,expand] = useState(false)
  const previous = useRef(owner.id)
  const [received,setReceived] = useState()
  const done = task.status === 'Done'
  const approval = task.status === 'Permission'
  // Only animate a handoff witnessed on this mission. Opening a saved
  // report or selecting an old task must not replay a transfer.
  useLayoutEffect(()=>{
    if(previous.current===owner.id)return
    setReceived(previous.current===from?.id ? owner.id : undefined)
    previous.current=owner.id
  },[owner.id,from?.id])
  // Keep a new approval visible even after reviewing a long roster.
  useLayoutEffect(()=>{if(approval)expand(false)},[approval,task.permissionId,focusRequest])
  const label = done ? 'Delivered' : task.status === 'Canceled' || retired(owner) ? 'Last owner'
    : task.status === 'Queued' ? 'Assigned' : 'On point'
  const status = approval ? 'Permission needed' : task.status
  const earlier = others.length===1 && !next ? others[0] : null
  const showMore = !earlier && others.length>0
  const count = [earlier,from,owner,next].filter(Boolean).length
  function prior(agent, compact=false) {
    const delivered = contributors.has(agent.id)
    const label = delivered ? 'Contributed' : credits.has(agent.id) ? 'Earlier credit' : 'Previous owner'
    return <Agent agent={agent} label={label} icon={delivered&&!compact?'check':null} select={select}/>
  }
  return <section className="task-head mission-route" aria-label="Mission route">
    <div className="route-bar">
      <h3><Icon name={count>1?'handoff':'Missions'}/>Mission route</h3>
      {showMore && <button className="route-show" type="button" aria-expanded={expanded}
        aria-label={expanded?'Hide additional agents':'Show '+others.length+' additional agents'}
        onClick={()=>expand(!expanded)}>{expanded?'Hide agents':'+'+others.length+' more'}
        <Icon name="down" size="1.1em"/></button>}
      <span className="route-status" role="status">
        {approval ? <Icon name="crown"/> : <Dot status={task.status}/>}{status}
      </span>
      {job && <div className="step-info" role="group" aria-label={job.startedAt?'Current step':'Queue position'}>
        {upNext && <span>Up next</span>}
        <JobTime job={job}/>
        {runNext && <Button className="link" icon="play" disabled={disabled} onClick={runNext}>Run next</Button>}
      </div>}
    </div>
    <ol className="route-line" role="list" data-count={count} data-received={received===owner.id?'':undefined}>
      {earlier && <li className="route-earlier">{prior(earlier)}</li>}
      {from && <li className="route-from" key={'from-'+owner.id} aria-label={'Handoff from '+from.name+' to '+owner.name}>
        {prior(from)}
        <Link/>
      </li>}
      <li className="route-current" aria-current="step" key={owner.id}>
        <Agent agent={owner} current label={label} select={select}
          icon={done?'check':task.status==='Queued'?'clock':task.status==='Working'?'radio':null}/>
      </li>
      {next && <li className="route-next">
        <Link planned/>
        <Agent agent={next} label="Next in line" select={select}/>
      </li>}
    </ol>
    {showMore && expanded && <ul className="route-others" role="list" aria-label="Also involved">
      {others.map(a=><li key={a.id}>{prior(a,true)}</li>)}
    </ul>}
  </section>
}
