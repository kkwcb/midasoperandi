import React, {useEffect, useRef, useState} from 'react'
import {command} from './bridge'

// The header stays mounted while Settings opens and closes. Both observe the
// same local levels without putting Mac preferences into team snapshots.
const listeners = new Set()
let levels = null
let loading = false

function publish(next) {
  levels = next
  for (const update of listeners) update(next)
}

async function setLevel(key,value) {
  const previous = levels
  const next = {...levels,[key]:value}
  publish(next)
  const reply = await command('audioSet',next)
  // A delayed acknowledgement mustn't move a slider back during a drag.
  if (levels===next && !reply) publish(previous)
}

export function useAudio() {
  const [current,update] = useState(levels)
  useEffect(()=>{
    listeners.add(update)
    update(levels)
    if (!levels && !loading) {
      loading = true
      command('audioGet').then(reply=>{
        loading = false
        if (reply?.result) publish(reply.result)
      })
    }
    return ()=>listeners.delete(update)
  },[])
  return [current,setLevel]
}

export function MusicToggle() {
  const [current,setLevel] = useAudio()
  const restore = useRef(0.18)
  const muted = current?.music===0
  const label = muted ? 'Unmute music' : 'Mute music'
  function toggle() {
    if (!muted) restore.current = current.music
    setLevel('music',muted ? restore.current : 0)
  }
  return <button className="music-toggle" type="button" disabled={!current} onClick={toggle}
      title={label} aria-label={label} data-muted={muted}>
    <svg width="1.32em" height="1.32em" viewBox="0 0 24 24" aria-hidden="true" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 18V5l11-3v13M9 9l11-3"/>
      <ellipse cx="5.5" cy="18" rx="3.5" ry="3"/>
      <ellipse cx="16.5" cy="15" rx="3.5" ry="3"/>
      {muted && <><path d="M2 2l20 20" stroke="var(--navy)" strokeWidth="5"/><path d="M2 2l20 20"/></>}
    </svg>
  </button>
}

export default MusicToggle
