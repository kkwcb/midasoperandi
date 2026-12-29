import test from 'node:test'
import assert from 'node:assert/strict'
import {act, complete} from '../server/team.mjs'
import {missionRoute, retired, routeMatches} from '../src/mission-route.mjs'

// Exercise the same transitions as the live queue, with no engine, disk or CLI.
function fixture(options={}) {
  const agents = ['Vega','Cipher','Nova','Atlas'].map((name,i)=>({
    id:String(i),name,memory:[],messages:[],status:'Standby'
  }))
  const people = new Map(agents.map(a=>[a.id,a]))
  const data = {agents,archived:[],jobs:[],tasks:[],watches:[],write:false}
  const codex = {available:true}
  const taskId = act(data,codex,'assign',{agentId:'0',title:'Inspect the relay',...options})
  const task = data.tasks[0]
  const command = (action,p={}) => act(data,codex,action,{taskId,...p})
  const finish = (fields={}) => complete(data,codex,data.jobs.shift(),{
    reply:'The relay is ready.',memory:'',handoffTo:'',handoffNote:'',permissionRequest:'',...fields
  })
  return {task,command,finish,route:()=>missionRoute(task,people)}
}

test('a planned teammate is searchable but receives no credit during permission review',()=>{
  const {task,command,finish,route} = fixture({nextAgentId:'1'})
  for(const status of ['Queued','Permission']){
    assert.equal(task.status,status)
    const r = route()
    assert.equal(r.owner.name,'Vega')
    assert.equal(r.from,null)
    assert.equal(r.next.name,'Cipher')
    assert.equal(routeMatches(r,'iph'),true)
    assert.equal(routeMatches(r,'nova'),false)
    assert.deepEqual(r.others,[])
    assert.equal(task.contributors,undefined)
    if(status==='Queued')finish({permissionRequest:'Write the summary.'})
  }
  command('approve',{agentId:'0',permissionId:task.permissionId})
  finish()
  const live = route()
  assert.equal(live.from.name,'Vega')
  assert.equal(live.contributors.has(live.from.id),true)
  assert.equal(live.owner.name,'Cipher')
  assert.equal(live.next,null)
  finish()
  assert.equal(task.status,'Done')
  assert.equal(route().contributors.has(live.from.id),true)
})

test('a manual transfer never implies work, even when the previous owner was terminated',()=>{
  const {command,finish,route} = fixture()
  command('terminate',{agentId:'0'})
  assert.equal(retired(route().owner),true)
  command('handoff',{agentId:'1'})
  finish()
  const r = route()
  assert.equal(r.owner.name,'Cipher')
  assert.equal(r.from.name,'Vega')
  assert.equal(retired(r.from),true)
  assert.equal(r.contributors.has(r.from.id),false)
  assert.equal(routeMatches(r,'vega'),true)
})

test('manual returns keep the last actual handoff and group the earlier owners',()=>{
  const {task,command,route} = fixture()
  for(const agentId of ['1','2','1'])command('handoff',{agentId})
  assert.deepEqual(task.step.owners,['0','2','1'])
  const r = route()
  assert.equal(r.owner.name,'Cipher')
  assert.equal(r.from.name,'Nova')
  assert.deepEqual(r.others.map(a=>a.name),['Vega'])
  assert.equal(routeMatches(r,'vega'),true)
})

test('a fresh attempt retains historical contributors without claiming a fresh transfer',()=>{
  const {command,finish,route} = fixture({autoDelegate:true})
  finish({handoffTo:'Cipher'})
  finish({handoffTo:'Nova'})
  finish()
  assert.equal(route().contributors.has(route().others[0].id),true)
  command('retry')
  const r = route()
  assert.equal(r.owner.name,'Nova')
  assert.equal(r.from,null)
  assert.deepEqual(r.others.map(a=>a.name),['Vega','Cipher'])
  assert.equal(r.credits.has(r.others[0].id),true)
  assert.equal(r.contributors.has(r.others[0].id),false)
})

test('canceled tasks and lost teammates cannot advertise a future step',()=>{
  const {command,route} = fixture({nextAgentId:'1'})
  command('cancel')
  assert.equal(route().next,null)
  assert.equal(routeMatches(route(),'cipher'),false)
  command('retry')
  assert.equal(route().next.name,'Cipher')
  command('terminate',{agentId:'1'})
  assert.equal(route().next,null)
  assert.equal(routeMatches(route(),'cipher'),false)
  const second = fixture({nextAgentId:'1'})
  second.command('terminate',{agentId:'0'})
  assert.equal(second.route().next,null)
})

test('free text and mismatched legacy records never manufacture agents or handoffs',()=>{
  const {task,route} = fixture()
  task.history.push({text:'Nova → Vega'})
  task.credits = [null, {agentId:'unknown'}]
  task.contributors = '2'
  for(const step of [undefined,{owners:['2','1']},{owners:['unknown','0']},{owners:['0','0']}]){
    task.step = step
    const r = route()
    assert.equal(r.from,null)
    assert.equal(r.next,null)
    assert.deepEqual(r.others,[])
    assert.equal(routeMatches(r,'nova'),false)
  }
})
