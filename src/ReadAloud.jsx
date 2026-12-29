import React,{useLayoutEffect,useRef,useState} from 'react'
import {hidden,watchVisibility} from './visibility'
import Icon from './Icon'

// All meeting rounds share one speech queue. Keep the answer instance as
// owner because the same agent can have a reply in several rounds.
const listeners=new Set()
let current,available=false
function voices(){
  try{
    const synth=window.speechSynthesis
    if(typeof synth?.speak!=='function'||typeof synth.cancel!=='function'||
      typeof window.SpeechSynthesisUtterance!=='function')return []
    const language=tag=>tag?.toLowerCase().split(/[-_]/)[0]
    const lang=language(document.documentElement.lang||navigator.language)
    return synth.getVoices().filter(v=>v.localService===true&&lang&&language(v.lang)===lang)
  }catch{return []}
}
function refresh(){
  const installed=voices()
  available=installed.length>0
  if(current&&current.remaining.some(v=>!installed.includes(v)))current.stop()
  for(const update of listeners)update()
}

function voiceFor(agentId,options){
  let index=0
  for(const c of String(agentId))index=(index*31+c.charCodeAt(0))>>>0
  return options[index%options.length]
}

export default function ReadAloud({text,agentId,name,answers,onSpeak}){
  const callback=useRef(onSpeak)
  callback.current=onSpeak
  const [visible,show]=useState(false)
  const [position,setPosition]=useState(0)
  const group=Array.isArray(answers)
  const rows=group?answers.filter(a=>a?.status==='done'&&a.agentId&&typeof a.text==='string'&&a.text.trim())
    :text?.trim()?[{text,agentId}]:[]
  // Ordinary engine snapshots recreate the answer array. Only a change to
  // the actual script, or unmounting the round, should invalidate playback.
  const script=group?JSON.stringify(rows.map(a=>[a.agentId,a.text])):null
  useLayoutEffect(()=>{
    let synth
    try{synth=window.speechSynthesis}catch{return}
    if(!synth)return
    if(!listeners.size){
      synth.addEventListener?.('voiceschanged',refresh)
      refresh()
    }
    const update=()=>show(available)
    listeners.add(update)
    update()
    setPosition(0)
    return ()=>{
      listeners.delete(update)
      if(current?.owner===callback)current.stop()
      if(!listeners.size)synth.removeEventListener?.('voiceschanged',refresh)
    }
  },[agentId,text,script])

  function toggle(event){
    const ours=current?.owner===callback
    current?.stop()
    if(ours||hidden())return
    // Freeze the chosen local voices at the gesture. Never fall back to an
    // unspecified voice if an installed voice disappears between replies.
    const options=voices()
    if(!options.length){refresh();return}
    const synth=window.speechSynthesis
    const button=event.currentTarget
    const remaining=rows.map(a=>voiceFor(a.agentId,options))
    const session={owner:callback,remaining,stop:()=>finish(true)}
    const interrupts=group?['pointerdown','click','keydown']:[]
    function interrupt(e){
      if(!e.composedPath().includes(button)||e.type==='keydown'&&![' ','Enter'].includes(e.key))session.stop()
    }
    function finish(cancel=false){
      if(current!==session)return
      current=null
      if(session.line)session.line.onend=session.line.onerror=null
      unwatch()
      window.removeEventListener('blur',session.stop)
      window.removeEventListener('pagehide',session.stop)
      for(const type of interrupts)window.removeEventListener(type,interrupt,true)
      if(cancel)try{synth.cancel()}catch{/* The speech service closed. */}
      setPosition(0)
      if(session.started)callback.current?.(null)
    }
    function play(){
      const index=rows.length-remaining.length
      const row=rows[index],voice=remaining[0]
      let line
      try{
        // Treat replies as plain text, including on engines that accept SSML.
        line=new window.SpeechSynthesisUtterance(row.text.replace(/[<>]|\[\[|\]\]/g,' '))
        line.voice=voice
        line.lang=voice.lang
        if(line.voice!==voice||line.voice.localService!==true)return finish()
      }catch{return finish()}
      // Submit a single utterance. Even an old completion delivered after a
      // cancel or a second completion of the same line cannot advance it.
      session.line=line
      line.onend=()=>{
        if(current!==session||session.line!==line)return
        line.onend=line.onerror=null
        session.line=null
        remaining.shift()
        if(!remaining.length)return finish()
        if(hidden())return session.stop()
        refresh()
        if(current===session)play()
      }
      line.onerror=()=>{if(session.line===line)finish()}
      session.started=true
      setPosition(index+1)
      callback.current?.(row.agentId)
      try{if(current===session&&session.line===line)synth.speak(line)}catch{session.stop()}
    }
    current=session
    const unwatch=watchVisibility(()=>{if(hidden())session.stop()})
    window.addEventListener('blur',session.stop)
    window.addEventListener('pagehide',session.stop)
    for(const type of interrupts)window.addEventListener(type,interrupt,true)
    play()
  }
  if(!visible||!rows.length)return null
  const playing=position>0
  return <button type="button" className="meeting-listen" onClick={toggle}
    title={playing?'Stop reading':group?'Read completed replies with on-device voices':'Read aloud with an on-device voice'}
    aria-label={playing?'Stop reading':group?'Hear everyone':'Listen to '+name}>
    <Icon name={playing?'stop':'play'} size="1em"/>
    {playing?(group?'Stop '+position+'/'+rows.length:'Stop'):(group?'Hear everyone':'Listen')}
  </button>
}
