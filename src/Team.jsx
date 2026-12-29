import React, {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react'
import {Bubble, Button, Composer, Dot, Feed, Portrait, Stamp, Tool} from './Shared'
import {command} from './bridge'
import Icon from './Icon'
import MissionRoute, {MissionPortrait} from './MissionRoute'
import {missionRoute, retired, routeMatches} from './mission-route.mjs'
import './team.css'

function Owner({agent,select}) {
  return <button className="owner" disabled={retired(agent)} title={agent.status==='Terminated'?'Terminated':agent.status==='Fired'?'Dismissed · Rehire in HR':'Open '+agent.name} onClick={()=>select(agent)}>
    <Portrait agent={agent}/><div><strong>{agent.name}</strong><span>{agent.role}</span></div>
  </button>
}

export function Briefing({data}) {
  const {agents,standup,codex} = data
  const call = () => command('standup')
  const pending = data.pendingStandup
  return <section className="briefing">
      <div className="team-title"><h1>Standup</h1>
        {pending && <Button onClick={()=>command('endStandup')} icon="stop">Stop replies</Button>}
        <Button icon="report" onClick={call}>Roll call</Button>
      </div>
      {standup.length ? <Feed count={standup.length}>
        {standup.map((entry,i)=>
          <Bubble key={i} entry={entry} agent={agents.find(a=>a.id===entry.agentId)||data.archived.find(a=>a.id===entry.agentId)}/>)}
      </Feed> : <div className="empty">
        <div className="lineup">{agents.slice(0,5).map(agent=><Portrait key={agent.id} agent={agent}/>)}</div>
        <h2>The team is standing by</h2>
        <p>Call for an instant status report, or send a briefing to hear from each agent.</p>
        <Button icon="Standup" className="primary" onClick={call}>Start roll call</Button>
      </div>}
      <div className="briefing-info">{codex.training?'The training crew replies with scripted updates.':codex.available ? 'A briefing goes to all '+agents.length+' agents. They reply in turn.' : 'Codex is offline. Briefings stay local until you send them again.'}</div>
      <Composer draftKey="standup" label="Send briefing" placeholder="Brief the team…" onSend={text=>command('standup',{text})}/>
    </section>
}

export function Standup({data,select,open}) {
  const {agents} = data
  return <>
    <Briefing data={data}/>
    <aside className="roster">
      <div className="team-title"><h2>Agents</h2><Button className="primary" icon="plus" onClick={()=>open('spawn')}>Spawn agent</Button></div>
      <div className="members">
        {agents.map(a=><div key={a.id} className="member">
          <Owner agent={a} select={select}/>
          <Tool icon="assign" label={'Assign task to '+a.name} onClick={()=>open('assign',{agentId:a.id})}/>
          <p title={a.activity}><Dot status={a.status}/>{a.status} · {a.activity}</p>
        </div>)}
      </div>
    </aside>
  </>
}

function FinalReport({task,agents}){
  const text=useRef(null)
  const team=Array.isArray(task.credits)?agents.filter(a=>task.credits.some(c=>c?.agentId===a.id)):[]
  function selectReport(){
    const range=document.createRange()
    range.selectNodeContents(text.current)
    const selection=window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
  }
  return <section className="final-report" aria-label="Final report">
    <div><h3><Icon name="report"/>Final report</h3>
      <Button className="link" onClick={selectReport}>Select text</Button></div>
    {team.length>1&&<p className="report-team">Contributors · {team.map(a=>a.name).join(', ')}</p>}
    <p ref={text} className="report-text">{task.result}</p>
  </section>
}

// The same group stays navigable after the room is used for another meeting.
// Read each current owner from the job, including after manual transfers.
function Project({task,tasks,agents,open,meetingId}){
  const project=task.project
  const siblings=tasks.filter(t=>t.project?.id===project.id)
  const steps=siblings.filter(t=>!t.project.inputs).reverse()
  const report=siblings.find(t=>t.project.inputs)
  const delivered=steps.filter(t=>t.status==='Done').length
  return <details className="mission-project">
    <summary>Team plan · {delivered}/{steps.length} delivered</summary>
    <p>{project.goal}</p>
    <div>
      {[...steps,report].filter(Boolean).map(t=>{
        const a=agents.find(a=>a.id===t.agentId)
        return <button key={t.id} disabled={task===t} aria-current={task===t?'step':undefined}
          title={t.title} onClick={()=>open('Missions',{taskId:t.id})}>
          {a&&<Portrait agent={a}/>}
          <span><b>{t.project.inputs?'Combined report':t.project.role}</b><small>{a?.name} · {t.status}</small></span>
          <Icon name={task===t?'check':'next'}/>
        </button>
      })}
    </div>
    {meetingId===project.id&&<Button className="link" icon="Standup" onClick={()=>open('meeting')}>View team plan</Button>}
  </details>
}

function Mission({task,tasks,meetingId,route,agents,select,open,training,focusRequest,queue=[]}) {
  const {owner} = route
  const running = ['Working','Queued'].includes(task.status)
  const job = running&&queue.find(j=>j.taskId===task.id)
  const pending = task.status === 'Permission'
  const delivered = task.status==='Done'&&typeof task.result==='string'&&!!task.result
  // Open a completed mission on its final report. Do not collapse the
  // activity log while the player is following a live step to completion.
  const [logOpen,setLogOpen]=useState(!delivered)
  useLayoutEffect(()=>{if(!delivered)setLogOpen(true)},[delivered])
  const [confirm,ask] = useState(false)
  const [busy,set] = useState(false)
  const content = useRef(null)
  useEffect(()=>ask(false),[task.status])
  useLayoutEffect(()=>{
    if (pending) content.current.scrollTop = 0
  },[pending,task.permissionId,focusRequest])
  async function change(action) {
    set(true)
    const request = action==='runNext'?{jobId:job.id,activeId:queue[0].id}:action==='approve'||action==='deny'
      ? {agentId:task.agentId,permissionId:task.permissionId} : {}
    await command(action,{taskId:task.id,...request})
    set(false)
  }
  return <article className="mission" data-status={task.status}>
    <div className="task-content" ref={content}>
      <MissionRoute task={task} route={route} select={select} job={job} focusRequest={focusRequest}
        upNext={job?.position===2 && !!queue[0]?.startedAt} disabled={busy||confirm}
        runNext={job?.position>2&&queue[0]?.startedAt>0?()=>change('runNext'):null}/>
      <h2>{task.title}</h2>
      {pending ? <section className="permission-review" aria-labelledby="permission-title">
        <h3 id="permission-title"><Icon name="folder"/>Workspace edits</h3>
        <p className="request-text">{task.permissionRequest}</p>
        {training?<p>Practice approving one step for {owner.name}. Training never edits your files.</p>:
          <p>Allow {owner.name} to edit files in the team workspace for one run of this step. This leaves your workspace settings unchanged.</p>}
        <div>
          <Button disabled={busy||confirm} onClick={()=>change('deny')}>Deny</Button>
          <Button className="primary" icon="check" disabled={busy||confirm} onClick={()=>change('approve')}>Allow once</Button>
        </div>
      </section> : <p className="activity" role="status">{task.activity}</p>}
      {task.autoDelegate && !task.handoffPending && running && <p>Agents can choose the next eligible teammate.</p>}
      {task.project&&<Project {...{task,tasks,meetingId,agents,open}}/>}
      {delivered&&<FinalReport task={task} agents={agents}/>}
      <details className="history" open={logOpen} onToggle={event=>setLogOpen(event.currentTarget.open)}>
        <summary>Mission log</summary>
        {task.history.map(({text,at},i)=>
          <div className="event" key={i}><Stamp at={at}/><span>{text}</span></div>)}
      </details>
    </div>
    <div className="task-buttons">
      {confirm ? <>
        <span>Stop this task?</span>
        <Button onClick={()=>ask(false)}>Keep</Button>
        <Button icon="stop" disabled={busy} onClick={()=>change('cancel')} className="primary">Cancel task</Button>
      </> : <>
        {(running||pending||task.status==='Blocked') && <Button icon="stop" disabled={busy} onClick={()=>ask(true)}>Cancel</Button>}
        {!running && !pending && !retired(owner) && <Button icon="refresh" disabled={busy} onClick={()=>change('retry')}>{task.status==='Done'?'Run again':'Retry'}</Button>}
        <Button icon="handoff" className={pending?'':'primary'} disabled={busy} onClick={()=>open('handoff',{taskId:task.id})}>Hand off</Button>
      </>}
    </div>
  </article>
}

const groups = ['All','In progress','Approvals','Blocked','Done','Canceled']
function group(task) {
  if (task.status==='Permission') return 'Approvals'
  if (['Queued','Working'].includes(task.status)) return 'In progress'
  return task.status
}
const firstMission = rows => rows.find(t=>t.status==='Permission') || rows[0]

export function Missions({data,select,open,initialTaskId,focusRequest}) {
  const {tasks} = data
  const agents = useMemo(()=>[...data.agents,...data.archived],[data.agents,data.archived])
  const routes = useMemo(()=>{
    const people = new Map(agents.map(a=>[a.id,a]))
    return new Map(tasks.map(t=>[t,missionRoute(t,people)]))
  },[tasks,agents])
  const tools = tasks.length >= 5
  const [queue,show] = useState(()=>({id:initialTaskId || firstMission(tasks)?.id, query:'', status:'All'}))
  const current = tasks.find(t=>t.id===queue.id)
  const matches = (t,term) => !term || t.title.toLowerCase().includes(term) || t.project?.goal?.toLowerCase().includes(term) || routeMatches(routes.get(t),term)

  // Follow this mission through approval, retry or handoff. A live update
  // must never swap the decision on screen for another agent's request.
  const term = queue.query.trim().toLowerCase()
  const query = tools && (!current || matches(current,term)) ? queue.query : ''
  const status = tools && (!current || group(current)===queue.status) ? queue.status : 'All'
  const results = query ? tasks.filter(t=>matches(t,term)) : tasks
  const visible = status==='All' ? results : results.filter(t=>group(t)===status)
  const counts = {All:results.length}
  for(const t of results){
    const label = group(t)
    counts[label] = (counts[label] || 0)+1
  }
  const task = current || firstMission(visible)
  function narrow(query,status) {
    const term = query.trim().toLowerCase()
    const rows = tasks.filter(t=>(status==='All'||group(t)===status) && matches(t,term))
    const previous = task?.id || queue.previous
    const selected = rows.find(t=>t.id===previous) || firstMission(rows)
    show({query,status,id:selected?.id,previous})
  }
  const active = useRef(null)
  const input = useRef(null)
  useLayoutEffect(()=>{
    if (status!==queue.status || query!==queue.query || task?.id!==queue.id)
      show({query,status,id:task?.id})
  },[status,query,task?.id,queue])
  useLayoutEffect(()=>{
    if (initialTaskId || focusRequest) show(prev=>({
      id:initialTaskId || prev.id || prev.previous,query:'',status:'All'
    }))
  },[initialTaskId,focusRequest])
  // Some Chromium versions return a Promise from scrollIntoView.
  // A React effect can only return a cleanup function or undefined.
  useLayoutEffect(()=>{
    function reveal(){active.current?.scrollIntoView({block:'nearest',inline:'nearest'})}
    reveal()
    window.addEventListener('resize',reveal)
    return ()=>window.removeEventListener('resize',reveal)
  },[task?.id,query,status,focusRequest])
  const assign = ()=>open('assign')
  return <>
    <div className="team-title">
      <h1>Missions</h1>
      {tools && <div className="mission-filters" role="group" aria-label="Filter missions by status">
        {groups.map(label=>{
          const count = counts[label] || 0
          return <button key={label} aria-pressed={status===label}
            title={label==='In progress'?'Working and queued missions':undefined}
            className={label==='Approvals'&&count?'needs-review':''}
            onClick={()=>narrow(query,label)}>
            {label}<span>{count}</span>
          </button>
        })}
      </div>}
      <Button className="primary" icon="plus" onClick={assign}>Assign task</Button>
    </div>
    {!tasks.length ? <div className="empty">
      <Icon name="Missions" size="4rem"/>
      <h2>No missions yet</h2>
      <p>Give an agent a task. Add a teammate to take over when the first step is done.</p>
      <Button icon="assign" onClick={assign}>Assign the first task</Button>
    </div> :
    <div className="board">
      <div className="mission-queue">
        {tools && <div className="mission-search">
          <svg width="1.3em" height="1.3em" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>
          </svg>
          <input ref={input} type="search" aria-label="Search missions by title or agent" placeholder="Search by title or agent"
            autoComplete="off" spellCheck="false" value={query} onChange={e=>narrow(e.target.value,status)}
            onKeyDown={e=>{
              if(e.key==='Escape' && query){e.stopPropagation();e.preventDefault();narrow('',status)}
            }}/>
          {query && <Tool icon="x" label="Clear search" onClick={()=>{narrow('',status);input.current.focus()}}/>}
        </div>}
        <div className="task-list">
          {visible.map(t=>{
            const route = routes.get(t)
            const pending = t.status==='Permission'
            return <button key={t.id} ref={task===t?active:null} aria-pressed={task===t} onClick={()=>show({query,status,id:t.id})}>
              <MissionPortrait route={route}/><div><b>{t.title}</b>
                <span className={pending?'needs-review':''}><Dot status={t.status}/>{pending?'Permission needed':t.status} · {route.owner.name}</span>
              </div>
            </button>
          })}
        </div>
      </div>
      {task ? <Mission training={data.codex.training} task={task} tasks={tasks} meetingId={data.meeting?.id} route={routes.get(task)} key={task.id} agents={agents} select={select} open={open} focusRequest={focusRequest} queue={data.queue}/> :
        <div className="empty">
          <h2 role="status">No matching missions</h2>
          <Button onClick={()=>{narrow('','All');input.current.focus()}}>Clear filters</Button>
        </div>}
    </div>}
  </>
}
