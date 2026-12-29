import test from 'node:test'
import assert from 'node:assert/strict'
import { createOllama } from '../server/ollama.mjs'

const origin = 'http://127.0.0.1:11434/api/'
const model = { name:'example/model:2b-q4_K_M', digest:'a'.repeat(64) }
const other = 'b'.repeat(64)
const secret = 'github_pat_' + 'x'.repeat(36)
const question = { ...model, text:'  Give one example.\nKeep it short.  ' }
const show = { capabilities:['completion', 'tools', 'vision', 'thinking'] }
const reply = { done:true, done_reason:'stop', message:{ role:'assistant', content:'  Answer.\n', thinking:'Hidden' } }

// The injected transport is the only data source. Fail if any request bypasses it.
test.beforeEach(t => {
  const stray = t.mock.method(globalThis, 'fetch', async () => { throw Error('Unexpected fetch') })
  t.after(() => assert.equal(stray.mock.callCount(), 0))
})

function setup(overrides = {}) {
  const fixtures = { tags:{ models:[model] }, show, chat:reply, ...overrides }
  const calls = []
  const api = createOllama({ fetchImpl:async (url, init) => {
    const path = String(url).slice(origin.length)
    calls.push({ url:String(url), ...init, body:init.body && JSON.parse(init.body) })
    const data = fixtures[path]
    return typeof data === 'function' ? data(init) : Response.json(data)
  } })
  return { ...api, calls }
}

test('only local text candidates with valid normalized digests and safe names reach the picker', async () => {
  const valid = { ...model, model:model.name, size:100, details:{ family:'llama', format:'gguf' }, extra:'Hidden' }
  const tags = { models:[
    valid, valid, { name:'sample', digest:'sha256:' + other.toUpperCase(), capabilities:['completion'] },
    null, {}, { ...model, name:null }, { ...model, name:'mismatch', model:'other' },
    ...['a:cloud', 'a:7b-cloud', 'Remote/alias', 'model:local', 'x:local:local', secret, 'localhost:11434',
      'https://example.test', '../other', 'a..b', 'file:/x', 'a/b/c', 'a//b', ' model', 'a b', 'a@b',
      'name\n', 'a'.repeat(64), 'nom\u202Ee', 'bge-large', 'qwen3-embedding:8b', 'nomic-embed-text',
      'mxbai-rerank-large', 'embeddinggemma:latest'].map(name => ({ ...model, name })),
    ...[
      { remote_host:'untrusted' }, { remote_model:'alias' }, { remote:true }, { cloud:true },
      { size:0 }, { size:-1 }, { size:'123' }, { capabilities:['embedding'] }, { capabilities:'completion' },
      { details:{ parent_model:'large:cloud' } }, { details:{ families:['bert'] } },
      { details:{ remote_model:'other' } }, { digest:'123' }, { digest:secret }, { digest:null },
    ].map((fields, i) => ({ ...model, name:'bad' + i, ...fields })),
  ] }
  const d = setup({ tags })
  assert.deepEqual(await d.list(), [model, { name:'sample', digest:other }])
  assert.equal(d.calls.length, 1)
  assert.equal(d.calls[0].url, origin + 'tags')
  assert.equal(d.calls[0].method, 'GET')
  assert.equal(d.calls[0].body, undefined)
})

test('ambiguous default tags, remote aliases and case collisions are omitted before the 64-model limit', async () => {
  const entries = Array.from({ length:70 }, (_, i) => ({ ...model, name:'item-' + i }))
  const tags = { models:[...entries,
    { ...entries[0], name:'item-0:latest', digest:other },
    { ...entries[1], name:'ITEM-1', digest:other },
    { ...entries[2], remote_host:'private' },
  ] }
  assert.deepEqual(await setup({ tags }).list(), entries.slice(3, 67))
})

test('a consultation checks the selected model and sends exactly one user message plus a fixed instruction', async () => {
  const d = setup(), progress = []
  const content = await d.ask({
    ...question, onProgress:entry => progress.push(entry), history:['Hidden'], tools:['Hidden'],
    url:'https://example.test', workspace:'Hidden', credentials:'Hidden', files:['Hidden'],
  })
  assert.equal(content, 'Answer.')
  assert.deepEqual(progress, ['Checking local model', 'Waiting for local reply'])
  assert.deepEqual(d.calls.map(call => call.url), ['tags', 'show', 'chat'].map(path => origin + path))
  assert.deepEqual(d.calls.map(call => call.method), ['GET', 'POST', 'POST'])
  const selected = model.name + ':local'
  assert.deepEqual(d.calls[1].body, { model:selected })
  const chat = d.calls[2].body
  assert.deepEqual(chat, {
    model:selected, stream:false, think:false, options:{ num_predict:1536 },
    messages:[{ role:'system', content:chat.messages[0].content }, { role:'user', content:question.text }],
  })
  assert.match(chat.messages[0].content, /plain text/)
  assert.doesNotMatch(JSON.stringify(d.calls), /Hidden|example\.test/)
  for (const call of d.calls) {
    assert.equal(call.credentials, 'omit')
    assert.equal(call.cache, 'no-store')
    assert.equal(call.redirect, 'error')
    assert.ok(call.signal instanceof AbortSignal)
    assert.deepEqual(call.headers, call.method === 'GET' ? { Accept:'application/json' } :
      { Accept:'application/json', 'Content-Type':'application/json' })
  }
  await d.ask({ ...model, text:'Another question' })
  assert.equal(d.calls[5].body.messages[0].content, chat.messages[0].content)
  assert.equal(d.calls[5].body.messages.length, 2)
  assert.doesNotMatch(JSON.stringify(d.calls[5]), /Give one example/)
})

test('an untagged installed name gets an explicit default tag and local source without retries', async () => {
  const untagged = { ...model, name:'example' }
  const d = setup({ tags:{ models:[untagged] }, chat:{ ...reply, model:'example:latest' } })
  await d.ask({ ...question, ...untagged })
  assert.deepEqual(d.calls.slice(1).map(c => c.body.model), ['example:latest:local', 'example:latest:local'])
})

test('bad selections, oversized questions and recognizable keys are rejected before contacting the daemon', async () => {
  const d = setup()
  for (const params of [
    { name:'example:cloud' }, { name:secret }, { digest:'short' }, { digest:123 }, { name:null },
    { text:' \t' }, { text:null }, { text:secret }, { text:'x'.repeat(8001) }, { text:'a\0b' }, { text:'a\u202Eb' },
  ]) await assert.rejects(d.ask({ ...question, ...params }), err => !err.message.includes(secret))
  assert.deepEqual(d.calls, [])
})

test('a changed or removed installation blocks the question before show and chat', async () => {
  for (const models of [[], [{ ...model, digest:other }], [{ ...model, name:'other:latest' }], [{ ...model, cloud:true }]]) {
    const d = setup({ tags:{ models } })
    await assert.rejects(d.ask(question), /refresh/i)
    assert.equal(d.calls.length, 1)
    assert.equal(d.calls[0].body, undefined)
  }
})

test('unverified capabilities, cloud details or embedded messages stop the request before the user text leaves', async () => {
  for (const fields of [
    { remote_model:'alias' }, { remote_host:'untrusted' }, { model:'other:cloud' }, { name:'model:cloud' }, { digest:other },
    { model_info:{ remote_host:'untrusted' } }, { details:{ parent_model:'other:cloud' } },
    { capabilities:undefined }, { capabilities:['embedding'] }, { capabilities:'completion' },
    { messages:[{ role:'user', content:'Example' }] }, { messages:{} },
    { modelfile:'FROM model:12b-cloud' }, { modelfile:'FROM local\nMESSAGE user Hello' },
  ]) {
    const d = setup({ show:{ ...show, ...fields } })
    await assert.rejects(d.ask(question), /installed local/i)
    assert.equal(d.calls.length, 2)
    assert.doesNotMatch(JSON.stringify(d.calls), /Give one example/)
  }
})

test('answers cannot expose a tool response, inline thinking, malformed text, model mismatch or possible keys', async () => {
  for (const fields of [
    { done:false }, { done_reason:'length' }, { remote_host:'private' }, { remote_model:'alias' },
    { model:'different:local' }, { digest:other }, { error:secret }, { tool_calls:[{}] },
    ...[
      { role:'tool' }, { tool_calls:[{ arguments:secret }] }, { function_call:{} },
      ...['', ' ', '<think>Hidden</think>Answer', '<analysis>Hidden', '<tool_call>tool', '<|channel|>analysis',
        secret, 'x'.repeat(8001), '\u0000', 'a\u202Eb', 12, {}].map(content => ({ content })),
    ].map(extra => ({ message:{ ...reply.message, ...extra } })),
  ]) {
    const d = setup({ chat:{ ...reply, ...fields } })
    await assert.rejects(d.ask(question), err => !/Hidden|private|github_pat_/.test(err.message))
  }
})

test('HTTP and parser failures have fixed messages and never relay diagnostics or follow redirects', async () => {
  for (const tags of [
    () => { throw Error(secret) }, () => new Response(secret, { status:500 }),
    () => Response.redirect('https://example.test'), () => new Response(secret),
    () => new Response(new Uint8Array([0xff, 0xfe])), () => Response.json({ error:secret }),
    () => Response.json({ models:null }), () => Response.json([]),
    () => Object.defineProperty(Response.json({ models:[model] }), 'redirected', { value:true }),
  ]) {
    const d = setup({ tags })
    await assert.rejects(d.list(), err => /Ollama/.test(err.message) && !err.message.includes(secret))
    assert.equal(d.calls.length, 1)
  }
})

test('oversized declared and decoded responses cancel the stream at every stage', async () => {
  for (const [path, limit] of [['tags', 1024 * 1024], ['show', 4 * 1024 * 1024], ['chat', 128 * 1024]]) {
    for (const declared of [false, true]) {
      let canceled = false
      const d = setup({ [path]:() => new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(limit))
          controller.enqueue(new Uint8Array(1))
        },
        cancel() { canceled = true },
      }), { headers:{ 'content-length':String(declared ? limit + 1 : 1) } }) })
      await assert.rejects(d.ask(question), /Ollama/)
      assert.equal(canceled, true)
    }
  }
})

test('an external abort prevents dispatch and cancels a pending fetch or response stream', async () => {
  const controller = new AbortController()
  controller.abort(Error(secret))
  const d = setup()
  await assert.rejects(d.ask({ ...question, signal:controller.signal }), /canceled/)
  await assert.rejects(d.list({ signal:controller.signal }), /canceled/)
  assert.equal(d.calls.length, 0)
  for (const streaming of [false, true]) {
    const stop = new AbortController(), waiting = Promise.withResolvers()
    let canceled = false
    const pending = setup({ chat:() => {
      if (!streaming) {
        waiting.resolve()
        return new Promise(() => {})
      }
      return new Response(new ReadableStream({
        pull() { waiting.resolve() },
        cancel() { canceled = true },
      }, { highWaterMark:0 }))
    } })
    const result = pending.ask({ ...question, signal:stop.signal })
    await waiting.promise
    stop.abort(Error(secret))
    await assert.rejects(result, { message:'Ollama request canceled.' })
    assert.equal(pending.calls.at(-1).signal.aborted, true)
    if (streaming) assert.equal(canceled, true)
  }
})

test('cancellation or a failing progress callback between checks prevents sending the question', async () => {
  for (const fail of [true, false]) {
    const d = setup(), controller = new AbortController()
    await assert.rejects(d.ask({ ...question, signal:controller.signal, onProgress:() => {
      if (d.calls.length !== 2) return
      if (fail) throw Error(secret)
      controller.abort(Error(secret))
    } }), { message:fail ? 'Ollama request stopped.' : 'Ollama request canceled.' })
    assert.equal(d.calls.length, 2)
    assert.doesNotMatch(JSON.stringify(d.calls), /Give one example/)
  }
})

test('a deterministic chat deadline terminates an unresponsive model without a retry', async t => {
  const deadlines = []
  t.mock.method(AbortSignal, 'timeout', ms => {
    const controller = new AbortController()
    deadlines.push({ controller, ms })
    return controller.signal
  })
  const d = setup({ chat:() => {
    deadlines.at(-1).controller.abort(Error(secret))
    return new Promise(() => {})
  } })
  await assert.rejects(d.ask(question), /timed out/)
  assert.deepEqual(deadlines.map(item => item.ms), [10000, 10000, 120000])
  assert.equal(d.calls.length, 3)
})
