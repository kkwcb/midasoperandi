import test from 'node:test'
import assert from 'node:assert/strict'
import {agentRank, contribute, finishCredits, retainCredits, teamRank} from '../server/service.mjs'

const solo=(id,agentId='A')=>({id,agentId,status:'Done'})
const joint=id=>({...solo(id,'B'),credits:[{agentId:'A',shared:true},{agentId:'B',shared:true}]})

test('level one starts empty and ignores assignments, proposed transfers and unfinished steps',()=>{
  const empty={level:1,xp:0,progress:0,needed:300,finished:0,shared:0,title:'Plotter',nextTitle:'Schemer'}
  assert.deepEqual(teamRank([]),empty)
  const tasks=['Queued','Working','Blocked','Permission','Canceled'].map(status=>({
    id:status,status,agentId:'A',nextAgentId:'B',step:{owners:['A','B']},contributors:['A'],
    result:'Partial step',history:[{text:'A → B'}],
  }))
  assert.deepEqual(teamRank(tasks),empty)
  assert.deepEqual(agentRank(tasks,'A'),empty)
  assert.deepEqual(agentRank([solo('one')]),empty)
})

test('each completed mission adds 100 XP plus 50 once for a joint finish',()=>{
  const tasks=[solo('first'),joint('second')]
  assert.deepEqual(teamRank(tasks),{
    level:1,xp:250,progress:250,needed:300,finished:2,shared:1,title:'Plotter',nextTitle:'Schemer',
  })
  assert.deepEqual(agentRank(tasks,'A'),teamRank(tasks))
  assert.equal(agentRank(tasks,'B').xp,150)
  tasks.push(solo('third','C'))
  assert.deepEqual(teamRank(tasks),{
    level:2,xp:350,progress:50,needed:300,finished:3,shared:1,title:'Schemer',nextTitle:'Ringleader',
  })
  assert.equal(agentRank(tasks,'A').level,1)
  const boundary=teamRank([joint('1'),joint('2')])
  assert.equal(boundary.level,2)
  assert.equal(boundary.progress,0)
  assert.equal(boundary.needed,300)
})

test('legacy finishers and retired agents keep their credits when a retry changes owners or fails',()=>{
  const task=solo('one','former')
  assert.equal(teamRank([task]).xp,100)
  retainCredits(task)
  Object.assign(task,{agentId:'new',status:'Blocked'})
  assert.equal(teamRank([task]).xp,100)
  assert.equal(agentRank([task],'former').xp,100)
  assert.equal(agentRank([task],'new').xp,0)
  contribute(task,'new')
  finishCredits(task)
  task.status='Done'
  assert.equal(task.credits.length,2)
  assert.equal(teamRank([task]).xp,100)
  assert.equal(agentRank([task],'new').xp,100)
  task.status='Working'
  contribute(task,'new')
  contribute(task,'partner')
  assert.equal(teamRank([task]).shared,0)
  finishCredits(task)
  task.status='Done'
  const restored=JSON.parse(JSON.stringify([task]))
  assert.equal(teamRank(restored).xp,150)
  assert.equal(agentRank(restored,'new').xp,150)
  assert.equal(agentRank(restored,'former').xp,100)
  assert.equal(agentRank(restored,'partner').xp,150)
})

test('duplicate rows, repeated credits and empty entries cannot inflate XP',()=>{
  const done=joint('one')
  const tasks=[null,solo('one'),done,done,{...solo('two'),credits:[null,{}, {agentId:'',shared:true}]},
    {...solo('three'),credits:[]},{...solo('four'),credits:[{agentId:'B',shared:'false'}]}]
  const before=structuredClone(tasks)
  assert.equal(teamRank(tasks).xp,250)
  assert.equal(agentRank(tasks,'A').xp,150)
  assert.deepEqual(tasks,before)
})

test('ranks keep advancing with a useful next title after the last named level',()=>{
  const tasks=Array.from({length:30},(_,i)=>solo(String(i)))
  const rank=teamRank(tasks)
  assert.equal(rank.level,11)
  assert.equal(rank.progress,0)
  assert.notEqual(rank.title,rank.nextTitle)
  const later=teamRank([...tasks,joint('more'),joint('again')])
  assert.equal(rank.nextTitle,later.title)
})
