import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {chairs,centers,roomAt,spot} from '../src/layout.js'
import {createSignals,networkFrame} from '../src/signals.js'
import {simulation} from '../src/simulation.js'

function crew(t,n=6){
  const agents=Array.from({length:n},(_,i)=>({
    id:'agent-'+i,name:'Agent '+i,avatar:String(i%8),color:'#47ddaf',status:'Standby'
  }))
  const scene=new T.Scene(),attendance=[]
  const game=simulation(scene,{onSeated:ids=>attendance.push(ids),sound(){},status(){},finish(){}})
  let props={agents,traderId:agents.at(-1).id,tasks:[],watches:[]}
  const set=next=>game.update(props={...props,...next})
  const advance=seconds=>{for(let i=0;i<seconds*30;i++)game.tick(1/30)}
  set({})
  t.after(()=>game.dispose())
  return {agents,game,attendance,set,advance}
}

test('eight real arrivals, stable places through replies, and a return to normal duties',t=>{
  const {agents,game,attendance,set,advance}=crew(t,9)
  const invitees=agents.slice(1).map(a=>a.id)
  const meeting={id:'table',invitees}
  const formerBoss=game.boss.p.clone()
  set({meeting,briefing:true})
  assert.equal(game.boss.order,'preside')
  assert(!game.team.get(agents[0].id).chair)
  assert.equal(game.direct({x:0,z:0}),false)
  advance(.2)
  assert.deepEqual(attendance,[[]])
  advance(14)
  assert(attendance.length>3)
  assert.deepEqual(attendance.at(-1),invitees)
  const seats=invitees.map(id=>game.team.get(id).chair)
  assert.equal(new Set(seats).size,8)
  for(const id of invitees){
    const {seated,unit,chair}=game.team.get(id)
    assert(seated)
    assert(chairs.includes(chair))
    assert(Math.abs(unit.position.z-chair.z)<.001)
    assert(Math.abs(unit.position.x-centers.conference.x-chair.x)<.001)
  }
  const count=attendance.length
  set({meeting:{...meeting,speaking:invitees[0]}})
  advance(1)
  assert.equal(attendance.length,count)
  assert.deepEqual(invitees.map(id=>game.team.get(id).chair),seats)
  assert(Math.abs(game.boss.p.x-centers.conference.x+3.75)<.01)
  set({meeting:null,briefing:false})
  advance(16)
  assert.deepEqual(attendance.at(-1),[])
  assert.equal(game.team.get(agents.at(-1).id).order,'trade')
  assert([...game.team.values()].every(a=>!a.chair&&!a.seated))
  assert(game.boss.p.distanceTo(formerBoss)<.01)
})

test('reduced motion, changes of invitee and late workers report only current attendees',t=>{
  const {agents,game,attendance,set}=crew(t,4)
  const [worker,listener,standup,trader]=agents
  const meeting={id:'table',invitees:[worker.id,standup.id,trader.id]}
  set({meeting,agents:[
    {...worker,currentKind:'mission',currentJobId:'a',status:'Working'},listener,
    {...standup,currentKind:'standup',currentJobId:'b',status:'Working'},trader
  ]})
  game.tick(0)
  assert.deepEqual(attendance,[[standup.id,trader.id]])
  assert.equal(game.team.get(worker.id).order,'work-a')
  const chair=game.team.get(trader.id).chair
  set({agents,meeting:{...meeting,invitees:[worker.id,listener.id,trader.id]}})
  game.tick(0)
  assert.deepEqual(new Set(attendance.at(-1)),new Set([worker.id,trader.id,listener.id]))
  assert.equal(game.team.get(trader.id).chair,chair)
  assert(!game.team.get(standup.id).chair)
  set({meeting:null})
  game.tick(0)
  assert.deepEqual(attendance.at(-1),[])
  assert(!game.boss.returnTo)
})

test('visitors clear the table and use other bridges while a meeting stays in session',t=>{
  const {agents,game,set,advance}=crew(t,12)
  // Start with staff and uninvited agents already walking through Conference.
  advance(7)
  const invitees=agents.slice(0,3).map(a=>a.id)
  set({meeting:{id:'closed',invitees}})
  advance(8)
  for(let i=0;i<200;i++){
    advance(.2)
    for(const a of game.crowd){
      if(a.kind==='boss'||invitees.includes(a.agent?.id))continue
      const p=a.unit.position
      assert(Math.hypot(p.x-centers.conference.x,p.z)>5.3,'visitor came back to the table')
    }
  }
})

test('temporary summons, manual orders and simultaneous jobs update physical attendance in a full roster',t=>{
  const {agents,game,set,attendance,advance}=crew(t,32)
  const trader=agents.at(-1)
  const invitees=[...agents.slice(0,7),trader].map(a=>a.id)
  const [first,second,third,monitor]=agents
  const meeting={id:'all',invitees,speaking:first.id}
  const watching=agents.map(a=>a===monitor?{...a,watchKind:'pulse',status:'Watching'}:a)
  const person=a=>game.team.get(a.id)
  const room=a=>roomAt(a.unit.position.x,a.unit.position.z)
  const assertCount=n=>{
    const ids=attendance.at(-1)
    assert.equal(ids.length,n)
    const actual=[...game.team.values()].filter(a=>chairs.some(c=>
      Math.hypot(a.unit.position.x-centers.conference.x-c.x,a.unit.position.z-c.z)<.05))
    assert.deepEqual(new Set(actual.map(a=>a.agent.id)),new Set(ids))
  }
  set({agents:watching,room:'conference',meeting,selected:first})
  advance(16)
  assertCount(8)
  assert.equal(game.direct(spot('trading',2,.25)),false)
  set({selected:agents[12]})
  assert(game.direct(spot('office',0,2.75)))
  set({selected:trader,summoned:trader.id,room:'office'})
  assert.equal(attendance.at(-1).length,7)
  advance(13)
  assertCount(7)
  assert.equal(room(person(trader)),'office')
  assert.equal(room(game.boss),'office')
  assert.equal(room(person(agents[12])),'office')
  set({summoned:null,room:'conference',selected:first,agents:watching.map(a=>
    [first,second,third].includes(a)?{...a,status:'Working',currentJobId:'job-'+a.id,currentKind:'mission'}:a)})
  advance(13)
  assertCount(5)
  for(const a of [first,second,third])assert.equal(room(person(a)),'work')
  assert.equal(game.direct(spot('trading')),false)
  assert.equal(room(game.boss),'conference')
  set({agents:watching,meeting:{...meeting,speaking:null}})
  advance(13)
  assertCount(8)
  set({meeting:null})
  assert.deepEqual(attendance.at(-1),[])
  advance(17)
  assertCount(0)
  assert.equal(room(person(trader)),'trading')
  assert.equal(room(person(monitor)),'it')
  assert.equal(room(game.boss),'lair')
  // The conference chairs must be empty. Off-duty staff may now be seated
  // on a break room sofa while the rest of the team returns to work.
  for(const a of game.team.values()){
    assert(!a.chair&&!a.returnTo&&!a.seated)
    if(a.sit)assert(a.sofa&&room(a)==='break')
  }
  assert(game.direct(spot('office',0,2.75)))
})

test('a seated speaker can leave the roster before Security acknowledges the order',t=>{
  const {agents,game,set,attendance,advance}=crew(t,3)
  const removed=agents[0]
  const meeting={id:'active',invitees:agents.map(a=>a.id),speaking:removed.id}
  set({meeting})
  game.tick(0)
  const actor=game.team.get(removed.id)
  const position=actor.unit.position.clone()
  set({agents:agents.slice(1),pendingTarget:removed.id})
  assert(!attendance.at(-1).includes(removed.id))
  set({meeting:null})
  advance(.3)
  assert.deepEqual(attendance.at(-1),[])
  assert(position.distanceTo(actor.unit.position)<.02)
  set({pendingTarget:null,dismissed:removed})
  advance(.8)
  assert(!game.team.has(removed.id))
  assert.equal(actor.sit,0)
  assert.equal(roomAt(actor.unit.position.x,actor.unit.position.z),'conference')
  set({dismissed:null})
  assert(!actor.unit.parent)
})

test('only a confirmed transfer emits a handoff, and only a completed task celebrates',t=>{
  const {agents,game,set}=crew(t,2)
  const [a,b]=agents,recipient=game.team.get(b.id)
  const task={id:'mission',agentId:a.id,status:'Working',nextAgentId:b.id}
  set({tasks:[task]})
  assert(!recipient.handoff)
  const received={...task,nextAgentId:'',agentId:b.id}
  set({tasks:[received]})
  assert.equal(recipient.handoff.from,a.id)
  game.tick(.1)
  set({tasks:[received]})
  assert(recipient.handoff.remaining<3.5)
  set({tasks:[{...received,status:'Canceled'}]})
  assert(!recipient.handoff&&!recipient.completed)
  set({tasks:[received]})
  set({tasks:[{...received,status:'Done'}]})
  assert(recipient.completed>0)
  game.tick(0,3)
  set({tasks:[{...received,status:'Done'}]})
  assert(!recipient.completed)
})

test('watch signal skips startup, failures, stale results and an owner change',t=>{
  const {game,agents,set}=crew(t,2)
  const [a,b]=agents,reader=game.team.get(a.id)
  function read(at,error='',agentId=a.id){
    set({watches:[{id:'watch',agentId,lastAt:at,history:[{at,agentId:a.id,error}]}]})
  }
  read(1)
  assert(!reader.pulse)
  read(2,'unavailable')
  assert(!reader.pulse)
  read(3)
  assert(reader.pulse>0)
  game.tick(0,4)
  read(3)
  read(4,'',b.id)
  assert(!reader.pulse&&!game.team.get(b.id).pulse)
})

test('a compact or wide crew frame includes both current positions and assigned destinations',t=>{
  const {agents,game,set}=crew(t)
  set({agents:agents.map((a,i)=>i===0?{...a,watchKind:'pulse'}:
    i===1?{...a,status:'Working',currentJobId:'a',currentKind:'mission'}:a)})
  for(const [w,h] of [[422,550],[977,830],[1536,1000]]){
    const {x,y,z,span,angle,tilt}=networkFrame(game.team,w,h)
    const scale=Math.min(w,h/.62)/span
    const s=Math.sin(angle),c=Math.cos(angle)
    for(const a of game.team.values())for(const p of [a.p,a.path.at(-1)].filter(Boolean)){
      const u=((p.x-x)*c-(p.z-z)*s)*scale+w/2
      const v=((p.x-x)*s+(p.z-z)*c)*Math.sin(tilt)
      assert(u>38&&u<w-38)
      assert((v-(2.16-y)*Math.cos(tilt))*scale+h/2>=95)
      assert((v+y*Math.cos(tilt))*scale+h/2<h-78)
    }
  }
})

test('standby has no traffic, reduced motion freezes packets and dispatch hides overlays',t=>{
  const {game,agents,set}=crew(t,3)
  const scene=new T.Scene(),links=createSignals(scene)
  const lines=scene.children.find(o=>o.geometry.attributes.origin).geometry
  const draw=(props,reduced=false)=>links.draw(props,game.team,38,1,reduced)
  draw({})
  assert(scene.children.every(c=>!c.visible))
  draw({network:true})
  assert.equal(lines.instanceCount,3)
  for(let i=0;i<3;i++)assert.equal(lines.attributes.target.getW(i),-1)
  set({agents:agents.map((a,i)=>i?a:{...a,status:'Working'})})
  draw({network:true})
  assert(lines.attributes.target.getW(0)>0)
  draw({network:true},true)
  assert.equal(lines.attributes.target.getW(0),-1)
  draw({network:true,dismissed:agents[1]})
  assert(scene.children.every(c=>!c.visible))
  links.dispose()
  assert.equal(scene.children.length,0)
})
