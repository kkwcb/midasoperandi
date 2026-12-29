import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {floors,landing,route,escortRoute,clear,spot,roomAt} from '../src/layout.js'
import {simulation} from '../src/simulation.js'

test('all 11 departments share a walkable deck with no shortcut over the pool or lava',()=>{
  assert.equal(floors.length,11)
  const destinations=floors.map(([key])=>key==='sharks'?landing:spot(key))
  for(const start of destinations)for(const end of destinations){
    let p=start
    for(const to of route(start,end)){
      assert(clear(p,to),'route left the walk mesh')
      p=to
    }
    assert(Math.hypot(p.x-end.x,p.z-end.z)<=.13)
  }
  assert(!clear(spot('security'),spot('work')))
  assert(!clear(landing,{x:landing.x+4,z:landing.z}))
})

test('the north and west Command entrances provide direct paths around the globe',()=>{
  const start=spot('lair',.38,1.39)
  for(const [end,limit] of [[spot('trading',2,.25),19],[spot('conference',4,0),14]]){
    const path=route(start,end)
    let length=0,p=start
    for(const q of path){
      assert(clear(p,q))
      length+=Math.hypot(q.x-p.x,q.z-p.z)
      p=q
    }
    assert.deepEqual(p,end)
    assert(length<limit,'a desk or sofa footprint cut off the nearest entrance')
  }
})

function play(t){
  const a={id:'test',avatar:'6',color:'#46ee6c',status:'Standby'}
  const b={id:'trader',avatar:'2',color:'#ffa648',status:'Standby'}
  let props={agents:[a,b],selected:a,traderId:b.id}
  const sounds=[],events=[],scene=new T.Scene()
  const game=simulation(scene,{props:()=>props,sound:s=>sounds.push(s),status:s=>events.push(s),
    finish:()=>set({dismissed:null})})
  function set(updates){
    props={...props,...updates}
    game.update(props)
  }
  set({})
  t.after(()=>game.dispose())
  function advance(seconds){
    for(let i=0;i<Math.round(seconds*30);i++)game.tick(1/30)
  }
  const room=a=>{
    const p=game.team.get(a.id).p
    return roomAt(p.x,p.z)
  }
  return {game,a,b,set,room,events,advance,sounds}
}
test('manual movement, a meeting, and active work move the same rig between rooms',t=>{
  const {game,a,b,set,room,advance}=play(t)
  const unit=game.team.get(a.id).unit
  assert.equal(room(a),'lair')
  assert.equal(room(b),'trading')
  game.direct(spot('finance',.4,2.4))
  advance(17)
  assert.equal(room(a),'finance')
  set({briefing:true})
  advance(15)
  assert.equal(room(a),'conference')
  assert.equal(room(b),'conference')
  set({briefing:false,agents:[{...a,status:'Working',currentJobId:'job',currentKind:'mission'},b]})
  assert.equal(game.direct(spot('it')),false)
  advance(12)
  assert.equal(room(a),'work')
  assert.equal(room(b),'trading')
  assert.equal(game.team.get(a.id).unit,unit)
})
test('the original victim is escorted through the live world and removed after the attack',t=>{
  const {game,a,b,set,events,advance,sounds}=play(t)
  const original=game.team.get(a.id).unit
  set({agents:[b],pendingTarget:a.id})
  assert(original.parent)
  set({dismissed:a,selected:null})
  advance(1)
  assert(original.parent)
  assert(!game.team.has(a.id))
  advance(23)
  assert.deepEqual(events,['Radio call','Security dispatched','Under escort','Over the edge','Feeding frenzy','Terminated'])
  assert.deepEqual(sounds,['radio','grab','fall','splash','stop'])
  assert(!original.parent)
  assert(game.team.get(b.id).unit.parent)
})

test('the escort reaches the dry landing from every department and leaves room for the guards on both bridges',()=>{
  for(const [id] of floors){
    let p=spot(id)
    for(const end of escortRoute(p)){
      assert(clear(p,end),id)
      p=end
    }
    assert(Math.hypot(p.x-landing.x,p.z-landing.z)<=.13,id)
  }
  let p=spot('lair',.38,1.39)
  const bridges=new Set()
  for(const end of escortRoute(p)){
    for(let i=1;i<=50;i++){
      const x=p.x+(end.x-p.x)*i/50,z=p.z+(end.z-p.z)*i/50
      if(z>6&&z<8.5){assert(Math.abs(x)<.18);bridges.add('south')}
      if(x>6&&x<8.5){assert(Math.abs(z-landing.z)<.18);bridges.add('east')}
    }
    p=end
  }
  assert.equal(bridges.size,2)
})

test('ending a dispatch stops scene sounds immediately and cancels the remaining cues',t=>{
  const {a,b,set,advance,sounds}=play(t)
  set({agents:[b],dismissed:a,selected:null})
  advance(7)
  assert.equal(sounds.at(-1),'grab')
  set({dismissed:null})
  assert.equal(sounds.at(-1),'stop')
  advance(20)
  assert.deepEqual(sounds,['radio','grab','stop'])
})

test('the second voice also finishes at the splash',t=>{
  const {a,b,set,advance,sounds}=play(t)
  const alternate={...a,avatar:'5'}
  set({agents:[alternate,b]})
  set({agents:[b],dismissed:alternate,selected:null})
  advance(24)
  assert.deepEqual(sounds,['radio','grab','baritone','splash','stop'])
})


test('the guards answer in Security before walking and normal orders continue during the drag',t=>{
  const {game,a,b,set,events,advance,sounds}=play(t)
  set({agents:[b],dismissed:a,selected:b})
  const start=game.dispatch().clone()
  assert.equal(roomAt(start.x,start.z),'security')
  assert.equal(game.tick(1/30),undefined)
  advance(1)
  assert.deepEqual(game.dispatch(),start)
  assert.deepEqual(events,['Radio call'])
  assert.deepEqual(sounds,['radio'])
  advance(2)
  assert(game.dispatch().distanceTo(start)>2)
  assert.equal(events.at(-1),'Security dispatched')
  advance(3)
  assert.equal(events.at(-1),'Under escort')
  const desk=game.team.get(b.id).p.clone()
  assert(game.direct(spot('office',0,2.75)))
  advance(1)
  assert(game.team.get(b.id).p.distanceTo(desk)>2)
  assert.equal(game.tick(1/30),undefined)
  advance(18)
  assert.equal(game.dispatch(),undefined)
})

for(const [department,duty,name] of [['trading',null,'Trading'],['it','news','IT'],['work','npm','Workroom']]){
  test('a crowded pickup in '+name+' keeps the guards distinct and both wrists held through turns',t=>{
    const {game,a,set,room,events}=play(t)
    const team=Array.from({length:12},(_,i)=>({...a,id:'crew'+i,status:'Watching',
      watchKind:['weather','npm','stock','bluesky'][i%4]}))
    set({agents:[{...a,watchKind:duty},...team],traderId:duty?null:a.id})
    game.tick(0)
    assert.equal(room(a),department)
    const target=game.team.get(a.id)
    const guards=game.crowd.filter(c=>c.kind==='guard')
    const wrists=unit=>unit.children.find(c=>c.isSkinnedMesh).skeleton.bones.filter(b=>b.name.endsWith('Wrist'))
    const hands=wrists(target.unit),grips=guards.map((g,i)=>wrists(g.unit)[1-i])
    const hand=new T.Vector3(),grip=new T.Vector3()
    set({agents:team,traderId:null,pendingTarget:a.id,selected:null})
    game.tick(0)
    for(const other of game.team.values())if(other!==target)
      assert(other.p.distanceTo(target.p)>1,'a replacement occupied the pickup terminal')
    set({pendingTarget:null,dismissed:a})
    const previous=guards.map(g=>g.p.clone())
    let moving=0
    for(let n=0;n<42*30;n++){
      game.tick(1/30)
      if(events.at(-1)==='Over the edge')break
      assert(guards[0].p.distanceTo(guards[1].p)>.64,'the guards merged in the aisle')
      for(const [i,g] of guards.entries()){
        assert(g.p.distanceTo(previous[i])<.35,'a guard jumped around a corner')
        previous[i].copy(g.p)
        assert(g.p.distanceTo(target.p)>.59,'a guard walked through the pickup')
        if(events.at(-1)==='Under escort'&&target.speed){
          moving++
          assert(hands[i].getWorldPosition(hand).distanceTo(grips[i].getWorldPosition(grip))<.12)
        }
      }
    }
    assert(moving>100)
    assert.equal(events.at(-1),'Over the edge')
    assert(Math.abs(target.p.x-landing.x)<.2)
  })
}

test('watch duties claim the right room and yield to direct orders, meetings and the trader',t=>{
  const {game,a,b,set,room,advance}=play(t)
  const target=kind=>set({agents:[{...a,watchKind:kind},{...b,watchKind:kind}]})
  const duties={weather:'it',status:'it',stock:'finance',crypto:'finance',fx:'finance',bluesky:'lair',workspace:'work',github:'work',pulse:'it',codex:'work',x:'lair'}
  for(const [kind,id] of Object.entries(duties)){
    target(kind)
    advance(15)
    assert.equal(room(a),id)
    assert.equal(room(b),'trading')
  }
  assert(game.direct(spot('finance',0,2.75)))
  target('weather')
  advance(14)
  assert.equal(room(a),'finance')
  advance(21)
  assert.equal(room(a),'it')
  set({briefing:true})
  advance(15)
  assert.equal(room(a),'conference')
  set({briefing:false,room:'office',summoned:a.id})
  advance(15)
  assert.equal(room(a),'office')
  set({summoned:null,agents:[{...a,watchKind:'weather',currentKind:'mission',currentJobId:'job',status:'Working'},b]})
  advance(12)
  assert.equal(room(a),'work')
  target('weather')
  advance(20)
  assert.equal(room(a),'it')
  set({agents:[a,b]})
  assert.equal(game.team.get(a.id).order,'')
})

test('a mission changing owners signals only the recipient, once and only while active',t=>{
  const {game,a,b,set,advance}=play(t)
  const one=game.team.get(a.id),two=game.team.get(b.id)
  const task={id:'mission',agentId:a.id,status:'Working',nextAgentId:b.id}
  set({tasks:[task]})
  assert(!one.handoff&&!two.handoff)
  set({tasks:[{...task,status:'Queued'}]})
  assert(!one.handoff&&!two.handoff)
  const transfer={...task,agentId:b.id,nextAgentId:'',status:'Queued'}
  set({tasks:[transfer]})
  assert(!one.handoff)
  assert.equal(two.handoff.id,task.id)
  advance(2)
  set({tasks:[{...transfer,status:'Working'}]})
  advance(2)
  assert(!two.handoff)
  set({tasks:[task]})
  assert(one.handoff)
  set({tasks:[{...task,status:'Done'}]})
  assert(!one.handoff)
  set({tasks:[{...transfer,status:'Canceled'}]})
  assert(!two.handoff)
  set({tasks:[task]})
  assert(one.handoff)
  game.tick(0,4)
  assert(!one.handoff)
})

test('an active mission and recurring duties do not share bodies or staff terminals',t=>{
  const {game,a,set,room}=play(t)
  const team=Array.from({length:32},(_,i)=>({...a,id:'watcher'+i,status:'Watching'}))
  const mission={...team[1],status:'Working',currentKind:'mission',currentJobId:'demo',watchKind:'workspace'}
  const watchers=team.slice(0,6).map(agent=>({...agent,watchKind:'workspace'}))
  set({agents:watchers,selected:mission})
  game.tick(0)
  const before=game.team.get(watchers[0].id).p.clone()
  watchers[1]=mission
  set({agents:watchers})
  game.tick(0)
  assert.deepEqual(game.team.get(watchers[0].id).p,before)
  assert.equal(game.team.get(mission.id).order,'work-demo')
  assert.equal(game.direct(spot('finance')),false)
  function spaced(department){
    for(const unit of game.team.values()){
      assert.equal(room(unit.agent),department)
      for(const other of game.crowd){
        if(other===unit||(!other.agent&&!other.post))continue
        assert(unit.p.distanceTo(other.p)>=1.05,department+' · '+unit.agent.id)
      }
    }
  }
  spaced('work')
  for(const [watchKind,id] of [['weather','it'],['fx','finance'],['bluesky','lair'],['github','work']]){
    set({agents:team.map(agent=>({...agent,watchKind}))})
    game.tick(0)
    spaced(id)
  }
})

test('Reduce Motion preserves the manual order interval and restores the watch position and facing',t=>{
  const {game,a,set,room}=play(t)
  set({agents:[{...a,status:'Watching',watchKind:'weather'}]})
  game.tick(0)
  const watcher=game.team.get(a.id)
  assert.equal(watcher.unit.rotation.y,watcher.angle)
  game.direct(spot('office'))
  game.tick(0,14)
  assert.equal(room(a),'office')
  game.tick(0,1)
  assert.equal(room(a),'it')
  assert.equal(watcher.unit.rotation.y,watcher.angle)
})

test('a mission ending while the lair is hidden drops its pending walk before the first frame back',t=>{
  const {game,a,b,set,room}=play(t)
  const walker=game.team.get(a.id)
  set({paused:true,agents:[{...a,currentKind:'mission',currentJobId:'temporary',status:'Working'},b]})
  assert(walker.path.length)
  set({agents:[a,b]})
  set({paused:false})
  game.tick(0)
  assert.equal(room(a),'lair')
  assert(game.direct(spot('finance')))
  set({agents:[{...a},b]})
  game.tick(0)
  assert.equal(room(a),'finance')
})

function lounge(t,reduced=false){
  const world=play(t)
  const {game,a,b,set}=world
  const peer={...a,id:'peer',avatar:'3'}
  const agents=[a,b,peer]
  set({agents,room:'break',selected:null})
  const tick=()=>reduced?game.tick(0,.25):game.tick(1/30)
  tick()
  assert(!game.banter,'wait for both speakers to settle')
  if(!reduced)assert(game.team.get(a.id).path.length&&game.team.get(peer.id).path.length)
  for(let i=0;i<600&&!game.banter;i++)tick()
  assert(game.banter,'both operatives should arrive and start talking')
  return {...world,peer,agents,tick,pair:[game.team.get(a.id),game.team.get(peer.id)]}
}

for(const reduced of [false,true])test('two idle operatives alternate on separate sofas through roster refreshes'+
  (reduced?' with Reduce Motion':''),t=>{
  const {game,agents,pair,set,tick}=lounge(t,reduced)
  const first=game.banter
  assert(pair.includes(first.speaker))
  assert(first.text.trim())
  assert(pair[0].sofa!==pair[1].sofa)
  for(const actor of pair){
    assert.equal(actor.sit,1)
    const {x,z}=actor.unit.position
    assert.equal(roomAt(x,z),'break')
    assert(Math.hypot(x-actor.sofa.x,z-actor.sofa.z)<.01)
    assert(Math.hypot(actor.p.x-x,actor.p.z-z)>.8,'keep the walk route in the aisle')
  }
  set({agents:structuredClone(agents)})
  assert(game.banter===first)
  const speakers=[first.speaker]
  let previous=first
  for(let i=0;i<700&&pair[0].order==='coffee';i++){
    if(i%13===0)set({agents:structuredClone(agents)})
    tick()
    const line=game.banter
    if(line&&line!==previous){
      assert(line.text.trim())
      assert(line.speaker===pair.find(a=>a!==speakers.at(-1)))
      speakers.push(line.speaker)
    }
    previous=line
  }
  assert(speakers.length>=2)
  assert(!game.banter)
  assert(pair.every(a=>a.order!=='coffee'))
  for(let i=0;i<(reduced?3:24);i++)tick()
  assert(pair.every(a=>!a.sofa&&!a.sit))
})

test('a lone idle operative chats with staff while the trader, monitor and selection stay free',t=>{
  const {game,a,b,set,room}=play(t)
  const monitor={...a,id:'monitor',watchKind:'weather'}
  const selected={...a,id:'chosen'}
  set({agents:[a,b,monitor,selected],selected,room:'break'})
  game.tick(0,.1)
  game.tick(0,.3)
  assert(game.banter?.speaker===game.team.get(a.id))
  const seated=game.crowd.filter(w=>w.sofa&&w.sit===1)
  assert.equal(seated.length,2)
  const staff=seated.find(w=>w.kind==='npc')
  assert(staff&&!staff.post)
  game.tick(0,8)
  game.tick(0,.5)
  assert(game.banter?.speaker===staff)
  assert.equal(room(b),'trading')
  assert.equal(room(monitor),'it')
  assert(!game.team.get(selected.id).sofa)
  set({agents:[b,monitor,selected]})
  game.tick(0,10)
  assert(!game.banter)
  assert(!game.crowd.some(w=>w.sofa))
})

for(const interruption of ['mission','meeting','manual order'])test('a '+interruption+' interrupts both sides of a lounge conversation',t=>{
  const {game,a,b,peer,pair,room,set,advance}=lounge(t)
  if(interruption==='mission'){
    set({agents:[{...a,currentKind:'mission',currentJobId:'job',status:'Working'},b,peer]})
  }else if(interruption==='meeting'){
    set({meeting:{id:'gather',invitees:[a.id]}})
  }else{
    set({selected:a})
    assert(game.direct(spot('finance',0,2.75)))
  }
  assert(!game.banter)
  assert(pair.every(w=>w.order!=='coffee'))
  advance(.8)
  assert(pair.every(w=>!w.sofa&&!w.sit))
  advance(13)
  assert.equal(room(a),{'mission':'work','meeting':'conference','manual order':'finance'}[interruption])
  if(interruption==='meeting')assert(pair[0].seated)
  assert(game.banter?.speaker!==pair[0])
})

test('pending dismissal quiets the lounge and preserves the seated rig for Security',t=>{
  const {game,a,b,peer,pair,set,advance,events}=lounge(t)
  const target=pair[0],seat=target.unit.position.clone()
  set({agents:[b,peer],pendingTarget:a.id})
  assert(!game.banter)
  // Simulate a delayed acknowledgement across multiple attempts to form a pair.
  advance(6)
  assert(!game.banter)
  assert(target.unit.position.distanceTo(seat)<.01)
  assert.equal(game.crowd.filter(w=>w.sofa).length,1)
  set({dismissed:a,pendingTarget:null})
  advance(1)
  assert.equal(events.at(-1),'Radio call')
  assert(!target.sit&&target.unit.parent)
  assert(!game.team.has(a.id))
  advance(28)
  assert.equal(events.at(-1),'Terminated')
  assert(!target.unit.parent)
})

test('a roster restored before pickup releases the interrupted lounge seats',t=>{
  const {game,a,b,peer,pair,agents,set}=lounge(t,true)
  set({agents:[b,peer],pendingTarget:a.id})
  assert(!game.banter)
  set({agents,pendingTarget:null})
  game.tick(0,.2)
  assert(pair.every(w=>!w.sofa&&!w.sit&&w.order!=='coffee'))
  game.tick(0,3)
  game.tick(0,.3)
  assert(pair.includes(game.banter?.speaker))
  assert(pair.every(w=>w.sit===1&&w.order==='coffee'))
})
