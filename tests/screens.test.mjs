import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {centers} from '../src/layout.js'
import {createScreens} from '../src/screens.js'

// Capture only the text and graph vertices of each new canvas frame. Three.js
// still builds the actual geometry, textures and projection used for picking.
function surface(){
  const labels=[],vertices=[]
  const c=new Proxy({
    createLinearGradient:()=>({addColorStop(){}}),
    fillRect(x,y,w,h){if(w===1600&&h===800){labels.length=0;vertices.length=0}},
    fillText(label){labels.push(label)},
    measureText:label=>({width:label.length*20}),
    lineTo(x,y){vertices.push(x,y)}
  },{get:(target,key)=>target[key]??(()=>{})})
  return {getContext:()=>c,labels,vertices}
}

function setup(t){
  const scene=new T.Scene()
  const {meshes,update,dispose}=createScreens(scene,{createElement:surface})
  t.after(()=>{
    dispose()
    assert.equal(scene.children.length,0)
  })
  scene.updateMatrixWorld(true)
  const [finance,trading,it,work]=meshes
  const monitor=it.material.map,desk=trading.material.map
  const agents=[{id:'v',name:'Vega'},{id:'a',name:'Atlas'}]
  const market={fixture:true,tradesAvailable:true,funds:1000,walletBalance:900,profit24h:10,trades24h:[]}
  function tick(time,watches=[],focus=centers.it,camera={position:{x:10,z:10}}){
    update(market,false,time,camera,focus,false,watches,agents)
  }
  function missions(tasks=[],now=Date.now(),camera={position:{x:24,z:50}}){
    update(market,false,0,camera,centers.work,false,[],agents,tasks,now)
  }
  return {meshes,it,monitor,goal:finance.material.map,desk,tick,market,work,missions}
}

test('the IT display has a pickable face, an empty state and independent wall visibility',t=>{
  const {meshes,it,monitor,tick}=setup(t)
  tick(0)
  assert(monitor.image.labels.includes('No watches yet'))
  assert(monitor.image.labels.includes('Assign a watch  ›'))
  const camera=new T.OrthographicCamera(-10,10,6,-6,.1,210)
  const angle=1.47,tilt=.5,focus=new T.Vector3(centers.it.x,4.03,centers.it.z)
  camera.position.set(Math.cos(tilt)*Math.sin(angle),Math.sin(tilt),Math.cos(tilt)*Math.cos(angle)).multiplyScalar(90).add(focus)
  camera.lookAt(focus)
  camera.updateMatrixWorld()
  const ray=new T.Raycaster()
  ray.setFromCamera(it.position.clone().project(camera),camera)
  assert.equal(ray.intersectObjects(meshes,false)[0].object.userData.room,'it')
  tick(.5,[],centers.it,{position:{x:-60,z:20}})
  assert.equal(it.visible,false)
  assert(meshes.filter(m=>m.visible).every(m=>m.userData.room!=='it'))
})

test('an agent reminder stays off shared screens even when overdue',t=>{
  const {monitor,tick}=setup(t)
  const message='Private example'
  tick(0,[{id:'reminder',agentId:'v',kind:'reminder',unread:true,query:message,checks:1,
    latest:{title:message,value:message,detail:message}}])
  assert(monitor.image.labels.includes('Private reminder'))
  assert(!JSON.stringify(monitor.image.labels).includes(message))
})

test('the wall rotates checked readings, reacts to handoffs and avoids spurious texture uploads',t=>{
  const {it,monitor,tick}=setup(t)
  const watches=[
    {id:'weather-1',agentId:'v',kind:'weather',checks:1,latest:{title:'Chicago',value:'64°F',detail:'Light rain · Wind 5 mph',samples:[64,64]}},
    {id:'stock-1',agentId:'a',kind:'stock',checks:4,latest:{title:'AAPL',value:'$205.00',delta:-.5,samples:[206,205]}}
  ]
  tick(0,watches)
  assert.equal(it.userData.watchId,'weather-1')
  const {labels,vertices}=monitor.image
  for(const item of ['Chicago','64°F','Light rain · Wind 5 mph','Vega','1 check','1 / 2'])assert(labels.includes(item),item)
  assert(vertices.every(Number.isFinite))
  const version=monitor.version
  tick(7,structuredClone(watches))
  assert.equal(monitor.version,version)
  tick(8,watches)
  assert.equal(it.userData.watchId,'stock-1')
  for(const item of ['AAPL','$205.00','Atlas','4 checks','2 / 2'])assert(labels.includes(item),item)
  assert(labels.some(s=>s.includes('May be delayed')))
  tick(10,watches,centers.finance)
  tick(11,[{...watches[0],agentId:'a',paused:true},watches[1]])
  assert(labels.includes('Chicago')&&labels.includes('Paused')&&labels.includes('Atlas'))
  tick(12,[])
  assert.equal(it.userData.watchId,undefined)
  assert(labels.includes('No watches yet')&&!labels.includes('Chicago'))
})

test('local and social duties keep prompts, replies, filenames, posts and errors off the shared wall',t=>{
  const {monitor,tick}=setup(t)
  for(const [kind,expected] of [['x','1 post'],['bluesky','1 post'],['workspace','1 file'],['codex','Ready']]){
    const query=kind==='x'||kind==='bluesky'?'demo':'private prompt'
    const latest={metric:1,value:'private value',title:'private title',detail:'private content'}
    tick(0,[{kind,agentId:'v',query,latest,error:'private reason'}])
    const {labels}=monitor.image
    assert(labels.includes(expected)&&labels.includes('Check failed'))
    assert(!labels.join(' ').includes('private'))
  }
  tick(2,[{kind:'pulse',agentId:'v',latest:{value:'1 running',detail:'2 queued · 4 awaiting approval · 8 completed'}}])
  assert(monitor.image.labels.includes('1 running'))
  assert(monitor.image.labels.includes('2 queued · 4 awaiting approval'))
})

test('Finance and Trading keep their own values and trade pages while IT is rotating',t=>{
  const {goal,desk,monitor,tick,market}=setup(t)
  market.trades24h=Array.from({length:6},(_,i)=>({title:'Test '+i,action:'Buy',outcome:'Yes',size:1,pnl:2}))
  const watches=[{kind:'codex',agentId:'v',checks:1,latest:{}}]
  tick(0,watches,centers.trading)
  assert(goal.image.labels.includes('$1,000,000'))
  assert(desk.image.labels.includes('$900.00')&&desk.image.labels.includes('Test 0'))
  assert(!monitor.image.labels.includes('$900.00'))
  tick(8,watches,centers.trading)
  assert(desk.image.labels.includes('Test 5')&&!desk.image.labels.includes('Test 0'))
  assert(!desk.image.labels.includes('Vega'))
})

test('IT displays a UTC reference day, market labels and service disruptions',t=>{
  const {monitor,tick}=setup(t)
  const {labels,vertices}=monitor.image
  for(const [kind,title,value,note] of [['fx','EUR/USD','1.084 USD','2026-07-30'],
    ['crypto','BTC/USD','$80,000','Last trade · May be delayed'],['status','GitHub','Minor disruption','2 components impaired']]){
    tick(0,[{kind,agentId:'v',history:[{metric:20},{metric:19}],latest:{title,value,metric:2,asOf:'2026-07-30T00:00:00.000Z'}}])
    for(const item of [title,value,note])assert(labels.includes(item),item)
    assert(vertices.every(Number.isFinite))
  }
})

test('developer watches show the package tag or story count without printing headlines or release text',t=>{
  const {monitor,tick}=setup(t)
  for(const [kind,query,value,metric,expected] of [
    ['npm','@types/node','v22.1.0',22,'v22.1.0'],
    ['npm','react','v3.1.1 Private release',3,'—'],
    ['news','robotics','Private headline',0,'0 stories'],
    ['news','chip design','Private headline',1,'1 story'],
    ['news','space','Private headline',3,'3 stories']
  ]){
    const latest={metric,value,title:'Private title',detail:'Private detail',posts:[{text:'Private news'}]}
    tick(0,[{kind,agentId:'v',query,latest}])
    const {labels}=monitor.image
    assert(labels.includes(query)&&labels.includes(expected))
    assert(!labels.join(' ').includes('Private'))
  }
})

test('financial privacy leaves the target visible while hiding account data and trades',t=>{
  const {market,tick,desk,goal}=setup(t)
  market.masked=true
  market.trades24h=[{title:'Private trade',size:1,pnl:2,action:'Buy',outcome:'Yes'}]
  tick(0,[],centers.trading)
  const labels=[...desk.image.labels,...goal.image.labels]
  assert(labels.includes('$1,000,000'))
  assert(labels.includes('Buying power hidden')&&labels.includes('Balances hidden'))
  assert(!labels.some(label=>/Private trade|900\.00|1,000\.00|10\.00/.test(label)))
})

test('the Workroom board opens the log or the displayed request, without showing mission content',t=>{
  const {meshes,work,missions}=setup(t)
  const camera=new T.OrthographicCamera(-9,9,10,-10,.1,210)
  const angle=.09,tilt=.83,focus=new T.Vector3(centers.work.x,3.55,centers.work.z-1.05)
  camera.position.set(Math.cos(tilt)*Math.sin(angle),Math.sin(tilt),Math.cos(tilt)*Math.cos(angle)).multiplyScalar(90).add(focus)
  camera.lookAt(focus)
  camera.updateMatrixWorld()
  const ray=new T.Raycaster()
  ray.setFromCamera(work.position.clone().project(camera),camera)
  const pick=()=>ray.intersectObjects(meshes,false).find(hit=>hit.object.visible)?.object.userData
  const {labels}=work.material.map.image
  const now=Date.UTC(2026,2,7,14)
  missions([],now,camera)
  assert.equal(pick().room,'work')
  assert.equal(pick().taskId,undefined)
  assert(labels.includes('No active missions')&&labels.includes('Open log  ›'))
  const tasks=['Queued','Working','Working','Blocked','Permission','Queued','Queued','Done'].map((status,i)=>({
    id:'m'+i,agentId:i===4?'v':'a',status,title:'Private title',activity:'Private activity',
    prompt:'Private prompt',permission:'Private permissions',result:'Private output',
    history:[{text:'Private message'},{text:'Private result',at:new Date(now).toISOString()}]
  }))
  missions(tasks,now,camera)
  assert.equal(pick().taskId,'m4')
  assert.deepEqual(labels,['MISSIONS','1 DONE · 24H','2','Running','3','Queued','1','Approval','1','Blocked','Vega','Needs approval  ›'])
  missions(tasks,now,{position:{z:-20,x:40}})
  assert.equal(work.visible,false)
  assert.notEqual(pick()?.room,'work')
})

test('mission handoffs and identical-looking requests update the click target without excess uploads',t=>{
  const {missions,work}=setup(t)
  const map=work.material.map
  const request={id:'first',agentId:'a',status:'Permission'}
  missions([request])
  assert.equal(work.userData.taskId,'first')
  const version=map.version
  missions([{...request,id:'second'}])
  assert.equal(work.userData.taskId,'second')
  assert.equal(map.version,version)
  const run={id:'active',agentId:'a',status:'Working'}
  const blocked={id:'stop',agentId:'a',status:'Blocked'}
  const queued={id:'next',agentId:'v',status:'Queued'}
  missions([queued,blocked,run])
  assert.equal(work.userData.taskId,'active')
  assert(map.image.labels.includes('Atlas'))
  missions([queued,blocked,{...run,agentId:'v'}])
  assert(map.image.labels.includes('Vega')&&!map.image.labels.includes('Atlas'))
  missions([queued,blocked])
  assert.equal(work.userData.taskId,'stop')
  missions([queued])
  assert.equal(work.userData.taskId,'next')
  missions([])
  assert.equal(work.userData.taskId,undefined)
})

test('the Workroom counts only verified completions and expires them without needing a new snapshot',t=>{
  const {missions,work}=setup(t)
  const {labels}=work.material.map.image
  const now=Date.UTC(2026,2,7,14),day=86400000
  const done=(id,ms)=>({id,agentId:'v',status:'Done',history:[{}, {at:new Date(ms).toISOString()}]})
  const tasks=[done('stale',now-day),done('future',now+day),{...done('reopened',now),status:'Canceled'},
    {id:'unknown',status:'Done',history:[{at:new Date(now).toISOString()}]},done('recent',now-day+1000)]
  missions(tasks,now)
  assert(labels.includes('1 DONE · 24H'))
  assert.equal(work.userData.taskId,'recent')
  missions(tasks,now+1000)
  assert(labels.includes('0 DONE · 24H')&&labels.includes('No active missions'))
  assert.equal(work.userData.taskId,undefined)
})
