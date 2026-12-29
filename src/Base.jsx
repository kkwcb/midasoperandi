import React, {useEffect,useRef,useState} from 'react'
import Icon from './Icon'


export const rooms = {
  lair:['Command','Lair'],
  work:['Workroom','terminal'],
  conference:['Conference','Standup'],
  office:['CEO office','crown'],
  hr:['HR','user'],
  finance:['Finance','money'],
  it:['IT room','settings'],
  security:['Security','shield'],
  break:['Break room','coffee'],
  trading:['Trading','trade'],
  sharks:['Shark tank','shark'],
}

export function Directory({room,visit}) {
  const [menu,show] = useState(false)
  const root=useRef(null)
  const trigger=useRef(null)
  useEffect(()=>{
    if(!menu) return
    const close=e=>{
      if(e.key==='Escape'&&!e.isComposing){
        e.preventDefault()
        e.stopPropagation()
        show(false)
        trigger.current?.focus({preventScroll:true})
      }else if(!root.current?.contains(e.target))show(false)
    }
    document.addEventListener('pointerdown',close)
    document.addEventListener('keydown',close,true)
    return ()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',close,true)}
  },[menu])
  function go(key){show(false);visit(key)}
  return <div className="directory" ref={root} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))show(false)}}>
    {room!=='base' && <button className="hud to-base" onClick={()=>go('base')} aria-label="Base overview" title="Base overview"><Icon name="back"/>Base</button>}
    <button className="primary room-pick" ref={trigger} aria-expanded={menu} onClick={()=>show(!menu)}>
      <Icon name={rooms[room]?.[1]||'layers'}/>{rooms[room]?.[0]||'Rooms'}<Icon name="down" size=".95em"/>
    </button>
    {menu && <div className="room-list hud">
      {Object.entries(rooms).map(([key,[name,icon]])=>
        <button key={key} aria-pressed={room===key} onClick={()=>go(key)}><Icon name={icon}/>{name}</button>)}
    </div>}
  </div>
}
