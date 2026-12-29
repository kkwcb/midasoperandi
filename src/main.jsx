import React, {useEffect, useRef, useState} from 'react'
import ReactDOM from 'react-dom'
import { keyWarning,looksPrivate } from '../server/private-text.mjs'
import {command,connect} from './bridge'
import {hidden} from './visibility'
import {Dot, Tool} from './Shared'
import Icon from './Icon'
import Lair from './Lair'
import MusicToggle from './MusicToggle'
import Inspector from './Inspector'
import Watches from './Watches'
import Welcome from './Welcome'
import {Briefing,Missions,Standup} from './Team'
import Dialogs from './Dialogs'
import Personnel from './Personnel'
import './style.css'
import CommandMenu from './CommandMenu'
import Office from './Office'
import Training,{TrainingBar} from './Training'
import './empire.css'
import './game.css'
import Meeting,{atTable} from './Meeting'
import Crew from './Crew'
import './crew.css'
import {teamRank} from '../server/service.mjs'

function Header({page, data, select, codex, open, approvals, visit, alerts, recap}) {
  return <header>
    <div className="brand" aria-label="Midas Operandi">
      <svg width="48" height="48" viewBox="0 0 48 48" aria-hidden="true">
        <circle cx="24" cy="24" r="21" fill="none" stroke="currentColor" strokeWidth="3"/>
        <path d="M10 15L19 20L24 10L29 20L38 15L34 31H14Z M15 33H33V36H15Z" fill="currentColor"/>
        <path d="M21 24L24 20L27 24L24 28Z" fill="#1e1722"/>
      </svg>
      <span><b>Midas</b> Operandi</span>
    </div>
    <nav>{['Lair','Crew','Missions','Watches','Standup'].map(p=>
      <button key={p} aria-current={p===page?'page':undefined} onClick={()=>open(p)}><Icon name={p} size="1.45em"/>{p}
        {p==='Watches' && alerts>0 && <span className="approval-count" title={alerts+' new watch alerts'}>{alerts}</span>}
        {p==='Missions' && approvals>0 && <span className="approval-count" title={approvals+' awaiting approval'}>{approvals}</span>}
      </button>)}</nav>
    <div className="controls">
      {!codex.training&&<button className="connection" title={codex.lastError||codex.detail} onClick={()=>open('settings')}><Dot status={!codex.available||codex.lastError?'Blocked':codex.checking?'Working':'Standby'}/>Codex</button>}
      <CommandMenu {...{data,open,visit,select}}/>
      <MusicToggle/>
      <button className="boss" aria-label="Big Boss" title={recap?'CEO office · See what happened while you were away':'Big Boss · CEO office'} onClick={()=>visit('office')}>
        <Icon name="crown"/><span>Big Boss</span>{recap&&<i className="away-dot" aria-hidden="true"/>}
      </button>
      <Tool icon="settings" label="Settings" onClick={()=>open('settings')}/>
    </div>
  </header>
}

function App() {
  const [data,update] = useState(null)
  const [error,report] = useState('')
  const [notice,notify]=useState(null)
  const [away,setAway]=useState(null)
  const [id,choose] = useState(null)
  const [page,navigate] = useState('Lair')
  const [room,enter] = useState('base')
  const [dismissed,extract] = useState(null)
  const [panel,show] = useState('')
  const [watch,watchView] = useState()
  const [aim,frame] = useState(null)
  const [summoned,summon] = useState(null)
  const [mission,focusTask] = useState()
  const [seated,onSeated]=useState([])
  const [speaker,announce]=useState(null)
  const [voice,onSpeak]=useState(null)
  const meetingDrafts=useRef({})
  const attendeeAction=useRef()
  const [newMeeting,createMeeting]=useState(false)
  const [modal,setModal] = useState(null)
  useEffect(()=>{
    // Inspect only a player's explicit paste into a normal text field. The
    // credential form owns its own fields and never passes through here.
    const paste=e=>{
      const field=e.target
      if(!field?.matches?.('textarea,input[type=text],input[type=search]')||field.closest('.integration-form'))return
      if(looksPrivate(e.clipboardData?.getData('text/plain'))){
        e.preventDefault()
        report(keyWarning)
      }
    }
    document.addEventListener('paste',paste,true)
    return ()=>document.removeEventListener('paste',paste,true)
  },[])
  useEffect(()=>{
    // Choose the first layout before mounting WebGL. Resizing the view
    // during its first WebKit observer callback drops the second resize.
    let first=true
    let previous
    connect((next,cue,summary)=>{
      if(first||cue?.kind==='complete'){
        const rank=teamRank(next.tasks)
        if(previous&&cue?.kind==='complete'&&rank.xp>previous.xp){
          cue={...cue,xp:rank.xp-previous.xp,level:rank.level>previous.level?rank.level:null}
        }
        previous=rank
      }
      if(cue?.kind==='meeting'&&!hidden()){
        const round=next.meeting?.rounds.at(-1)
        const answer=round?.answers.find(a=>a.agentId===cue.agentId&&a.status==='done')
        if(answer)announce({round:round.id,answer})
      }
      if(summary!==undefined)setAway(summary&&{...summary,unread:true})
      if(first&&next.recovered)report('Recovered your team after an interrupted save. Watches are paused, workspace edits are off and finances are hidden. Review unfinished missions before retrying.')
      if(first&&next.onboarding)show('welcome')
      first=false
      update(next)
      if(cue&&next.notices!==false&&!hidden()&&!document.querySelector('dialog[open]')){
        notify(last=>last?.kind==='permission'&&cue.kind!=='permission'?last:cue)
      }
    },report)
    command('get')
  },[])
  useEffect(()=>{
    if(!speaker)return
    const timer=setTimeout(()=>announce(null),5200)
    return ()=>clearTimeout(timer)
  },[speaker])
  useEffect(()=>{
    if(page==='Lair'&&panel==='office'&&away?.unread)setAway({...away,unread:false})
  },[page,panel,away])
  useEffect(()=>{
    if(panel==='welcome'&&data?.onboarding)command('welcomeComplete')
  },[panel,data?.onboarding])
  useEffect(()=>{
    if(!notice)return
    if(page!=='Lair'||dismissed||modal||data?.notices===false||
      ['watch','watchDone','reminder'].includes(notice.kind)&&panel==='watches'||notice.kind==='standup'&&panel==='briefing'||
      notice.kind==='meeting'&&panel==='meeting'||notice.kind==='chat'&&panel==='agent'&&id===notice.agentId){
      notify(null)
      return
    }
    const t=setTimeout(()=>notify(null),notice.kind==='permission'?9200:5600)
    return ()=>clearTimeout(t)
  },[notice,modal,dismissed,page,panel,data?.notices,id])
  function select(agent,destination,watchId) {
    if(!agent)return
    watchView(watchId?{id:watchId}:undefined)
    choose(agent.id)
    navigate('Lair')
    show('agent')
    const place=destination || (page!=='Lair'?'base':room)
    enter(place)
    const meeting=destination==='office'
    summon(meeting?agent.id:null)
    frame(meeting||destination==='trading'?{room:place}:{agent:agent.id})
  }
  function visit(name) {
    if(name==='conference')return open('meeting')
    watchView()
    navigate('Lair')
    if(name==='trading'&&data.traderId)choose(data.traderId)
    enter(name)
    summon(null)
    frame({room:name})
    if(name==='office')show('office')
    else if(['hr','security'].includes(name)||name==='trading'&&!data.traderId)show('personnel')
    else show(['work','trading'].includes(name)?'agent':'')
  }
  function hide(){show('');summon(null);frame({release:true})}
  function open(name,props) {
    if(name==='briefing'&&!atTable(data.meeting)){
      setModal(null)
      navigate('Lair')
      watchView()
      summon(null)
      enter('conference')
      frame({room:'conference'})
      show('briefing')
      return
    }
    if(name==='briefing')name='meeting'
    if(name==='welcome'){setModal(null);navigate('Lair');show('welcome');return}
    if(name==='fire'&&dismissed){report('Security is already handling an order.');return}
    report('')
    if(name==='Crew'||name==='meeting'){
      setModal(null)
      navigate('Lair')
      watchView()
      summon(null)
      if(name==='Crew'){
        enter('base')
        show('crew')
        frame({network:true})
      }else{
        createMeeting(!!props?.new||data.meeting?.phase==='ended')
        show('meeting')
        enter('conference')
        frame({room:'conference',meeting:true})
      }
      return
    }
    if (name==='Watches') {
      navigate('Lair')
      watchView(props)
      summon(null)
      show('watches')
      setModal(null)
      return
    }
    if (name==='Missions') focusTask({id:props?.taskId || approvals[0]?.id})
    if(name==='Lair' && page==='Lair')visit('base')
    if(['Lair','Missions','Standup'].includes(name)) navigate(name)
    else setModal({name,...props})
  }
  function close(){setModal(null);report('')}
  function finish(){
    extract(null)
  }
  useEffect(()=>{
    function escape(e){
      if(e.key!=='Escape'||document.querySelector('dialog[open],.room-list'))return
      if(page!=='Lair')navigate('Lair')
      else if(panel)hide()
    }
    document.addEventListener('keydown',escape)
    return ()=>document.removeEventListener('keydown',escape)
  })
  if(!data)return <div className="loading" role="status">{error||'Opening the lair…'}
    {error&&<button onClick={()=>{report('');command('get')}}>Try again</button>}</div>
  const agent=data.agents.find(a=>a.id===id)||data.agents[0]
  const approvals=data.tasks.filter(t=>t.status==='Permission')
  const line=voice||(speaker&&speaker.round===data.meeting?.rounds.at(-1)?.id?speaker.answer:null)
  const meeting=atTable(data.meeting)?{id:data.meeting.id,invitees:data.meeting.invitees.filter(id=>data.agents.some(a=>a.id===id)),speaking:line?.agentId}:null
  const network=page==='Lair'&&panel==='crew'
  return <>
    <Header data={data} recap={away?.unread} select={select} page={network?'Crew':page==='Lair'&&panel==='watches'?'Watches':page} alerts={(data.watches||[]).filter(w=>w.unread).length} codex={data.codex} open={open} approvals={approvals.length} visit={visit}/>
    {data.codex.training&&<TrainingBar data={data} open={open}/>}
    <main className={'lair'+(panel?' with-panel':'')+(panel==='watches'?' watch-open':'')+(panel==='meeting'||network?' command-open':'')} hidden={page!=='Lair'}>
      <Lair notice={notice} clearNotice={()=>notify(null)} training={data.codex.training} hideFinances={data.hideFinances} agents={data.agents} selected={panel==='agent'?agent:null} select={select} open={open} room={room}
        lowPower={data.lowPower}
        network={network} meeting={meeting} meetingPanel={panel==='meeting'} meetingPhase={data.meeting?.phase} onSeated={onSeated}
        onAttendee={agentId=>attendeeAction.current?.(agentId)} feedback={(voice||data.notices!==false)?line:null}
        frameTable={()=>frame({room:'conference',meeting:true})}
        visit={visit} approvals={approvals} briefing={!meeting&&(panel==='briefing'||page==='Standup')} traderId={data.traderId}
        labels={data.labels!==false} tasks={data.tasks} watches={data.watches||[]} followDispatch={()=>frame({dispatch:true})}
        aim={aim} summoned={summoned} paused={page!=='Lair'} dismissed={dismissed} onFinish={finish}
        pendingTarget={modal?.name==='fire'?modal.agentId:null} hide={hide}/>
      {page==='Lair' && panel && <div className="drawer">
        <Tool icon="x" className="close-drawer hud" label="Close panel" onClick={hide}/>
        {panel==='welcome'&&data.codex.training?<Training {...{data,open,hide,visit}}/> :
          panel==='welcome'? <Welcome data={data} open={open} hide={hide} select={select}/> :
          panel==='meeting'? <Meeting {...{data,open,seated,onSpeak,attendeeAction}} create={newMeeting} resetCreate={()=>createMeeting(false)} drafts={meetingDrafts.current}/> :
          panel==='crew'? <Crew {...{data,open,select}}/> :
          panel==='office'? <Office {...{data,open,select,visit,away}} dismissAway={()=>setAway(null)}/> :
          panel==='watches'? <Watches key={watch?.id||watch?.kind||watch?.agentId||(watch?.add?'add':watch?.alerts?'alerts':'list')} data={data} agent={agent} open={open} select={select} initial={watch}
            configuring={modal?.name==='connections'||modal?.name==='settings'}/> :
          panel==='briefing'? <Briefing data={data}/> :
          panel==='personnel'? <Personnel key={room} room={room} data={data} open={open} select={select} selected={agent}/> :
          <Inspector key={agent.id} agent={agent} open={open} taskId={agent.currentTaskId}
            tasks={data.tasks}
            returnWatchId={agent.id===id?watch?.id:null}
            localAI={data.localAI}
            job={data.queue?.find(j=>j.id===agent.currentJobId)}
            watches={(data.watches||[]).filter(w=>w.agentId===agent.id)}/>}
      </div>}
    </main>
    {page==='Missions' && <main className="missions"><Missions data={data} open={open} select={select} initialTaskId={mission?.id} focusRequest={mission}/></main>}
    {page==='Standup' && <main className="standup"><Standup data={data} open={open} select={select}/></main>}
    {modal && <Dialogs modal={modal} agent={agent} data={data} error={error} report={report} close={close} select={select} open={open}
      onDismiss={target=>{extract(target);if(panel==='agent')hide()}}/>}
    {!modal && error && <div role="alert" className="alert">{error}<Tool icon="x" label="Dismiss" onClick={()=>report('')}/></div>}
  </>
}

ReactDOM.render(<App/>,document.getElementById('root'))
