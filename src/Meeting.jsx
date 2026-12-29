import React,{useEffect,useRef,useState} from 'react'
import {command} from './bridge'
import Icon from './Icon'
import {Button,Portrait,Tool} from './Shared'
import ReadAloud from './ReadAloud'
import './meeting.css'

export const atTable=m=>m?.phase==='gathering'||m?.phase==='discussion'
const answering=a=>a.status==='working'||a.status==='queued'
const eligible=a=>!a.currentJobId
const gather=ids=>ids.slice(0,8).map(a=>a.id)
const toggle=(ids,id)=>ids.includes(id)?ids.filter(i=>i!==id):[...ids,id]
const crew=(data,m)=>m.invitees.map(id=>data.agents.find(a=>a.id===id)).filter(Boolean)
const nameFor=(data,id)=>data.agents.find(a=>a.id===id)||data.archived.find(a=>a.id===id)
const time=at=>new Date(at).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})
const calls=n=>n+' Codex request'+(n===1?'':'s')

// Drafts stay in this window when the player follows an agent or pans away.
// No meeting text is stored in the browser or put on the 3D wall displays.
function useDraft(cache,key,initial){
  const [value,set]=useState(()=>cache[key]??initial)
  return [value,next=>{cache[key]=next;set(next)}]
}

// The same interaction is available at the 3D table and on the attendance
// strip. A click focuses an agent. It can never send a prompt or assign work.
function useSeatAction(ref,handler){
  useEffect(()=>{
    if(!ref)return
    ref.current=handler
    return ()=>{ref.current=undefined}
  },[ref,handler])
}
function reveal(root,id){
  const row=[...root.current?.querySelectorAll('[data-attendee]')||[]]
    .filter(el=>el.dataset.attendee===id).at(-1)
  if(!row)return
  row.scrollIntoView({block:'nearest'})
  if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    row.animate?.([{background:'#33716696'},{background:'transparent'}],{duration:1200})
}

function Banner({title,stage,children}){
  return <div className="meeting-head">
    <div className="ops-head"><small><Icon name="Standup"/>Conference room</small>{children}</div>
    <h1>{title}</h1>
    {stage!=null&&<div className="meeting-steps">
      {['Invite','Discuss','Assign','Plan'].map((s,i)=><span key={s} className={i===stage?'current':i<stage?'complete':''}>
        <i>{i<stage?<Icon name="check" size=".92em"/>:i+1}</i>{s}
      </span>)}
    </div>}
  </div>
}

function Invitation({data,m,send,drafts,busy,back,history,open}){
  const free=data.agents.filter(eligible)
  const [chosen,pick]=useDraft(drafts,'invitees',gather(free))
  const ids=chosen.filter(id=>free.some(a=>a.id===id))
  return <>
    <Banner title="Call a meeting" stage={0}/>
    <div className="meeting-content">
      <p className="meeting-copy">Bring up to eight agents to the table. Hear their take on your idea before giving anyone a job.</p>
      <div className="invite-count">
        <b>{ids.length} / 8 seats</b>
        <button onClick={()=>pick(gather(free))} disabled={!free.length}>Select {free.length>8?'first 8':'all'}</button>
        <button onClick={()=>pick([])} disabled={!ids.length}>Clear</button>
      </div>
      <div className="invite-grid">
        {data.agents.map(a=>{
          const included=ids.includes(a.id)
          return <button key={a.id} className="invite-player" aria-label={'Invite '+a.name}
            aria-pressed={included} disabled={!eligible(a)||!included&&ids.length>=8}
            title={a.name+' · '+a.role} onClick={()=>pick(toggle(ids,a.id))}>
            <Portrait agent={a}/><span><strong>{a.name}</strong><small>{eligible(a)?a.role:'On a job'}</small></span>
            <i><Icon name={included?'check':'plus'} size=".98em"/></i>
          </button>
        })}
      </div>
      {!free.length&&<p className="meeting-copy">All agents are on jobs. They can join when their current work ends.</p>}
      <button className="meeting-link" onClick={()=>open('briefing')}><Icon name="radio"/>Quick standup with everyone<Icon name="next"/></button>
      {m?.roles.length>0&&<p className="meeting-warning">Open the previous plan again from Meeting records. Assigned tasks will continue.</p>}
      {m?.goal&&data.meetingHistory?.length===12&&<p className="meeting-warning">This will replace the oldest meeting record. Its missions stay in the log.</p>}
      {(m?.goal||data.meetingHistory?.length>0)&&<button className="meeting-link" onClick={history}><Icon name="report"/>Meeting records<Icon name="next"/></button>}
    </div>
    <div className="meeting-foot">
      <p>Gathering the team uses no Codex requests.</p>
      <div>{back&&<Tool icon="back" label="Back to plan" onClick={back}/>}
        <Button icon="Standup" className="gather" disabled={busy||!ids.length} onClick={()=>send('meetingCall',{invitees:ids,previousId:m?.id})}>Gather team ({ids.length})</Button>
      </div>
    </div>
  </>
}

function Round({round,data,onSpeak}){
  return <div className="meeting-round">
    <div className="boss-question">
      <div><Icon name="crown"/>Big Boss<time>{time(round.at)}</time></div>
      <p>{round.text}</p>
    </div>
    {round.answers.map(a=>{
      const agent=nameFor(data,a.agentId)
      return <article key={a.agentId} data-attendee={a.agentId} className={'meeting-answer '+a.status}>
        {agent&&<Portrait agent={agent}/>}
        <div><h3>{a.name}<span>{agent?.role}</span></h3>
          {answering(a)?<p className="thinking">{a.status==='working'?'Considering your idea…':'Waiting to speak'}</p>:
            <p>{a.text||'Stopped before replying.'}</p>}
          {a.status==='done'&&<div className="meeting-response-actions">
            {a.suggestion&&<span title={a.suggestion}>Suggested role · {a.suggestion}</span>}
            {onSpeak&&<ReadAloud text={a.text} agentId={a.agentId} name={a.name} onSpeak={id=>onSpeak(id?a:null)}/>}
          </div>}
        </div>
      </article>
    })}
  </div>
}

function Discussion({data,m,send,drafts,busy,seated,onSpeak,assign,attendeeAction}){
  const members=crew(data,m)
  const [question,edit]=useDraft(drafts,'question','')
  const [to,target]=useDraft(drafts,'to','all')
  const [end,confirm]=useState(false)
  const [skip,unlock]=useState(false)
  const [offline,note]=useDraft(drafts,'notesOnly',!data.codex.available)
  const round=m.rounds.at(-1)
  const pending=round?.answers.some(answering)
  const replies=round?.answers.filter(a=>a.status==='done')||[]
  const present=members.filter(a=>seated.includes(a.id)&&eligible(a))
  const available=members.filter(eligible)
  const recipients=available.filter(a=>to==='all'||a.id===to)
  const joined=members.length===present.length
  const notes=!data.codex.available||offline
  const initial=!m.goal,limit=m.rounds.length>=12
  const feed=useRef(null)
  const focus=id=>{
    reveal(feed,id)
    if(!notes&&available.some(a=>a.id===id))target(id)
  }
  useSeatAction(attendeeAction,focus)
  const ready=skip||notes||recipients.every(a=>seated.includes(a.id))
  // Never upgrade a private draft to a model request on navigation or
  // reconnection. Picking a recipient in the menu is an explicit change.
  useEffect(()=>{
    if(!data.codex.available)note(true)
  },[data.codex.available])
  useEffect(()=>{
    const timer=setTimeout(()=>unlock(true),12500)
    return ()=>clearTimeout(timer)
  },[m.id])
  useEffect(()=>{
    // A disappearing recipient must not turn a private follow-up into a
    // full table request. Keep the draft and ask for a new recipient.
    if(to!=='all'&&!available.some(a=>a.id===to))target('')
  },[to,available.map(a=>a.id).join(',')])
  useEffect(()=>{
    if(feed.current)feed.current.scrollTop=feed.current.scrollHeight
  },[round?.id])
  const presentIdea=async()=>{
    if(await send('meetingPresent',{round:m.rounds.length,text:question,recipients:recipients.map(a=>a.id),
      notesOnly:notes,confirmUsage:!notes})){
      edit('')
    }
  }
  return <>
    <Banner title={initial?'Present your idea':'At the table'} stage={1}>
      <button className="leave-table" onClick={()=>confirm(true)}>End meeting</button>
    </Banner>
    <div className="table-attendance">
      <div className="seat-row">{members.map(a=><button key={a.id} className={seated.includes(a.id)?'seated':''} onClick={()=>focus(a.id)}
        aria-pressed={!notes&&to===a.id}
        aria-label={'Focus '+a.name} title={a.name+(seated.includes(a.id)?' · At the table':' · On the way')+(notes?'':' · Ask individually')}>
        <Portrait agent={a}/><i/>
      </button>)}</div>
      <span aria-live="polite">{present.length}/{members.length} seated</span>
      {!pending&&replies.length>1&&<ReadAloud key={round.id} answers={replies} onSpeak={id=>{
        if(id)reveal(feed,id)
        onSpeak(id?replies.find(a=>a.agentId===id):null)
      }}/>}
    </div>
    <div className="meeting-content discussion-feed" ref={feed}>
      {initial?<div className="empty-table">
        <div className={'table-signal'+(joined?' ready':'')}><Icon name={joined?'Standup':'radio'} size="2.2rem"/></div>
        <h2>{!members.length?'No attendees left':joined?'The floor is yours':'Gathering the team'}</h2>
        <p>{!members.length?'End this meeting to choose other agents.':joined?'Describe the problem, the result you want and any limits. Your team will weigh in.':
          'You can prepare your idea while they walk to the table.'}</p>
        {joined&&available.length>1&&!notes&&<p className="seat-hint">Select a person at the table to ask just them.</p>}
      </div>:m.rounds.map(r=><Round key={r.id} round={r} data={data} onSpeak={onSpeak}/>)}
    </div>
    <div className="meeting-foot">
      {end?<><p>Release the room and stop outstanding replies? The meeting record will stay here.</p>
        <div><Button onClick={()=>confirm(false)}>Stay</Button><Button className="danger" onClick={()=>send('meetingEnd')} disabled={busy}>End and leave</Button></div></>:
        pending?<><p role="status">{round.answers.filter(a=>!answering(a)).length} of {round.answers.length} responses in · Up to three at a time</p>
          <Button icon="stop" disabled={busy} onClick={()=>send('meetingStop',{roundId:round.id})}>Stop feedback</Button></>:
        <>
          {!limit&&<><textarea rows={initial?4:2} aria-label={initial?'Your idea':'Follow-up question'} value={question} maxLength={2000}
            onChange={e=>edit(e.target.value)} placeholder={initial?'What should we solve, Big Boss?':'Ask a follow-up or add a detail…'}/>
          {data.codex.available?<div className="meeting-target">
            <select aria-label="Ask for feedback from" value={notes?'notes':to}
              onChange={e=>{note(e.target.value==='notes');if(e.target.value!=='notes')target(e.target.value)}}>
              {to===''&&<option value="" disabled>Choose a speaker</option>}
              <option value="all">Everyone available ({available.length})</option>
              {available.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
              <option value="notes">Notes only</option>
            </select>
            <span>{notes?'No request':data.codex.training?'Scripted replies':calls(recipients.length)}</span>
          </div>:<p>Codex is offline. Save the idea and plan roles locally. <button className="inline-link" onClick={()=>send('probe')}>Check sign-in</button></p>}
          {!notes&&!data.codex.training&&<p>Read-only feedback uses meeting notes and each speaker’s profile. No assignments start yet.</p>}
          {notes&&data.codex.available&&<p>Save here. Later questions to agents can include these notes.</p>}</>}
          {limit&&<p>12 rounds complete. Save a plan or end the meeting.</p>}
          <div>
            {!initial&&<Button className="gather" icon="role" onClick={assign} disabled={!members.length||busy}>Assign roles</Button>}
            {!limit&&<Button className={initial?'gather':''} icon={notes?'report':'send'} onClick={presentIdea}
              disabled={busy||!ready||!question.trim()||!notes&&!recipients.length}>{notes?'Save note':initial?'Present idea':'Ask again'}</Button>}
          </div>
        </>}
    </div>
  </>
}

function Roles({data,m,drafts,busy,send,back,attendeeAction}){
  const members=crew(data,m)
  const [brief,revise]=useDraft(drafts,'brief',m.brief||m.goal)
  const content=useRef(null)
  useSeatAction(attendeeAction,id=>reveal(content,id))
  const [roles,set]=useDraft(drafts,'roles',m.roles.map(r=>({...r})))
  const selected=roles.filter(r=>members.some(a=>a.id===r.agentId))
  function include(agent,checked){
    const answer=m.rounds.flatMap(r=>r.answers).filter(a=>a.agentId===agent.id&&a.suggestion).at(-1)
    const usual=typeof agent.role==='string'?agent.role.trim().slice(0,80):''
    set(checked?[...selected,{agentId:agent.id,role:answer?.suggestion||usual||'Contributor',instruction:''}]:
      selected.filter(r=>r.agentId!==agent.id))
  }
  function patch(id,value){set(selected.map(r=>r.agentId===id?{...r,...value}:r))}
  return <>
    <Banner title="Assign roles" stage={2}/>
    <div className="meeting-content" ref={content}>
      <label className="brief-editor">Shared objective
        <textarea rows="3" value={brief} maxLength={2000} onChange={e=>revise(e.target.value)}/>
      </label>
      <p className="meeting-copy">Add decisions from the discussion here. Each person gets this objective and their own assignment.</p>
      <details className="role-idea"><summary>Review idea and feedback</summary>
        {m.rounds.map(r=><Round key={r.id} round={r} data={data}/>)}
      </details>
      {members.map(a=>{
        const row=selected.find(r=>r.agentId===a.id)
        return <div className={'project-role'+(row?' included':'')} key={a.id} data-attendee={a.id}>
          <label><Portrait agent={a}/><span><b>{a.name}</b><small>{a.role}</small></span>
            <input aria-label={'Include '+a.name} type="checkbox" checked={!!row} onChange={e=>include(a,e.target.checked)}/></label>
          {row&&<div>
            <label>Project role<input type="text" maxLength={80} aria-label={'Role for '+a.name} value={row.role} onChange={e=>patch(a.id,{role:e.target.value})}/></label>
            <label>Deliverable <span>optional</span><textarea rows="2" value={row.instruction} aria-label={'Deliverable for '+a.name}
              maxLength={600} onChange={e=>patch(a.id,{instruction:e.target.value})} placeholder="What should they produce?"/></label>
          </div>}
        </div>
      })}
    </div>
    <div className="meeting-foot">
      <p>{selected.length} assigned · {members.length-selected.length} unassigned. Project roles leave profiles unchanged. Saving starts no work.</p>
      <div><Tool label="Back to meeting" icon="back" onClick={back}/>
        <Button className="gather" icon="check" disabled={busy||!brief.trim()||!selected.length||selected.some(r=>!r.role.trim())}
          onClick={()=>send('meetingPlan',{roles:selected,brief,planId:m.planId})}>{atTable(m)?'Save plan and adjourn':'Save plan'}</Button></div>
    </div>
  </>
}

function Record({data,m,open,assign,send,busy,start,history,onSpeak,drafts}){
  const [confirm,set]=useState('')
  const assigned=m.phase==='assigned'
  const planned=m.phase==='planned'
  const find=id=>data.tasks.find(t=>t.id===id)
  const reports=m.roles.filter(r=>find(r.taskId)?.status==='Done')
  const owners=new Set([...m.roles.map(r=>r.agentId),...reports.map(r=>find(r.taskId).agentId)])
  const members=data.agents.filter(a=>owners.has(a.id))
  const [lead,choose]=useDraft(drafts,'lead','')
  const leader=members.find(a=>a.id===lead)
  const delivered=assigned&&!m.summaryId&&reports.length===m.roles.length
  const canCombine=delivered&&members.length>0
  useEffect(()=>{
    if(lead&&!leader)choose('')
    if(confirm==='meetingCombine'&&(!leader||!canCombine))set('')
  },[lead,leader?.id,confirm,canCombine])
  const summary=find(m.summaryId)
  const show=id=>open('Missions',{taskId:id})
  const count=planned?m.roles.length:1
  return <>
    <Banner title={assigned?'Team assignments':planned?'Ready for review':'Meeting record'} stage={m.roles.length?3:null}>
      <button className="leave-table" onClick={history}>Records</button>
    </Banner>
    <div className="meeting-content">
      <div className="meeting-label"><Icon name="crown"/>Shared objective</div>
      <p className="project-goal">{m.brief||m.goal||'Meeting ended without a brief.'}</p>
      {!!m.rounds.length&&<details className="role-idea" open={!m.roles.length}><summary>Meeting notes · {m.rounds.length} {m.rounds.length===1?'round':'rounds'}</summary>
        {m.rounds.map(r=><Round key={r.id} round={r} data={data} onSpeak={onSpeak}/>)}
      </details>}
      {assigned&&<div className="project-progress"><b>{reports.length}/{m.roles.length} delivered</b>
        <progress max={m.roles.length} value={reports.length}/></div>}
      {m.roles.map(r=>{
        const job=find(r.taskId),owner=nameFor(data,job?.agentId||r.agentId)
        const Member=job?'button':'div'
        return <Member key={r.agentId} className="plan-owner" onClick={job?()=>show(r.taskId):undefined}>
          {owner&&<Portrait agent={owner}/>}
          <span><b>{owner?.name||'Unavailable'}<small>{r.role}</small></b>
            {r.instruction&&<p>{r.instruction}</p>}
            {job&&<strong><Icon name={job.status==='Done'?'check':'Missions'}/>{job.status} · View task</strong>}
          </span>{job&&<Icon name="next"/>}
        </Member>
      })}
      {summary&&<button className="meeting-link" onClick={()=>show(summary.id)}><Icon name="report"/>Combined report · {summary.status}<Icon name="next"/></button>}
      {delivered&&!canCombine&&<p className="meeting-warning">No project members remain. Open each assignment to review its report.</p>}
      {canCombine&&<label className="meeting-target">Combine reports with
        <select aria-label="Project lead" value={leader?.id||''} disabled={!!confirm} onChange={e=>choose(e.target.value)}>
          <option value="" disabled>Choose lead</option>
          {members.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </label>}
    </div>
    <div className="meeting-foot">
      {confirm?<><p>{data.codex.training?'Scripted training only.':calls(count)+' using your plan. '+(data.write?'Workspace edits are enabled.':'Agents must ask before editing files.')}</p>
        <p>{planned?'Each agent gets the objective, their assignment and normal mission context. Jobs run one at a time.':leader?.name+' will receive the project goal and the completed reports.'}</p>
        <div><Button onClick={()=>set('')}>Back</Button>
          <Button className="primary" disabled={busy||!data.codex.available||!planned&&(!leader||!canCombine)} onClick={async()=>{
            if(await send(confirm,{planId:m.planId,agentId:leader?.id,confirmUsage:true,workspaceWrite:!!data.write}))set('')
          }}>{planned?'Send assignments':'Request report'}</Button></div>
      </>:<>
      {planned&&members.length!==m.roles.length&&<p>Edit the plan to remove unavailable agents.</p>}
      {(planned||canCombine)&&!data.codex.available&&<p>Connect Codex to run work. <button className="inline-link" onClick={()=>open('settings')}>Settings</button></p>}
      {planned&&<div><Button icon="edit" onClick={assign}>Edit roles</Button><Button className="gather" icon="send"
        disabled={!data.codex.available||members.length!==m.roles.length} onClick={()=>set('meetingDispatch')}>Review launch</Button></div>}
      {canCombine&&<Button className="gather" icon="Crew" disabled={!data.codex.available||!leader} onClick={()=>set('meetingCombine')}>Combine reports</Button>}
      <div>{assigned&&<Button icon="Crew" onClick={()=>open('Crew')}>See crew</Button>}
        <Button icon="Standup" onClick={start}>New meeting</Button></div>
      </>}
    </div>
  </>
}

function History({data,onSpeak,back,open,send,busy}){
  const records=[data.meeting,...data.meetingHistory].filter(m=>m?.goal)
  const [display,expand]=useState(null)
  return <>
    <Banner title="Meeting records"><Tool icon="back" label="Back from records" onClick={back}/></Banner>
    <div className="meeting-content">
      <p className="meeting-copy">The latest meeting and up to 12 previous records are saved on this device. Opening a plan starts no work.</p>
      {records.map(m=><details key={m.id} className="role-idea" open={display===m.id}
        onToggle={e=>{if(e.target===e.currentTarget)expand(e.currentTarget.open?m.id:old=>old===m.id?null:old)}}>
        <summary>{time(m.createdAt)} · {(m.brief||m.goal).slice(0,80)}
          <small>{m.roles.length?(m.phase==='planned'?'Saved plan':'Assignments'):'Notes'} · {m.rounds.length} {m.rounds.length===1?'round':'rounds'}</small></summary>
        {display===m.id&&<>
          {m.roles.length>0&&<Button className="gather" icon="role" disabled={busy} onClick={()=>
            m.id===data.meeting.id?back():send('meetingResume',{projectId:m.id})}>Open plan</Button>}
          {m.brief&&m.brief!==m.goal&&<p className="project-goal">{m.brief}</p>}
          {m.roles.map(r=><button key={r.agentId} className="meeting-link" disabled={!r.taskId} onClick={()=>open('Missions',{taskId:r.taskId})}>
            {nameFor(data,r.agentId)?.name} · {r.role}{r.taskId&&<Icon name="next"/>}</button>)}
          {m.summaryId&&<button className="meeting-link" onClick={()=>open('Missions',{taskId:m.summaryId})}>Combined report<Icon name="next"/></button>}
          {m.rounds.map(r=><Round key={r.id} round={r} data={data} onSpeak={onSpeak}/>)}
        </>}
      </details>)}
    </div>
  </>
}

export default function Meeting({data,open,drafts,seated,onSpeak,create,resetCreate,attendeeAction}){
  const m=data.meeting
  const [busy,set]=useState(false)
  const [view,show]=useState('')
  if(drafts.id!==m?.id){drafts.id=m?.id;drafts.current={}}
  const cache=drafts.current??={}
  async function send(action,payload={}){
    if(busy)return
    set(true)
    const response=await command(action,{id:m?.id,...payload})
    if(response&&['meetingCall','meetingPlan','meetingEnd','meetingResume'].includes(action)){
      if(action==='meetingCall'||action==='meetingResume')resetCreate()
      show('')
    }
    set(false)
    return response
  }
  const record=!!m&&m.phase!=='ended'||!!m?.goal
  const invite=(view==='invite'||create||!record)&&!atTable(m)
  const props={data,m,send,busy,drafts:cache,onSpeak,open,attendeeAction}
  return <aside className="meeting-desk" aria-label="Meeting room">
    {view==='history'?<History {...props} back={()=>{show('');resetCreate()}}/>:
      invite?<Invitation {...props} back={record?()=>{show('');resetCreate()}:null} history={()=>show('history')}/>:
      view==='roles'&&['planned','discussion'].includes(m.phase)?<Roles {...props} back={()=>show('')}/>:
      atTable(m)?<Discussion {...props} seated={seated} assign={()=>show('roles')}/>:
      <Record {...props} history={()=>show('history')} start={()=>show('invite')} assign={()=>show('roles')}/>}
  </aside>
}
