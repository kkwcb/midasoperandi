import {createActors} from './actors.js'
import {coffeeBreaks} from './breaks.js'
import {centers,landing,pool,roomAt,route,spot,clear,escortRoute,chairs} from './layout.js'

const pi=Math.PI
const distance=(a,b)=>Math.hypot(b.x-a.x,b.z-a.z)
const pathLength=(p,path)=>path.reduce((len,n,i)=>len+distance(i?path[i-1]:p,n),0)
// Sample a route without consuming its next step.
function along(start,path,metres){
  let p=start
  for(const q of path){
    const d=distance(p,q)
    if(metres<d)return {x:p.x+(q.x-p.x)*metres/d,z:p.z+(q.z-p.z)*metres/d}
    metres-=d
    p=q
  }
  return p
}

// Send guards together on open routes. Where their paths merge, stagger
// one by a stride so they file through the doorway instead of overlapping.
function departures(guards,duration){
  const steps=Math.ceil(duration*15)
  const paths=guards.map(g=>{
    const stride=pathLength(g.p,g.path)/steps
    return Array.from({length:steps+1},(_,i)=>along(g.p,g.path,i*stride))
  })
  let best=Infinity,delays
  for(const lag of [0,4,-4,6,-6,8,-8]){
    const a=Math.max(0,-lag),b=Math.max(0,lag)
    let cost=Math.abs(lag)*.01
    for(let k=0;k<=steps+Math.abs(lag);k++){
      const x=paths[0][Math.max(0,Math.min(k-a,steps))]
      const y=paths[1][Math.max(0,Math.min(k-b,steps))]
      cost+=Math.max(0,1.03-distance(x,y))**2
    }
    if(cost<best){best=cost;delays=[a*duration/steps,b*duration/steps]}
    if(best===0)break
  }
  return delays
}

const loiter=['lair','work','break','lair','security','it','lair','finance','hr','office','conference']
const initial=[[.38,1.39],[1.91,.11],[3.62,-.22],[-.2,3.76],[.12,2.45],[4.92,2.5]]
const posts=[['lair',-1,-4.5,-1.8],['lair',-4.5,-1,-2.9],
  ['trading',-2,.26,pi],['finance',1.45,-.42,pi],['work',-2.45,1.38,0],
  ['it',.55,-1.8,pi],['security',2.62,-1.52,pi]]
// Unoccupied desks, the command globe and server monitors.
const stations={
  it:[['it',2.88,.55,0],['it',-2.45,-1.8,pi],['it',-2.45,1.82,pi],
    ['it',1.85,-1.8,pi],['it',0,1.82,pi],['it',-1.2,-1.8,pi]],
  finance:[['finance',-1.45,-.42,pi],['finance',-.34,-.42,-2.47],['finance',-2.75,-.42,2.47]],
  lair:[['lair',.86,.86,-pi*.75],['lair',-.64,1.5,-2.85],['lair',1.5,-.64,-1.86]],
  work:[['work',2.45,-1.34,pi],['work',2.45,1.34,0],['work',-2.45,-1.34,pi],
    ['work',3.7,-1.34,-2.47],['work',1.2,1.34,.67],['work',-1.2,-1.34,-2.47]]
}
// Large departments can have more watchers than terminals. Reserve clear
// standing positions facing their nearest station, furthest aisles last.
const aisles=new Map()
function observers(id){
  if(aisles.has(id))return aisles.get(id)
  const desks=stations[id].map(([,x,z])=>spot(id,x,z))
  const occupied=posts.filter(([room])=>room===id).map(([,x,z])=>spot(id,x,z))
  if(id==='lair')occupied.push(spot(id,2.83,2.82))
  const origin=centers[id]
  const free=[]
  for(let x=-5;x<=5;x+=1.25)for(let z=-5;z<=5;z+=1.25){
    const p=spot(id,x,z)
    if(p.x!==origin.x+x||p.z!==origin.z+z)continue
    if(occupied.some(o=>distance(o,p)<1.05))continue
    const near=desks.reduce((a,b)=>distance(a,p)<distance(b,p)?a:b)
    const d=distance(near,p)
    if(d<1.05)continue
    free.push({d,station:[id,x,z,Math.atan2(near.x-p.x,near.z-p.z),true]})
  }
  const spaces=free.sort((a,b)=>a.d-b.d).map(s=>s.station)
  aisles.set(id,spaces)
  return spaces
}
const dutyRoom={weather:'it',status:'it',stock:'finance',crypto:'finance',fx:'finance',x:'lair',bluesky:'lair',social:'lair',
  github:'work',npm:'work',news:'it',workspace:'work',brief:'lair',pulse:'it',codex:'work'}
const direction=(angle,target)=>Math.atan2(Math.sin(target-angle),Math.cos(target-angle))
const quietRoom={...centers.conference,radius:6.25}
function nearestExit(p){
  const x=p.x-quietRoom.x,z=p.z-quietRoom.z
  if(Math.abs(x)>Math.abs(z))return x<0?spot('it',4,0):spot('lair',-4.25,0)
  return z<0?spot('finance',0,4):spot('break',0,-4)
}

// A route belongs to a character, independently of the camera and the panels.
// A job, a summons or a manual order takes precedence over free roaming.
export function simulation(scene,hooks){
  const actors=createActors(scene),team=new Map(),staff=[],crowd=[]
  const at=(p,y=.04)=>[p.x,y,p.z]
  actors.pool(pool.x,pool.y,pool.z)
  let time=0,orderTime=0,op,selection,meeting,releaseSeats=false
  function make(agent,kind,i,p,angle){
    const unit=actors.create(agent,kind,i)
    unit.position.set(...at(p))
    unit.rotation.y=angle
    return {agent,kind,i,unit,p:unit.position.clone(),angle,path:[],wait:i*.93+1.3,order:'',cycle:0,speed:0}
  }
  function go(who,end,angle=.6,avoid){
    if(meeting&&!who.returnTo&&who.kind!=='guard'&&!avoid)avoid=quietRoom
    who.path=route(who.p,end,avoid)
    who.angle=angle
    who.wait=0
  }
  function step(a,dt,speed=2.4){
    let left=dt?speed*dt:Infinity
    const p=a.p
    let yaw=a.angle
    while(a.path.length){
      const dest=a.path[0],d=distance(p,dest)
      yaw=Math.atan2(dest.x-p.x,dest.z-p.z)
      if(left<d){
        p.x+=left*(dest.x-p.x)/d
        p.z+=left*(dest.z-p.z)/d
        break
      }
      p.x=dest.x;p.z=dest.z
      left-=d
      a.path.shift()
    }
    if(dt)a.unit.rotation.y+=direction(a.unit.rotation.y,yaw)*(1-Math.exp(-dt*16))
    else a.unit.rotation.y=a.angle
    a.speed=a.path.length?speed:0
  }
  function pose(who,action,more={}){
    actors.pose(who.unit,time+who.i*.51,{action,speed:who.speed,selected:selection===who,...more})
  }
  const boss=make(null,'boss',0,spot('lair',2.83,2.82),-1.9)
  const guards=[-1,1].map((k,i)=>make(null,'guard',i,spot('security',k*1.8,1.7),k*-.55))
  posts.forEach(([id,x,z,angle],i)=>{
    const staffer=make(null,'npc',i,spot(id,x,z),angle)
    staffer.post=true
    staff.push(staffer)
  })
  ;['break','conference','office','hr','break','it','trading','security','finance','work','office','sharks'].forEach((id,i)=>{
    const a=make(null,'npc',i+2,spot(id,i%2?-3.8:3.8,i===10?-2:3.65),pi/2)
    a.wait=i*.45
    staff.push(a)
  })
  function order(a,label,end,angle){
    if(a.order===label)return
    a.order=label
    if(end)go(a,end,angle)
    else{
      // A mission can finish or change owners before the next visible frame.
      a.path.length=0
      a.wait=2
    }
  }
  const breaks=coffeeBreaks(team,staff[posts.length],order)
  function station(a){
    if(a.trader)order(a,'trade',spot('trading',2,.25),pi)
    else if(a.desk){
      const [id,x,z,yaw]=a.desk
      order(a,'watch-'+id+'-'+x+'-'+z,spot(id,x,z),yaw)
    }else if(a.order&&a.order!=='return'&&a.order!=='coffee')order(a,'',null)
  }
  // Keep a seat across replies and membership changes. A worker can join
  // late without displacing anyone already seated at the table.
  function invitations(call){
    if(!call){
      if(meeting)releaseSeats=true
      meeting=null
      return
    }
    if(!meeting||meeting.id!==call.id)meeting={id:call.id,places:new Map(),origins:new WeakMap(),clearRoom:true}
    releaseSeats=false
    meeting.speaking=call.speaking
    const {places}=meeting
    for(const id of places.keys())if(!call.invitees.includes(id))places.delete(id)
    for(const id of call.invitees){
      if(places.has(id)||places.size>=chairs.length)continue
      const free=chairs.find(c=>![...places.values()].includes(c))
      places.set(id,free)
    }
  }
  function reportSeats(){
    if(releaseSeats){releaseSeats=false;hooks.onSeated?.([])}
    if(!meeting)return
    const ids=[]
    for(const [id,chair] of meeting.places){
      const a=team.get(id)
      if(a?.seated&&a.returnTo&&a.chair===chair&&!a.pendingPickup)ids.push(id)
    }
    if(meeting.last?.length===ids.length&&ids.every((id,i)=>meeting.last[i]===id))return
    meeting.last=ids
    hooks.onSeated?.(ids)
  }
  function gather(a,chair){
    // An office summons or a job may take a participant away and back.
    // Preserve the original post for the eventual adjournment.
    if(!meeting.origins.has(a))meeting.origins.set(a,a.returnTo||{p:a.p.clone(),angle:a.angle})
    a.returnTo=meeting.origins.get(a)
    if(chair){
      if(a.chair!==chair){a.seated=false;if(!a.sofa)a.sit=0}
      a.chair=chair
      order(a,'meeting-'+chairs.indexOf(chair),spot('conference',chair.x,chair.side*2.5),chair.yaw)
    }else order(a,'preside',spot('conference',-3.75,0),pi/2)
  }
  function leave(a){
    if(!a.returnTo)return
    a.seated=false
    const {p,angle}=a.returnTo
    a.returnTo=null
    if(!a.sit)a.chair=null
    order(a,'return',distance(p,quietRoom)<quietRoom.radius?nearestExit(a.p):p,angle)
  }
  // Reroute existing foot traffic once when the meeting starts. Those in
  // the room take a nearby exit rather than crossing behind the speaker.
  function clearRoom(){
    for(const a of [...staff,...team.values()]){
      if(a.post||a.returnTo)continue
      const end=a.path.at(-1)
      const inside=distance(a.p,quietRoom)<quietRoom.radius
      if(!a.order&&(inside||end&&distance(end,quietRoom)<quietRoom.radius)){
        if(inside)go(a,nearestExit(a.p))
        else{a.path.length=0;a.wait=1}
      }else if(end&&!inside)go(a,end,a.angle)
    }
    meeting.clearRoom=false
  }
  // Compare ownership, not job IDs. A retry, a planned next owner or the
  // initial snapshot of a mission already in progress isn't a handoff.
  let owners=new Map(),readings=new Map()
  function transfers(tasks){
    const next=new Map()
    for(const {id,agentId,status} of tasks){
      const active=status==='Queued'||status==='Working'
      const prior=owners.get(id)
      next.set(id,{agentId,active})
      const recipient=team.get(agentId)
      if(!recipient||!prior)continue
      if(active&&prior.agentId!==agentId)recipient.handoff={id,from:prior.agentId,remaining:3.5}
      if(status==='Done'&&prior.active&&prior.agentId===agentId)recipient.completed=2.6
    }
    for(const who of team.values()){
      if(!who.handoff)continue
      const task=next.get(who.handoff.id)
      if(!task?.active||task.agentId!==who.agent.id)who.handoff=null
    }
    owners=next
  }
  // Pulses belong to the person who took the reading. An initial snapshot,
  // an old result reappearing on transfer or a canceled read is silent.
  function monitors(watches){
    const next=new Map()
    for(const who of team.values())who.reading=false
    for(const w of watches){
      const who=team.get(w.agentId)
      if(!who)continue
      next.set(w.id,w.lastAt)
      if(w.running)who.reading=true
      const last=w.history?.[0]
      if(w.lastAt&&last?.at===w.lastAt&&!last.error&&last.agentId===w.agentId&&
        readings.has(w.id)&&readings.get(w.id)<w.lastAt)who.pulse=1.9
    }
    readings=next
  }
  function update(props){
    const {agents,traderId,selected,briefing,room,dismissed,summoned}=props
    invitations(props.meeting)
    // React can deliver removal before the acknowledgement starts the
    // escort. Keep the original model and its exact position until then.
    if(op&&op.target.agent.id!==dismissed?.id){op.end();op=null}
    if(dismissed&&!op){
      const target=team.get(dismissed.id)||make(dismissed,'agent',0,spot('lair',2,2),0)
      team.delete(dismissed.id)
      op=escort(target)
    }
    for(const [id,who] of team){
      who.pendingPickup=!agents.some(a=>a.id===id)
      if(who.pendingPickup&&id!==props.pendingTarget){
        actors.remove(who.unit)
        team.delete(id)
      }
    }
    const occupied=new Set()
    // Keep the pickup clear between removal and dispatch. Otherwise the
    // next watcher can take the same terminal before Security arrives.
    const pickup=op?.target||team.get(props.pendingTarget)
    if(pickup?.seat&&!agents.some(a=>a.id===pickup.agent.id))occupied.add(pickup.seat)
    function reserve(id,preferred){
      const seats=stations[id]
      if(!seats)return
      const free=s=>!occupied.has(s)
      const seat=preferred&&free(preferred)?preferred:seats.find(free)||observers(id).find(free)
      if(seat)occupied.add(seat)
      return seat
    }
    // A mission gets a dedicated terminal even if its owner is also a
    // watcher. Keep the first two recurring duties at their usual desks.
    const missions=new Map()
    for(const a of agents)if(a.currentKind==='mission'&&a.status==='Working')
      missions.set(a.id,reserve('work',stations.work[2]))
    let briefingIndex=0
    for(const [i,a] of agents.entries()){
      const trader=a.id===traderId
      let who=team.get(a.id)
      if(!who){
        const start=trader?spot('trading',2,.25):i<6?spot('lair',...initial[i]):spot(loiter[i%loiter.length],(i%5-2)*1.6,4.4)
        who=make(a,'agent',i,start,trader?pi:[1.25,.73,2.32,1.56,.62,-1.6][i%6])
        team.set(a.id,who)
      }else if(a.color!==who.agent.color||a.avatar!==who.agent.avatar){
        const unit=actors.create(a,'agent',i)
        unit.position.copy(who.p)
        unit.rotation.y=who.unit.rotation.y
        actors.remove(who.unit)
        who.unit=unit
      }
      who.agent=a
      who.trader=trader
      const mission=missions.get(a.id)
      who.desk=!trader&&!mission?reserve(dutyRoom[a.watchKind]):null
      who.seat=mission||who.desk
      const chair=meeting?.places.get(a.id)
      if(chair&&summoned!==a.id&&((!a.currentJobId&&a.status!=='Working')||a.currentKind==='standup')){
        gather(who,chair)
        continue
      }
      leave(who)
      if(mission){
        const [id,x,z,yaw]=mission
        order(who,'work-'+a.currentJobId,spot(id,x,z),yaw)
      }else if(briefing&&!meeting){
        const j=briefingIndex++,side=j%2?1:-1
        const x=j<10?(Math.floor(j/2)-2)*1.62:j<20?(Math.floor((j-10)/2)-2)*1.62:4.5*side
        const z=j<10?side*2.8:j<20?side*4.3:(j-25)*.76
        order(who,'brief-'+j,spot('conference',x,z),Math.atan2(-x,-z))
      }else if(summoned===a.id){
        order(who,'summon-'+room,spot(room,0,2.75),pi)
      }else if(who.order!=='move'||orderTime>=who.until&&!who.path.length)station(who)
    }
    if(props.tasks)transfers(props.tasks)
    if(props.watches)monitors(props.watches)
    selection=team.get(selected?.id)
    breaks.sync(room)
    if(meeting?.clearRoom)clearRoom()
    if(meeting&&room!=='office')gather(boss)
    else{
      leave(boss)
      if(room==='office'&&boss.order!=='office')order(boss,'office',spot('office',0,-3.8),0)
    }
    // Jobs and dismissals can also happen with the 3D view paused.
    if(releaseSeats||meeting?.last?.length)reportSeats()
  }
  function direct(point){
    const a=selection||boss
    if(a.order.startsWith('work-')||a.returnTo)return false
    go(a,point)
    a.order='move';a.until=orderTime+15
    breaks.sync()
    return a.path.at(-1)
  }
  function roam(a,dt){
    if(a.post){pose(a,'work');return}
    // Stand up and reach the aisle first, then follow the ordinary routes.
    if(a.sofa&&a.order!=='coffee'||a.chair&&!a.returnTo){
      a.sit=dt?Math.max(0,a.sit-dt*1.85):0
      if(a.sit){pose(a,'idle',{seated:Math.max(0,2*a.sit-1)});return}
      a.sofa=null
      if(!a.returnTo)a.chair=null
    }
    if(a.order==='move'&&orderTime>=a.until&&!a.path.length){
      a.order=''
      if(a.agent)station(a)
    }
    if(dt && !a.order && !a.path.length && a!==boss && a!==selection){
      if(a.wait<=0){
        const n=a.cycle++ + a.i*7
        const home=roomAt(a.p.x,a.p.z)
        let id=(n%3===1||!a.agent&&n%3!==0) && home && home!=='sharks' ? home : loiter[n%loiter.length]
        if(meeting&&id==='conference')id='break'
        go(a,spot(id,4.16*Math.sin(n*5.62),n%3===0?4:-.38+3.72*Math.cos(n*1.73)),.2+n*1.15)
        a.wait=2.4+(n%6)
      }else a.wait-=dt
    }
    const working=a.order.startsWith('work-')
    const due=working&&a.agent.arrivesAt
    const speed=a.returnTo?4.85:due&&a.path.length?Math.min(30,Math.max(2.4,pathLength(a.p,a.path)/Math.max(.01,(due-Date.now())/1000))):
      working?7.8:a.order?3.9:a.agent?2.57:2.15
    step(a,dt,speed)
    if(!a.path.length&&a.order==='return')a.order=''
    if(!a.path.length&&a.sofa){
      a.sit=dt?Math.min(1,a.sit+dt*1.66):1
      const speaking=breaks.line?.speaker===a
      pose(a,'idle',{seated:Math.max(0,2*a.sit-1),speaking,look:a.sofa.yaw>0?.3:-.3})
      return
    }
    if(!a.path.length&&a.chair){
      a.sit=dt?Math.min(1,a.sit+dt*1.48):1
      a.seated=a.sit===1
      const speaker=team.get(meeting?.speaking)
      const target=speaker?.seated?speaker:boss
      const facing=Math.atan2(target.p.x-a.p.x,target.p.z-a.p.z)
      const gaze=target===a?0:direction(a.angle,facing)
      a.look=dt?(a.look||0)+(gaze-(a.look||0))*(1-Math.exp(-dt*4)):gaze
      pose(a,'idle',{seated:Math.max(0,2*a.sit-1),speaking:speaker===a,look:a.look})
      return
    }
    const atDesk=working||a.order==='trade'||a.order.startsWith('watch-')&&!a.desk?.[4]
    pose(a,a.speed?'walk':atDesk?'work':'idle')
  }

  // Enter a chair from the side. Navigation and the Security pickup stay on
  // the aisle, with only the seated rig inside the furniture.
  function positionChair(a){
    const {sit:u,p,unit,chair}=a
    if(a.sofa){
      const blend=u*u*(3-2*u)
      unit.position.x=p.x+(a.sofa.x-p.x)*blend
      unit.position.z=p.z+(a.sofa.z-p.z)*blend
      return
    }
    unit.position.x=p.x+Math.sign(chair.x)*.63*Math.sin(pi*u)**2
    unit.position.z=p.z+(chair.z-p.z)*u*u*(3-2*u)
  }
  function escort(target){
    hooks.sound('radio')
    if(!target.sit)target.p.copy(target.unit.position)
    const dest={x:target.p.x,z:target.p.z}
    const routeToPool=escortRoute(dest)
    const first=routeToPool[0]||landing
    const depart=distance(dest,first)>.01?Math.atan2(first.x-dest.x,first.z-dest.z):pi/2
    function formation(p,angle,i,advance=.56){
      const side=i?1:-1,c=Math.cos(angle),s=Math.sin(angle)
      const mark=(x,z)=>({x:p.x+side*x*c+z*s,z:p.z-side*x*s+z*c})
      const ideal=mark(.817,advance)
      if(clear(p,ideal))return ideal
      // Move the near shoulder into the aisle around a counter or door frame.
      const bearing=Math.atan2(advance,.817)
      for(let n=0;n<=20;n++)for(const sign of [1,-1]){
        const turn=bearing+n*.08*sign
        if(Math.abs(turn)>1.28)continue
        const q=mark(.796*Math.cos(turn),.796*Math.sin(turn))
        if(clear(p,q))return q
      }
      return mark(.35,.66)
    }
    guards.forEach((g,i)=>go(g,formation(dest,depart,i),depart,dest))
    // Both guards acknowledge the radio before they move. Keep their speed
    // believable even when the target is at the far end of headquarters.
    const call=1.35
    const travel=Math.max(.85,Math.max(...guards.map(g=>pathLength(g.p,g.path)))/4.4)
    const delays=departures(guards,travel)
    const approach=call+travel+Math.max(...delays)
    const speeds=guards.map(g=>pathLength(g.p,g.path)/travel)
    const walk=pathLength(target.p,routeToPool)
    const march=Math.max(1.25,walk/3.6)
    const grab=approach+.62,toss=grab+march,release=toss+.72,impact=release+1.08
    const high=[0,2,4,6].includes(+target.agent.avatar)
    const cues=[[approach,'grab'],[impact-(high?1.74:1.31),high?'fall':'baritone'],[impact,'splash']]
    const group=[target,...guards],holds=[{},{}]
    let elapsed=0,phase='',hitX=pool.x-.62,cue=0
    const snap=x=>Math.max(0,Math.min(1,x))
    const ease=x=>{const u=snap(x);return u*u*(3-2*u)}
    function status(text){
      if(phase!==text){phase=text;hooks.status(text)}
    }
    return {target,group,position:()=>elapsed<approach?guards[0].p:target.p,tick(dt){
      elapsed+=dt
      const t=elapsed,e=t-impact
      const p=target.p
      const grip=ease((t-approach)/.51)
      const windup=ease((t-toss)/.72)
      while(cue<cues.length&&t>=cues[cue][0])hooks.sound(cues[cue++][1])
      status(t<call?'Radio call':t<approach?'Security dispatched':t<toss?'Under escort':e<0?'Over the edge':e<1.9?'Feeding frenzy':'Terminated')
      if(t<grab){
        target.unit.rotation.y+=direction(target.unit.rotation.y,depart)*(1-Math.exp(-dt*6))
        target.speed=0
      }else if(t<toss){
        target.speed=walk/march
        const progress=(t-grab)*target.speed
        Object.assign(p,along(dest,routeToPool,progress))
        // Face along the tangent so the outside guard arcs through turns.
        const back=along(dest,routeToPool,Math.max(0,progress-.85))
        const front=along(dest,routeToPool,progress+.85)
        if(distance(back,front)>.01)target.unit.rotation.y=Math.atan2(front.x-back.x,front.z-back.z)
      }else if(t<release){
        target.unit.rotation.y+=direction(target.unit.rotation.y,pi/2)*(1-Math.exp(-dt*13))
        p.set(landing.x-.28*Math.sin(pi*windup),.04+.45*windup,landing.z)
        target.unit.rotation.z=-windup*.62
        target.speed=0
      }else{
        const u=Math.min(1,(t-release)/1.08)
        p.set(landing.x+(hitX-landing.x)*u,.49+3.34*4*u*(1-u)-.6*u-Math.max(0,e)*1.43,pool.z)
        target.unit.rotation.z=-.62-u*7.15
        target.unit.rotation.x=u*1.77
        target.unit.visible=e<.7
      }
      guards.forEach((g,i)=>{
        if(t<=call){
          g.speed=0
          pose(g,'radio',{phase:t/call,view:hooks.radioView?.()})
          return
        }
        if(t<approach){
          if(t>call+delays[i])step(g,Math.min(dt,t-call-delays[i]),speeds[i])
          pose(g,g.speed?'walk':'idle')
          return
        }
        const angle=t>=release?pi/2:target.unit.rotation.y
        const mark=formation(t>=release?landing:p,angle,i,.56-.53*windup)
        const stride=distance(mark,g.p)
        if(t>=grab&&stride>8*dt){
          const u=8*dt/stride
          mark.x=g.p.x+(mark.x-g.p.x)*u
          mark.z=g.p.z+(mark.z-g.p.z)*u
        }
        if(!g.grabStart)g.grabStart=g.p.clone()
        g.p.x=g.grabStart.x+(mark.x-g.grabStart.x)*grip
        g.p.z=g.grabStart.z+(mark.z-g.grabStart.z)*grip
        g.unit.rotation.y+=direction(g.unit.rotation.y,angle)*Math.min(1,grip+dt*8)
        g.speed=t<toss?target.speed:0
        // Split each change in spacing between the two wrists, in local
        // coordinates, so the hands stay together as the formation narrows.
        const hold=holds[i]
        const x=g.p.x-p.x,z=g.p.z-p.z
        hold.x=(x*Math.cos(angle)-z*Math.sin(angle)-(i?.817:-.817))/2
        hold.z=(x*Math.sin(angle)+z*Math.cos(angle)-.56)/2
        pose(g,t<toss?'escort':t<release+.5?'throw':'idle',{phase:Math.min(1,(t-toss)/1.2),grip,hold:t<toss?hold:null})
      })
      target.unit.position.copy(target.p)
      if(target.sit){
        target.sit=Math.max(0,target.sit-dt*1.85)
        positionChair(target)
      }
      for(const g of guards)g.unit.position.copy(g.p)
      pose(target,t<approach?'idle':t<release?'seized':'flail',{marked:t<release,
        seated:target.sit?Math.max(0,2*target.sit-1):0,holds:t<toss?holds:null,grip:grip*(1-.82*windup)})
      actors.swim(time,{x:hitX,z:pool.z,elapsed:e})
      if(e>4.1)hooks.finish()
    },end(){
      hooks.sound('stop')
      actors.remove(target.unit)
      guards.forEach((g,i)=>{
        g.grabStart=null
        go(g,spot('security',i?1.8:-1.8,1.7))
      })
    }}
  }
  // Keep moving bodies apart without changing their route, assigned
  // workstation or arrival deadline. Restrict sidesteps to the walk mesh.
  function spacing(dt){
    crowd.length=0
    crowd.push(boss,...team.values(),...staff)
    if(!op)crowd.push(...guards)
    else crowd.push(...op.group)
    for(const a of crowd){
      if(op&&(a===op.target||a.kind==='guard'))continue
      const p=a.p,v=a.unit.position
      let x=0,z=0
      for(const b of crowd){
        if(a===b)continue
        const dx=p.x-b.p.x,dz=p.z-b.p.z
        if(Math.abs(dx)>1.05||Math.abs(dz)>1.05)continue
        const d=Math.hypot(dx,dz)
        if(d>=1.05)continue
        if(op&&(b.kind==='guard'||b===op.target))continue
        const effort=(1.05-d)*(a.post?0:b.post||b===selection?1:.5)
        x+=effort*(d>.11?dx/d:Math.cos(a.unit.rotation.y))
        z+=effort*(d>.11?dz/d:-Math.sin(a.unit.rotation.y))
      }
      if(!clear(p,{x:p.x+x,z:p.z+z}))x=z=0
      if(op){
        // Give the guards right of way, including at a crowded terminal.
        // Slide sideways along a desk if a direct step away is obstructed.
        for(const g of op.group){
          const vx=p.x+x-g.p.x,vz=p.z+z-g.p.z
          if(Math.abs(vx)>1||Math.abs(vz)>1)continue
          const d=Math.hypot(vx,vz)
          if(d>=.94)continue
          const bearing=Math.atan2(vz,vx)
          for(const turn of [0,.82,-.82,1.6,-1.6,2.38,-2.38,pi]){
            const q={x:g.p.x+.94*Math.cos(bearing+turn),z:g.p.z+.94*Math.sin(bearing+turn)}
            if(distance(p,q)>1.14||!clear(p,q))continue
            x=q.x-p.x;z=q.z-p.z
            break
          }
        }
      }
      const smooth=1-Math.exp(-dt*18)
      a.dx=(a.dx||0)*(1-smooth)+x*smooth
      a.dz=(a.dz||0)*(1-smooth)+z*smooth
      v.set(p.x+a.dx,p.y,p.z+a.dz)
      if(a.sit)positionChair(a)
    }
  }
  return {update,team,crowd,direct,boss,get banter(){return breaks.line},
    get breakStage(){return breaks.stage},changeTopic:breaks.changeTopic,
    dispatch:()=>op?.position(),dispose:actors.dispose,tick(dt,elapsed=dt){
    time+=dt
    orderTime+=elapsed
    breaks.tick(elapsed,selection,op?.target)
    for(const a of team.values()){
      if(a.pendingPickup)continue
      // Reduce Motion freezes movement but the handoff indicator still clears.
      if(a.handoff&&(a.handoff.remaining-=elapsed)<=0)a.handoff=null
      if(a.completed)a.completed=Math.max(0,a.completed-elapsed)
      if(a.pulse)a.pulse=Math.max(0,a.pulse-elapsed)
      roam(a,dt)
    }
    for(const a of staff)roam(a,dt)
    roam(boss,dt)
    reportSeats()
    if(op){op.tick(dt);spacing(dt);return}
    for(const g of guards){step(g,dt,3.15);pose(g,g.speed?'walk':'idle')}
    spacing(dt)
    actors.swim(time)
  }}
}
