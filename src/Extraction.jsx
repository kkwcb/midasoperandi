import React, {useLayoutEffect, useRef, useState} from 'react'
import {Portrait} from './Shared'
import {command} from './bridge'
import './extraction.css'

// Stage units follow the original 5:4 room illustrations. The camera crops
// to a wider frame and moves independently of the actors' floor positions.
const WIDTH = 1250, HEIGHT = 740, CUT = 4.1, END = 10, DURATION = 11.8
const tau = Math.PI * 2
const progress = (t,start,end)=> Math.max(0,Math.min(1,(t-start)/(end-start)))
const smooth = p=> p*p*(3-2*p)
const lerp = (a,b,p)=> a+(b-a)*p

function ellipse(ctx,x,y,rx,ry,color,outline) {
  ctx.beginPath()
  ctx.ellipse(x,y,rx,ry,0,0,tau)
  if (color) { ctx.fillStyle = color; ctx.fill() }
  if (outline) { ctx.strokeStyle = outline; ctx.stroke() }
}

function cel(ctx,sheet,index,columns,x,y,size,direction=1,angle=0) {
  const w=sheet.width/columns, h=sheet.height/2
  ctx.save()
  ctx.translate(x,y)
  ctx.rotate(angle)
  ctx.scale(direction,1)
  ctx.drawImage(sheet,index%columns*w,Math.floor(index/columns)*h,w,h,-size/2,-size/2,size,size)
  ctx.restore()
}

function subject(ctx,art,x,y,size,angle=0,pose='agents') {
  if (art.photo) {
    ctx.save()
    ctx.translate(x,y)
    ctx.rotate(angle)
    const r=size*.39
    ellipse(ctx,0,0,r+5,r+5,'#ffe5b1')
    ellipse(ctx,0,0,r,r)
    ctx.clip()
    ctx.drawImage(art.photo,-r,-r,r*2,r*2)
    ctx.restore()
  } else {
    cel(ctx,art[pose],+art.agent.avatar,4,x,y,size,1,angle)
  }
}

function guard(ctx,art,x,floor,size,direction,frame,tilt=0) {
  ellipse(ctx,x,floor,size*.33,size*.056,'#04051088')
  cel(ctx,art.enforcers,frame,2,x,floor-size*.47,size,direction,tilt)
}

function security(ctx,art,t) {
  const enter=progress(t,.3,1.85), grab=smooth(progress(t,1.85,2.15))
  const march=progress(t,2.45,CUT), step=tau*t*2.6
  const x=625+865*march, y=708+15*march
  const stride=enter<1 || march>0
  const gap=lerp(760,218,enter)-60*grab
  const bounce=stride ? 11*Math.abs(Math.sin(step)) : 0
  const contact=Math.sin(grab*Math.PI)
  const zoom=1+.09*smooth(progress(t,0,2.45))-.07*progress(t,2.45,CUT)
  ctx.translate(625,345)
  ctx.scale(zoom,zoom)
  ctx.translate(-625,-510)
  ctx.drawImage(art.security,0,0,1250,1000)
  // The red beacon above the cell door briefly washes the corridor.
  const pulse=.5+.5*Math.sin(t*7)
  const glow=ctx.createRadialGradient(625,250,0,625,250,165+120*pulse)
  glow.addColorStop(0,'rgba(255,40,8,'+(.3+.55*pulse)+')')
  glow.addColorStop(1,'rgba(255,44,5,0)')
  ctx.fillStyle=glow
  ctx.fillRect(320,0,610,600)
  ellipse(ctx,x,y,77,13,'#05031587')
  const pose=march ? ['walk','step','stride','step'][Math.floor(t*8)%4] : 'agents'
  subject(ctx,art,x,y-115-33*grab-21*contact-bounce,268,-.16*contact-.12*grab+.05*Math.sin(step)*march,pose)
  for (const side of [-1,1]) {
    const frame=stride ? (Math.sin(step)*side>0 ? 1 : march ? 2 : 0) : 2
    const facing=side===1 && march===0 ? -1 : 1
    guard(ctx,art,x+gap*side,y+10-bounce,302,facing,frame,-side*contact*.13)
  }
  if (enter>.4 && !grab) {
    ctx.save()
    ctx.translate(625,y-310+Math.sin(t*13)*6)
    ctx.rotate(.10)
    ctx.lineJoin='round'
    ctx.lineWidth=12
    ctx.strokeStyle='#330d15'
    ctx.fillStyle='#ffce48'
    ctx.font='1000 72px DM, sans-serif'
    ctx.textAlign='center'
    ctx.strokeText('!',0,0)
    ctx.fillText('!',0,0)
    ctx.restore()
  }
}

// Fixed seeds keep the arcs and the freckled edges of the blood cloud
// stable when the frame rate changes.
const spray = Array.from({length:105},(_,i)=>{
  const sample=k=> .5+.5*Math.sin((i+7)*k*4.17)
  return {vx: (i%2 ? -1 : 1)*(44+330*sample(23)), vy: 190+500*sample(19),
    offset: .18*sample(11), r: 2+7*sample(27)}
})

function splash(ctx,x,y,time,red=false) {
  if (time<0 || time>1.4) return
  const colors=red ? ['#770d27','#db1a31','#ff3930','#ff8668'] : ['#0087a7','#28dfe5','#baf8ff','#fff']
  ctx.save()
  ctx.translate(x,y)
  if (red) ctx.scale(-1.08,1.17)
  ctx.lineCap='round'
  for (const [i,{vx,vy,offset,r}] of spray.entries()) {
    const t=time-offset
    if (t<0) continue
    // Follow the last few milliseconds of each droplet for a tapered jet.
    const height=s=>s*(720*s-vy)
    if (height(t)>0) continue
    const tail=Math.max(0,t-.14*(1-progress(t,.09,.37))-.013)
    ctx.lineWidth=r*1.45
    ctx.beginPath()
    ctx.moveTo(tail*vx,height(tail))
    ctx.quadraticCurveTo(vx*(tail+t)*.5,height(tail)+(1440*tail-vy)*(t-tail)*.5,t*vx,height(t))
    ctx.strokeStyle=colors[i%3]
    ctx.stroke()
    ellipse(ctx,t*vx,height(t),r*.83,r,colors[i%3])
    if (i%3===1) ellipse(ctx,t*vx-1,height(t)-2,r*.53,r*.4,colors[3])
  }
  ctx.restore()
}

function ripple(ctx,x,y,time,max=175) {
  if (time<0 || time>1.1) return
  ctx.save()
  const p=progress(time,0,1.1)
  ctx.globalAlpha=.84*(1-p)
  ctx.lineWidth=4*(1-p)
  for (const r of [1,.85,.58]) {
    const width=r*(22+max*(1-(1-p)**2))
    ellipse(ctx,x,y,width,width*.22,null,'#cefaff')
  }
  ctx.restore()
}

function chum(ctx,x,y,t) {
  if (t<0) return
  ctx.save()
  ctx.translate(x,y)
  const spread=smooth(progress(t,-.15,1.72))
  for (const [i,p] of spray.slice(0,57).entries()) {
    const dx=p.vx*.53*spread, dy=(p.vy-435)*.23*spread
    const radius=spread*(p.r*8+35+6*Math.sin(i+t*6))
    ellipse(ctx,dx,dy,radius,radius*.32,i%4 ? '#bc052f54' : '#640c2c80')
    if (i%3===0) ellipse(ctx,dx,dy,spread*28,spread*2.1,'#f97b8066')
  }
  for (const [i,p] of spray.slice(0,32).entries()) {
    const x=p.vx*.49*spread, y=(p.vy-440)*.225*spread
    const rise=(t*.9+p.offset*7)%1
    ctx.lineWidth=1.8
    const r=p.r*rise*spread
    ellipse(ctx,x,y-15*rise,r,r,'#f89b8b33','#ffada9cd')
    ellipse(ctx,x-.3*r,y-15*rise-.35*r,r*.27,r*.22,'#fff')
  }
  ctx.restore()
}

function fin(ctx,x,y,side,t) {
  ctx.save()
  ctx.translate(x,y+Math.sin(t*8)*4)
  ctx.scale(side,1)
  ellipse(ctx,0,1,77,13,'#051d38a0')
  ctx.beginPath()
  ctx.moveTo(-34,2)
  ctx.quadraticCurveTo(-5,-17,-28,-71)
  ctx.quadraticCurveTo(23,-52,40,2)
  ctx.closePath()
  ctx.fillStyle='#30486c'
  ctx.fill()
  ctx.lineWidth=4
  ctx.strokeStyle='#091729'
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(-15,-59)
  ctx.quadraticCurveTo(20,-34,30,-4)
  ctx.lineWidth=5
  ctx.strokeStyle='#8ac1d4'
  ctx.stroke()
  for (let i=0;i<8;i++) {
    const p=(t*1.9+i/8)%1
    ellipse(ctx,42-129*p,(i%2 ? -1 : 1)*(6+8*p),16*(1-p),4*(1-p),'#bcffffc4')
  }
  ctx.restore()
}

const DROP=6.52, BITE=7.66, HIT_X=838, WATER=716

function launch(ctx,art,t) {
  const walk=progress(t,CUT,4.92)
  const windup=smooth(progress(t,4.96,5.24))
  const throwOut=smooth(progress(t,5.24,5.44))
  const heave=windup-throwOut
  const pose=Math.floor(t*6)%2
  const bob=walk<1 ? 4*Math.sin(t*18) : 0
  const x=lerp(311,630,walk)-41*heave
  const y=454+bob
  guard(ctx,art,x-218,y-6,194,1,walk<1 ? pose : 0)
  guard(ctx,art,x-100+8*throwOut,y,204,1,walk<1 ? pose : t<5.95 ? 2 : 0,-.21*heave)
  if (t<5.44) {
    subject(ctx,art,x,y-78-33*throwOut+12*heave,172,-.25*heave,walk<1 && pose ? 'step':'walk')
  }
  // Restore just the foreground rail over the guards' legs.
  ctx.save()
  ctx.beginPath()
  ctx.rect(137,374,431,8)
  ctx.rect(137,398,431,10)
  for (const post of [155,224,313,398,485,564]) ctx.rect(post-4,378,8,98)
  ctx.clip()
  ctx.drawImage(art.sharks,0,0,1250,1000)
  ctx.restore()
}

// The same waterline masks the submerged part of a sprite and draws the
// strip of foam where it breaks the surface.
function aboveWater(ctx,x,y,width,t,draw) {
  const crest=new Path2D()
  for (let i=0;i<=64;i++) {
    const dx=(i/32-1)*width
    const dy=3*Math.sin(dx*.1+t*9)+2*Math.sin(dx*.18-t*13)
    crest.lineTo(x+dx,y+dy)
  }
  const air=new Path2D(crest)
  air.lineTo(x+width,0)
  air.lineTo(x-width,0)
  ctx.save()
  ctx.clip(air)
  draw()
  ctx.restore()
  const foam=ctx.createLinearGradient(x-width,y,x+width,y)
  foam.addColorStop(0,'#b8fcff00')
  foam.addColorStop(.5,'#b8fcfffa')
  foam.addColorStop(1,'#b8fcff00')
  ctx.lineWidth=4.5
  ctx.strokeStyle=foam
  ctx.stroke(crest)
}

function shark(ctx,art,t,direction,size,waterline) {
  if (t<0 || t>1.1) return
  const p=t/1.1
  const x=HIT_X+direction*lerp(-280,118,p)
  const lift=4*p*(1-p)
  aboveWater(ctx,x,waterline,size*.69,t,()=>{
    cel(ctx,art.enforcers,3,2,x,waterline+size*(.55-.64*lift),size,direction,direction*(p-.35)*1.2)
  })
  ripple(ctx,x,waterline,t)
  splash(ctx,x+28*direction,waterline,t-.04)
}

function scraps(ctx,art,t) {
  // Tatters of uniform flutter back to the surface after the second bite.
  for (let i=0;i<9;i++) {
    const p=progress(t,i*.045,1.05+i*.045)
    if (!p) continue
    const x=HIT_X+spray[i].vx*.57*p
    const y=WATER+27*Math.sin(i*14)*p-1.36*spray[i].vy*p*(1-p)
    ctx.save()
    ctx.translate(x,y)
    ctx.rotate(i+5*p+.25*Math.sin(11*t+i))
    ctx.beginPath()
    ctx.moveTo(-12,-15)
    ctx.quadraticCurveTo(5,-17,19,-4)
    ctx.lineTo(14,13)
    ctx.lineTo(6,5)
    ctx.lineTo(7,13)
    ctx.lineTo(-12,1)
    ctx.closePath()
    ctx.lineWidth=3
    ctx.strokeStyle='#180d21'
    ctx.stroke()
    ctx.fillStyle=i%3 ? '#282337' : art.agent.color
    ctx.fill()
    ctx.restore()
  }
}

function pool(ctx,art,t) {
  const fall=progress(t,5.44,DROP)
  const focus=smooth(progress(t,5.54,7.33))
  const impact=Math.max(0,1-Math.abs(t-BITE)*2.45)
  const zoom=1.06+.35*focus+.04*impact
  ctx.translate(625+impact*9*Math.sin(82*t),370+impact*7*Math.sin(101*t))
  ctx.scale(zoom,zoom)
  ctx.translate(-lerp(612,788,focus),-lerp(422,718,focus))
  ctx.drawImage(art.sharks,0,0,1250,1000)
  launch(ctx,art,t)
  ripple(ctx,1100,612,t%1.1,89)
  const converge=progress(t,CUT,7.22)
  if (t<7.75) fin(ctx,lerp(320,641,converge),lerp(797,734,converge),1,t)
  if (t<7.23) fin(ctx,lerp(1190,1063,converge),lerp(836,716,converge),-1,t)
  chum(ctx,HIT_X,WATER,t-BITE)
  if (t>=5.44 && t<BITE+.13) {
    const x=lerp(630,HIT_X,fall)
    const flying=lerp(343,WATER-77,fall)-839*fall*(1-fall)
    const bob=WATER-6+Math.sin(t*18)*13+90*progress(t,DROP,DROP+.14)*(1-progress(t,DROP+.14,DROP+.52))
    if (fall<1) subject(ctx,art,x,flying,172,fall*tau,'walk')
    else aboveWater(ctx,x,WATER,103,t,()=>{
      subject(ctx,art,x,lerp(WATER-77,bob,progress(t,DROP,DROP+.14)),172,.13*Math.sin(t*14))
    })
  }
  ripple(ctx,HIT_X,WATER,t-DROP)
  splash(ctx,HIT_X,WATER,t-DROP)
  shark(ctx,art,t-7.2,-1,414,WATER+9)
  shark(ctx,art,t-7.78,1,356,WATER+35)
  if (t>BITE) {
    splash(ctx,HIT_X,WATER+12,t-BITE,true)
    splash(ctx,HIT_X-15,WATER+36,t-BITE-.61,true)
    scraps(ctx,art,t-BITE)
    ripple(ctx,HIT_X,WATER+26,t-BITE-.86)
  }
}

function loadArt(agent) {
  const files=['security','sharks','enforcers','agents','walk','step','stride']
  if (agent.avatar.startsWith('data:')) files.push('photo')
  const art={agent}
  return Promise.all(files.map(name=>new Promise((resolve,reject)=>{
    const image=new Image()
    image.onload=()=>{art[name]=image;resolve()}
    image.onerror=reject
    image.src=name==='photo' ? agent.avatar : './'+name+'.png'
  }))).then(()=>art)
}

export default function Extraction({agent,onFinish}) {
  const modal=useRef(null)
  const canvas=useRef(null)
  const done=useRef(false)
  const callback=useRef(onFinish)
  callback.current=onFinish
  const [cue,setCue]=useState(0)
  const complete=cue===4
  function finish() {
    if (done.current) return
    done.current=true
    callback.current()
  }
  useLayoutEffect(()=>{
    const node=modal.current, ctx=canvas.current.getContext('2d',{alpha:false})
    const reduced=matchMedia('(prefers-reduced-motion: reduce)')
    let id, timer, stopped=false
    function stop() {
      if (!stopped) command('sceneSound')
      stopped=true
      clearTimeout(timer)
      cancelAnimationFrame(id)
    }
    function still() {
      stop()
      setCue(4)
    }
    node.showModal()
    reduced.addEventListener('change',still)
    if (reduced.matches || !ctx) still()
    else loadArt(agent).then(art=>{
      if (stopped) return
      const start=performance.now()
      let current=0
      let splashed=false
      command('sceneSound',{sound:'escort'})
      function frame(now) {
        if (stopped) return
        const t=Math.max(0,(now-start)/1000)
        if (!splashed && t>=DROP && t<DROP+.35) {
          splashed=true
          command('sceneSound',{sound:'splash'})
        }
        const next=t>=END ? 4 : t>6.45 ? 3 : t>CUT ? 2 : t>2.05 ? 1 : 0
        if (next!==current) { current=next;setCue(next) }
        ctx.save()
        ctx.scale(ctx.canvas.width/WIDTH,ctx.canvas.height/HEIGHT)
        if (t<CUT) security(ctx,art,t)
        else pool(ctx,art,t)
        ctx.restore()
        if (t<END) id=requestAnimationFrame(frame)
      }
      id=requestAnimationFrame(frame)
      timer=setTimeout(finish,DURATION*1000)
    }).catch(()=>{ if (!stopped) still() })
    return ()=>{
      stop()
      reduced.removeEventListener('change',still)
      node.close()
    }
  },[])

  const lines=[
    ['Big Boss','Security. Take '+agent.name+' off the payroll.'],
    ['Security','Shall we call HR?'],
    ['Big Boss','No. Let the sharks handle it.']
  ]
  return <dialog ref={modal} className="extraction" aria-label={'Security escort for '+agent.name}
    onCancel={e=>{e.preventDefault();finish()}}>
    <div className="ex-film">
      <canvas width={1875} height={1110} ref={canvas} aria-hidden="true"/>
      <div className="ex-shade"/>
      {!complete && <div className="ex-location">{cue<2 ? 'Security' : 'Shark pool'}</div>}
      <button className="ex-skip" type="button" onClick={finish}>
        {complete?'Continue':'Skip'}
        <svg viewBox="0 0 24 24" width="1.2em" height="1.2em" aria-hidden="true" fill="currentColor">
          <path d="M4 4l12 8-12 8ZM18 4h2v16h-2Z"/>
        </svg>
      </button>
      <div aria-live="polite">
        {lines[cue] && <div className="ex-line" key={cue}>
          <strong>{lines[cue][0]}</strong>
          <span>{lines[cue][1]}</span>
        </div>}
        {complete && <div className="ex-final">
          <Portrait agent={agent}/>
          <h2>Exit interview complete</h2>
          <p>{agent.name} has been dismissed.</p>
        </div>}
      </div>
    </div>
  </dialog>
}
