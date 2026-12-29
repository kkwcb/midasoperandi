import React, {useLayoutEffect, useRef, useState} from 'react'
import {Dot, Portrait, Sprite} from './Shared'

// Foot positions are percentages of the illustration, followed by character
// height. Each path stays on one continuous patch of floor, clear of furniture.
const routes = {
  base: [
    [[21,49.6,7.6],[18.2,48.8,7.5],[22.6,46,7.3],[19,48,7.4]],
    [[20.3,30.5,6.7],[18.2,29.9,6.8],[21.6,28.2,6.7]],
    [[65,41,6.7],[68.4,41.6,6.9],[65.8,40.7,6.7]],
    [[19.8,69.8,8],[23.1,70,8],[16.5,67,7.6],[20,70.4,8]],
    [[79.8,62.1,7.5],[81.7,60.3,7.2],[78.5,59.8,7.4]],
    [[12.6,28.5,6.7]]
  ],
  trading:[[[49.6,74.4,22.5],[36,77,22.8],[47,71,21.2],[61,74,22]]],
  finance:[[[48,81,21],[37,77,20.5],[57,78,21]]],
  break:[[[48,75,21.5],[35,71,20],[63,74,21.4]]],
  hr:[[[49,70,22],[38,66,21],[61,68,22]]],
  security:[[[51,75,23],[43,71,22],[63,72,22]]],
  it:[[[49,72,21.5],[39,66,20],[60,70,21]]],
  lair: [
    [[28.8,37.4,13.5],[19.8,39.2,14],[26,35,13.2],[36,37.5,13.6]],
    [[71.6,37,13.6],[80,37.4,13.6],[73,35.8,13.3],[62.8,35.5,13.2]],
    [[20.2,71.2,15.6],[29.4,73.6,16.2],[22.8,70,15.6],[15.7,72.7,16.2]],
    [[83,79.7,19.8],[74,76,18.8],[82,74.4,18.5],[86.4,77,19.1]]
  ],
  work: [
    [[41,52,17.9],[29,50,17.5],[38,47,17],[32,52,17.9]],
    [[60,50,17.6],[71,51,17.8],[61,47,17],[67,52,17.9]],
    [[33,81,22.6],[24,78,21.8],[40,78.5,22],[30,82,22.8]],
    [[67,80,22.4],[76,78.5,22],[60,79,22.2],[70,82,22.8]]
  ],
  conference: [
    [[14,63,19.8],[13,55,18.4],[16,60,19]],
    [[86,62,19.8],[87,55,18.3],[84,60,19]],
    [[32,81.3,23],[25,78.8,22],[38,83,23.5]],
    [[68,81.3,23],[75,78.8,22],[62,83,23.5]]
  ],
  office: [[[51,77,26],[33,73,25],[50,70,24],[68,76,26]]]
}
const terminals = [[28.5,45,17],[71.5,45,17],[21.5,73.4,22.5],[78.5,73.4,22.5]]

export default function Operative({agent,slot,room,selected,select,briefing}) {
  const button = useRef(null)
  const path = routes[room][slot]
  const desk = terminals[slot]
  const assigned = agent.currentKind==='mission' && agent.status==='Working'
  const working = room==='work' && assigned
  const remote = room!=='work' && room!=='base' && assigned
  const idle = (agent.status==='Standby' || agent.status==='Blocked') && !briefing
  const arrivesAt = working ? agent.arrivesAt : 0
  const custom = agent.avatar.startsWith('data:')
  const [pose,setPose] = useState(()=>({point:working && !arrivesAt ? desk : path[0],duration:0}))
  const [left,top,size] = pose.point

  useLayoutEffect(()=>{
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    const node = button.current
    let timer
    function position() {
      const floor = node.parentElement
      return [node.offsetLeft*100/floor.clientWidth,node.offsetTop*100/floor.clientHeight,node.offsetHeight*100/floor.clientHeight]
    }
    function walk(point, then, duration) {
      if (reduced.matches || !node.isConnected) {
        setPose({point,duration:0})
        return
      }
      // Read the current interpolated position so assignments can redirect a
      // moving agent without snapping to the previous destination first.
      const [x,y] = position()
      const distance = Math.hypot(point[0]-x, (point[1]-y)*.8)
      const ms = duration ?? Math.max(950, distance*148)
      if (ms<100 || distance<.4) {
        setPose({point,duration:0})
        then?.()
        return
      }
      setPose({point,duration:ms,reverse:point[0]<x})
      timer = setTimeout(()=>{
        setPose({point,duration:0})
        then?.()
      },ms)
    }
    function roam() {
      let i = 0
      const next = () => {
        if (node.matches(':hover,:focus-visible') || document.hidden) {
          timer = setTimeout(next,800)
          return
        }
        i = (i+1) % path.length
        walk(path[i],()=>{timer=setTimeout(next,2100+Math.random()*3600)})
      }
      timer = setTimeout(next,900 + slot*920 + Math.random()*650)
    }
    if (working) walk(desk,null,Math.max(0,arrivesAt-Date.now()))
    else if (briefing || remote) walk(path[0])
    else {
      const current = position()
      setPose(old=>old.duration ? {point:current,duration:0} : old)
      if (idle && !reduced.matches) roam()
    }
    return ()=>clearTimeout(timer)
  },[working,arrivesAt,idle,remote,briefing,path,desk,slot])

  const walking = pose.duration>0
  const station = (working || (room==='base' && assigned)) && !walking
  const reverse = walking ? pose.reverse : station && slot%2===1
  const mode = walking ? 'walking' : station ? 'at-desk' : remote ? 'remote' : ''
  return <button ref={button} className={['operative',agent.status,mode,reverse?'reverse':''].join(' ')}
    style={{left:left+'%',top:top+'%',height:size+'%',zIndex:Math.round(top),'--travel':pose.duration+'ms'}}
    aria-pressed={selected} aria-label={agent.name} onClick={()=>select(agent)}
    title={agent.role+' · '+agent.status+' · '+agent.activity}>
    <span className="gem" aria-hidden="true"/>
    <span className="nameplate"><Dot status={agent.status}/><b>{agent.name}</b>{remote && <small>Live link</small>}</span>
    {custom ? <Portrait agent={agent} className="token"/> : <Sprite index={+agent.avatar}/>}
  </button>
}
