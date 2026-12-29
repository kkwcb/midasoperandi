import React,{useEffect,useRef,useState} from 'react'
import {keyWarning,looksPrivate} from '../server/private-text.mjs'
import {command} from './bridge'
import {Button,Portrait} from './Shared'
import Icon from './Icon'

export default function LocalChat({data,agent,modal,close,pending,error,report,submit,select}) {
  const [agentId,choose]=useState(modal.agentId||agent?.id||'')
  const [models,list]=useState([])
  const [phase,stage]=useState('idle')
  const [name,pick]=useState('')
  const [question,type]=useState('')
  const mounted=useRef(true)
  const picker=useRef(null)
  useEffect(()=>{
    mounted.current=true
    return ()=>{mounted.current=false}
  },[])
  useEffect(()=>{
    if(phase==='ready'&&models.length)picker.current?.focus()
  },[phase,models])
  const owner=data.agents.find(a=>a.id===agentId)
  const model=models.find(m=>m.name===name)
  const busy=pending||phase==='finding'
  const text=question.trim()
  if(!data.localAI)return <p className="local-unavailable">Local questions are available in the main desktop lair.</p>

  async function findModels(){
    if(busy)return
    report('')
    stage('finding')
    // An installed name can now point at a different model. Always ask
    // for a fresh selection after discovery, preserving the question.
    pick('')
    list([])
    const response=await command('localModels')
    if(!mounted.current)return
    if(!Array.isArray(response?.result))return stage('offline')
    list(response.result)
    stage('ready')
  }
  function ask(event){
    event.preventDefault()
    if(busy||!model||!owner||!text)return
    if(looksPrivate(text))return report(keyWarning)
    submit('askLocal',{agentId,text,name:model.name,digest:model.digest},({state})=>{
      const target=state.agents.find(a=>a.id===agentId)
      if(target)select(target)
    })
  }
  return <form className="local-chat" autoComplete="off" onSubmit={ask}>
    <div className="mission-fields">
      <div className="local-scope">
        <Icon name="shield" size="1.65rem"/>
        <p>Only your question goes to Ollama at <code>127.0.0.1:11434</code>. No history, files or keys are included. Use a service and installed model you trust.</p>
      </div>
      <div>
        <label htmlFor="local-agent">Agent</label>
        <div className="local-row">
          {owner&&<Portrait agent={owner}/>}
          <select id="local-agent" required value={owner?.id||''} disabled={busy} onChange={e=>choose(e.target.value)}>
            {!owner&&<option value="">Choose an agent</option>}
            {data.agents.map(a=><option key={a.id} value={a.id}>{a.name} · {a.role}</option>)}
          </select>
        </div>
      </div>
      <div>
        <label htmlFor="local-model">Local model</label>
        <div className="local-row">
          <select id="local-model" ref={picker} title={model?.name} required value={name} disabled={busy||!models.length} onChange={e=>pick(e.target.value)}>
            <option value="">{phase==='finding'?'Looking for models…':models.length?'Choose an installed model':
              phase==='ready'?'No local models found':phase==='offline'?'Models unavailable':'Find models to begin'}</option>
            {models.map(m=><option key={m.name} value={m.name}>{m.name}</option>)}
          </select>
          <Button icon="search" disabled={busy} onClick={findModels}>Find models</Button>
        </div>
        <p role="status" className="local-status">{phase==='offline'&&!error?'Start Ollama on this computer and try Find models again.':
          phase==='ready'&&!models.length?'Install a trusted local model in Ollama, then try Find models again.':
          phase==='finding'?'Checking installed models…':''}</p>
      </div>
      <div>
        <div className="local-question"><label htmlFor="local-question">Question</label><span>{question.length} / 2000</span></div>
        <textarea id="local-question" rows={3} value={question} onChange={e=>type(e.target.value)}
          disabled={busy||!model} required maxLength={2000} spellCheck={false} autoCorrect="off"
          placeholder={model?'What would you like to ask?':'Choose a local model to ask a question.'}/>
      </div>
      <p>Regular chat uses Codex. This question and reply are saved in the agent’s local conversation and excluded from Codex prompts.</p>
    </div>
    <div className="form-actions">
      <Button disabled={pending} onClick={close}>Cancel</Button>
      <Button icon="send" type="submit" className="primary" disabled={busy||!owner||!model||!text}>
        {pending?'Asking…':'Ask via Ollama'}
      </Button>
    </div>
  </form>
}
