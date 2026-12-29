import test from 'node:test'
import assert from 'node:assert/strict'
import {portraitEncoder,portraitDecoder} from '../server/portrait-stream.mjs'

const image=n=>'data:image/png;base64,'+String(n).repeat(200000)
const a={id:'a',avatar:image(1)},b={id:'b',avatar:'2'}
const snapshot=(agents=[a,b],archived=[])=>({id:'1',state:{agents,archived,other:'kept'},result:'test'})

test('electron snapshots reuse unmodified portraits across edits, archives and rehires',()=>{
  const encode=portraitEncoder(),decode=portraitDecoder()
  function roundtrip(message){
    const before=structuredClone(message)
    const wire=encode(message)
    assert.deepEqual(decode(structuredClone(wire)),before)
    assert.deepEqual(message,before)
    return wire
  }
  assert.equal(roundtrip(snapshot()).reused,undefined)
  const noState={id:'two',result:7}
  assert.equal(roundtrip(noState),noState)
  const changed={...a,avatar:image(3)}
  assert(JSON.stringify(roundtrip(snapshot([{...a,role:'new'},b]))).length<300)
  assert.deepEqual(roundtrip(snapshot([b],[a])).reused,['a'])
  assert.deepEqual(roundtrip(snapshot()).reused,['a'])
  assert.equal(roundtrip(snapshot([b,changed])).reused,undefined)
  assert.deepEqual(roundtrip(snapshot([changed,b])).reused,['a'])
  roundtrip(snapshot([b]))
  assert.equal(roundtrip(snapshot([changed,b])).reused,undefined)
  roundtrip(snapshot([{...changed,avatar:'3'},b]))
  assert.equal(roundtrip(snapshot([changed,b])).reused,undefined)
})

test('an explicit refresh always rebuilds the window portrait cache from scratch',()=>{
  const encode=portraitEncoder(),decode=portraitDecoder()
  encode(snapshot())
  assert.throws(()=>decode(encode(snapshot())),/Missing portrait/)
  const full=encode(snapshot(),true)
  assert.equal(full.reused,undefined)
  assert.deepEqual(decode(full),snapshot())
  assert.deepEqual(decode(encode(snapshot())),snapshot())
})
