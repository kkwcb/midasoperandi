import React,{useEffect,useState} from 'react'
import {Button} from './Shared'
import Icon from './Icon'
import {command} from './bridge'

const exercise='Plan Operation Velvet Moon. Save the team brief. Hand off to '
const ledgerEvent='subrosa:training:ledger'
const handoffKey='subrosa:training:handoff'
const forecastKey='subrosa:training:forecast'

// Only these completion flags live in the training window. Never save a
// trading snapshot, agent identity or watch result in browser storage.
function completed(key){
  try{return sessionStorage.getItem(key)==='1'}catch{return false}
}
function remember(key){
  try{sessionStorage.setItem(key,'1')}catch{/* Still playable with storage disabled. */}
}
export function recordTrainingLedger(){
  remember(ledgerEvent)
  window.dispatchEvent(new Event(ledgerEvent))
}

const rehearsal=t=>t.title.startsWith(exercise)&&t.title.endsWith(' for review.')
const chicago=w=>w.kind==='weather'&&w.query.toLowerCase()==='chicago, il'
function milestones(data){
  return {
    reviewed:data.tasks.some(t=>rehearsal(t)&&t.status==='Done'&&t.step?.owners?.length>1),
    crossed:data.watches.some(w=>chicago(w)&&w.history.some(h=>
      h.alert&&!h.error&&h.metric>=70&&h.reason?.endsWith('At or above 70°F')))
  }
}

function StepIcon({name,done}){
  return done?<span className="training-check" role="img" aria-label="Completed"><Icon name="check" size="1em"/></span>:<Icon name={name}/>
}

export function TrainingLink({featured=false}){
  const [pending,set]=useState(false)
  if(!window.subrosaDesktop)return null
  async function launch(){
    if(pending)return
    set(true)
    await command('openTraining')
    set(false)
  }
  if(featured)return <section className="training-intro">
    <h2><Icon name="cube"/>Your first mission</h2>
    <p>Try approvals and handoffs with a sample team in a separate window. No account needed.</p>
    <Button className="primary" disabled={pending} onClick={launch}>Open training lair</Button>
  </section>
  return <button className="welcome-link" disabled={pending} onClick={launch}><Icon name="cube"/><div><h3>Open training lair</h3>
    <p>Practice in a separate window with sample data. Your team keeps working.</p>
  </div><Icon name="next"/></button>
}

export function TrainingBar({data,open}){
  // Retain earned checks even if a player removes a watch or reruns a
  // mission without returning to the guide first.
  const {reviewed,crossed}=milestones(data)
  useEffect(()=>{
    if(reviewed)remember(handoffKey)
    if(crossed)remember(forecastKey)
  },[reviewed,crossed])
  return <div className="training-bar">
    <span><Icon name="cube"/>Training · Sample data</span>
    <button onClick={()=>open('welcome')}>Training guide</button>
    <button onClick={()=>window.close()}>End training <Icon name="x"/></button>
  </div>
}

export default function Training({data,open,hide,visit}){
  const [busy,wait]=useState(false)
  const vega=data.agents.find(a=>a.name==='Vega')||data.agents[0]
  const nova=data.agents.find(a=>a.name==='Nova'&&a!==vega)||data.agents.find(a=>a!==vega)
  const task=data.tasks.find(rehearsal)
  const watch=data.watches.find(chicago)
  const rook=data.agents.find(a=>a.testOperative)
  const retired=data.archived.some(a=>a.testOperative&&a.status==='Terminated')
  const {reviewed,crossed}=milestones(data)
  const handoff=reviewed||completed(handoffKey)
  const forecast=crossed||completed(forecastKey)
  const [ledger,viewed]=useState(()=>completed(ledgerEvent))
  useEffect(()=>{
    // The funding board can be opened while the guide is already visible.
    const mark=()=>viewed(true)
    window.addEventListener(ledgerEvent,mark)
    return ()=>window.removeEventListener(ledgerEvent,mark)
  },[])
  const count=[handoff,forecast,ledger,retired].filter(Boolean).length
  const pending=task?.status==='Permission'
  const replay=task&&['Done','Canceled','Blocked'].includes(task.status)
  async function begin(){
    if(!nova)return open('spawn')
    wait(true)
    await command('assign',{agentId:vega.id,title:exercise+nova.name+' for review.',nextAgentId:nova.id})
    wait(false)
  }
  async function weather(){
    if(watch)return open('Watches',{id:watch.id})
    wait(true)
    const response=await command('watchStart',{agentId:nova?.id||vega.id,kind:'weather',query:'Chicago, IL',
      every:900,alert:'above',threshold:70})
    if(response)open('Watches',{id:response.result})
    else wait(false)
  }
  return <aside aria-label="Training guide" className="welcome training">
    <div className="training-tally"><small>Training lair</small><strong role="status">{count} of 4 complete</strong></div>
    <div className="training-meter" role="progressbar" aria-label="Exercises completed" aria-valuemin={0} aria-valuemax={4} aria-valuenow={count}>
      {[1,2,3,4].map(n=><i key={n} className={n<=count?'earned':''}/>)}
    </div>
    <h1>Operation Velvet Moon</h1>
    <p>Scripted replies and sample data. No accounts or real edits. Close this window to reset.</p>
    <section>
      <h2><StepIcon name="Missions" done={handoff}/>Rehearse a handoff</h2>
      <p>{pending?'Choose Allow once to approve a simulated file edit.':
        !nova?'Recruit a second agent to practice handing off the brief.':
        replay?task.status==='Done'?'Read the mission log or replay with a fresh brief.':'Open the log or start a new rehearsal.':
        task?'Follow the crew’s progress in the mission log.':
        'Approve '+vega.name+'’s practice edit and see '+nova.name+' review the plan.'}</p>
      <div className="training-actions">
        <Button className="primary" icon={pending?'folder':'assign'} disabled={busy} onClick={task?()=>open('Missions',{taskId:task.id}):begin}>
          {pending?'Review request':task?'View mission':nova?'Start training mission':'Recruit a teammate'}
        </Button>
        {replay&&<Button icon="refresh" disabled={busy} onClick={begin}>{nova?'Replay':'Recruit'}</Button>}
      </div>
    </section>
    <button className="welcome-link" disabled={busy} onClick={weather}>
      <StepIcon name="weather" done={forecast}/><div><h3>Trigger a weather alert</h3>
        <p>{forecast?(watch?'Alert triggered. Remove the watch to replay.':'Alert triggered. Open a new watch to replay.'):
          watch?.paused?'Resume the forecast watch to try the alert.':
          watch&&(watch.alert!=='above'||watch.threshold!==70)?'Edit the watch to alert at or above 70°F.':
          'Use Check now to cross 70°F in Chicago.'}</p>
      </div><Icon name="next"/></button>
    <button className="welcome-link" onClick={()=>visit('trading')}>
      <StepIcon name="trade" done={ledger}/><div><h3>Inspect the trading desk</h3>
        <p>{ledger?'Revisit the sample trades and daily profit.':
          'Expand the funding board to see sample trades.'}</p>
      </div><Icon name="next"/></button>
    <button className="welcome-link" onClick={()=>visit('security')}>
      <StepIcon name="shield" done={retired}/><div><h3>Run a security drill</h3>
        <p>{retired?'Drill complete. Restart training to repeat it.':
          'Mark '+(rook?.name||'Rook')+' for termination. Graphic violence.'}</p>
      </div><Icon name="next"/></button>
    <Button className="welcome-explore" onClick={hide}>Explore the lair</Button>
  </aside>
}
