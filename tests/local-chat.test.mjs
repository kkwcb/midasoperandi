import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as wait} from 'node:timers/promises'
import {Engine} from '../server/engine.mjs'

const model={name:'local-test:small',digest:'c'.repeat(64)}
const text='A standalone question'
async function until(test){
  for(let i=0;i<200;i++){
    if(test())return
    await wait(5)
  }
  assert.fail('The local job did not reach its expected state')
}
async function fixture(t,overrides={}){
  const directory=mkdtempSync(join(tmpdir(),'subrosa-local-'))
  const cli=[],local=[],events=[]
  const engine=new Engine({directory,send:event=>events.push(event),
    probe:async()=>({available:false,detail:'CLI unavailable'}),
    run:async({prompt})=>{
      cli.push(prompt)
      return {reply:'Reviewed',memory:'',handoffTo:'',handoffNote:''}
    },
    localAI:{
      list:async()=>[{...model,unused:'Internal data'}],
      ask:async input=>{local.push(input);return 'Answer from test model'},
    },
    ...overrides})
  t.after(()=>{engine.close();rmSync(directory,{recursive:true,force:true})})
  const request=engine.request.bind(engine)
  const {state}=await request('get')
  const agentId=state.agents[0].id
  const ask=props=>request('askLocal',{...model,text,agentId,...props})
  return {engine,initial:state,request,agentId,ask,events,local,cli,
    read:()=>JSON.parse(readFileSync(join(directory,'team.json'),'utf8')),
    idle:()=>until(()=>!engine.active&&!engine.snapshot().queue.length)}
}

test('local questions require a fresh, explicit model choice and work without a signed-in CLI',async t=>{
  const {engine,initial,request,ask,idle,read,events,local,cli}=await fixture(t)
  assert(initial.localAI)
  await assert.rejects(ask(),/installed model/)
  const {result}=await request('localModels')
  assert.deepEqual(result,[model])
  result[0].digest='changed'
  await assert.rejects(ask({digest:'changed'}),/installed model/)
  await assert.rejects(ask({name:'missing'}),/installed model/)
  await assert.rejects(ask({text:' '}),/required/)
  await assert.rejects(ask({text:'x'.repeat(2001)}),/2000/)
  await assert.rejects(ask({text:'ghp_'+'a'.repeat(30)}),/credential/)
  assert.equal(local.length,0)
  const {state}=await ask()
  assert.equal(state.queue.length,1)
  await idle()
  assert.equal(cli.length,0)
  assert.equal(local.length,1)
  assert.deepEqual(Object.keys(local[0]).sort(),['digest','name','onProgress','signal','text'])
  assert.equal(local[0].text,text)
  assert.deepEqual(engine.snapshot().codex,initial.codex)
  const data=read()
  assert(data.agents[0].messages.slice(-2).every(m=>m.localOnly&&m.via==='ollama'))
  assert.equal(data.agents[0].messages.at(-1).text,'Answer from test model')
  assert.deepEqual(data.agents[0].memory,initial.agents[0].memory)
  assert(!JSON.stringify(data).includes(model.digest))
  assert.equal(events.at(-1).notice.kind,'chat')
  assert(!JSON.stringify(events.at(-1).notice).includes(text))
})

test('a local exchange and Codex keep separate context even when queued on the same agent',async t=>{
  const {request,ask,agentId,idle,local,cli}=await fixture(t,{probe:async()=>({available:true})})
  await request('remember',{agentId,text:'A private note'})
  await request('localModels')
  await ask()
  await request('message',{agentId,text:'New conversation'})
  await idle()
  assert.equal(cli.length,1)
  assert.equal(local.length,1)
  assert(!JSON.stringify(local).includes('private note'))
  assert(!JSON.stringify(local).includes('New conversation'))
  assert(!cli[0].includes(text)&&!cli[0].includes('Answer from test model'))
  assert(cli[0].includes('A private note')&&cli[0].includes('New conversation'))
})

for(const action of ['stop','terminate','close'])test('local replies cannot escape '+action,async t=>{
  let signal,finish
  const {engine,request,ask,agentId,read,cli}=await fixture(t,{
    localAI:{list:async()=>[model],ask:async input=>{
      signal=input.signal
      return new Promise(resolve=>finish=resolve)
    }}
  })
  await request('localModels')
  const {result:jobId}=await ask()
  await until(()=>!!signal)
  if(action==='close')engine.close()
  else await request(action,{agentId,jobId})
  assert(signal.aborted)
  finish('Obsolete answer')
  await until(()=>!engine.active)
  assert(!JSON.stringify(read()).includes('Obsolete answer'))
  assert.equal(cli.length,0)
})

test('local failures do not fall back or change CLI diagnostics',async t=>{
  const {engine,request,ask,initial,idle,cli}=await fixture(t,{probe:async()=>({available:true}),
    localAI:{list:async()=>[model],ask:async()=>{throw Error('Local model changed. Check Ollama.')}}})
  await request('localModels')
  await ask()
  await idle()
  assert.equal(cli.length,0)
  assert.deepEqual(engine.snapshot().codex,initial.codex)
  assert.match(engine.snapshot().agents[0].messages.at(-1).text,/Check Ollama/)
})

test('no local discovery or prompts during training',async t=>{
  const {request,ask,initial,local}=await fixture(t,{probe:async()=>({available:true,training:true})})
  assert.equal(initial.localAI,false)
  await assert.rejects(request('localModels'),/unavailable/)
  await assert.rejects(ask(),/unavailable/)
  assert.equal(local.length,0)
})
