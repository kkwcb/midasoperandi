import React, {useEffect, useLayoutEffect, useRef, useState} from 'react'
import Icon from './Icon'
import Connections,{CodexSteps,codexStatus} from './Connections'
import LocalChat from './LocalChat'
import TeamBackup from './TeamBackup'
import {Button, Dot, Portrait, Tool} from './Shared'
import {command} from './bridge'
import {useAudio} from './MusicToggle'
import {directive} from '../server/directive.mjs'
import {TrainingLink} from './Training'
import './dialogs.css'
import './audio.css'

const definitions = {
  connections: ['radio','Integrations'],
  localChat: ['brain','Ask via Ollama'],
  fire: ['shield','Mark for termination'],
  spawn: ['recruit','Spawn agent'], edit: ['edit','Edit agent'],
  settings: ['settings','Settings'], assign: ['assign','Assign task'], handoff: ['handoff','Hand off task']
}

export default function Dialogs(props) {
  const {modal, error, report, close} = props
  const [icon,title] = definitions[modal.name]
  const dialog = useRef(null)
  const [pending,busy] = useState(false)
  const lock = useRef(false)
  useLayoutEffect(()=>{
    const node = dialog.current
    node.showModal()
    node.querySelector('input[type=text],textarea')?.focus()
    return ()=>node.close()
  },[])
  async function submit(action,payload,then) {
    if(lock.current) return
    lock.current = true
    busy(true)
    report('')
    const response = await command(action,payload)
    if(response) {
      if(action==='terminate')then?.(response)
      close()
      if(action!=='terminate')then?.(response)
    } else {
      lock.current = false
      busy(false)
    }
  }
  const Panel = {connections:Connections,localChat:LocalChat,fire:Fire, settings:Settings, spawn:Editor, edit:Editor, assign:MissionForm, handoff:MissionForm}[modal.name]
  return <dialog className={'dialog '+modal.name+'-dialog'} aria-labelledby="heading" ref={dialog}
      onCancel={e=>{e.preventDefault(); if (!pending) close()}}>
    <div className="dialog-title"><Icon name={icon}/><h2 id="heading">{title}</h2>
      <Tool icon="x" label="Close" onClick={close} disabled={pending}/>
    </div>
    {error && <div className="alert" role="alert">{error}<Tool icon="x" label="Dismiss" onClick={()=>report('')}/></div>}
    <Panel {...props} submit={submit} pending={pending}/>
  </dialog>
}

function FormActions({close,pending,icon,title,disabled}) {
  return <div className="form-actions">
    <Button disabled={pending} onClick={close}>Cancel</Button>
    <Button className="primary" icon={icon} type="submit" disabled={pending||disabled}>{title}</Button>
  </div>
}

// Mounted only for an edited form. Keep the draft in its original fields,
// including when a Settings or command dialog temporarily covers the form.
export function DraftEscape({field,subject,discard}) {
  const [checking,ask]=useState(false)
  const prompt=useRef(null)
  useLayoutEffect(()=>{
    const host=field.current.closest('dialog')
    function escape(event){
      if(event.key!=='Escape'||event.defaultPrevented||event.isComposing||prompt.current?.open)return
      if(document.querySelector('dialog[open]')!==host||document.querySelector('.room-list'))return
      event.preventDefault()
      event.stopPropagation()
      if(!event.repeat)ask(true)
    }
    document.addEventListener('keydown',escape,true)
    return ()=>document.removeEventListener('keydown',escape,true)
  },[field])
  useLayoutEffect(()=>{
    if(!checking)return
    const node=prompt.current
    node.showModal()
    return ()=>node.close()
  },[checking])
  function finish(drop){
    // Release the native focus trap before React removes the dialog.
    prompt.current.close()
    if(drop)discard()
    else ask(false)
  }
  if(!checking)return null
  return <dialog ref={prompt} className="discard-draft" aria-labelledby="draft-title"
    onCancel={e=>{e.preventDefault();e.stopPropagation();finish(false)}}>
    <h2 id="draft-title">Discard {subject}?</h2>
    <div>
      <Button className="primary" onClick={()=>finish(false)}>Keep editing</Button>
      <Button className="danger" onClick={()=>finish(true)}>Discard draft</Button>
    </div>
  </dialog>
}

const colors = ['#60f4c3','#fa6559','#ffc252','#6dbcf6','#bc88e0','#efa1c5']
const swatches = [1,3,2,4,0,1,4,3]
const fields = [
  ['name','Name','user',32,['Kaida','Sora','Mei']],
  ['role','Role','role',80,['Operative','Analyst','Technician']],
  ['temperament','Temperament','brain',120,['Calculated','Adaptable','Bold']]
]

function Fire({data,modal,submit,pending,close,onDismiss}) {
  const [target]=useState(()=>data.agents.find(a=>a.id===modal.agentId))
  return <form onSubmit={event=>{
    event.preventDefault()
    submit('terminate',{agentId:target.id},()=>onDismiss(target))
  }}>
    <div className="dismiss-details">
      <Portrait agent={target}/>
      <h3>Send {target.name} to the sharks?</h3>
      <p>This permanently ends {target.name}’s process and cancels their queued work. Security will take them to the shark tank. Any watches they own will pause. They can’t be rehired.</p>
      {target.id===data.traderId && <p>The in-game trading desk will be vacant. Your external bot and orders will be unaffected.</p>}
      {data.agents.length===1 && <p>A reserve operative will cover the empty lair.</p>}
    </div>
    <FormActions close={close} pending={pending} icon="shield" title="Confirm termination"/>
  </form>
}

const roleStarters = [
  ['Planner','Decisive and alert to trade-offs','0'],
  ['Analyst','Curious and precise about evidence','2'],
  ['Engineer','Methodical and resourceful','1'],
  ['Reviewer','Skeptical, direct and fair','4']
]

function Editor({data,agent,modal,submit,pending,report,close,select}) {
  const edit = modal.name==='edit'
  const [form,set] = useState(edit ? {
    name:agent.name,role:agent.role,temperament:agent.temperament,avatar:agent.avatar,color:agent.color
  } : {
    name:'',role:'Operative',temperament:'Calculated',avatar:String(data.agents.length%8),color:colors[0]
  })
  const [uploading,wait] = useState(false)
  const [custom,mark] = useState({})
  function patch(k,v) {
    if (!edit) mark(old=>({...old,[k]:!!v.trim()}))
    set(old=>({...old,[k]:v}))
  }
  function suggest(role,temperament,avatar) {
    set(old=>({...old,role,temperament:custom.temperament?old.temperament:temperament,
      avatar:custom.avatar?old.avatar:avatar}))
  }
  async function upload() {
    wait(true)
    report('')
    const response = await command('portrait')
    if (response?.result) patch('avatar',response.result)
    wait(false)
  }
  function save(event) {
    event.preventDefault()
    submit(modal.name,edit ? {...form,agentId:agent.id}:form,({state,result})=>{
      if (!edit) select(state.agents.find(a=>a.id===result),'lair')
    })
  }
  return <form className="editor" onSubmit={save}>
    <div className="create">
      <div className="preview"><Portrait agent={form}/>
        <div className="colors">{colors.map((color,i)=><button key={color} style={{background:color}} type="button"
          aria-pressed={form.color===color} aria-label={['Mint','Coral','Gold','Blue','Lilac','Pink'][i]} onClick={()=>patch('color',color)}/>)}</div>
      </div>
      <div className="fields">{fields.map(([key,label,icon,limit,choices])=><div className="field" key={key}>
        <label htmlFor={key}><Icon name={icon} size="1.15em"/>{label}</label>
        <input id={key} type="text" value={form[key]} maxLength={limit} placeholder={'Agent '+key}
          onChange={e=>patch(key,e.target.value)} required autoComplete="off"/>
        {!edit && key==='role' ? <div className="suggestions role-starters" role="group" aria-label="Role starters">
          <span>Starters</span>
          {roleStarters.map(([role,temperament,avatar])=>
            <button key={role} type="button" aria-pressed={!custom.role&&form.role===role}
              disabled={custom.role||pending||uploading}
              title={custom.role?'Clear the role to try a starter':[role,!custom.temperament&&temperament,!custom.avatar&&'Avatar '+(+avatar+1)].filter(Boolean).join(' · ')}
              onClick={()=>suggest(role,temperament,avatar)}>{role}</button>)}
        </div> : <div className="suggestions"><span>Suggestions</span>{choices.map(choice=>
          <button key={choice} type="button" onClick={()=>patch(key,choice)}>{choice}</button>)}</div>}
      </div>)}</div>
    </div>
    <div className="avatars">
      <h3><Icon name="user" size="1.12em"/>Avatar</h3>
      <div>{swatches.map((index,i)=><button key={i} type="button" aria-label={'Avatar '+(i+1)} aria-pressed={form.avatar===String(i)}
        onClick={()=>patch('avatar',String(i))}><Portrait agent={{avatar:String(i),color:colors[index]}}/></button>)}
        {!data.codex.training&&<><i/><Tool icon="upload" label="Upload portrait" disabled={uploading} onClick={upload}/></>}
      </div>
    </div>
    <FormActions close={close} pending={pending||uploading} icon={edit?'check':'plus'} title={edit?'Save changes':'Spawn agent'}/>
  </form>
}

const missionExamples = [
  ['Workspace review','Review only the shared workspace. Explain its purpose, cite up to three useful files and flag one gap. If it’s empty, tell me what to add first.'],
  ['Quality check','Check one deliverable in the shared workspace. Cite its path, flag the biggest risk and propose a test with a clear pass condition. If the workspace is empty, ask for a sample.'],
  ['Plan','Plan a one-week launch of an internal status board. Give three milestones, a success check for each and the biggest risk. Use only this brief.'],
  ['Incident drill','Simulate a 30-minute outage of our status board. Outline the first response, draft an internal update and define a recovery check. Keep every action hypothetical.'],
  ['CEO brief','Using only project notes in the shared workspace, brief Big Boss on progress, blockers and one decision. Cite the source for each point and flag missing facts.']
].map(([label,prompt])=>[label,prompt+' Reply here and leave files unchanged.'])

function MissionForm({agent,modal,data,submit,pending,close,open,select}) {
  const task = data.tasks.find(t=>t.id===modal.taskId)
  const handoff = modal.name==='handoff'
  const [source] = useState(task?.agentId)
  const [owner,choose] = useState(handoff ? '' : modal.agentId||agent.id)
  const [next,queue] = useState(!handoff && modal.draft?'none':'')
  const [brief,type] = useState(handoff?'':modal.draft||'')
  const [custom,mark] = useState(false)
  const instructions = useRef(null)
  const detected = next || handoff ? {} : directive(brief,data.agents,owner)
  const detectedOwner = data.agents.find(a=>a.id===detected.nextAgentId)
  function options(exclude) {
    return data.agents.filter(a=>a.id!==exclude).map(a=>
      <option key={a.id} value={a.id}>{a.name} · {a.role}</option>)
  }
  function save(event) {
    event.preventDefault()
    const values = handoff ? {taskId:task.id,fromAgentId:source,agentId:owner,note:brief.trim()}
      : {agentId:owner,title:brief.trim(),nextAgentId:['auto','none'].includes(next)?'':next,
          autoDelegate:next==='auto',noHandoff:next==='none'}
    submit(modal.name,values,({state,result})=>{
      if (handoff || !state.codex.available) open('Missions',{taskId:task?.id || result})
      else select(state.agents.find(a=>a.id===owner),'work')
    })
  }
  return <form onSubmit={save}>
    <div className="mission-fields">
      {handoff && <p className="summary">{task.title}</p>}
      <label>Assign to<select value={owner} required onChange={e=>{choose(e.target.value);if(next===e.target.value)queue('')}}>
        {handoff && <option value="">Choose a teammate</option>}{options(source)}
      </select></label>
      <div>
        <label htmlFor="task-instructions">{handoff?'Handoff note':'Task instructions'}</label>
        <textarea id="task-instructions" ref={instructions} value={brief} required={!handoff}
          onChange={e=>{type(e.target.value);mark(!!e.target.value.trim())}} maxLength={handoff?8000:2000} rows={4}
          placeholder={handoff?'What should they do next?':'Describe the outcome and any constraints…'}/>
        {!handoff&&!modal.draft&&!data.codex.training&&
          <div className="mission-examples" role="group" aria-label="Mission examples">
            <span>Try</span>
            {missionExamples.map(([label,example])=><button type="button" key={label} disabled={pending||custom}
              aria-pressed={!custom&&brief===example}
              title={custom?'Clear your instructions to try an example':example}
              onClick={()=>{type(example);instructions.current.focus()}}>{label}</button>)}
          </div>}
      </div>
      {!handoff && <label>Hand off after completion
        <select value={next} onChange={e=>queue(e.target.value)}>
          <option value="">Only if instructed</option>{options(owner)}
          <option value="auto">Let the agent choose</option>
          <option value="none">No handoff</option>
        </select>
      </label>}
      <p>{handoff ? 'The new owner gets the results and mission history. A running step will be stopped.'
        : detectedOwner ? 'After this step, '+detectedOwner.name+' will receive the results and continue automatically.'
        : next==='none' ? 'Only the assigned agent will work on this task.'
        : next==='auto'||detected.autoDelegate ? 'Agents can choose up to two teammates in sequence. Each gets the results and mission log.'
        : next ? 'The next agent will receive the results and continue automatically.'
        : 'Choose a teammate above, or start a sentence with “Hand off to” and their name.'}</p>
      <p><Dot status={!data.codex.available?'Blocked':data.write?'Queued':'Standby'}/>
        {!handoff&&!data.codex.training&&'Shared workspace · '}
        {data.codex.training?'Training · Scripted replies and simulated file requests':!data.codex.available?'Codex offline · saved for manual retry':data.write?'Workspace edits enabled':'Read-only · agents can request edits'}</p>
    </div>
    <FormActions close={close} pending={pending} disabled={!owner||(!handoff&&!brief.trim())} icon={handoff?'handoff':'assign'}
      title={handoff?'Hand off task':'Assign task'}/>
    {!pending&&custom&&brief.trim()!==(handoff?'':modal.draft||'').trim()&&
      <DraftEscape field={instructions} subject={handoff?'this handoff note':'these task instructions'} discard={close}/>}
  </form>
}

function BackgroundAlerts(){
  const [prefs,show]=useState()
  const [busy,setBusy]=useState(false)
  useEffect(()=>{
    let mounted=true
    command('desktopAlerts').then(reply=>{if(mounted)show(reply?.result)})
    return ()=>{mounted=false}
  },[])
  async function change(enabled){
    setBusy(true)
    const response=await command('desktopAlerts',{enabled})
    if(response)show(response.result)
    setBusy(false)
  }
  return <>
    <label><input type="checkbox" checked={!!prefs?.enabled}
      disabled={busy||!prefs?.supported&&!prefs?.enabled} onChange={e=>change(e.target.checked)}/>Show desktop alerts in the background</label>
    <p>{prefs?.failed?'Delivery failed. Check your system notification settings, then turn this option off and on to retry.':
      prefs&&!prefs.supported?'Your system does not support desktop alerts.':
      'While you’re away, show silent notices for requests, completions, messages and watch alerts. Names and message text stay in the lair.'}</p>
  </>
}

function Settings({data,close,open}) {
  const [checking,set] = useState(false)
  const [levels,setLevel] = useAudio()
  async function probe() {set(true); await command('probe'); set(false)}
  const {available,checking:testing,lastError,tested,detail} = data.codex
  const setup = codexStatus(data.codex)
  const status = !available || lastError ? 'Blocked' : testing ? 'Working' : 'Standby'
  return <div className="settings-body">
    <div className="settings-scroll">
    {data.codex.training?<section><h3>Training lair</h3><p>Sample data and local replies only. End training to return to your team.</p></section>:<>
    <section><h3><Dot status={status}/>Codex CLI</h3>
      <p role="status" className={'check-result '+status}>{setup==='CLI not found'?'Codex CLI was not found. You can still play locally.':
        setup==='Sign-in needed'?'Sign in to Codex to enable AI missions.':
        lastError || (testing?'Waiting for a Codex reply…':tested?'Codex replied successfully.':detail)}</p>
      <CodexSteps status={setup}/>
      <div className="checks">
        <Button icon="refresh" onClick={probe} disabled={checking||testing}>{checking?'Checking…':'Check sign-in'}</Button>
        {testing ? <Button icon="stop" onClick={()=>command('cancelTest')}>Stop test</Button> :
          <Button icon="send" onClick={()=>command('testReply')} disabled={!available||checking}>Test reply</Button>}
      </div>
      <p>Test reply uses one Codex request. Chat, missions and briefings send relevant context to Codex. Status reports run locally.</p>
    </section>
    <section>
      <h3>Integrations</h3>
      <p>{data.localAI?'Explore watches without keys, ask via Ollama or connect X, GitHub and Polymarket US.':
        'Explore watches without keys or connect X, GitHub and Polymarket US.'}</p>
      <Button icon="radio" onClick={()=>open('connections')}>Manage integrations</Button>
    </section>
    <TrainingLink/>
    </>}
    <section className="audio-settings" aria-labelledby="audio-heading">
      <h3 id="audio-heading">Audio</h3>
      {[['music','Music'],['effects','Sound effects']].map(([key,label])=>{
        const percent = Math.round((levels?.[key] ?? 0)*100)
        const display = !levels ? '…' : percent ? percent+'%' : 'Muted'
        return <div className="audio-volume" key={key}>
          <label htmlFor={key+'-volume'}>{label}</label>
          <input type="range" id={key+'-volume'} min="0" max="100" step="1" disabled={!levels}
            value={percent} aria-valuetext={display} style={{'--level':percent+'%'}}
            onChange={e=>setLevel(key,Number(e.target.value)/100)}/>
          <span aria-hidden="true">{display}</span>
        </div>
      })}
      <div className="audio-previews" role="group" aria-label="Preview sound effects">
        <span>Preview</span>
        {[['chat','Chat'],['permission','Permission'],['complete','Completion']].map(([sound,label])=>
          <button type="button" key={sound} disabled={!levels?.effects} aria-label={'Preview '+label.toLowerCase()}
            onClick={()=>command('audioPreview',{sound})}>
            <svg width="1em" height="1em" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor"><path d="M3 2v12l10-6Z"/></svg>
            {label}
          </button>)}
      </div>
    </section>
    <section>
      <h3>Game display</h3>
      <label><input type="checkbox" checked={!!data.hideFinances}
        onChange={e=>command('financePrivacy',{hidden:e.target.checked})}/>Hide balances and trades</label>
      <p>Hide wallet and trading data on all boards and pause account refreshes. The $1 million target stays visible.</p>
      <label><input type="checkbox" checked={data.notices!==false}
        onChange={e=>command('notices',{show:e.target.checked})}/>Show notifications in the lair</label>
      {window.subrosaDesktop&&!data.codex.training&&<BackgroundAlerts/>}
      <label><input type="checkbox" checked={data.labels!==false} onChange={e=>command('labels',{show:e.target.checked})}/>Show activity above agents</label>
      <label><input type="checkbox" checked={!!data.lowPower} onChange={e=>command('lowPower',{enabled:e.target.checked})}/>Low power mode</label>
      <p>Limit the lair to 30 frames per second and lower the rendering resolution on large displays. Agent work and watch schedules continue at normal speed.</p>
    </section>
    {window.subrosaDesktop&&!data.codex.training&&<section>
      <h3>Background work</h3>
      <p>Hide and mute the lair. While this computer is awake, missions and watches keep running, including any paid checks you authorized.</p>
      <p>Return from the menu bar, system tray or by reopening Midas Operandi. Check the crown for a summary of work while you were away.</p>
      <Button icon="clock" onClick={async()=>{if((await command('runInBackground'))?.result)close()}}>Run in background</Button>
    </section>}
    {!data.codex.training&&<section>
      <h3>Team workspace</h3>
      <p className="path">{data.workspace}</p>
      <Button icon="folder" onClick={()=>command('showWorkspace')}>{window.subrosaDesktop?'Open workspace':'Show in Finder'}</Button>
      <label><input type="checkbox" checked={data.write} onChange={e=>command('settings',{write:e.target.checked})}/>Allow missions to edit files</label>
      <p>New mission runs can use Codex’s workspace-write sandbox. Turning this off stops any running writable step. Chat and standup stay read-only. Codex may read files outside the team folder.</p>
    </section>}
    {window.subrosaDesktop&&!data.codex.training&&<TeamBackup unsupported={data.unsupportedWatches}/>}
    </div>
    <div className="form-actions"><Button icon="crown" onClick={()=>open('welcome')}>Quick start</Button><Button className="primary" onClick={close}>Done</Button></div>
  </div>
}
