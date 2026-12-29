import React,{useLayoutEffect,useRef,useState} from 'react'
import * as T from 'three'
import {command} from './bridge'
import {hidden,watchVisibility} from './visibility'
import {Button,Tool} from './Shared'
import {buildBase} from './architecture'
import {floors,roomAt,centers} from './layout'
import {simulation} from './simulation'
import {createSignals,networkFrame} from './signals'
import {createScreens} from './screens'
import {types as watchTypes} from '../server/watch-types.mjs'
import './diorama.css'

const {clamp,lerp}=T.MathUtils
const initial=()=>({angle:Math.PI/4,tilt:.615,span:20.5,x:0,y:1.02,z:0})
const terrain=new T.Plane(new T.Vector3(0,1,0),0)
const globe=new T.Sphere(new T.Vector3(-1.55,3.1,-1.55),1.85)
const name=id=>floors.find(([key])=>key===id)?.[1]
// On short, wide windows leave room for the goal strip and portrait row.
const itSpan=(width,height)=>clamp(17.55+2.1*(width/height||1.65),19.25,23.6)
const fitWidth=(w,h)=>Math.min(w,h/.62)
const mapSpan=(w,h)=>Math.max(68,53*fitWidth(w,h)/(h||1))
// Fit the north display and all four desks between the HUD strips.
function workSpan(w,h){
  const margin=w<=760?(h<420?77:114):Math.max(72,h*.11)
  return Math.max(14.5,11.9*fitWidth(w,h)/Math.max(1,h-2*margin))
}
// Keep the near bridge in shot so the party can be seen filing in from
// Command. The view only changes on an explicit call or a window resize.
function meetingSpan(w,h){
  const margin=w<=760?(h<420?Math.min(68,h*.23):111):Math.max(72,h*.11)
  return Math.max(13.9,7.48*fitWidth(w,h)/Math.max(1,h-2*margin))
}
const dispatch=Symbol('dispatch')
const hotkeys=new Set(['w','s','a','d','q','e','arrowleft','arrowright','arrowup','arrowdown','+','-','=','0','f',' '])

// Use compact, public states here. The inspector holds the actual task text.
const signals={
  Standby:{label:'Standby',color:'#9bd9ff',path:'M12 2 21 12 12 22 3 12Z M12 8 15 12 12 16 9 12Z'},
  Speaking:{label:'Speaking',color:'#ffdc6c',path:'M3 10v4m4-9v14m5-16v18m5-15v12m4-8v4'},
  Meeting:{label:'Meeting',color:'#cab7ff',path:'M4 4h16v13H9l-5 4ZM8 9h8m-8 4h5'},
  Complete:{label:'Complete',color:'#66ffd6',path:'M3 12l6 6L21 5'},
  Permission:{label:'Approval',hint:'Waiting for approval',color:'#ffcd60',path:'M12 2 3 6v5q0 7 9 11 9-4 9-11V6Z M12 7v5m0 3.5h.01'},
  Blocked:{label:'Blocked',color:'#ff8276',path:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM6 6l12 12'},
  Handoff:{label:'Handoff',hint:'Received a mission handoff',color:'#71ffca',path:'M4 5l7 7-7 7m9-14 7 7-7 7'},
  Working:{label:'Working',color:'#81caff',path:'M3 4h18v16H3Z M7 9l3 3-3 3m6 0h4'},
  Watching:{label:'Monitoring',color:'#62edff',path:'M2 12h5l3-9 4 18 3-9h5'},
  Queued:{label:'Queued',color:'#ffcd87',path:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l4 2'}
}
function signalFor(who,props){
  const {status}=who.agent
  if(who.seated&&props?.meeting?.speaking===who.agent.id)return signals.Speaking
  if(who.returnTo&&props?.network)return signals.Meeting
  if(who.completed&&status==='Standby')return signals.Complete
  if(status==='Standby'&&!props?.network)return null
  return who.handoff&&(status==='Working'||status==='Queued')?signals.Handoff:signals[status]
}
const jobs={mission:'Mission',message:'Direct message',standup:'Standup',watch:'Recurring report'}
function activityLabel(who,props){
  const {name,status,currentKind,watchKind}=who.agent
  const signal=signalFor(who,props)
  const topic=signal===signals.Speaking||signal===signals.Meeting?'':status==='Watching'?watchTypes[watchKind]?.name:jobs[currentKind]
  if(who.seated&&props.meetingPanel&&props.meeting&&props.onAttendee)return name+' · Choose respondent'
  return [name,signal?.hint||signal?.label||status,!signal?.hint&&topic].filter(Boolean).join(' · ')
}
function activityTags(root,sim,screens,project){
  let tags=[]
  // The panels are stationary. Only re-project their corners as the camera moves.
  const boards=screens.meshes.map(mesh=>{
    mesh.geometry.computeBoundingBox()
    const {x,y}=mesh.geometry.boundingBox.max
    const corners=[[-x,-y],[-x,y],[x,y],[x,-y]].map(([u,v])=>mesh.localToWorld(new T.Vector3(u,v,0)))
    return {mesh,corners}
  })
  function update(props){
    tags=[]
    const leaders=new Map([...root.querySelectorAll('.activity-line')].map(line=>[line.dataset.agent,line]))
    for(const node of root.querySelectorAll('.activity-tag')){
      const who=sim.team.get(node.dataset.agent)
      const leader=leaders.get(node.dataset.agent)
      leader.hidden=true
      if(!who||!signalFor(who,props)&&props.meeting?.speaking!==who.agent.id){node.hidden=true;continue}
      const selected=who.agent.id===props.selected?.id
      const urgent=who.handoff||['Permission','Blocked'].includes(who.agent.status)
      const active=who.reading||who.agent.status==='Working'||who.returnTo
      const rank=props.meeting?.speaking===who.agent.id?6:selected?5:urgent?4:active?3:who.agent.status==='Standby'?0:1
      tags.push({who,node,leader,selected,rank})
    }
    tags.sort((a,b)=>b.rank-a.rank)
  }
  // Keep the same DOM node as the operative moves. Only position changes
  // during a walk. Text, SVG and accessibility details follow the job state.
  function place(tag,signal,box,full,named,props,u,v){
    const {node,leader}=tag
    const [x,y,right]=box,width=right-x
    if(tag.signal!==signal){
      tag.signal=signal
      tag.label=activityLabel(tag.who,props)
      node.setAttribute('aria-label',tag.label)
      node.style.color=signal.color
      leader.style.background=signal.color
      node.querySelector('path').setAttribute('d',signal.path)
      node.querySelector('b').textContent=named?tag.who.agent.name:signal.label
    }
    if(tag.width!==width){
      tag.width=width
      node.style.width=width+'px'
      node.querySelector('b').hidden=!full
    }
    if(!tag.box||tag.box[0]!==x||tag.box[1]!==y)node.style.transform='translate('+x+'px,'+y+'px)'
    tag.box=box
    if(named){
      const dx=clamp(u-x,6,width-6),dy=clamp(v-y,2,24)
      const length=Math.hypot(u-x-dx,v-y-dy)-4
      leader.hidden=length<4
      if(!leader.hidden){
        leader.style.width=length+'px'
        leader.style.transform='translate('+(x+dx)+'px,'+(y+dy)+'px) rotate('+Math.atan2(v-y-dy,u-x-dx)+'rad)'
      }
    }else leader.hidden=true
    if(node.hidden)node.hidden=false
  }
  function draw(props,w,h,span,scale){
    if(!tags.length)return
    const network=props.network&&!props.dismissed
    if(props.labels===false||!network&&span>=32){
      for(const {node,leader} of tags)if(!node.hidden)node.hidden=leader.hidden=true
      return
    }
    const guided=network||props.meetingPanel
    const top=guided?Math.min(h*.25,68):w<=760?118:clamp(w*.065,74,108)
    const bottom=h-(w<=760?(h<360?58:guided?Math.min(h*.29,120):126):clamp(w*.057+36,80,132))
    const busy=[]
    // Protect the top and bottom controls, the drawer handle and radio call.
    busy.push([w-52,h/2-5,w,h/2+58])
    if(props.dismissed)busy.push(w<=760?[0,h-176,370,h-105]:[0,top,460,155])
    for(const {mesh,corners} of boards){
      if(network||!mesh.visible)continue
      const points=corners.map(p=>project(p))
      const xs=points.map(p=>p[0]),ys=points.map(p=>p[1])
      busy.push([Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)])
    }
    for(const who of sim.crowd){
      if(!who.unit.visible||network&&!who.agent&&who.kind!=='boss')continue
      const [x,y]=project(who.unit.position,who.agent?2.16:1.61)
      const radius=scale*.37
      busy.push([x-radius,y-radius*.8,x+radius,project(who.unit.position)[1],who])
    }
    // Choose an adjacent clear spot. Fall back to a single icon or omit the
    // tag in a crowd instead of drawing over another face or a wall display.
    const pad=network||props.meeting?.speaking ? .4 : .32
    const size=26,gap=Math.ceil(scale*pad)+5
    let namesLeft=Math.max(6,Math.floor(w*h/42000))
    agents: for(const tag of tags){
      const {who,node}=tag,signal=signalFor(who,props)
      const [u,v]=project(who.unit.position,2.16)
      if(!signal||u<0||u>w||v<0||v>h||props.dismissed&&signal===signals.Standby){
        if(!node.hidden)node.hidden=tag.leader.hidden=true
        continue
      }
      const named=network||signal===signals.Speaking
      const showText=named?namesLeft>0||tag.rank>=3:tag.selected||span<13.5
      for(const full of showText?[true,false]:[false]){
        const labelWidth=named?Math.min(w<530?107:145,Math.ceil(35+who.agent.name.length*8.3)):Math.ceil(35+signal.label.length*8.2)
        const width=full?labelWidth:size
        const positions=[[-width/2,-size-gap],[gap,-size/2],[-width-gap,-size/2]]
        if(named&&full){
          for(const step of [1,2,3]){
            const dy=step*(size+6)
            positions.push([-width/2,-size-gap-dy],[gap,-dy],[-width-gap,-dy],[gap,dy-size],[-width-gap,dy-size])
          }
          if(w<620)for(const dy of [-size,-size-32,6]){
            positions.push([gap+width*.7,dy],[-gap-width*1.7,dy])
          }
        }
        if(!full)positions.push([gap,0],[-width-gap,0])
        if(tag.selected&&full)positions.splice(1,0,[-width/2,-size-gap-12])
        for(const [dx,dy] of positions){
          const x=Math.round(named?clamp(u+dx,6,w-width-6):u+dx),y=Math.round(v+dy)
          if(x<6||x+width>w-6||y<top||y+size>bottom)continue
          if(busy.some(([l,t,r,b,other])=>(named||other!==who)&&x<r+4&&x+width>l-4&&y<b+4&&y+size>t-4))continue
          place(tag,signal,[x,y,x+width,y+size],full,named,props,u,v)
          if(full)namesLeft--
          busy.push(tag.box)
          continue agents
        }
      }
      if(!node.hidden)node.hidden=tag.leader.hidden=true
    }
  }
  function at(x,y){
    return tags.find(tag=>{
      if(tag.node.hidden||!tag.box)return false
      const [l,t,r,b]=tag.box
      return x>=l&&x<=r&&y>=t&&y<=b
    })
  }
  return {update,draw,at}
}

function mount(root,canvas,props,onBreakStage){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'})
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFSoftShadowMap
  renderer.shadowMap.autoUpdate=false
  const scene=new T.Scene()
  scene.background=new T.Color(0x10091c)
  const camera=new T.OrthographicCamera(-1,1,1,-1,.1,210)
  const key=new T.DirectionalLight(0xffdfa7,2.34)
  key.position.set(-16,36,16)
  key.castShadow=true
  key.shadow.mapSize.set(2048,2048)
  Object.assign(key.shadow.camera,{left:-42,right:42,top:28,bottom:-28,near:1,far:111})
  key.shadow.normalBias=.024
  key.shadow.bias=-.00021
  const edge=new T.DirectionalLight(0x88afff,1.69)
  edge.position.set(6,4,-7)
  scene.add(key,edge,new T.HemisphereLight(0xdce9ff,0xff6b38,1.4))
  const base=buildBase(scene)
  const screens=createScreens(scene)
  const links=createSignals(scene)
  const sim=simulation(scene,{
    sound:sound=>command('sceneSound',{sound}),radioView:()=>view,
    onSeated:ids=>props.current.onSeated?.(ids),
    status:s=>props.current.status(s),finish:()=>props.current.onFinish()
  })
  const pins=[...root.querySelectorAll('.diorama-pin')]
  const tooltip=root.querySelector('.game-tooltip')
  const bubble=root.querySelector('.coffee-talk')
  let spoken,speaker,stage
  function drawChat(p){
    if(p.room==='break'&&stage!==sim.breakStage){
      stage=sim.breakStage
      onBreakStage(stage)
    }
    const line=sim.banter
    if(!line||p.network||p.meetingPanel||view.span>26||width<230){
      bubble.hidden=true
      return
    }
    const [x,y]=project(line.speaker.unit.position,2.53)
    if(x<28||x>width-28||y<96||y>height-105){
      bubble.hidden=true
      return
    }
    const agent=line.speaker.agent
    if(spoken!==line||speaker!==agent||bubble.hidden){
      bubble.querySelector('b').textContent=agent?.name||'Staff'
      bubble.querySelector('span').textContent=line.text
      bubble.style.setProperty('--speaker',agent?.color||'#ffcd65')
      spoken=line
      speaker=agent
    }
    bubble.hidden=false
    const left=clamp(x-bubble.offsetWidth/2,8,width-bubble.offsetWidth-8)
    bubble.style.setProperty('--tip',Math.round(x-left)+'px')
    bubble.style.transform='translate('+Math.round(left)+'px,'+Math.round(y-9)+'px) translateY(-100%)'
  }
  const ray=new T.Raycaster(),focus=new T.Vector3(),point=new T.Vector3(),hit=new T.Vector3()
  const view=initial(),goal=initial(),held=new Set()
  const tags=activityTags(root,sim,screens,project)
  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  let width=0,height=0,scale=1,dpr=0,drag,follow,order,previous=0,markTime=0,clock=0
  let frame,idle,last,deadline=0,roomView,lastWalls='',overview=false,lowPower=false,nextFit=0
  const ring=new T.Mesh(new T.RingGeometry(.35,.42,40),new T.MeshBasicMaterial({color:0xffe466,side:T.DoubleSide}))
  ring.rotation.x=-Math.PI/2
  ring.visible=false
  scene.add(ring)
  function trackAgent(id){
    const who=sim.team.get(id)
    if(!who)return
    follow=id
    overview=false
    roomView=null
    // A free operative turns to acknowledge selection. Leave an active
    // walking route or a workstation's facing direction alone.
    if(!who.order&&!who.path.length)who.angle=view.angle
    const atDesk=who.order==='trade'||who.order.startsWith('work-')||who.order.startsWith('watch-')
    Object.assign(goal,{span:9.2,tilt:atDesk?.81:.53,y:1.02})
  }
  function update(){
    const p=props.current
    if(lowPower!==!!p.lowPower){
      lowPower=!!p.lowPower
      // Apply the new scale on the next visible frame, even if the window
      // stayed the same size. Preserve the camera and simulation clock.
      dpr=0
      deadline=0
    }
    sim.update(p)
    tags.update(p)
    wake()
    if(roomView==='network'&&!p.network)roomView=null
    if(follow && (follow===dispatch ? !p.dismissed : !sim.team.has(follow)))follow=null
    if(order===p.aim)return
    order=p.aim
    follow=null
    if(!order||order.release)return
    overview=false
    roomView=order.room
    if(order.network){
      roomView='network'
      if(width&&height)Object.assign(goal,networkFrame(sim.team,width,height))
      nextFit=clock+.5
      return
    }
    if(order.dispatch){
      // Opt in through the dispatch notice. Keep the player's current view
      // and use the same panning and rotation controls as ordinary follow.
      if(p.dismissed){follow=dispatch;goal.y=1.02}
      return
    }
    if(order.agent)return trackAgent(order.agent)
    const id=order.room
    const board=id==='trading'||id==='finance'
    Object.assign(goal,initial(),centers[id])
    if(id==='conference'&&order.meeting)Object.assign(goal,{angle:.31,tilt:.73,span:meetingSpan(width,height),x:goal.x+.79})
    else if(board)Object.assign(goal,{angle:.075,tilt:.645,span:14.1,z:goal.z-2.07,y:2.56})
    else if(id==='it')Object.assign(goal,{angle:1.47,tilt:.5,span:itSpan(width,height),y:4.03})
    else if(id==='work')Object.assign(goal,{angle:.09,tilt:.83,span:workSpan(width,height),y:3.55,z:goal.z-1.05})
    else if(id==='break')Object.assign(goal,{angle:.66,tilt:.59,span:13.9,x:goal.x-.86,z:goal.z-.94,y:2.2})
    else if(id==='sharks')Object.assign(goal,{angle:.48,tilt:.77,span:20,y:0})
    else if(id!=='base'&&id!=='lair')Object.assign(goal,{span:18.6,tilt:.72,angle:.58})
  }
  function project(pos,y=0){
    point.copy(pos);point.y+=y;point.project(camera)
    return [(point.x+1)*width/2,(1-point.y)*height/2]
  }
  function inspect(x,y){
    ray.setFromCamera({x:x*2/width-1,y:1-y*2/height},camera)
    ray.ray.intersectPlane(terrain,hit)
    const pos={x:hit.x,z:hit.z}
    const tag=tags.at(x,y)
    if(tag)return {agent:tag.who.agent,label:tag.label,pos}
    // A gem can line up with another operative's torso in the isometric view.
    // Prefer a direct hit on the gem, then the nearest projected body.
    let found,min=1
    for(const a of sim.team.values()){
      const [u,v]=project(a.unit.position,.92)
      const [mx,my]=project(a.unit.position,2.16)
      const gem=Math.hypot(x-mx,y-my)/Math.max(6,scale*.255)
      const body=Math.hypot((x-u)/Math.max(10,scale*.48),(y-v)/Math.max(12,scale*(Math.cos(view.tilt)+.14)))
      const d=gem<=1?gem-1:body
      if(d<min){found=a;min=d}
    }
    // The place cards on the table are also targets. Resolve an actual
    // gem or body first, especially when viewed from a shallow angle.
    if(!found&&props.current.meetingPanel&&props.current.meeting){
      for(const a of sim.team.values())if(a.seated){
        const [u,v]=project({x:centers.conference.x+a.chair.x,y:1.16,z:a.chair.side*.68})
        if(Math.hypot(x-u,y-v)<Math.max(9,scale*.38)){found=a;break}
      }
    }
    if(found)return {agent:found.agent,label:activityLabel(found,props.current),pos}
    const screen=ray.intersectObjects(screens.meshes,false).find(h=>h.object.visible)
    if(screen){
      const {room,watchId,taskId}=screen.object.userData
      if(room==='work')return {screen:room,taskId,label:taskId?'Open mission':'Open Missions',pos}
      return {screen:room,watchId,label:room==='it'?'Open Watches':'Open '+name(room)+' report',pos}
    }
    if(ray.ray.intersectsSphere(globe))return {globe:true,label:'Call standup',pos}
    const room=roomAt(pos.x,pos.z)
    return {room,label:name(room),pos}
  }
  function action(key){
    wake()
    if(key==='topic')return sim.changeTopic()
    roomView=null
    if(key==='fit'){follow=null;overview=false;Object.assign(goal,initial())}
    else if(key==='all'){
      follow=null;overview=true
      Object.assign(goal,{angle:.16,tilt:.89,span:mapSpan(width,height),x:-7.25,y:1.3,z:0})
    }else if(key==='left'||key==='right')goal.angle+=(key==='left'?-1:1)*Math.PI/4
    else zoom(key==='plus'?.79:1.27)
  }
  function move(dx,dy){
    follow=null
    roomView=null
    overview=false
    const a=goal.angle
    goal.x=clamp(goal.x+dx*Math.cos(a)+dy*Math.sin(a),-35,21)
    goal.z=clamp(goal.z-dx*Math.sin(a)+dy*Math.cos(a),-21,21)
  }
  function zoom(k,u=0,v=0){
    const span=clamp(goal.span*k,4.7,Math.max(79,mapSpan(width,height),goal.span))
    if(span===goal.span)return
    overview=false
    roomView=null
    if(!follow&&(u||v)){
      // Trackpads can emit many events before a single render. Accumulate
      // against the target projection so the point under the cursor stays put.
      const r=(goal.span-span)/fitWidth(width,height)
      move(r*u,r*v/Math.sin(goal.tilt))
    }
    goal.span=span
  }
  function keys(dt){
    if(held.size&&document.querySelector('dialog[open]'))held.clear()
    const press=(...keys)=>Number(keys.some(k=>held.has(k)))
    const dx=press('arrowright','d')-press('arrowleft','a')
    const dz=press('arrowdown','s')-press('arrowup','w')
    const rate=Math.max(7,goal.span*.7)*dt
    if(dx||dz)move(dx*rate,dz*rate)
    if(press('e','q'))roomView=null
    goal.angle+=dt*1.95*(press('e')-press('q'))
  }
  function resizeBuffer(){
    // Keep HUD layout and picking in CSS pixels. Low power also downsamples
    // the 3D layer on large displays, including 4K at device scale 1.
    dpr=window.devicePixelRatio||1
    const ratio=lowPower?Math.min(dpr,1.25,Math.sqrt(1_800_000/(width*height))):
      Math.min(dpr,1.65,Math.max(1,Math.sqrt(3_250_000/(width*height))))
    renderer.setDrawingBufferSize(width,height,ratio)
  }
  function offscreen(){
    return !width||!height||props.current.paused
  }
  function sleep(){
    cancelAnimationFrame(frame)
    clearTimeout(idle)
    frame=idle=last=null
    deadline=0
    blur()
  }
  function wake(){
    if(hidden()||offscreen()&&!props.current.dismissed){sleep();return}
    if(idle!=null){clearTimeout(idle);idle=null}
    if(frame==null)frame=requestAnimationFrame(render)
  }
  function render(now){
    frame=null
    const p=props.current
    if(hidden()||offscreen()&&!p.dismissed){sleep();return}
    // Cap rendering by deadline. Motion and radio cues use elapsed seconds.
    const frameMs=1000/(lowPower?30:60)
    if(now<deadline-2){wake();return}
    deadline=(now-deadline>frameMs?now:deadline)+frameMs
    const elapsed=last==null?1/60:(now-last)/1000
    const dt=Math.min(.12,elapsed)
    last=now
    if(reduced.matches&&p.dismissed){p.onFinish();return}
    // With motion suppressed only the wall clock and short cues need ticks.
    // Pointer, keyboard, resize and state changes wake the scene immediately.
    if(reduced.matches&&!held.size&&!drag)idle=setTimeout(wake,250)
    else wake()
    const tick=reduced.matches?elapsed:dt
    clock+=tick
    sim.tick(reduced.matches?0:dt,tick)
    // A radio order still progresses on Missions and Standup. Render only
    // while the lair is visible. No simulation event can drive the camera.
    if(offscreen()){held.clear();return}
    if((window.devicePixelRatio||1)!==dpr)resizeBuffer()
    keys(reduced.matches?Math.min(dt,frameMs/1000):dt)
    const tracked=sim.team.get(follow)
    const subject=follow===dispatch?sim.dispatch():tracked?.chair||tracked?.sofa?tracked.unit.position:tracked?.p
    if(subject){goal.x=subject.x;goal.z=subject.z}
    // Only an explicitly framed Crew view can widen as people disperse.
    // A pan, zoom, rotation, room or follow action immediately releases it.
    if(roomView==='network'&&clock>=nextFit&&!drag&&!p.dismissed&&!reduced.matches){
      nextFit=clock+.25
      const bounds=networkFrame(sim.team,width,height,goal.angle)
      const slack=Math.max(0,goal.span-bounds.span)*.3+.55
      if(Math.hypot(bounds.x-goal.x,bounds.z-goal.z)>slack){
        goal.x=bounds.x
        goal.z=bounds.z
      }
      goal.span=Math.max(goal.span,bounds.span)
    }
    if(roomView==='finance'||roomView==='trading'){
      // Leave clearance for the fixed goal strip even on very wide windows.
      const safeTop=width<=760?(height<420?77:120):height*.12+12
      const density=Math.min(width/14.1,height/(14.1*.62))
      goal.y=clamp((6.91-(height/2-safeTop)/density)/.8,2.48,5.9)
    }
    const ease=reduced.matches?1:1-Math.exp(-dt*(follow?9:7.9))
    for(const key in view){
      if(key==='angle'){
        const diff=goal.angle-view.angle
        view.angle+=Math.atan2(Math.sin(diff),Math.cos(diff))*ease
      }else view[key]=lerp(view[key],goal[key],ease)
    }
    const {angle,tilt,x,y,z}=view
    focus.set(x,y,z)
    const heading=Math.cos(tilt)
    camera.position.set(heading*Math.sin(angle),Math.sin(tilt),heading*Math.cos(angle)).multiplyScalar(90).add(focus)
    camera.lookAt(focus)
    camera.updateMatrixWorld()
    scale=fitWidth(width,height)/view.span
    const half=width/scale*.5,top=height/scale*.5
    Object.assign(camera,{left:-half,right:half,top,bottom:-top})
    camera.updateProjectionMatrix()
    base.animate(reduced.matches?0:clock,camera,focus,!!follow||p.network)
    screens.update(p.market.data,p.market.loading,clock,camera,focus,!!follow||p.network,p.watches,p.agents,p.tasks)
    links.draw(p,sim.team,scale,clock,reduced.matches)
    tags.draw(p,width,height,view.span,scale)
    drawChat(p)
    if(ring.visible){
      const d=(clock-markTime)/.91
      ring.scale.setScalar(.53+1.11*d)
      ring.visible=d<1
    }
    const wallState=base.wallState()
    if(wallState!==lastWalls||now-previous>170){
      renderer.shadowMap.needsUpdate=true
      previous=now
      lastWalls=wallState
    }
    for(const [i,[key]] of floors.entries()){
      const pin=pins[i],pos=centers[key]
      const [u,v]=project({x:pos.x,y:1.56,z:pos.z})
      const hidden=p.network||view.span<34||u<36||u>width-36||v<72||v>height-65
      if(pin.hidden!==hidden)pin.hidden=hidden
      if(!pin.hidden)pin.style.transform='translate('+u+'px,'+v+'px) translate(-50%,-50%)'
    }
    renderer.render(scene,camera)
  }
  function down(e){
    if(drag)return
    // Capture the intended operative before they walk out from under the pointer.
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,target:inspect(...local(e)),
      direct:e.ctrlKey||e.button===2,rotate:e.shiftKey||e.button!==0}
    canvas.setPointerCapture(e.pointerId)
    tooltip.hidden=true
  }
  function local(e){
    const b=canvas.getBoundingClientRect()
    return [e.clientX-b.left,e.clientY-b.top]
  }
  function pointer(e){
    if(!drag){
      const [x,y]=local(e)
      const h=inspect(x,y)
      canvas.style.cursor=h.label?'pointer':'grab'
      tooltip.hidden=!h.label
      if(!tooltip.hidden){
        if(tooltip.textContent!==h.label)tooltip.textContent=h.label
        tooltip.style.transform='translate('+clamp(x,tooltip.offsetWidth/2+4,width-tooltip.offsetWidth/2-4)+'px,'+Math.max(38,y-14)+'px) translate(-50%,-100%)'
      }
      return
    }
    if(e.pointerId!==drag.id)return
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y
    if(!drag.moved&&Math.hypot(dx,dy)<4)return
    wake()
    drag.moved=true
    drag.x=e.clientX;drag.y=e.clientY
    canvas.style.cursor='grabbing'
    if(drag.rotate){
      roomView=null
      goal.angle-=dx*.008
      goal.tilt=clamp(goal.tilt+dy*.006,.32,1.29)
    }else move(-dx/scale,-dy/scale/Math.sin(view.tilt))
  }
  function stop(e){
    if(!drag||e.pointerId!==drag.id)return
    const start=drag
    drag=null
    canvas.style.cursor='grab'
    if(start.moved||e.type!=='pointerup')return
    const h=start.target
    const p=props.current
    if(start.direct||e.ctrlKey){
      const end=sim.direct(h.pos)
      if(end){
        wake()
        ring.position.set(end.x,.08,end.z)
        ring.visible=true;markTime=clock
      }
    }else if(h.agent){
      const agent=p.agents.find(a=>a.id===h.agent.id)
      if(!agent)return
      if(p.meetingPanel&&p.meeting&&sim.team.get(agent.id)?.seated&&p.onAttendee)p.onAttendee(agent.id)
      else p.select(agent)
    }else if(h.screen==='it')p.open('Watches',h.watchId?{id:h.watchId}:undefined)
    else if(h.screen==='work')p.open('Missions',h.taskId?{taskId:h.taskId}:undefined)
    else if(h.screen)p.expand()
    else if(h.globe)p.open('Standup')
    else if(h.room)p.visit(h.room)
    else p.hide()
  }
  function wheel(e){
    e.preventDefault()
    wake()
    const [x,y]=local(e)
    zoom(Math.exp(e.deltaY*(e.deltaMode===1?.032:e.ctrlKey?.011:.0023)),x-width/2,y-height/2)
    tooltip.hidden=true
  }
  const listeners={pointerdown:down,pointermove:pointer,pointerup:stop,pointercancel:stop,lostpointercapture:stop,
    wheel,contextmenu:e=>e.preventDefault(),pointerleave:()=>tooltip.hidden=true,
    webglcontextlost:()=>props.current.onUnavailable()}
  function keydown(e){
    const k=e.key.toLowerCase()
    if(!hotkeys.has(k)||e.ctrlKey||e.metaKey||e.altKey||props.current.paused||
      document.querySelector('dialog[open],.room-list')||e.target.closest('input,textarea,select,[contenteditable=true]')||
      (k===' '&&e.target.closest('button')))return
    e.preventDefault()
    held.add(k)
    wake()
    if(e.repeat)return
    if(k==='0')action('fit')
    else if(k==='f')action('all')
    else if(k===' ')trackAgent(props.current.selected?.id)
    else if(k==='+'||k==='=')action('plus')
    else if(k==='-')action('minus')
  }
  function silence(){
    if(props.current.dismissed&&hidden())command('sceneSound',{sound:'stop'})
    wake()
  }
  const stopWatching=watchVisibility(silence)
  reduced.addEventListener('change',wake)
  const keyup=e=>held.delete(e.key.toLowerCase())
  function blur(){
    held.clear()
    if(drag&&canvas.hasPointerCapture(drag.id))canvas.releasePointerCapture(drag.id)
    drag=null
    tooltip.hidden=true
    canvas.style.cursor='grab'
  }
  window.addEventListener('keydown',keydown)
  window.addEventListener('keyup',keyup)
  window.addEventListener('blur',blur)
  for(const [event,fn] of Object.entries(listeners))canvas.addEventListener(event,fn,{passive:false})
  const observer=new ResizeObserver(()=>{
    width=root.clientWidth;height=root.clientHeight
    if(width&&height){
      if(overview)goal.span=mapSpan(width,height)
      else if(roomView==='it')goal.span=itSpan(width,height)
      else if(roomView==='work')goal.span=workSpan(width,height)
      else if(roomView==='conference'&&order?.meeting)goal.span=meetingSpan(width,height)
      else if(roomView==='network'&&props.current.network)Object.assign(goal,networkFrame(sim.team,width,height))
      resizeBuffer()
    }
    wake()
  })
  observer.observe(root)
  return {action,update,destroy(){
    sleep()
    stopWatching()
    reduced.removeEventListener('change',wake)
    if(props.current.dismissed)command('sceneSound',{sound:'stop'})
    observer.disconnect()
    window.removeEventListener('keydown',keydown)
    window.removeEventListener('keyup',keyup)
    window.removeEventListener('blur',blur)
    for(const [event,fn] of Object.entries(listeners))canvas.removeEventListener(event,fn)
    sim.dispose()
    links.dispose()
    screens.dispose()
    base.dispose()
    key.shadow.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  }}
}

export default function Diorama(props){
  const [stage,onBreakStage]=useState('Between breaks')
  const root=useRef(null),canvas=useRef(null),api=useRef(null),current=useRef(props)
  current.current=props
  useLayoutEffect(()=>{
    try{api.current=mount(root.current,canvas.current,current,onBreakStage)}
    catch(error){
      console.warn('3D renderer unavailable',error.message)
      current.current.onUnavailable()
    }
    return ()=>{api.current?.destroy();api.current=null}
  },[])
  useLayoutEffect(()=>api.current?.update(),[props.agents,props.tasks,props.watches,props.network,props.selected,props.traderId,props.aim,props.dismissed,
    props.briefing,props.meeting,props.meetingPanel,props.summoned,props.pendingTarget,props.paused,props.labels,props.lowPower])
  const run=action=>()=>api.current?.action(action)
  return <div className="diorama" ref={root}>
    <canvas ref={canvas} aria-label="3D lair. Drag or WASD to pan. Scroll to zoom. Shift-drag or Q and E to rotate. Right-click to move."/>
    {props.agents.map(agent=><i key={agent.id} className="activity-line" data-agent={agent.id} aria-hidden="true" hidden
      style={{position:'absolute',top:0,left:0,transformOrigin:'0 0',height:'1.5px',pointerEvents:'none',opacity:.78}}/>)}
    {props.agents.map(agent=><span key={agent.id} className="activity-tag" data-agent={agent.id} role="img" hidden>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path/></svg>
      <b style={{whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis',maxWidth:'calc(100% - 31px)'}}/>
    </span>)}
    {floors.map(([key,title])=><button key={key} className="diorama-pin hud" hidden onClick={()=>props.visit(key)}>
      <i/>{title}
    </button>)}
    <span className="game-tooltip" hidden/>
    <div className="coffee-talk" hidden><b/><span/></div>
    {props.room==='break'&&!props.network&&!props.meetingPanel&&
      <Button className="spawn" icon="coffee" onClick={run('topic')} disabled={stage!=='Next topic'}
        title="Idle operatives take turns chatting here. Dialogue plays locally.">{stage}</Button>}
    <div className="camera diorama-controls">
      <Tool icon="minus" className="hud" label="Zoom out" onClick={run('minus')}/>
      <Tool icon="plus" className="hud" label="Zoom in" onClick={run('plus')}/>
      <Tool icon="refresh" className="hud" label="Rotate right" onClick={run('right')}/>
      <Tool icon="fit" className="hud" label="Show entire base" onClick={run('all')}/>
      <Tool icon="Lair" className="hud" label="Reset view" onClick={()=>{run('fit')();props.visit('base')}}/>
    </div>
  </div>
}
