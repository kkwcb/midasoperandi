import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {openStore, recruit} from '../server/store.mjs'
import {saveBackup} from '../server/backup.mjs'
import {MeetingDesk} from '../server/meeting.mjs'
import {act, complete} from '../server/team.mjs'

// Use the real command writers with local notes and synthetic reports.
// No engine, scheduler, provider or credentials are needed.
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(),'subrosa-meeting-store-'))
  const directory = join(root,'team')
  const file = join(directory,'team.json')
  const network = t.mock.method(globalThis,'fetch',async()=>{throw Error('Unexpected network call')})
  t.after(()=>{
    rmSync(root,{recursive:true,force:true})
    assert.equal(network.mock.callCount(),0)
  })
  const store = openStore(directory)
  const {data} = store
  const codex = {available:true,training:true}
  const desk = new MeetingDesk({store,codex,change:fn=>fn(data)})
  const ids = data.agents.map(a=>a.id)
  function command(action,p={}) {
    const m = data.meeting
    return desk.command(action,{
      id:m?.id,previousId:m?.id,round:m?.rounds.length,planId:m?.planId,
      notesOnly:true,invitees:ids.slice(0,3),workspaceWrite:false,...p
    })
  }
  function reopen() {
    store.save(data)
    const loaded = openStore(directory).data
    assert.deepEqual(loaded,JSON.parse(JSON.stringify(data)))
    return loaded
  }
  function rejected(cases) {
    for(const [name,mutate] of Object.entries(cases)){
      const copy = structuredClone(data)
      mutate(copy,copy.meeting)
      const bytes = Buffer.from(JSON.stringify(copy))
      writeFileSync(file,bytes)
      assert.throws(()=>openStore(directory),/damaged/i,name)
      assert.deepEqual(readFileSync(file),bytes,name)
    }
  }
  function finish(reply='Reviewed.') {
    while(data.jobs.length)complete(data,codex,data.jobs.shift(),{
      reply,memory:'',handoffTo:'',handoffNote:'',permissionRequest:''
    })
  }
  function discussion() {
    command('meetingCall')
    command('meetingPresent',{text:'Review the project.'})
    const {answers} = data.meeting.rounds[0]
    for(const {id:agentId,name} of data.agents.slice(0,3))
      answers.push({agentId,name,status:'stopped',text:''})
    Object.assign(answers[0],{status:'done',text:'Test a prototype.',suggestion:'Tester',at:Date.now()})
    Object.assign(answers[1],{status:'failed',text:'No usable feedback received.',at:Date.now()})
  }
  function project(brief) {
    discussion()
    command('meetingPlan',{brief,roles:ids.slice(0,2).map((agentId,i)=>({agentId,role:['Writer','Editor'][i]}))})
    const tasks = command('meetingDispatch')
    finish('R'.repeat(5200))
    const summaryId = command('meetingCombine',{agentId:ids[1]})
    return {tasks,summaryId}
  }
  return {root,directory,file,store,data,ids,command,finish,reopen,rejected,discussion,project,
    team:(action,p)=>act(data,codex,action,p)}
}

test('teams without planning records still load and migrate without altering source bytes',t=>{
  const {file,directory,data} = fixture(t)
  for (const version of [1,2,3]) {
    const record = {...data,version}
    if(version===1){delete record.archived;delete record.traderId}
    const bytes = JSON.stringify(record)
    writeFileSync(file,bytes)
    assert.equal(openStore(directory).data.version,3)
    assert.equal(readFileSync(file,'utf8'),bytes)
  }
})

test('empty meetings, notes, interrupted feedback, renamed and terminated participants survive recovery',t=>{
  const {directory,file,reopen,command,discussion,data,ids,team} = fixture(t)
  command('meetingCall')
  assert.equal(reopen().meeting.phase,'gathering')
  command('meetingEnd')
  assert.equal(reopen().meeting.phase,'ended')
  discussion()
  command('meetingPresent',{text:'A follow-up note.'})
  data.agents[0].name='Renamed'
  team('terminate',{agentId:ids[2]})
  const {rounds} = reopen().meeting
  assert.notEqual(rounds[0].answers[0].name,data.agents[0].name)
  assert.equal(rounds[0].answers[2].status,'stopped')
  assert.deepEqual(rounds[1].answers,[])
  command('meetingPlan',{roles:[{agentId:ids[0],role:'Analyst'}]})
  command('meetingPlan',{brief:'Revised objective',roles:[{agentId:ids[1],role:'Reviewer'}]})
  team('terminate',{agentId:ids[1]})
  assert.equal(reopen().meeting.phase,'planned')
  renameSync(file,file+'.tmp')
  const recovery = openStore(directory)
  assert.ok(recovery.recovered)
  assert.deepEqual(recovery.data.meeting,data.meeting)
})

test('backups retain the edited goal and frozen reports across later handoffs, termination and interrupted work',t=>{
  const {root,store,data,ids,command,project,team,reopen} = fixture(t)
  command('meetingCall')
  command('meetingPresent',{text:'Previous meeting'})
  command('meetingEnd')
  const {tasks,summaryId} = project('Review the revised design.')
  const summary = data.tasks.find(row=>row.id===summaryId)
  assert.equal(summary.project.goal,data.meeting.brief)
  assert.equal(summary.project.inputs[0].result.length,5000)
  team('handoff',{taskId:tasks[0],agentId:ids[3]})
  team('terminate',{agentId:ids[0]})
  reopen()
  const {folder} = saveBackup(store,root)
  const copy = openStore(join(root,folder)).data
  assert.deepEqual(copy.meeting,data.meeting)
  assert.deepEqual(copy.meetingHistory,data.meetingHistory)
  assert.deepEqual(copy.jobs,[])
  assert.equal(copy.tasks.find(t=>t.id===tasks[0]).status,'Blocked')
  assert.deepEqual(copy.tasks.find(t=>t.id===summaryId).project,summary.project)
})

test('archived projects still validate after their meeting rolls out of history',t=>{
  const {data,project,command,finish,team,reopen,rejected} = fixture(t)
  const {tasks} = project()
  finish()
  team('retry',{taskId:tasks[0]})
  finish('A newer report.')
  for(let i=0;i<14;i++){
    command('meetingCall')
    command('meetingPresent',{text:'Local note '+i})
    command('meetingEnd')
  }
  const loaded = reopen()
  assert.equal(loaded.meetingHistory.length,12)
  assert.ok(loaded.meetingHistory.every(m=>m.id!==data.tasks[0].project.id))
  rejected({
    missingSource:d=>d.tasks.pop(),
    forgedRole:d=>{d.tasks[0].project.inputs[0].role='Different'},
    duplicateHistory:d=>{d.meetingHistory[2]=d.meetingHistory[1]},
    historyLimit:d=>d.meetingHistory.push({}),
    liveHistory:d=>{d.meetingHistory[0].phase='discussion';delete d.meetingHistory[0].endedAt},
  })
})

test('legacy names, irregular IDs and report excerpts retain their original bytes and whitespace',t=>{
  const {data,ids,project,finish,reopen} = fixture(t)
  const oldName = 'The original executive assistant to the director'
  data.agents[0].name = oldName
  data.agents[0].id = ids[0] = ' old-agent-'+'x'.repeat(140)+' '
  const {tasks,summaryId} = project()
  finish()
  data.agents[0].name = 'Renamed'
  const original = data.tasks.find(task=>task.id===tasks[0])
  const {inputs} = data.tasks.find(task=>task.id===summaryId).project
  original.id = data.meeting.roles[0].taskId = inputs[0].id = ' old-task-'+'x'.repeat(140)+' '
  inputs[0].result = ' '.repeat(5000)
  inputs[1].result = (' '.repeat(4998)+'🚀').slice(0,4999)+'…'
  assert.equal(reopen().meeting.rounds[0].answers[0].name,oldName)
})

test('up to eight participants, twelve rounds and full-length project inputs remain readable',t=>{
  const {data,command,finish,reopen} = fixture(t)
  while(data.agents.length<8)data.agents.push(recruit({name:'Agent '+data.agents.length}))
  const invitees = data.agents.map(a=>a.id)
  command('meetingCall',{invitees})
  for(let i=0;i<12;i++){
    command('meetingPresent',{text:'Q'.repeat(2000)})
    data.meeting.rounds.at(-1).answers = data.agents.map(({id:agentId,name})=>({
      agentId,name,status:'done',text:'A'.repeat(3500),suggestion:'S'.repeat(80),at:Date.now()
    }))
  }
  command('meetingPlan',{brief:'B'.repeat(2000),roles:invitees.map(agentId=>({
    agentId,role:'T'.repeat(80),instruction:'I'.repeat(600)
  }))})
  command('meetingDispatch')
  assert.equal(reopen().tasks.length,8)
  finish('R'.repeat(5000))
  command('meetingCombine',{agentId:invitees[0]})
  assert.equal(reopen().tasks[0].project.inputs.length,8)
})

test('malformed sessions and presentation-only statuses never enter a reopened team',t=>{
  const {discussion,rejected} = fixture(t)
  discussion()
  rejected({
    meeting:d=>{d.meeting=[]},
    history:d=>{d.meetingHistory={}},
    phase:(_,m)=>{m.phase='unknown'},
    ended:(_,m)=>{m.phase='ended'},
    created:(_,m)=>{m.createdAt='today'},
    invitees:(_,m)=>{m.invitees=[]},
    duplicate:(_,m)=>{m.invitees[0]=m.invitees[1]},
    outsider:(_,m)=>{m.invitees[1]='unknown'},
    goal:(_,m)=>{m.goal='Different'},
    blankBrief:(_,m)=>{m.brief=' '},
    longBrief:(_,m)=>{m.brief='A'.repeat(2001)},
    roles:(_,m)=>{m.roles=null},
    rounds:(_,m)=>{m.rounds=Array(13).fill(m.rounds[0])},
    sameRound:(_,m)=>m.rounds.push(m.rounds[0]),
    speaker:(d,m)=>{m.rounds[0].answers[0].agentId=d.agents[3].id},
    duplicateSpeaker:(_,m)=>{m.rounds[0].answers[0]=m.rounds[0].answers[2]},
    feedback:(_,m)=>{m.rounds[0].answers[0].text='X'.repeat(3501)},
    suggestion:(_,m)=>{m.rounds[0].answers[0].suggestion='A'.repeat(81)},
    timestamp:(_,m)=>{delete m.rounds[0].answers[1].at},
    canceledText:(_,m)=>{m.rounds[0].answers[2].text='Unexpected'},
    queued:(_,m)=>{m.rounds[0].answers[2].status='queued'},
    working:(_,m)=>{m.rounds[0].answers[2].status='working'},
  })
})

test('invalid assignments, dangling or cyclic report sources and unexpected prompt fields are rejected intact',t=>{
  const {project,rejected} = fixture(t)
  project()
  rejected({
    missingPlan:(_,m)=>{delete m.planId},
    missingSource:d=>{delete d.tasks[2].project},
    invalidTask:d=>{d.tasks[1].project=null},
    sameParticipant:(_,m)=>{m.roles[1].agentId=m.roles[0].agentId},
    sameAssignment:(_,m)=>{m.roles[1].taskId=m.roles[0].taskId},
    wrongGoal:(_,m)=>{m.brief='Unexpected goal'},
    wrongRole:(_,m)=>{m.roles[0].role='Other'},
    longInstruction:(_,m)=>{m.roles[0].instruction='I'.repeat(601)},
    unrelated:d=>{d.tasks[1].project.id='another-project'},
    unexpectedField:d=>{d.tasks[2].project.permissionRequest='Unexpected'},
    missingSummary:(_,m)=>{delete m.summaryId},
    mixedSummary:(_,m)=>{m.summaryId=m.roles[1].taskId},
    recursive:d=>{d.tasks[0].project.inputs[0].id=d.tasks[0].id},
    repeatedSource:d=>{d.tasks[0].project.inputs[1]=d.tasks[0].project.inputs[0]},
    missingReport:d=>d.tasks[0].project.inputs.pop(),
    emptyReport:d=>{d.tasks[0].project.inputs[0].result=''},
    invalidReport:d=>{d.tasks[0].project.inputs[0].result={}},
    longReport:d=>{d.tasks[0].project.inputs[0].result='R'.repeat(5001)},
    nestedInput:d=>{d.tasks[0].project.inputs[0].inputs=[]},
  })
})
