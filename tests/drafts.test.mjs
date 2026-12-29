import test from 'node:test'
import assert from 'node:assert/strict'
import {types} from '../server/watch-types.mjs'
import {watchDraft} from '../src/watch-draft.js'

test('mission drafts retain numeric evidence and timestamps without including the source text',()=>{
  for(const kind of Object.keys(types)){
    const latest={metric:71.25,title:'source_text',value:'source_text',detail:'source_text',unit:'source_text',
      asOf:'2026-12-29T11:30:11-06:00',posts:[{text:'source_text'}]}
    const text=watchDraft({kind,latest,query:'source_text',error:'source_text',agentId:'source_text',alert:'above',threshold:70})
    if(kind==='reminder'){
      assert.equal(text,'')
      continue
    }
    assert(!text.includes('source_text'))
    assert(text.includes('The last check failed'))
    assert(text.includes('Do not browse'))
    if(kind==='weather'){
      assert.match(text,/71.25 as of 2026-12-29 17:30 UTC/)
      assert.match(text,/70 or above/)
    }
    if(kind==='fx')assert(!text.includes('UTC'))
    if(['x','bluesky','codex'].includes(kind))assert(!text.includes('71.25'))
  }
})

test('unknown sources, malformed values and nonnumeric thresholds never create instructions',()=>{
  assert.equal(watchDraft({kind:'constructor'}),'')
  assert.equal(watchDraft({kind:'__proto__'}),'')
  const value=watchDraft({kind:'stock',latest:{metric:15,unit:'USD',asOf:'hidden_date'},alert:'above',threshold:'hidden_value'})
  assert(value.includes('15 USD')&&!value.includes('hidden'))
  assert(!watchDraft({kind:'stock',latest:{metric:'untrusted'}}).includes('untrusted'))
})
