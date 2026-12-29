import React, {useState,useRef,useEffect} from 'react'
import Icon from './Icon'
import {Button,Dot,Portrait,Tool} from './Shared'
import {Directory,rooms} from './Base'
import Diorama from './Diorama'
import {useMarkets,Report} from './Markets'
import './rooms.css'

const usd=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2})
function Goal({funds,masked,expand}){
  const value=Number.isFinite(funds)?Math.max(0,Math.min(1000000,funds)):undefined
  return <button className="goal" title="Available buying power · Open financial report" onClick={expand} aria-label="Expand funding board">
    <span><b>World domination</b><strong>{masked?'Hidden':value===undefined?'—':usd.format(funds)} <em>/</em> $1,000,000</strong></span>
    <span role="meter" aria-label="Available buying power" aria-valuemin={0} aria-valuemax={1000000} aria-valuenow={value}>
      <i style={{width:(value||0)/10000+'%'}}/>
    </span>
  </button>
}

function Party({agents,selected,select}){
  const strip=useRef(null)
  useEffect(()=>{
    const target=strip.current?.querySelector('[aria-pressed=true]')
    if(target)strip.current.scrollLeft=target.offsetLeft-strip.current.clientWidth/2+target.offsetWidth/2
  },[selected?.id])
  return <div className="party" ref={strip} aria-label="Operatives" onWheel={e=>{
    if(Math.abs(e.deltaY)>Math.abs(e.deltaX))strip.current.scrollLeft+=e.deltaY
  }}>
    {agents.map(a=><button key={a.id} className={a.status} aria-label={a.name} aria-pressed={selected?.id===a.id}
      title={a.name+' · '+a.role+' · '+a.activity} onClick={()=>select(a)}>
      <Portrait agent={a}/><Dot status={a.status}/>
    </button>)}
  </div>
}

const notices={watch:'Watch alert',watchDone:'Watch complete',reminder:'Reminder due',chat:'New message',standup:'Standup reply',meeting:'Meeting feedback',permission:'Approval needed',complete:'Mission complete'}
function Notice({notice,agents,tasks,watches,open,select,clearNotice}){
  const {kind,taskId,watchId,watchIds,agentId}=notice
  const group=watchIds&&watches.filter(w=>w.unread&&watchIds.includes(w.id))
  const agent=agents.find(a=>a.id===agentId)
  if(!Object.hasOwn(notices,kind)||(group?!group.length:!agent))return null
  if(watchId&&!watches.some(w=>w.id===watchId&&(kind==='watchDone'?w.remaining===0&&w.paused:w.unread)))return null
  if(taskId&&!tasks.some(t=>t.id===taskId&&t.status===(kind==='permission'?'Permission':'Done')))return null
  function follow(){
    clearNotice()
    if(group)open('Watches',{alerts:true})
    else if(watchId)open('Watches',{id:watchId})
    else if(taskId)open('Missions',{taskId})
    else if(kind==='standup')open('Standup')
    else if(kind==='meeting')open('meeting')
    else select(agent)
  }
  return <div className={'lair-notice hud '+kind} role="status">
    <button onClick={follow} aria-label={group?'Review watch alerts':notices[kind]+' from '+agent.name}>
      {group?<><Icon name="Watches"/><span><b>{group.length} watch alert{group.length===1?'':'s'}</b>Review alerts</span></>
        :<><Portrait agent={agent}/><span><b>{notices[kind]}</b>{agent.name}</span>
          {notice.xp>0&&<strong className="earned-xp">+{notice.xp} XP{notice.level&&<small>Level {notice.level}</small>}</strong>}</>}
      <Icon name="next"/>
    </button>
    <Tool icon="x" label="Dismiss notification" onClick={clearNotice}/>
  </div>
}

export default function Lair(props) {
  const {agents,selected,select,open,room,visit,approvals,briefing,traderId,dismissed,onFinish}=props
  const [expanded,show]=useState(false)
  const [stage,setStage]=useState('Radio call')
  const [unavailable,failed]=useState(false)
  const market=useMarkets(props.hideFinances,props.training)
  const expand=()=>show(true)
  const trader=agents.find(a=>a.id===traderId)
  const {network,meetingPanel,meeting,meetingPhase,onSeated,feedback}=props
  const speaker=meetingPanel&&feedback&&meeting?.speaking&&agents.find(a=>a.id===meeting.speaking)
  const guided=network||meetingPanel
  const meetingAction=meeting?'Return to meeting':meetingPhase==='planned'||meetingPhase==='assigned'?'Team plan':'Call meeting'
  const invited=meeting?.invitees.join(',')
  useEffect(()=>{
    if(unavailable&&meeting)onSeated(meeting.invitees)
  },[unavailable,meeting?.id,invited])
  const action={
    base:['plus','Spawn agent',()=>open('spawn')],
    lair:['plus','Spawn agent',()=>open('spawn')],
    work:['Missions','Mission log',()=>open('Missions',{taskId:selected?.currentTaskId})],
    conference:['Standup',meeting?'Join meeting':briefing?'Full standup':'Brief the team',()=>open(meeting?'meeting':briefing?'Standup':'briefing')],
    office:approvals.length?['assign','Review requests ('+approvals.length+')',()=>open('Missions',{taskId:approvals[0].id})]
      :selected?['crown','CEO briefing',()=>visit('office')]:['report','Mission reports',()=>open('Missions')],
    hr:['plus','Spawn agent',()=>open('spawn')],
    finance:['trade','Trading floor',()=>visit('trading')],
    trading:trader?['shield','Terminate trader',()=>open('fire',{agentId:trader.id})]:['user','Human Resources',()=>visit('hr')],
    security:['shark','Shark tank',()=>visit('sharks')],
    sharks:['shield','Call security',()=>visit('security')],
    it:['settings','System settings',()=>open('settings')]
  }[room]
  useEffect(()=>{
    if(!dismissed)setStage('Radio call')
    else if(unavailable)onFinish()
  },[dismissed,unavailable])
  return <section className={'map '+room+'-room'} aria-label={rooms[room]?.[0]||'Volcano headquarters'}>
    <Diorama {...props} market={market} expand={expand} status={setStage} onUnavailable={()=>failed(true)}/>
    {unavailable && <p className="renderer-error">3D graphics unavailable. Restart Midas Operandi to restore WebGL.</p>}
    {dismissed && <button className="dispatch hud" onClick={props.followDispatch} title="Locate Security" aria-label="Follow Security">
      <Icon name="radio"/><span aria-live="polite"><b>{stage}</b> · {dismissed.name}</span><Icon name="Missions"/>
    </button>}
      {!guided&&<Goal masked={market.data.masked} funds={market.data.funds} expand={expand}/>}
      <div className="room-bar">
        <Directory room={room} visit={visit}/>
        {network?<button className="hud call-board" onClick={()=>open('Crew')}><Icon name="fit"/>Frame crew</button>:
          meetingPanel?<button className="hud call-board" onClick={props.frameTable}><Icon name="fit"/>View table</button>:
          !['office','lair','it','trading'].includes(room)&&<button className={'hud call-board'+(meeting?' active':'')} title={meetingAction} onClick={()=>open('meeting')}>
            <Icon name="Standup"/>{meetingAction}
          </button>}
        {room==='office' && <label className="summon hud"><Icon name="user"/>Summon<Icon name="down" size="1em"/>
          <select aria-label="Summon agent" value="" onChange={e=>select(agents.find(a=>a.id===e.target.value),'office')}>
            {agents.map(a=><option key={a.id} value={a.id}>{a.name} · {a.role}</option>)}
            <option disabled value="">Summon</option>
          </select>
        </label>}
        {room==='lair' && <Tool className="hud" label="Open standup at the globe" icon="Standup" onClick={()=>open('Standup')}/>}
        {room==='it' && <Tool className="hud" icon="radio" label="Open watches" onClick={()=>open('Watches')}/>}
        {room==='trading' && <Tool className="hud" icon="trade" label="Expand trading board" onClick={expand}/>}
      </div>
      {props.notice&&!dismissed&&<Notice {...props}/>}
      {speaker&&!dismissed&&!props.notice&&<button key={speaker.id} className="speaker-card"
        aria-label={'Focus on '+speaker.name+' at the table'} onClick={()=>props.onAttendee(speaker.id)}>
        <Portrait agent={speaker}/>
        <span><b><i aria-hidden="true"><i/><i/><i/><i/></i>{feedback.name}</b>
          <span>{feedback.text}</span>
        </span>
        <Icon name="next"/>
      </button>}
      <Party agents={agents} selected={selected} select={select}/>
      {!guided&&action&&<Button className="primary spawn" icon={action[0]} onClick={action[2]}>{action[1]}</Button>}
      {expanded && <Report {...market} connect={()=>open('connections',{provider:'polymarket'})} close={()=>show(false)}/>}
  </section>
}
