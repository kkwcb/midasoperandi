import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {rooms} from './Base'
import {Dot,Portrait,Tool} from './Shared'
import Icon from './Icon'
import {types,watchLabel,frequency} from '../server/watch-types.mjs'
import './command-menu.css'

const scopes=['All','Agents','Rooms','Watches','Actions']
const roomTerms={hr:'human resources',office:'big boss',trading:'traders polymarket',
  work:'terminals work room',conference:'meeting room standup',it:'servers',lair:'headquarters'}
const normalize=text=>text.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu,' ').trim()

// Keep mission text, private report instructions, reminders, messages, watch results
// and balances out of both the menu and its search index.
function commands({data,open,visit,select}){
  const training=data.codex?.training
  const agents=data.agents.map(agent=>({
    id:'agent-'+agent.id,title:agent.name,group:'Agents',verb:'Follow',agent,
    detail:agent.role+' · '+(agent.status==='Permission'?'Needs approval':agent.status),
    terms:'operative find locate '+agent.status,run:()=>select(agent)
  }))
  const places=Object.entries(rooms).map(([id,[title,icon]])=>({
    id:'room-'+id,title,icon,group:'Rooms',verb:'Visit',detail:'Room',
    terms:'go to find locate '+(roomTerms[id]||''),run:()=>visit(id)
  }))
  const watches=(data.watches||[]).map(w=>{
    const spec=types[w.kind]
    if(!Object.hasOwn(types,w.kind)||training&&w.kind==='x')return null
    const owner=data.agents.find(a=>a.id===w.agentId)?.name||'Unassigned'
    const title=w.kind==='reminder'?spec.name:watchLabel(w)||spec.name
    const status=w.paused?'Paused':w.running?'Checking':w.error?'Check failed':w.every?frequency(w.every):'Active'
    return {id:'watch-'+w.id,title,icon:spec.icon,group:'Watches',verb:'Open',
      detail:[title!==spec.name&&spec.name,owner,status].filter(Boolean).join(' · '),
      terms:'monitor report '+w.kind,run:()=>open('Watches',{id:w.id})}
  }).filter(Boolean)
  const actions=[
    ['spawn','Spawn agent','recruit','Create an operative','hire recruit new teammate'],
    ['assign','Assign task','assign','Choose an agent and write a brief','new mission delegate'],
    ['add','Add watch','Watches','Schedule a recurring check','new monitor recurring task',()=>open('Watches',{add:true})],
    ['Crew','Crew','Crew','See the team in action','network agents xp teamwork progress level map'],
    ['meeting','Call meeting','Standup','Gather agents and assign roles','meeting invite conference present idea brainstorming feedback team plan',()=>open('meeting',{new:true})],
    ['reminder','Set a reminder','clock','Give an agent a local timer','remind me alert alarm',()=>open('Watches',{kind:'reminder'})],
    ['Missions','Missions','Missions','Open the mission log','tasks review approvals'],
    ['Standup','Standup','Standup','Open the team briefing','meeting'],
    ['Watches','Watches','radio','Open all watches','monitoring schedules'],
    ...(!training?[
      ['connections','Integrations','layers','Connect services or explore free sources','api tokens keys credentials accounts'],
      ...(data.localAI?[['localChat','Ask via Ollama','brain','Send a question to an installed model','local AI offline chat question']]:[]),
      ['welcome','Quick start','crown','Meet your crew or open training','onboarding training welcome tutorial'],
    ]:[]),
    ['base','Base overview','Lair','Return to the command deck','reset view home',()=>visit('base')],
    ['shortcuts','Keyboard shortcuts','layers','View camera and menu controls','help keys'],
    ['settings','Settings','settings',training?'Audio and display':'Audio, display and integrations','sound music']
  ].map(([id,title,icon,detail,terms,run])=>({
    id,title,icon,detail,terms,group:'Actions',verb:'Open',run:run||(()=>open(id))
  }))
  return [...actions.slice(0,3),...agents,...watches,...places,...actions.slice(3)]
}

function matches(items,scope,query){
  const text=normalize(query),words=text.split(' ')
  const results=[]
  for(const item of items){
    if(scope!=='All'&&item.group!==scope)continue
    const title=normalize(item.title)
    const all=normalize([item.title,item.group,item.verb,item.detail,item.terms].join(' ')).split(' ')
    // Match word starts so "visit IT" cannot match the "it" in every Visit.
    if(!words.every(word=>all.some(token=>token.startsWith(word))))continue
    const exact=title===text||item.verb.toLowerCase()+' '+title===text
    const score=exact?3:title.startsWith(text)?2:title.includes(text)?1:0
    results.push({item,score})
  }
  return results.sort((a,b)=>b.score-a.score).map(r=>r.item)
}

function Shortcuts({modifier,back,close}){
  const entries=[
    ['Open command menu',modifier,'K'],['Select a result','↑','↓'],['Open selected result','Enter'],['Close menu or panel','Esc'],
    ['Pan camera','W','A','S','D'],['Pan with the mouse','Drag'],['Rotate camera','Q','E'],['Rotate and tilt','Shift','Drag'],
    ['Zoom','+','−'],['Zoom at pointer','Scroll'],['Show entire base','F'],['Reset view','0'],['Follow selected agent','Space'],
    ['Move selected agent or Big Boss','Right-click']
  ]
  return <>
    <div className="command-heading">
      <Tool icon="back" label="Back to search" onClick={back}/>
      <h2>Keyboard shortcuts</h2>
      <Tool icon="x" label="Close command menu" onClick={close}/>
    </div>
    <dl className="command-guide">
      {entries.map(([label,...keys])=><div key={label}>
        <dt>{label}</dt><dd>{keys.map(key=><kbd key={key}>{key}</kbd>)}</dd>
      </div>)}
    </dl>
  </>
}

function Palette({close:dismiss,modifier,...props}){
  const dialog=useRef(null),field=useRef(null),highlight=useRef(null)
  const [query,type]=useState(''),[scope,filter]=useState('All'),[cursor,choose]=useState('')
  const [guide,showGuide]=useState(false)
  const list=matches(commands(props),scope,query)
  const index=Math.max(0,list.findIndex(item=>item.id===cursor))
  const active=list[index]
  useLayoutEffect(()=>{
    const node=dialog.current
    node.showModal()
    return ()=>{node.close()}
  },[])
  useLayoutEffect(()=>{
    const focus=guide?dialog.current.querySelector('button'):field.current
    focus.focus({preventScroll:true})
  },[guide])
  useLayoutEffect(()=>{
    highlight.current?.scrollIntoView({block:'nearest'})
  },[index,active?.id,guide,scope,query])
  function close(){
    // Release the dialog's inert background before restoring focus, including
    // on WebKit where clicking a toolbar button may leave focus on the page.
    dialog.current.close()
    dismiss()
  }
  function run(item){
    if(!item)return
    if(item.id==='shortcuts'){showGuide(true);return}
    close()
    item.run()
  }
  function keys(e){
    if(e.nativeEvent.isComposing)return
    if(e.key==='Escape'){
      e.preventDefault()
      e.stopPropagation()
      close()
    }else if(e.key==='?'&&(guide||!query)){
      e.preventDefault()
      showGuide(!guide)
    }else if(!guide&&(e.key==='ArrowDown'||e.key==='ArrowUp')){
      e.preventDefault()
      field.current.focus()
      if(list.length)choose(list[(index+(e.key==='ArrowDown'?1:-1)+list.length)%list.length].id)
    }else if(e.key==='Enter'&&e.target===field.current){
      e.preventDefault()
      run(active)
    }
  }
  return <dialog className={'dialog command-menu'+(guide?' guide':'')} ref={dialog}
    aria-label={guide?'Keyboard shortcuts':'Command menu'} onKeyDown={keys}
    onCancel={e=>{e.preventDefault();close()}} onClick={e=>{
      if(e.target!==dialog.current)return
      const r=dialog.current.getBoundingClientRect()
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()
    }}>
    {guide?<Shortcuts modifier={modifier} close={close} back={()=>showGuide(false)}/>:<>
      <div className="command-heading">
        <Icon name="search" size="1.7em"/>
        <input ref={field} role="combobox" aria-label="Search commands" placeholder="Find an agent, room, watch or action"
          aria-autocomplete="list" aria-expanded="true" aria-controls="command-results"
          aria-activedescendant={active?'command-option-'+index:undefined} autoComplete="off"
          spellCheck={false} value={query} onChange={e=>{type(e.target.value);choose('')}}/>
        <Tool icon="x" label="Close command menu" onClick={close}/>
      </div>
      <div className="command-scopes" role="group" aria-label="Search in">
        {scopes.map(label=><button key={label} aria-pressed={scope===label} onClick={()=>{
          filter(label);choose('');field.current.focus()
        }}>{label}</button>)}
      </div>
      <div id="command-results" role="listbox" aria-label="Results">
        {list.map((entry,i)=><div key={entry.id} role="option" id={'command-option-'+i}
          data-group={entry.group} aria-selected={i===index} ref={i===index?highlight:null}
          onMouseDown={e=>e.preventDefault()} onPointerMove={()=>choose(entry.id)} onClick={()=>run(entry)}>
          {entry.agent?<div className="command-portrait"><Portrait agent={entry.agent}/><Dot status={entry.agent.status}/></div>:
            <div className="command-icon"><Icon name={entry.icon}/></div>}
          <div className="command-copy" title={entry.title+' · '+entry.detail}><b>{entry.title}</b><span>{entry.detail}</span></div>
          <span className="command-verb">{entry.verb}<Icon name="next" size="1em"/></span>
        </div>)}
        {!active&&<div className="command-empty" role="presentation">
          <Icon name="search" size="2.3em"/>
          <b role="status">{scope==='Watches'&&!query?'No watches yet':'No matches'}</b>
          <span>{scope==='Watches'&&!query?'Choose Add watch under Actions.':
            scope==='All'?'Try a name or action.':'Try searching in All.'}</span>
        </div>}
      </div>
      <div className="command-footer">
        <span><kbd>↑</kbd><kbd>↓</kbd> Select</span><span><kbd>Enter</kbd> Open</span><span><kbd>Esc</kbd> Close</span>
        <button onClick={()=>showGuide(true)}><kbd>?</kbd> Shortcuts</button>
      </div>
    </>}
  </dialog>
}

export default function CommandMenu(props){
  const [visible,show]=useState(false)
  const previous=useRef(null)
  const modifier=/Mac|iPhone|iPad/.test(navigator.platform)?'⌘':'Ctrl'
  useEffect(()=>{
    function shortcut(e){
      if(e.defaultPrevented||e.repeat||e.isComposing||e.altKey||e.shiftKey||
        !(e.metaKey||e.ctrlKey)||e.key.toLowerCase()!=='k'||document.querySelector('dialog[open]')||
        e.target.isContentEditable||e.target.closest?.('form,input,textarea,select,[role=textbox]'))return
      e.preventDefault()
      previous.current=document.activeElement
      show(true)
    }
    document.addEventListener('keydown',shortcut)
    return ()=>document.removeEventListener('keydown',shortcut)
  },[])
  function close(){
    show(false)
    const target=previous.current
    previous.current=null
    if(target?.isConnected&&target!==document.body)target.focus({preventScroll:true})
    else document.getElementById('command-trigger')?.focus({preventScroll:true})
  }
  return <>
    <Tool id="command-trigger" icon="search" label="Command menu" title={'Command menu ('+modifier+' K)'}
      aria-haspopup="dialog" aria-expanded={visible} aria-keyshortcuts="Meta+K Control+K"
      onClick={e=>{previous.current=e.currentTarget;show(true)}}/>
    {visible&&createPortal(<Palette {...props} modifier={modifier} close={close}/>,document.body)}
  </>
}
