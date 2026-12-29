import React, {useLayoutEffect, useRef, useState} from 'react'
import Icon from './Icon'
import { looksPrivate } from '../server/private-text.mjs'

export function Dot({status = 'Standby'}) {
  return <i className={'dot ' + status} aria-hidden="true"/>
}

export function Button({icon, className='', children, ...props}) {
  return <button type="button" className={'button ' + className} {...props}>{icon && <Icon name={icon}/>}{children}</button>
}

export function Tool({icon, label, className='', ...props}) {
  return <button type="button" title={label} aria-label={label} className={'tool ' + className} {...props}><Icon name={icon}/></button>
}

export function Stamp({at}) {
  const date = new Date(at)
  return <time title={date.toLocaleString()} dateTime={at}>{date.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',hour12:false})}</time>
}

// The transparent sprite sheet is a 4 × 2 grid. Use the same art for both scales.
export function Portrait({agent, className='',children}) {
  const {avatar, color} = agent
  const custom = avatar.startsWith('data:')
  return <span className={'portrait '+className} style={{backgroundColor:color}} aria-hidden={children?undefined:true}>
    {custom ? <img src={avatar} alt=""/> :
      <span className={'head head-'+avatar}><Sprite index={+avatar}/></span>}
    {children}
  </span>
}

export function Sprite({index}) {
  return <span className="sprite" style={{backgroundPosition:((index%4)*100/3)+'% '+(index<4 ? 0 : 100)+'%'}}/>
}

export function Feed({children, count, className=''}) {
  const node = useRef(null)
  const pinned = useRef(true)
  useLayoutEffect(() => {
    if (pinned.current) node.current.scrollTop = node.current.scrollHeight
  }, [count])
  return <div role="log" onScroll={({currentTarget:n}) => {pinned.current = n.scrollHeight - n.scrollTop - n.clientHeight < 45}}
    className={'feed '+className} ref={node}>{children}</div>
}

export function Bubble({entry, agent}) {
  if (entry.from === 'system') return <div className="system">{entry.text}</div>
  return <div className={'message ' + (!agent ? 'outgoing' : '')}>
    {agent && <Portrait agent={agent}/>}
    <div><div className="sender">{agent?.name || 'Big Boss'} {entry.via==='ollama'&&<b className="via-local">Ollama</b>}<Stamp at={entry.at}/></div>
      <div className="bubble">{entry.text}</div>
    </div>
  </div>
}

export function Composer({placeholder, onSend, label = 'Send message', icon='send', draftKey}) {
  const [draft, set] = useState(() => drafts.get(draftKey) || '')
  const busy = useRef(false)
  const area = useRef(null)
  function change(text) {
    if(looksPrivate(text))drafts.delete(draftKey)
    else drafts.set(draftKey, text)
    set(text)
  }
  useLayoutEffect(() => {
    const field = area.current
    field.style.height='0px'
    field.style.height=field.scrollHeight+'px'
  },[draft])
  async function send(){
    if (!draft.trim() || busy.current) return
    busy.current = true
    const ok = await onSend(draft.trim())
    if (ok && drafts.get(draftKey) === draft) change('')
    busy.current = false
  }
  return <div className="composer">
    <textarea ref={area} rows="1" aria-label={placeholder} value={draft} maxLength={8000} placeholder={placeholder}
      onChange={e=>change(e.target.value)}
      onKeyDown={e=>{ if (e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing) { e.preventDefault(); send() } }}/>
    <Tool className="primary" label={label} icon={icon} disabled={!draft.trim()} onClick={send}/>
  </div>
}
const drafts = new Map()
