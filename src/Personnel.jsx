import React, {useState} from 'react'
import {command} from './bridge'
import {Button, Dot, Portrait, Tool} from './Shared'

export default function Personnel({data,room,selected,select,open}) {
  const security = room==='security'
  const vacant = room==='trading'
  const [past,history] = useState(false)
  const [busy,setBusy] = useState(false)
  const list = past ? data.archived : data.agents
  async function assign(agent){
    setBusy(true)
    const result = await command(past?'rehire':'setTrader',{agentId:agent.id})
    if(result){
      history(false)
      select(result.state.agents.find(a=>a.id===agent.id),past?'hr':'trading')
    }
    setBusy(false)
  }
  return <aside className="personnel roster">
    <div className="team-title"><h2>{security?'Security':vacant?'Trading desk':'Human Resources'}</h2>
      {!security && <Tool className="primary" label="Spawn agent" icon="plus" onClick={()=>open('spawn')}/>}
    </div>
    {security ? <p className="hint">Mark an agent for termination. Security will take them to the shark tank. This is permanent.</p> :
      vacant ? <p className="hint">The desk is vacant. Appoint an agent to monitor the board. Trading remains read-only.</p> :
      <div className="tabs">
        <button aria-pressed={!past} onClick={()=>history(false)}>Team ({data.agents.length})</button>
        <button aria-pressed={past} onClick={()=>history(true)}>Archive ({data.archived.length})</button>
      </div>}
    <div className="members">
      {list.length===0 && <p className="hint">No former agents.</p>}
      {list.map(a=><div className="staff-row" key={a.id}>
        <button className="owner" disabled={past} aria-pressed={!past && a===selected} onClick={()=>select(a)}>
          <Portrait agent={a}/><div><strong>{a.name}</strong>
            <span><Dot status={a.status}/>{a.status==='Terminated'?'Terminated':a.id===data.traderId?'Trading desk':a.role}</span></div>
        </button>
        {a.status==='Terminated'? null : past || vacant ? <Button className="link" disabled={busy} onClick={()=>assign(a)}>{past?'Rehire':'Appoint'}</Button> :
          security ? <Button icon="shield" className="link danger" title={'Mark '+a.name+' for termination'} onClick={()=>open('fire',{agentId:a.id})}>Mark</Button> :
          <Tool icon="edit" label={'Edit '+a.name} onClick={()=>{select(a);open('edit')}}/>}
      </div>)}
    </div>
    {!past && !vacant && <div className="staff-actions">
      <Button icon="user" onClick={()=>select(selected,'office')}>Private meeting</Button>
      {!security && <Button icon="shield" className="danger" onClick={()=>open('fire',{agentId:selected.id})}>Terminate</Button>}
    </div>}
  </aside>
}
