import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Engine } from '../server/engine.mjs'
import { saveBackup } from '../server/backup.mjs'

function setup(t){
  const parent=mkdtempSync(join(tmpdir(),'Subrosa backup '))
  const directory=join(parent,'source')
  const probe=async()=>({available:true})
  const read=t.mock.fn(async()=>{throw Error('Unexpected watch')})
  const run=t.mock.fn(async()=>{throw Error('Unexpected job')})
  const opts={directory,probe,run,watchOptions:{read}}
  const engine=new Engine(opts)
  t.after(()=>{
    engine.close()
    rmSync(parent,{recursive:true,force:true})
    assert.equal(read.mock.callCount()+run.mock.callCount(),0)
  })
  return {engine,opts,directory,parent}
}

test('a private backup starts detached and keeps the live grants and queue untouched',async t=>{
  const {engine,opts,directory,parent}=setup(t)
  const {state:{agents}}=await engine.request('get')
  const agentId=agents[0].id
  const {store}=engine
  writeFileSync(join(store.workspace,'work.md'),'workspace-only')
  writeFileSync(join(directory,'x-bearer.txt'),'file-only')
  await engine.request('watchStart',{kind:'pulse',agentId,every:15})
  await engine.request('watchStart',{kind:'codex',agentId,every:3600,confirmUsage:true,query:'Briefing'})
  await engine.request('settings',{write:true})
  await engine.request('assign',{agentId,title:'Pending mission'})
  engine.change(data=>{
    data.jobs[0].approvedChange='transient'
    data.tasks.push({...structuredClone(data.tasks[0]),id:'permission',status:'Permission',
      permissionId:'temporary',permissionRequest:'operation'})
    data.watches[0].authorization='vault'
    data.agents[0].memory.push({id:'a',text:'Saved note'})
    data.unsupportedWatches=[{kind:'unsupported'}]
    data.futurePrivateField='not-in-backup'
  })
  const before=structuredClone(store.data)
  const liveFiles=()=>['watch-permissions.json','team.json'].map(file=>readFileSync(join(directory,file),'utf8'))
  const original=liveFiles()
  const {folder,omitted}=saveBackup(store,parent)
  assert.equal(omitted,1)
  const dest=join(parent,folder)
  const file=join(dest,'team.json')
  assert.deepEqual(readdirSync(dest).sort(),['RESTORE.txt','team.json'])
  const text=readFileSync(file,'utf8')
  assert.doesNotMatch(text,/file-only|workspace-only|transient|temporary|not-in-backup|grantId|authorization/)
  assert.notEqual(saveBackup(store,parent).folder,folder)
  assert.equal(readFileSync(file,'utf8'),text)
  assert.deepEqual(store.data,before)
  assert.deepEqual(liveFiles(),original)
  if(process.platform!=='win32'){
    assert.equal(statSync(dest).mode&0o077,0)
    assert.equal(statSync(file).mode&0o077,0)
  }
  const restored=new Engine({...opts,directory:dest})
  try{
    const {state}=await restored.request('get')
    restored.desk.tick()
    assert(!state.write&&state.hideFinances)
    assert.equal(state.agents[0].memory[0].text,'Saved note')
    assert.equal(state.watches.length,2)
    assert(state.watches.every(w=>w.needsConsent&&w.paused&&!w.running&&w.nextAt===0))
    assert.equal(state.queue.length,0)
    assert.equal(state.tasks.length,2)
    assert(state.tasks.every(task=>task.status==='Blocked'&&!task.permissionId&&!task.permissionRequest))
    assert.equal(state.agents[0].currentJobId,'')
    assert.deepEqual(readdirSync(restored.store.workspace),[])
  }finally{restored.close()}
})

test('backup refuses the live team, workspace and links pointing into them',t=>{
  const {parent,directory,engine:{store}}=setup(t)
  const alias=join(parent,'alias')
  symlinkSync(store.workspace,alias,process.platform==='win32'?'junction':'dir')
  for(const destination of [directory,store.workspace,alias])
    assert.throws(()=>saveBackup(store,destination),/outside the team/)
  assert.deepEqual(readdirSync(store.workspace),[])
})

test('a linked workspace outside the team folder and its subdirectories stay off limits',t=>{
  const {parent,engine:{store}}=setup(t)
  const external=mkdtempSync(join(parent,'work-'))
  const child=mkdtempSync(join(external,'notes-'))
  rmSync(store.workspace,{recursive:true})
  symlinkSync(external,store.workspace,process.platform==='win32'?'junction':'dir')
  for(const directory of [external,child,store.workspace])
    assert.throws(()=>saveBackup(store,directory),/outside the team/)
  assert.deepEqual(readdirSync(child),[])
})
