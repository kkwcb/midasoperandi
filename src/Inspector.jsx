import React, {useLayoutEffect,useRef,useState} from 'react'
import {agentRank,serviceRecord} from '../server/service.mjs'
import {awards,Medal,ServiceRecord} from './Medals'
import {Bubble, Button, Composer, Dot, Feed, Portrait, Stamp, Tool} from './Shared'
import {command} from './bridge'
import {types,frequency,watchLabel} from '../server/watch-types.mjs'
import Icon from './Icon'
import JobTime from './JobTime'

function Comms({agent,open,taskId,watches,job,localAI,returnWatchId}) {
  const agentId = agent.id
  const busy = agent.status !== 'Standby'
  const report=watches.find(w=>w.id===returnWatchId)
  return <>
    {report&&<Button className="link watch-return" icon="back" onClick={()=>open('Watches',{id:report.id})}>
      Back to {types[report.kind].name}
    </Button>}
    <Feed count={agent.messages.length}>
      {agent.messages.map((entry,i)=><Bubble key={i} agent={entry.from==='agent' ? agent : null} entry={entry}/>)}
    </Feed>
    {busy && <div className="progress" role="status">
      <Dot status={agent.status}/><span title={agent.activity}>{job&&<><JobTime job={job}/> · </>}{agent.activity}</span>
      {['message','standup','localChat'].includes(agent.currentKind)
        ? <Tool icon="stop" label="Stop response" onClick={()=>command('stop',{agentId,jobId:agent.currentJobId})}/>
        : agent.currentKind==='watch'?(!report||watches.length>1)&&<Button onClick={()=>open('Watches',watches.length===1?{id:watches[0].id}:{agentId})} className="link">View duties</Button>
        : <Button onClick={()=>open('Missions',{taskId})} className="link">{agent.status==='Permission'?'Review':'Missions'}</Button>}
    </div>}
    <div className="actions">
      <Button icon="assign" onClick={()=>open('assign')}>Assign task</Button>
      <Button icon="report" onClick={()=>command('report',{agentId})}>Status report</Button>
      {localAI&&<Tool icon="brain" label="Ask via Ollama" onClick={()=>open('localChat',{agentId})}/>}
    </div>
    <Composer placeholder={'Message '+agent.name+(agent.messages.at(-1)?.via==='ollama'?' via Codex':'')+'…'} draftKey={agentId}
      onSend={text=>command('message',{agentId,text})}/>
  </>
}

function Memory({agent}) {
  return <>
    <p className="hint">Saved on this computer. {agent.name} uses recent memories in chats and missions. Meeting feedback and scheduled reports omit them.</p>
    <Feed className="notes" count={agent.memory.length}>
      {agent.memory.length===0 && <p>No memories yet. Add a preference or a fact for {agent.name} to remember.</p>}
      {agent.memory.map(({id,text,at})=><div className="note" key={id}>
        <div>{text}<br/><Stamp at={at}/></div>
        <Tool icon="x" label="Forget memory" onClick={()=>{
          if (window.confirm('Forget this memory? Past messages will remain in the conversation.'))
            command('forget',{agentId:agent.id,memoryId:id})
        }}/>
      </div>)}
    </Feed>
    <Composer draftKey={'memory-'+agent.id} icon="plus" placeholder="Add a memory…" label="Save memory"
      onSend={text=>command('remember',{agentId:agent.id,text})}/>
  </>
}

function Profile({agent,open,record,service,rank,project}) {
  return <div className="details">
    <dl>{[['Usual role',agent.role],...(project?[['Project role',project.role]]:[]),['Temperament',agent.temperament],['Rank',rank.title+' · Level '+rank.level+' · '+rank.xp.toLocaleString()+' XP'],['Current activity',agent.activity]].map(([k,v])=>
      <React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}</dl>
    <div className="profile-actions">
      <Button icon="edit" onClick={()=>open('edit')}>Edit profile</Button>
      <Button icon="shield" className="danger" onClick={()=>open('fire',{agentId:agent.id})}>Mark for termination</Button>
    </div>
    <ServiceRecord record={record} service={service}/>
  </div>
}

function Duties({agent,open,watches}){
  return <div className="details duties">
    <p className="hint">{watches.length?'Open a watch to review its history, change its schedule or hand it to a teammate.':
      agent.name+' can monitor a feed or prepare a daily report while you work on other missions.'}</p>
    {watches.map(w=><button className="duty-link" key={w.id} onClick={()=>open('Watches',{id:w.id})}>
      <Icon name={types[w.kind].icon} size="1.62rem"/>
      <div><strong>{watchLabel(w)}</strong>
        <span>{w.paused?'Paused':w.running?'Checking':w.dayTime?'At '+w.dayTime:'Every '+frequency(w.every)}
          {w.unread?' · New alert':w.error?' · Needs attention':''}</span>
      </div>
      <Icon name="next"/>
    </button>)}
    <Button icon="plus" className="primary" onClick={()=>open('Watches',{add:true})}>Assign a watch</Button>
  </div>
}

export default function Inspector({agent,open,taskId,watches=[],job,localAI,returnWatchId,tasks=[]}) {
  const [tab,set] = useState('Comms')
  const service=useRef(null)
  const record=serviceRecord(tasks,agent.id)
  const best=awards(record).filter(a=>a.earned).at(-1)
  function showRecord(){
    set('Profile')
    requestAnimationFrame(()=>{
      service.current?.focus({preventScroll:true})
      service.current?.scrollIntoView({block:'nearest'})
    })
  }
  const latest=agent.messages.at(-1)
  const question=latest?.via==='ollama'&&latest.from==='user'?latest.jobId:null
  useLayoutEffect(()=>{if(question)set('Comms')},[question])
  return <aside className="inspector" aria-label="Agent details">
    <div className="identity">
      <Portrait agent={agent}>
        {best&&<button className="view-medal" aria-label="View service record" title={best.name+' · View service record'} onClick={showRecord}>
          <Medal award={best}/>
        </button>}
      </Portrait>
      <div><h1 title={agent.name}>{agent.name}</h1><p title={agent.role}>{agent.role}</p>
        <span><Dot status={agent.status}/>{agent.status}</span>
      </div>
      <Tool icon="edit" label="Edit agent" onClick={()=>open('edit')}/>
    </div>
    <div className="tabs">
      {['Comms','Memory','Duties','Profile'].map(t=><button key={t} aria-pressed={t===tab} onClick={()=>set(t)}>{t}</button>)}
    </div>
    {tab === 'Comms' && <Comms agent={agent} open={open} taskId={taskId} watches={watches} job={job} localAI={localAI} returnWatchId={returnWatchId}/>}
    {tab === 'Memory' && <Memory agent={agent}/>}
    {tab === 'Duties' && <Duties {...{watches,agent,open}}/>}
    {tab === 'Profile' && <Profile agent={agent} open={open} record={record} service={service}
      rank={agentRank(tasks,agent.id)} project={tasks.find(t=>t.id===taskId)?.project}/>}
  </aside>
}
