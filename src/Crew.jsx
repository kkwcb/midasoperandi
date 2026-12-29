import React,{useState} from 'react'
import {agentRank,teamRank} from '../server/service.mjs'
import {types} from '../server/watch-types.mjs'
import Icon from './Icon'
import {Button,Dot,Portrait} from './Shared'
import JobTime from './JobTime'
import {atTable} from './Meeting'

function Insignia({rank}){
  return <div className="rank-shield" aria-label={'Crew level '+rank.level}>
    <svg viewBox="0 0 72 80" aria-hidden="true">
      <defs>
        <linearGradient id="badge-gold" x1=".2" y1="0" x2=".65" y2="1">
          <stop stopColor="#ffefa1"/><stop offset=".47" stopColor="#ffbd47"/>
          <stop offset=".53" stopColor="#c97922"/><stop offset="1" stopColor="#ffdf63"/>
        </linearGradient>
      </defs>
      <path fill="#84411b" d="M2 20 36 3 70 20 65 58 36 79 7 58Z"/>
      <path fill="url(#badge-gold)" d="M2 17 36 1 70 17 65 55 36 76 7 55Z"/>
      <path fill="#141833" d="M7 20 36 6 65 20 61 52 36 70 11 52Z"/>
      <path fill="#26314d" d="M36 7 64 21 60 50 36 67Z"/>
      <path fill="#ffcc57" d="M22 49 36 56 50 49 50 54 36 63 22 54ZM26 16 31 20 36 13 41 20 46 16 44 24 28 24Z"/>
    </svg>
    <b>{rank.level}</b>
  </div>
}

function Rank({tasks}){
  const rank=teamRank(tasks)
  return <section className="crew-rank" aria-label="Crew rank">
    <Insignia rank={rank}/>
    <div>
      <small>Level {rank.level} · {rank.xp.toLocaleString()} XP</small>
      <h2>{rank.title}</h2>
      <div className="rank-track" role="progressbar" aria-label="Level progress" aria-valuemin="0" aria-valuemax={rank.needed} aria-valuenow={rank.progress}>
        <i style={{width:rank.progress/rank.needed*100+'%'}}/>
      </div>
      <p>{rank.needed-rank.progress} XP to {rank.nextTitle}</p>
    </div>
    <details><summary>How to earn XP</summary>
      <p>Finish a mission for 100 XP. Earn 50 more when agents finish it together. Each mission counts once for the crew and once for each contributor.</p>
    </details>
  </section>
}

function TeamPlan({data,open}){
  const {meeting,agents,archived,tasks}=data
  const assigned=meeting.phase==='assigned'
  const team=meeting.roles.map(role=>{
    const job=assigned?tasks.find(t=>t.id===role.taskId):null
    const id=job?.agentId||role.agentId
    return {role,job,agent:agents.find(a=>a.id===id)||archived.find(a=>a.id===id)}
  })
  const count=team.filter(r=>r.job?.status==='Done').length
  const status=assigned?count+'/'+team.length+' delivered':team.length+' role'+(team.length===1?'':'s')+' saved'
  return <button className="ops-summary crew-project" aria-label="Team plan" title={meeting.brief||meeting.goal} onClick={()=>open('meeting')}>
    <span className="crew-project-text"><small>Team plan · {status}</small><b>{meeting.brief||meeting.goal}</b></span>
    <span className="project-faces">{team.map(({role,job,agent})=>agent&&<span key={role.agentId}
      className={'plan-face '+(job?.status||'')} title={[agent.name,role.role,job?.status].filter(Boolean).join(' · ')}>
      <Portrait agent={agent}/>{job&&<Dot status={job.status}/>}
    </span>)}</span>
    <Icon name="next"/>
  </button>
}

function activity(agent,data){
  const {watches,meeting,queue,tasks}=data
  const task=tasks.find(t=>t.id===agent.currentTaskId)
  const job=queue?.find(j=>j.id===agent.currentJobId)
  const answer=atTable(meeting)&&meeting.rounds.at(-1)?.answers.find(a=>a.agentId===agent.id)
  const working=answer?.status==='working'||answer?.status==='queued'
  const attending=atTable(meeting)&&meeting.invitees.includes(agent.id)
  const duty=watches.filter(w=>w.agentId===agent.id&&!w.paused)
  const attention=task&&['Permission','Blocked'].includes(task.status)
  const label=working?(answer.status==='working'?'Giving feedback':'Waiting to speak'):
    job?.startedAt?agent.activity.split(' · ')[0]:job?'In queue':
    attention?(task.status==='Permission'?'Approval needed':'Blocked'):
    attending?'In meeting':duty.length?types[duty[0].kind]?.name+(duty.length>1?' +'+(duty.length-1):''):'Available'
  return {agent,task,job,attention,attending,duty,label,working,active:!!(job||duty.length||attention||attending)}
}

export default function Crew({data,open,select}){
  const [filter,set]=useState('All')
  const team=data.agents.map(a=>activity(a,data))
  const gathering=atTable(data.meeting)
  const planned=['planned','assigned'].includes(data.meeting?.phase)
  const active=team.filter(a=>a.active)
  const available=team.filter(a=>!a.active)
  const list=filter==='Active'?active:filter==='Available'?available:team
  const current=data.tasks.find(t=>t.status==='Permission')||data.tasks.find(t=>t.status==='Working')
  const done=data.tasks.find(t=>t.status==='Done')
  const watchCount=data.watches.filter(w=>!w.paused).length
  const toTask=t=>open('Missions',{taskId:t.id})
  return <aside className="crew-desk" aria-label="Crew activity">
    <div className="ops-head"><small><Icon name="Crew"/> Command network</small>
      <span className="ops-live"><i/>Live</span></div>
    <h1>My crew</h1>
    <Rank tasks={data.tasks}/>
    <div className="crew-orders">
      <Button className="gather" icon="Standup" onClick={()=>open('meeting',{new:!gathering})}>{gathering?'Join meeting':'Call meeting'}</Button>
      <Button icon="assign" onClick={()=>open('assign')}>Assign task</Button>
    </div>
    {planned&&<TeamPlan {...{data,open}}/>}
    {current&&(!planned||current.status==='Permission'||current.project?.id!==data.meeting.id)&&<button className="ops-summary" onClick={()=>toTask(current)}>
      <Icon name={current.status==='Permission'?'assign':'Missions'}/>
      <span><small>{current.status==='Permission'?'Needs your approval':'Mission in progress'}</small><b>{current.title}</b></span><Icon name="next"/>
    </button>}
    <div className="crew-filters" aria-label="Filter crew">
      {[['All',team],['Active',active],['Available',available]].map(([name,group])=>
        <button key={name} aria-pressed={filter===name} onClick={()=>set(name)}>{name} <b>{group.length}</b></button>)}
    </div>
    <div className="crew-rows">
      {list.map(({agent,task,job,attention,attending,duty,label,working})=>{
        const rank=agentRank(data.tasks,agent.id)
        const action=working||attending&&!job&&!attention?['Standup','Meeting',()=>open('meeting')]:
          task&&['Queued','Working','Permission','Blocked'].includes(task.status)?['Missions','Mission',()=>toTask(task)]:
          job?['radio','Conversation',()=>select(agent)]:
          duty.length?['Watches','Watch',()=>open('Watches',{id:duty[0].id})]:
          ['plus','Assign',()=>open('assign',{agentId:agent.id})]
        return <div className={'crew-member'+(attention?' urgent':'')} key={agent.id}>
          <button className="crew-owner" aria-label={'Follow '+agent.name} onClick={()=>select(agent)}
            title={agent.role+' · '+rank.title+' · '+rank.xp+' XP'}>
            <div className="crew-face"><Portrait agent={agent}/><Dot status={working?'Working':agent.status}/></div>
            <span><strong>{agent.name}</strong><span>{task?.project?.role||agent.role}</span></span>
          </button>
          <button className={'crew-action'+(label==='Available'?' idle':'')} aria-label={action[1]+' for '+agent.name} title={action[1]+' · '+label} onClick={action[2]}>
            <span><b>{label}</b>{job?<JobTime job={job}/>:<small>Lv {rank.level} · {rank.xp.toLocaleString()} XP</small>}</span>
            <Icon name={action[0]}/>
          </button>
        </div>
      })}
      {!list.length&&<p className="crew-empty">{filter==='Active'?'No one is on duty. Assign a task or start a watch.':'Everyone has a duty.'}</p>}
    </div>
    <div className="crew-actions">
      <button onClick={()=>open('Watches')}><Icon name="radio"/>Watches running <b>{watchCount}</b><Icon name="next"/></button>
      {done&&<button onClick={()=>toTask(done)}><Icon name="report"/>Last completed report<Icon name="next"/></button>}
    </div>
  </aside>
}
