import React,{useEffect,useRef,useState} from 'react'
import {Button,Tool,Portrait} from './Shared'
import {DraftEscape} from './Dialogs'
import {command} from './bridge'
import Icon from './Icon'
import {types,frequency,watchLabel} from '../server/watch-types.mjs'
import {publicServices,publicCoins} from '../server/public-feeds.mjs'
import {watchDraft} from './watch-draft'
import './watches.css'

const date=t=>new Date(t).toLocaleString([],{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})
const hue={reminder:'#88e6ce',npm:'#ff9581',news:'#ffc76b',brief:'#fed380',status:'#88e6ce',crypto:'#ffb16c',fx:'#77d9ff',weather:'#77d9ff',stock:'#68efaf',bluesky:'#75aaff',github:'#c8b3ff',x:'#dfe7ff',pulse:'#ffca66',workspace:'#ff9673',codex:'#6de9d1'}
const social=kind=>kind==='x'||kind==='bluesky'
const atLimit=w=>w.remaining===0&&w.paused&&!w.running
function status(w){
  if(w.running)return 'Checking'
  if(w.paused)return 'Paused'
  if(w.error)return 'Retrying'
  if(w.kind==='reminder'||!w.lastAt&&w.dayTime)return 'Scheduled'
  return w.lastAt?'Active':'Starting'
}
function when(w,now) {
  if(w.paused||w.running||!w.nextAt)return status(w)
  if(w.dayTime)return date(w.nextAt)
  const seconds=Math.min(w.every,Math.ceil((w.nextAt-now)/1000))
  if(seconds<=0)return 'Due now'
  if(seconds<60)return 'Next in '+seconds+'s'
  if(seconds<3600)return 'Next in '+Math.ceil(seconds/60)+'m'
  return 'Next at '+new Date(w.nextAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})
}
function WatchState({w,unread}){
  const limited=atLimit(w)
  const label=limited?'Limit reached':status(w)
  return <b className={'watch-state '+(limited?'limited':label)}>{unread?'New alert':label}</b>
}
function Trend({samples,label}){
  if(!samples||samples.length<2)return null
  const low=Math.min(...samples),high=Math.max(...samples),size=high-low
  const points=samples.map((v,i)=>[2+i*196/(samples.length-1),size?54-(v-low)/size*46:31])
  return <svg viewBox="0 0 204 62" preserveAspectRatio="none" role="img" aria-label={label}>
    <path className="chart-grid" d="M2 9H200M2 31H200M2 54H200"/>
    <polygon points={[[2,61],...points,[198,61]].join(' ')} fill="currentColor" fillOpacity=".09"/>
    <polyline vectorEffect="non-scaling-stroke" strokeWidth="2" strokeLinejoin="round" points={points.join(' ')} stroke="currentColor" fill="none"/>
    <circle cx="198" cy={points.at(-1)[1]} r="3" fill="currentColor"/>
  </svg>
}
function chartData(w){
  if(social(w.kind)||['codex','news','npm','reminder'].includes(w.kind))return {}
  const provider=w.latest?.samples
  const label=w.kind==='weather'?'Hourly temperature · °F':w.kind==='stock'?'Recent daily closes + quote':w.kind==='fx'?'Daily ECB rates · Last 30 days':'Last checks'
  return {samples:provider?.length>=2?provider:w.history.map(h=>h.metric).filter(Number.isFinite).reverse(),
    label:provider?.length>=2?label:({github:'Open issues and pull requests',pulse:'Running and queued jobs',
      brief:'Items needing review',status:'Impaired components',workspace:'Top-level files',crypto:'Last trade in USD',fx:'Reference rate'})[w.kind]||'Last checks'}
}
function Sign({kind}){
  return <i className="watch-sign" style={{'--signal':hue[kind]}}><Icon name={types[kind].icon} size="1.52rem"/></i>
}
const groups={
  'Local team':['pulse','reminder','brief','workspace'],
  'Markets':['stock','crypto','fx'],
  'News & social':['news','bluesky','x'],
  'Development':['github','npm','status'],
  'No key needed':Object.keys(types).filter(kind=>!types[kind].usage)
}
function Catalog({start,choose,watches,agent,training}){
  const [busy,setBusy]=useState(false)
  const [group,setGroup]=useState('')
  const sources=Object.entries(types).filter(([kind])=>(!training||kind!=='x')&&(!group||groups[group].includes(kind)))
    .sort(([a],[b])=>Number(b==='reminder')-Number(a==='reminder'))
  const pulse=watches.some(w=>w.kind==='pulse')
  return <div className="watch-catalog">
    {!pulse&&<div className="pulse-starter">
      <div className="sweep" aria-hidden="true"><i/><b/></div>
      <div><small>Try a local watch</small><h2>Team pulse</h2>
        <p>{agent.name} checks the queue and pending approvals every 15 seconds. No account needed.</p>
        <Button className="primary" icon="radio" disabled={busy} onClick={async()=>{
          setBusy(true)
          if(!await start({kind:'pulse',agentId:agent.id,every:15,alert:'change'}))setBusy(false)
        }}>Start team pulse</Button>
      </div>
    </div>}
    <div className="watch-count source-filter">
      <h3>Recurring checks</h3>
      <select aria-label="Watch category" value={group} onChange={e=>setGroup(e.target.value)}>
        <option value="">All sources ({Object.keys(types).length-(training?1:0)})</option>
        {Object.keys(groups).filter(g=>!training||g!=='No key needed').map(g=><option key={g}>{g}</option>)}
      </select>
    </div>
    <div className="source-grid">
      {sources.map(([kind,spec])=>
        <button key={kind} className="source-tile" onClick={()=>choose(kind)} disabled={!spec.label&&watches.some(w=>w.kind===kind)}>
          <Sign kind={kind}/><strong>{training&&kind==='codex'?'Practice report':spec.name}</strong>
          <span>{spec.about}</span>
        </button>)}
    </div>
  </div>
}
const schedule=w=>w.dayTime?'Daily at '+w.dayTime:frequency(w.every)
function reminderPlan(every,dayTime,limit,existing){
  if(limit!==''&&(!Number.isInteger(+limit)||+limit<1||+limit>1000))return 'Enter 1 to 1,000 reminders or leave the limit blank.'
  const daily=every===86400&&dayTime
  const once=Number(limit)===1
  if(existing&&!existing.paused&&existing.every===every&&existing.dayTime===(daily||''))
    return 'Next reminder · '+date(existing.nextAt)
  const timing=daily?'at '+dayTime:(once?'in ':'every ')+frequency(every)
  if(once)return 'Once '+timing+'. Raise or clear the limit to repeat.'
  return (limit===''?'Repeat':limit+' reminders')+(daily?' daily ':' ')+timing+(limit===''?' until paused.':'.')
}
function NewWatch({kind,agent,agents,codex,open,start,existing,cancel,configuring}){
  const editing=!!existing
  const spec=types[kind]
  const reminder=kind==='reminder'
  const [owner,setOwner]=useState(existing?.agentId||agent?.id)
  const [query,setQuery]=useState(spec.sample||'')
  const [every,interval]=useState(existing?.every||(kind==='brief'?86400:reminder?900:spec.every[0]))
  const [dayTime,setDayTime]=useState(existing?existing.dayTime||'':kind==='brief'?'09:00':'')
  const [limit,setLimit]=useState(()=>{
    if(reminder&&(!editing||existing.remaining===0))return 1
    return editing?existing.remaining??'':spec.usage?6:''
  })
  const [notify,setNotify]=useState(existing?.alert||'change')
  const [threshold,setThreshold]=useState(existing?.threshold??'')
  const [original]=useState({limit,dayTime,threshold})
  const form=useRef(null)
  const typedQuery=!editing&&spec.label&&kind!=='status'&&kind!=='crypto'&&query.trim()&&query.trim()!==(spec.sample||'').trim()
  const edited=typedQuery||String(limit)!==String(original.limit)||
    every===86400&&dayTime!==original.dayTime||
    ['above','below'].includes(notify)&&String(threshold)!==String(original.threshold)
  const [optIn,agree]=useState(false)
  const [busy,setBusy]=useState(false)
  const consent=spec.usage&&!codex.training&&!existing?.paused
  const checkX=consent&&kind==='x'&&!!window.subrosaDesktop
  const [xReady,ready]=useState(null)
  useEffect(()=>{
    if(!checkX||configuring)return
    let live=true
    ready(null)
    command('connections').then(reply=>{
      if(live)ready(!!(reply?.result?.configured?.x||reply?.result?.legacy?.x))
    })
    return ()=>{live=false}
  },[checkX,configuring])
  // A different credential, subject or schedule needs its own approval.
  useEffect(()=>agree(false),[configuring,consent,kind,owner,query,every,dayTime,limit,notify,xReady])
  const missing=checkX&&!xReady||consent&&kind==='codex'&&!codex.available
  const sending=consent&&(!optIn||configuring||missing)||reminder&&!editing&&!query.trim()
  const submit=async e=>{
    e.preventDefault()
    if(busy||sending)return
    setBusy(true)
    const fields={every,dayTime:every===86400?dayTime:'',remaining:limit===''?null:Number(limit),alert:notify,
      threshold:threshold===''?null:Number(threshold),confirmUsage:optIn||!!codex.training}
    const ok=await start(editing?fields:{kind,query,agentId:owner,...fields})
    if(!ok)setBusy(false)
  }
  const alerts=<label>Alert me<select value={notify} onChange={e=>setNotify(e.target.value)}>
    <option value="change">{reminder?'Every reminder':social(kind)?'On a new post':kind==='news'?'On a new story':kind==='npm'?'On a version change':'When the result changes'}</option>
    {spec.numeric&&<><option value="above">At or above a threshold</option><option value="below">At or below a threshold</option></>}
    <option value="off">{reminder?'Silent':'Never'}</option>
  </select></label>
  return <form className={'watch-create'+(reminder?' reminder-form':'')} ref={form} onSubmit={submit}>
    <div className="watch-head"><Sign kind={kind}/><div><h2>{spec.name}</h2><p>{spec.about}</p></div></div>
    {editing&&(reminder?<p>Keep the message “{watchLabel(existing)}” and adjust its schedule. {existing.paused?'Resume after saving.':''}</p>:
      <p>Update {watchLabel(existing)}. Past results stay in the history.{existing.paused?' The watch will stay paused.':''}</p>)}
    {!editing&&spec.label&&<label>{spec.label}
      {reminder&&<span className="reminder-length" aria-hidden="true">{query.length} / 160</span>}
      {kind==='status'?<select value={query} onChange={e=>setQuery(e.target.value)}>
        {Object.entries(publicServices).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select>:
        kind==='crypto'?<select value={query} onChange={e=>setQuery(e.target.value)}>
          {publicCoins.map(symbol=><option key={symbol}>{symbol}</option>)}</select>:
        kind==='codex'?<textarea required maxLength={1600} rows={6} value={query} onChange={e=>setQuery(e.target.value)}/>:
        <input type="text" required maxLength={reminder?160:kind==='news'?80:kind==='npm'?214:256} value={query} onFocus={e=>{if(query===spec.sample)e.target.select()}} autoComplete="off" spellCheck={false}
          onChange={e=>setQuery(e.target.value)} placeholder={spec.sample}/>}
    </label>}
    <div className="watch-pair">
      {!editing&&<label>Assigned agent<select value={owner} onChange={e=>setOwner(e.target.value)}>
        {agents.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>}
      <label>{reminder?'Remind every':'Check every'}<select value={every} onChange={e=>interval(Number(e.target.value))}>
        {spec.every.map(v=><option value={v} key={v}>{frequency(v)}</option>)}</select></label>
      {every===86400&&<label>Daily time (local)<input type="time" value={dayTime}
        onChange={e=>setDayTime(e.target.value)}/></label>}
      <label>{editing?(reminder?'Reminders left':'Checks left'):'Stop after'}<input type="number" min={1} max={1000} step={1}
        value={limit} onChange={e=>setLimit(e.target.value)} placeholder="No limit"/></label>
      {reminder&&alerts}
    </div>
    {reminder?<p className="schedule-hint">{reminderPlan(every,dayTime,limit,existing)}</p>:<>
      <p className="schedule-hint">{every===86400&&dayTime?'Runs daily at '+dayTime+' local time. ':''}
        {limit===''?'Checks continue until paused.':'Pauses after '+limit+(Number(limit)===1?' attempt.':' attempts.')+' Manual checks and canceled runs count.'}</p>
      {alerts}
    </>}
    {['above','below'].includes(notify)&&<label>{kind==='weather'?'Temperature in °F':'Price in quote currency'}
      <input type="number" value={threshold} required step="any" onChange={e=>setThreshold(e.target.value)}/></label>}
    {!editing&&kind==='x'&&<Button className="link" icon="settings" onClick={()=>open('connections',{provider:'x'})}>
      {xReady?'Manage X credentials':'Set up X credentials'}</Button>}
    {!editing&&kind==='codex'&&!codex.available&&<Button className="link" icon="settings" onClick={()=>open('settings')}>Check Codex sign-in</Button>}
    <div className="watch-note">
      {reminder?<><strong>{codex.training?'Real timer · Training window only':'Local reminder'}</strong>
        <p>{notify==='off'?'Recorded in history without an alert.':'IT screens and desktop alerts omit the text.'}</p></>:
        codex.training?<p>Training uses rotating samples and scripted reports. No live requests or API charges.</p>:<>
      <strong>{spec.source}</strong>
      <p>{kind==='codex'?'Runs read-only in the team workspace. Reports may include workspace contents.':
        kind==='workspace'?'Only visible files directly inside the workspace are counted.':
        kind==='brief'?'Uses local counts only. No message contents, account details or Codex usage.':
        kind==='pulse'?'Runs locally with your team’s existing mission history.':
        kind==='status'?'Checks the service’s public status page. Counts affected components and open incidents.':
        kind==='crypto'?'Shows the last trade in USD. Quotes are informational. No orders are placed.':
        kind==='fx'?'Reference rates update on working days. Enter two currencies such as USD/ZAR.':
        kind==='stock'?'Only the ticker goes to the provider. Quotes are informational. No orders are placed.':
        kind==='weather'?'Only your city and its coordinates go to the weather provider.':
        kind==='github'?'Checks a public repo for changes and its latest full release.':
        kind==='npm'?'Sends the public package name to npm. Checks metadata only. Nothing is installed.':
        kind==='news'?'Sends your search terms to Algolia. Headlines stay out of agent prompts.':
        'Only public posts appear here. They stay out of agent prompts.'}</p>
      </>}
      {consent&&<p>Up to {Math.min(86400/every,Number(limit)||Infinity)} scheduled {kind==='x'?'checks':'reports'} per day. Manual checks also use your account.</p>}
      {checkX&&!xReady&&<p role="status">{xReady===null?'Checking X setup…':'Connect an X bearer token before starting paid reads.'}</p>}
      {consent&&<label className="watch-consent"><input type="checkbox" disabled={missing} checked={optIn} onChange={e=>agree(e.target.checked)}/>
        {kind==='x'?'I authorize recurring X API reads that may incur charges.':'I authorize recurring Codex runs using my plan.'}</label>}
    </div>
    <div className="watch-buttons">
      {editing&&<Button disabled={busy} onClick={cancel}>Cancel</Button>}
      <Button className="primary" type="submit" icon={reminder?'clock':'radio'} disabled={busy||sending}>
        {editing?'Save changes':'Start watch'}
      </Button>
    </div>
    {!busy&&edited&&<DraftEscape field={form} subject={editing?'these watch changes':'this watch draft'} discard={cancel}/>}
  </form>
}
function countdown(w,now){
  // A newly scheduled reminder can arrive between the panel's clock ticks.
  // Wall-clock schedules can span more than 24 hours when DST changes.
  const seconds=Math.min(w.dayTime?Infinity:w.every,Math.ceil((w.nextAt-now)/1000))
  if(seconds<=0)return 'Due now'
  if(seconds<60)return 'In '+seconds+'s'
  const minutes=Math.floor(seconds/60)
  if(minutes<60)return 'In '+minutes+'m'+(seconds%60?' '+seconds%60+'s':'')
  return 'In '+Math.floor(minutes/60)+'h'+(minutes%60?' '+minutes%60+'m':'')
}
function ReminderTime({w,now}){
  return <div className="reminder-time">
    {w.error&&<p className="watch-error">{w.error}</p>}
    {!w.paused&&w.nextAt>0&&<div className="reminder-next">
      <div><small>Next reminder</small>
        <time dateTime={new Date(w.nextAt).toISOString()}>{date(w.nextAt)}</time></div>
      <b>{countdown(w,now)}</b>
    </div>}
    {w.latest?<div className="reminder-last"><strong>Last reminder</strong><time>{date(w.latest.asOf)}</time></div>:
      w.paused&&!w.error&&<p>{atLimit(w)?'No delivery recorded':'Resume to schedule the next reminder.'}</p>}
  </div>
}
const remindersLeft=w=>w.remaining==null?'Until paused':w.remaining+' left'
function WatchRow({w,agent,now,choose}){
  const trend=chartData(w)
  const reminder=w.kind==='reminder'
  return <button className="watch-row" onClick={()=>choose(w)} style={{'--signal':hue[w.kind]}}>
    <div className="watch-line"><Sign kind={w.kind}/><div>
      <h3 className={reminder?'reminder-label':''}>{w.latest?.title||watchLabel(w)}</h3>
      <span>{types[w.kind].name} · {agent?.name||'Former agent'}</span>
    </div><WatchState w={w} unread={w.unread}/></div>
    {reminder?<>
      <ReminderTime w={w} now={now}/>
      <div className="watch-meta"><span>{w.alert==='off'?'Silent':'Local clock'} · {schedule(w)}</span><span>{remindersLeft(w)}</span></div>
    </>:<>
      {w.unread&&w.lastAlert&&<p className="watch-reason">{w.lastAlert.reason}</p>}
      <div className="watch-reading"><strong>{w.latest?.value || (w.error?'Unavailable':'—')}</strong>
        <Trend {...trend}/>
      </div>
      <p className={w.error?'watch-error':''}>{w.error||(w.latest?w.latest.detail:atLimit(w)?'No reading saved':'Awaiting first reading')}</p>
      <div className="watch-meta"><span>{w.checks} {w.checks===1?'check':'checks'}</span><span>{when(w,now)}</span></div>
    </>}
  </button>
}
function Recap({w,followUp}){
  // The check limit counts reservations, including cancellations. Only saved
  // history entries are evidence of results, even across changes of owner.
  const kept=w.history.length
  const failed=w.history.filter(h=>h.error).length
  const alerts=w.history.filter(h=>h.alert).length
  const first=kept&&date(w.history.at(-1).at)
  const last=kept&&date(w.history[0].at)
  const title=w.kind==='reminder'?'Reminder recap':'Watch recap'
  const unit=w.kind==='reminder'?'reminder':'check'
  return <section className="watch-recap" aria-label={title}>
    <div className="watch-count"><strong>{title}</strong>{followUp}</div>
    <div className="watch-totals">
      <span><b>{kept-failed}</b> successful</span>
      <span><b>{failed}</b> failed</span>
      <span><b>{alerts}</b> {alerts===1?'alert':'alerts'}</span>
    </div>
    <div className="watch-window">
      <span>{kept<w.checks?'Last '+kept+' of '+w.checks:kept} recorded {unit}{w.checks===1?'':'s'}</span>
      {kept?<span>{first===last?first:first+' – '+last}</span>:<span>Canceled attempts count toward the limit.</span>}
    </div>
  </section>
}
function Reading({w}){
  const result=w.latest
  const trend=chartData(w)
  return <>
    {w.lastAlert&&<div className="watch-last"><span>Last alert · {w.lastAlert.reason}</span><time>{date(w.lastAlert.at)}</time></div>}
    <div className="watch-readout">
      {w.error&&<p className="watch-error">{w.error}{result?' Last successful reading below.':''}</p>}
      {result?<><div className="watch-reading"><strong>{result.value}</strong>
        {Number.isFinite(result.delta)&&<b className={result.delta>=0?'gain':'loss'}>{result.delta>0?'+':''}{result.delta.toFixed(2)}%</b>}
      </div>
        {result.posts?.length?result.posts.map(item=><div className="watch-post" key={item.id}>
          <time>{date(item.at)}</time><p>{item.text}</p></div>):<p>{result.detail}</p>}
        {trend.samples?.length>=2&&<figure><Trend {...trend}/><figcaption>{trend.label}</figcaption></figure>}
        <div className="watch-meta"><span>{result.source}</span><time>{w.kind==='fx'?new Date(result.asOf).toLocaleDateString([],{timeZone:'UTC',dateStyle:'medium'}):date(result.asOf)}</time></div>
      </>:!w.error&&<p>{atLimit(w)?'No reading saved':'Awaiting first reading'}</p>}
    </div>
  </>
}
function Detail({w,data,select,back,now,open,configuring}){
  const {agents,archived}=data
  const agent=agents.find(a=>a.id===w.agentId)
  const [mode,ask]=useState('')
  const [owner,setOwner]=useState('')
  const [busy,setBusy]=useState(false)
  useEffect(()=>{
    if(configuring&&(mode==='watchResume'||mode==='watchRun'))ask('')
  },[configuring,mode])
  const act=async(action,props={})=>{
    if(busy)return
    setBusy(true)
    const response=await command(action,{id:w.id,...props})
    if(response){
      if(action==='watchRemove')return back()
      ask('')
    }
    setBusy(false)
    return !!response
  }
  const result=w.latest
  const limited=atLimit(w)
  const reminder=w.kind==='reminder'
  const draftHint='Review an editable mission before sending. Feed text stays private.'
  const followUp=!reminder&&agent&&result&&!mode&&<Button icon="assign" className={limited?'link':''} title={draftHint}
    onClick={()=>open('assign',{agentId:agent.id,draft:watchDraft(w)})}>Draft follow-up</Button>
  const run=action=>data.codex.training?act(action,{confirmUsage:true}):types[w.kind].usage||w.needsConsent?ask(action):act(action)
  const alert=w.alert==='off'?'Off':reminder?'Each time':w.alert==='change'?(social(w.kind)?'New post':w.kind==='news'?'New story':w.kind==='npm'?'New version':'Any change'):(w.alert==='above'?'At or above ':'At or below ')+w.threshold
  if(mode==='edit')return <NewWatch kind={w.kind} agents={agents} agent={agent} existing={w} codex={data.codex} configuring={configuring}
    open={open} start={fields=>act('watchEdit',fields)} cancel={()=>ask('')}/>
  return <div className="watch-detail" style={{'--signal':hue[w.kind]}}>
    <div className={'watch-head'+(reminder?' reminder-head':'')}>
      <Sign kind={w.kind}/><div><small>{reminder?'Local reminder':types[w.kind].name}</small><h2>{result?.title||watchLabel(w)}</h2></div>
      <WatchState w={w}/>
    </div>
    {agent?<button className="watch-agent" aria-label={'Follow '+agent.name} onClick={()=>select(agent,null,w.id)}>
      <Portrait agent={agent}/><span>Follow {agent.name}<small>{agent.role}</small></span><Icon name="next"/>
    </button>:<p>Agent unavailable</p>}
    {limited&&<Recap w={w} followUp={followUp}/>}
    {reminder?<ReminderTime w={w} now={now}/>:<Reading w={w}/>}
    {w.kind==='codex'&&<details><summary>Report instructions</summary><p>{w.query}</p></details>}
    <div className="watch-stats"><span>Interval<b>{schedule(w)}</b></span>
      <span>Schedule<b>{reminder?remindersLeft(w):when(w,now)}</b></span><span>Alerts<b>{alert}</b></span></div>
    <div className="watch-line watch-edit">
      {reminder?<p>{limited?'Edit the limit to resume.':w.paused?'Paused':w.remaining==null?'Repeating reminder':'Remind now counts toward the limit.'}</p>:
        <p>{limited?'Check limit reached. Set a new limit to resume.':w.remaining===0?'Last check in progress':w.remaining==null?'No check limit':w.remaining+(w.remaining===1?' check left':' checks left')}</p>}
      <Button className="link" icon="edit" disabled={busy||w.running} onClick={()=>ask('edit')}>Edit watch</Button>
      <Button className="link" onClick={()=>ask('assign')} icon="handoff" disabled={!agents.some(a=>a.id!==w.agentId)}>Hand off</Button>
    </div>
    {mode?<div className="watch-confirm">
      {mode==='assign'&&reminder&&!w.paused&&<p>Handing off keeps the next reminder at its scheduled time.</p>}
      {mode==='assign'?<label>Hand off to<select value={owner} onChange={e=>setOwner(e.target.value)}>
        <option value="">Choose an agent</option>{agents.filter(a=>w.agentId!==a.id).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
      </select></label>:<p>{mode==='remove'?'Remove this watch and its check history?':w.kind==='x'?(mode==='watchResume'?'Authorize recurring paid X API reads every '+frequency(w.every)+' with your current credentials?':'Authorize one paid X API read now?'):w.kind==='codex'?(mode==='watchResume'?'Authorize recurring read-only reports every '+frequency(w.every)+' using your Codex plan?':'This read-only report uses your Codex plan.'):'Allow this saved watch to run on this computer?'}</p>}
      <div className="watch-buttons">
        <Button disabled={busy} onClick={()=>ask('')}>Cancel</Button>
        <Button disabled={busy||mode==='assign'&&(!owner||owner===w.agentId)} className="primary"
          onClick={()=>mode==='assign'?act('watchAssign',{agentId:owner}):mode==='remove'?act('watchRemove'):act(mode,{confirmUsage:true})}>
          {mode==='assign'?'Confirm handoff':mode==='remove'?'Remove watch':'Authorize'}</Button>
      </div>
    </div>:<div className="watch-buttons">
      <Button icon={w.paused?'play':'pause'} disabled={busy||!agent||w.remaining===0} onClick={()=>w.paused?run('watchResume'):act('watchPause')}>{w.paused?'Resume':'Pause'}</Button>
      <Button icon={reminder?'clock':'refresh'} disabled={busy||w.running||w.paused||!agent} onClick={()=>run('watchRun')}>{reminder?'Remind now':'Check now'}</Button>
      <Tool icon="trash" label="Remove watch" onClick={()=>ask('remove')}/>
    </div>}
    {!limited&&followUp&&<div className="watch-follow">{followUp}<p>{draftHint}</p></div>}
    <h3>{reminder?'Reminder history':'Check history'} <span>{w.history.length<w.checks?'Last '+w.history.length+' of ':''}{w.checks} total</span></h3>
    <div className="watch-history">{w.history.map((h,i)=><details key={i+'-'+h.at}>
      <summary><time>{date(h.at)}</time><span>{h.error?'Failed':h.value}</span>{h.alert&&<b>Alert</b>}</summary>
      {h.reason&&h.reason!==h.value&&<p className="watch-reason">{h.reason}</p>}
      {(!reminder||h.error)&&<p>{h.error||h.detail}</p>}<small>{[...agents,...archived].find(a=>a.id===h.agentId)?.name||'Former agent'}</small>
    </details>)}</div>
  </div>
}

function Alerts({watches,team,choose}){
  const alerts=watches.flatMap(w=>{
    const rows=w.history.filter(h=>h.alert)
    if(!rows.length&&w.lastAlert)rows.push(w.lastAlert)
    return rows.map((h,i)=>({w,h,newest:i===0&&w.unread}))
  }).sort((a,b)=>b.h.at-a.h.at)
  const unread=watches.filter(w=>w.unread).length
  return <div className="watch-alerts">
    <div className="watch-count"><b>{unread?unread+' unread':'All caught up'}</b>
      <Button className="link" disabled={!unread} onClick={()=>command('watchReadAll')}>Mark all read</Button></div>
    {!alerts.length&&<p>This is where new posts, threshold crossings and other watch alerts will appear.</p>}
    {alerts.slice(0,100).map(({w,h,newest},i)=>{
      const agent=team.find(a=>a.id===(h.agentId||w.agentId))
      return <button key={w.id+'-'+h.at+'-'+i} className={'watch-event'+(newest?' unread':'')} onClick={()=>choose(w.id)}>
        <Sign kind={w.kind}/>
        <div><strong>{h.reason||'Watch alert'}</strong>
          <span>{watchLabel(w)} · {agent?.name||'Former agent'}</span>
          <time>{date(h.at)}</time></div>
        <Icon name="next"/>
      </button>
    })}
    {alerts.length>100&&<p>Showing the 100 most recent alerts. Open a watch to review its full check history.</p>}
  </div>
}

function PauseAll({watches}){
  const active=watches.filter(w=>!w.paused)
  const [ask,set]=useState(false)
  const [busy,lock]=useState(false)
  if(!active.length)return null
  async function pause(){
    if(busy)return
    lock(true)
    if(await command('watchPauseAll'))set(false)
    lock(false)
  }
  return ask?<div className="watch-confirm">
    <h3>Pause {active.length===1?'this watch':'all '+active.length+' active watches'}?</h3>
    <p>Stop running checks and queued reports for the whole team. Missions keep running. Resume each watch separately.</p>
    <div className="watch-buttons">
      <Button disabled={busy} onClick={()=>set(false)}>Cancel</Button>
      <Button icon="pause" disabled={busy} onClick={pause} className="primary">Confirm pause</Button>
    </div>
  </div>:<Button className="pause-all link" icon="pause" onClick={()=>set(true)}>Pause all watches</Button>
}

export default function Watches({data,open,select,agent,initial,configuring}){
  const watches=data.watches||[]
  const [view,show]=useState(initial?.id||(initial?.add?'add':''))
  const [alerts,showAlerts]=useState(!!initial?.alerts)
  const [owner,filter]=useState(initial?.agentId||'')
  const unread=watches.filter(w=>w.unread).length
  const team=[...data.agents,...data.archived]
  const owners=team.filter(a=>watches.some(w=>w.agentId===a.id))
  const filtered=owner&&owners.some(a=>a.id===owner)?watches.filter(w=>w.agentId===owner):watches
  const [kind,choose]=useState(initial?.kind||'')
  const [now,clock]=useState(Date.now)
  useEffect(()=>{const timer=setInterval(()=>clock(Date.now()),1000);return ()=>clearInterval(timer)},[])
  const active=watches.find(w=>w.id===view)
  useEffect(()=>{if(active?.unread)command('watchSeen',{id:active.id})},[active?.id,active?.unread])
  const catalog=!active&&(view==='add'||!watches.length)
  const start=async payload=>{
    const response=await command('watchStart',payload)
    if(!response)return false
    choose('')
    filter('')
    showAlerts(false)
    show(response.result)
    return true
  }
  const title=kind?'New watch':active?'Watch report':catalog&&watches.length?'Add watch':'Watches'
  return <aside className="watches" aria-label="Recurring checks">
    <div className="watch-title">
      {kind||active||view==='add'?<Tool icon="back" label="Back to watches" onClick={()=>kind?choose(''):show('')}/>:<Icon name="radio" size="1.8rem"/>}
      <h1>{title}</h1>
      {!data.codex.training&&<Tool icon="settings" label="Manage integrations" onClick={()=>open('connections')}/>}
      {!kind&&!catalog&&!active&&<Button className="primary" icon="plus" onClick={()=>show('add')}>Add watch</Button>}
    </div>
    <div className="watch-scroll" key={kind||view}>
      {data.unsupportedWatches>0&&<p className="watch-error">Unsupported watches are inactive. Their original records have been preserved locally.</p>}
      {kind?<NewWatch {...{kind,agent,start,open,configuring}} agents={data.agents} codex={data.codex} cancel={()=>choose('')}/>:
        active?<Detail {...{data,select,now,open,configuring}} w={active} back={()=>show('')}/>:
        catalog?<Catalog {...{start,choose,watches,agent}} training={data.codex.training}/>:
        <div className="watch-list">
          <div className="watch-toggle" role="group" aria-label="Watch view">
            <button aria-pressed={!alerts} onClick={()=>showAlerts(false)}>All watches ({watches.length})</button>
            <button aria-pressed={alerts} onClick={()=>showAlerts(true)}>Alerts{unread>0&&<b>{unread}</b>}</button>
          </div>
          <PauseAll watches={watches}/>
          {alerts?<Alerts watches={watches} team={team} choose={show}/>:<>
            <div className="watch-count"><b>{filtered.filter(w=>!w.paused).length} active</b>
              <span>{filtered.reduce((n,w)=>n+w.checks,0)} checks</span>
              {owners.length>1&&<select aria-label="Filter by agent" value={owner} onChange={e=>filter(e.target.value)}>
                <option value="">All agents</option>
                {owners.map(a=><option value={a.id} key={a.id}>{a.name}</option>)}
              </select>}</div>
            {filtered.map(w=><WatchRow key={w.id} {...{w,now}} agent={team.find(a=>a.id===w.agentId)} choose={item=>show(item.id)}/>)}
          </>}
        </div>}
    </div>
    <footer>Checks run while Midas Operandi is open. Missed checks resume once on launch.</footer>
  </aside>
}
