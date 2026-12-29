import React,{useState} from 'react'
import {Button,Portrait,Dot} from './Shared'
import {command} from './bridge'
import Icon from './Icon'
import {TrainingLink} from './Training'
import {codexStatus} from './Connections'
import './welcome.css'

export default function Welcome({data,open,hide,select}){
  const [busy,setBusy]=useState(false)
  const pulse=data.watches?.find(w=>w.kind==='pulse')
  const agent=data.agents.find(a=>a.id!==data.traderId)||data.agents[0]
  const status=codexStatus(data.codex)
  const practice=window.subrosaDesktop && status==='CLI not found'
  const pulseLabel=pulse?'Open team pulse':'Start team pulse'
  async function demo(){
    if(busy)return
    setBusy(true)
    const id=pulse?.id||(await command('watchStart',{kind:'pulse',agentId:agent.id,every:15,alert:'change'}))?.result
    if(id)open('Watches',{id})
    else setBusy(false)
  }
  return <aside className="welcome introduction" aria-label="Welcome">
    <div className="welcome-emblem"><Icon name="crown" size="2.1rem"/></div>
    <small>Command briefing</small>
    <h1>Welcome, <br/>Big Boss.</h1>
    <div className="welcome-crew">{data.agents.slice(0,6).map(a=>
      <button key={a.id} aria-label={'Meet '+a.name} title={a.name+' · '+a.role} onClick={()=>select(a)}>
        <Portrait agent={a}/>
      </button>)}</div>
    <p>Choose a portrait or mint diamond. Right-click the floor to move that agent.</p>
    {practice?<><TrainingLink featured/>
      <button className="welcome-link" aria-label={pulseLabel} disabled={busy} onClick={demo}>
        <Icon name="radio"/><div><h3>{pulseLabel}</h3>
          <p>{pulse?'See your team’s latest checks.':'Monitor your queue locally every 15 seconds.'}</p>
        </div><Icon name="next"/>
      </button>
    </>:<section>
      <h2><Icon name="radio"/>See an agent at work</h2>
      <p>{pulse?'See your team’s latest checks.':agent.name+' can check the mission queue locally every 15 seconds. No account needed.'}</p>
      <Button className="primary" disabled={busy} onClick={demo}>{pulseLabel}</Button>
    </section>}
    <button className="welcome-link" onClick={()=>open('settings')}>
      <Icon name="terminal"/><div><h3>Codex CLI</h3><p><Dot status={status==='Signed in'?'Standby':'Queued'}/>{status==='Signed in'?'Ready for AI missions':status==='CLI not found'?'Install for AI chat and missions':status}</p></div><Icon name="next"/>
    </button>
    <button className="welcome-link" onClick={()=>open('connections')}>
      <Icon name="layers"/><div><h3>Integrations</h3><p>Free watches and optional API keys</p></div><Icon name="next"/>
    </button>
    {!practice&&<TrainingLink/>}
    <Button className="welcome-explore" onClick={hide}>Explore the lair</Button>
  </aside>
}
