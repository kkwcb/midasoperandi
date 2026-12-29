// Synthetic fragments only. Never put a live secret in a test fixture.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync,readFileSync,rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Engine } from '../server/engine.mjs'
import { buildPrompt } from '../server/prompt.mjs'
import { looksPrivate } from '../server/private-text.mjs'

const fragment='z'.repeat(30)
const sample='ghp_'+fragment

test('common key pastes are recognized without blocking ordinary assignments or public names',()=>{
  const examples=[sample,'github_pat_'+fragment,'Bearer '+fragment,'sk-proj-'+fragment,
    'X_BEARER_TOKEN='+fragment,'POLYMARKET_SECRET_KEY="'+fragment+'="','-----BEGIN '+'PRIVATE KEY-----']
  for(const text of examples)assert(looksPrivate('Please use '+text+' here.'))
  for(const text of ['Read a press release','Check @types/node','What is a bearer token?',
    'Draft a checklist to rotate GITHUB_TOKEN','POLYMARKET_KEY_ID=EXAMPLE',null])assert(!looksPrivate(text))
})

test('pastes outside Integrations are rejected before persistence, prompts or provider traffic',async t=>{
  const directory=mkdtempSync(join(tmpdir(),'subrosa-private-input-'))
  let runs=0
  const engine=new Engine({directory,probe:async()=>({available:true}),
    run:async()=>{runs++},watchOptions:{read:async()=>{runs++}}})
  t.after(()=>{engine.close();rmSync(directory,{recursive:true,force:true})})
  const {state:{agents:[{id:agentId}]}}=await engine.request('get')
  const file=join(directory,'team.json')
  const before=readFileSync(file,'utf8')
  for(const [action,props] of [
    ['message',{text:sample}],['standup',{text:sample}],['assign',{title:sample}],['remember',{text:sample}],
    ['edit',{name:'Test',avatar:'1',color:'#aabbcc',role:sample,temperament:'calm'}],
    ['watchStart',{query:sample,every:3600,kind:'codex',confirmUsage:true}],
    ['watchStart',{query:sample,every:900,kind:'weather'}],
  ]){
    await assert.rejects(engine.request(action,{agentId,...props}),error=>
      error.message.includes('Manage integrations')&&!error.message.includes(fragment),action)
  }
  assert.equal(runs,0)
  assert.equal(readFileSync(file,'utf8'),before)
  const data=structuredClone(engine.store.data)
  data.agents[0].memory.push({text:sample})
  data.standup.push({agentId,text:sample})
  data.agents[0].messages.push({from:'agent',text:sample})
  const prompt=buildPrompt(data,{agentId,kind:'message',text:'Check in.'},false)
  assert(!prompt.includes(fragment))
  assert(prompt.includes('Possible credential omitted'))
  assert.equal(data.agents[0].memory.at(-1).text,sample)
})
