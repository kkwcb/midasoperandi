import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate as turn } from 'node:timers/promises'
import { Engine } from '../server/engine.mjs'
import { watchPermissions } from '../server/watch-permissions.mjs'

const paid = { kind:'x', query:'sample', every:3600, confirmUsage:true }
const free = { kind:'stock', query:'AAPL', every:300 }
const reading = { title:'Fixture', value:'$25', detail:'Sample', source:'Fixture', metric:25, asOf:'2026-05-01T12:00:00Z' }
const fixture = { synthetic:true }

function setup(t, { credential = async () => fixture, provider = false } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'subrosa-check-'))
  const network = t.mock.method(globalThis, 'fetch', async () => { throw Error('Unexpected request') })
  const events = [], attempts = [], modelCalls = []
  let now = Date.parse(reading.asOf)
  const read = (w, signal) => {
    const pending = Promise.withResolvers()
    attempts.push({ ...pending, id:w.id, signal })
    return pending.promise
  }
  const options = {
    directory, probe:async () => ({ available:true }), send:event => events.push(event),
    run:async () => { modelCalls.push('unexpected'); throw Error('Unexpected model call') },
    watchOptions:{ clock:() => now, credential, read:provider ? undefined : read },
  }
  let engine = new Engine(options)
  const [owner, other] = engine.snapshot().agents.map(a => a.id)
  t.after(() => {
    try { engine.close() } finally { rmSync(directory, { recursive:true, force:true }) }
    assert.equal(network.mock.callCount(), 0)
    assert.deepEqual(modelCalls, [])
  })
  const request = (action, payload) => engine.request(action, payload)
  const start = async spec => (await request('watchStart', { agentId:owner, ...spec })).result
  const tick = (seconds = 0) => { now += seconds * 1000; engine.desk.tick() }
  const bytes = (name = 'team.json') => readFileSync(join(directory, name))
  const row = id => JSON.parse(bytes()).watches.find(w => w.id === id)
  const watch = id => engine.snapshot().watches.find(w => w.id === id)
  const restart = (seconds = 0) => {
    // Capture a hard exit before orderly shutdown can cancel a reservation.
    const files = ['team.json', 'watch-permissions.json'].map(name => [name, bytes(name)])
    engine.close()
    for (const [name, data] of files) writeFileSync(join(directory, name), data, { mode:0o600 })
    now += seconds * 1000
    engine = new Engine(options)
  }
  return { get engine() { return engine }, attempts, directory, events, owner, other, request, start,
    tick, bytes, row, watch, restart, now:() => now }
}

for (const remaining of [null, 2, 1]) {
  test('a crash during X records one interruption and requires approval with remaining ' + remaining, async t => {
    const d = setup(t)
    const id = await d.start({ ...paid, remaining })
    const at = d.now()
    d.tick()
    const pending = d.row(id)
    assert.equal(pending.reservedAt, at)
    assert.equal(d.watch(id).reservedAt, undefined)
    assert.equal(pending.remaining, remaining == null ? null : remaining - 1)
    assert.equal(watchPermissions(d.directory).has(pending), true)
    d.restart(7 * 86400)
    await d.request('get')
    d.tick()
    assert.equal(d.attempts.length, 1)
    const restored = d.row(id)
    assert.ok(restored.paused && restored.needsConsent && restored.unread)
    assert.equal(restored.reservedAt, undefined)
    assert.equal(restored.remaining, pending.remaining)
    assert.equal(restored.nextAt, 0)
    assert.equal(restored.checks, 1)
    assert.equal(restored.history.length, 1)
    const [entry] = restored.history
    assert.equal(entry.at, at)
    assert.equal(entry.agentId, d.owner)
    assert.match(entry.error, /X check interrupted.*Usage may apply/)
    assert.equal(entry.error, restored.error)
    assert.match(entry.reason, /interrupted.*paused/)
    assert.doesNotMatch(JSON.stringify(entry), /sample|synthetic/i)
    assert.equal(watchPermissions(d.directory).has(pending), false)
    assert.equal(d.events.filter(event => event.notice).length, 0)
    const committed = d.bytes()
    d.restart(86400)
    d.tick()
    assert.deepEqual(d.bytes(), committed)
    assert.deepEqual(d.watch(id).history, restored.history)
    assert.equal(d.attempts.length, 1)
    await assert.rejects(d.request('watchResume', { id }), /confirm/i)
    if (remaining === 1) {
      await assert.rejects(d.request('watchResume', { id, confirmUsage:true }), /limit/i)
    } else {
      await assert.rejects(d.request('watchRun', { id, confirmUsage:true }), /resume/i)
      await d.request('watchResume', { id, confirmUsage:true })
      d.tick()
      assert.equal(d.attempts.length, 2)
      d.attempts[1].resolve(reading)
      await turn()
      assert.equal(d.row(id).reservedAt, undefined)
      assert.equal(d.row(id).checks, 2)
      assert.equal(d.row(id).history[0].error, '')
    }
  })
}

test('a pending report and X read are both recovered once before the job queue can run', async t => {
  const d = setup(t)
  const x = await d.start(paid)
  const report = await d.start({ ...paid, kind:'codex', query:'Summarize the fixture.' })
  d.tick()
  assert.equal(d.engine.store.data.jobs.length, 1)
  d.restart()
  d.restart(86400)
  d.tick()
  for (const id of [x, report]) {
    const row = d.row(id)
    assert.ok(row.paused)
    assert.equal(row.history.length, 1)
    assert.match(row.history[0].error, /interrupted/i)
    assert.equal(watchPermissions(d.directory).has(row), false)
  }
  assert.deepEqual(d.engine.store.data.jobs, [])
  assert.equal(d.attempts.length, 1)
})

test('an interrupted capped public check keeps its next appointment and last good reading', async t => {
  const d = setup(t)
  const id = await d.start({ ...free, remaining:3, alert:'off' })
  d.tick()
  d.attempts[0].resolve(reading)
  await turn()
  d.tick(300)
  const due = d.row(id).nextAt
  d.restart(10)
  const w = d.row(id)
  assert.equal(w.remaining, 1)
  assert.equal(w.checks, 2)
  assert.equal(w.nextAt, due)
  assert.equal(w.paused, false)
  assert.equal(w.unread, false)
  assert.equal(w.history[0].alert, false)
  assert.match(w.history[0].error, /interrupted.*limit/i)
  assert.deepEqual(w.latest, reading)
  d.tick(289)
  assert.equal(d.attempts.length, 2)
  d.tick(1)
  assert.equal(d.attempts.length, 3)
  d.restart(86400)
  d.tick()
  assert.equal(d.attempts.length, 3)
  const final = d.row(id)
  assert.equal(final.checks, 3)
  assert.equal(final.remaining, 0)
  assert.equal(final.nextAt, 0)
  assert.equal(final.paused, true)
  assert.equal(final.history.length, 3)
})

for (const action of ['watchPause', 'watchPauseAll', 'watchAssign', 'watchRemove', 'terminate']) {
  test(action + ' cancels a pending X read without fabricating an interruption on restart', async t => {
    const d = setup(t)
    const id = await d.start({ ...paid, remaining:2 })
    d.tick()
    await d.request(action, { id, agentId:action === 'terminate' ? d.owner : d.other })
    assert.equal(d.attempts[0].signal.aborted, true)
    d.attempts[0].resolve(reading)
    await turn()
    assert.equal(d.row(id)?.reservedAt, undefined)
    d.restart(1)
    d.tick()
    assert.equal(d.attempts.length, 1)
    if (action === 'watchRemove') return assert.equal(d.watch(id), undefined)
    const w = d.watch(id)
    assert.equal(w.remaining, 1)
    assert.equal(w.checks, 0)
    assert.deepEqual(w.history, [])
    assert.equal(w.unread, false)
    assert.equal(w.paused, action !== 'watchAssign')
    assert.doesNotMatch(w.error, /interrupted/i)
  })
}

test('failure to save an X result keeps the marker and cannot restart the scheduler through another command', async t => {
  const d = setup(t)
  const id = await d.start(paid)
  d.tick()
  const save = t.mock.method(d.engine.store, 'save', () => { throw Error('Disk full') })
  d.attempts[0].resolve(reading)
  await turn()
  save.mock.restore()
  assert.match(d.events.at(-1).error, /disk space/i)
  await d.request('get')
  d.tick(86400)
  assert.equal(d.attempts.length, 1)
  assert.ok(d.row(id).reservedAt)
  d.restart()
  assert.ok(d.watch(id).paused)
  assert.match(d.watch(id).history[0].error, /interrupted/i)
})

test('updating X credentials aborts only X, blocks approvals while saving and ignores late results', async t => {
  const d = setup(t)
  const id = await d.start(paid)
  const other = await d.start(free)
  d.tick()
  const x = d.attempts.find(a => a.id === id)
  const stock = d.attempts.find(a => a.id === other)
  const old = d.row(id)
  const gate = Promise.withResolvers()
  const changing = d.engine.desk.changeXCredentials(async () => {
    assert.equal(x.signal.aborted, true)
    assert.equal(stock.signal.aborted, false)
    assert.ok(d.row(id).paused)
    assert.equal(watchPermissions(d.directory).has(old), false)
    return gate.promise
  })
  await assert.rejects(d.start({ ...paid, query:'another' }), /update/i)
  await assert.rejects(d.request('watchResume', { id, confirmUsage:true }), /update/i)
  await assert.rejects(d.engine.desk.changeXCredentials(() => assert.fail()), /update/i)
  gate.resolve('updated')
  assert.equal(await changing, 'updated')
  x.resolve(reading)
  stock.resolve(reading)
  await turn()
  assert.equal(d.row(other).checks, 1)
  assert.deepEqual(d.row(id).history, [])
  assert.equal(d.row(id).reservedAt, undefined)
  await d.request('watchResume', { id, confirmUsage:true })
  assert.equal(d.watch(id).paused, false)
})

test('credentials changing while the keychain is open invalidate both new and paused approvals', async t => {
  const gate = Promise.withResolvers()
  let waiting = false
  const d = setup(t, { credential:async () => waiting ? gate.promise : fixture })
  const id = await d.start(paid)
  await d.request('watchPause', { id })
  waiting = true
  const opening = d.start({ ...paid, query:'another' })
  const resuming = d.request('watchResume', { id, confirmUsage:true })
  await d.engine.desk.changeXCredentials(async () => true)
  gate.resolve(fixture)
  await Promise.all([opening, resuming].map(command => assert.rejects(command, /credentials changed/i)))
  assert.equal(d.engine.snapshot().watches.length, 1)
  assert.equal(d.row(id).paused, true)
  d.tick()
  assert.equal(d.attempts.length, 0)
})

test('changing credentials during a reserved keychain lookup prevents provider dispatch', async t => {
  const gate = Promise.withResolvers()
  let reads = 0
  const d = setup(t, { provider:true, credential:async () => ++reads === 1 ? fixture : gate.promise })
  const id = await d.start(paid)
  d.tick()
  assert.equal(reads, 2)
  assert.equal(d.watch(id).running, true)
  await d.engine.desk.changeXCredentials(async () => true)
  gate.resolve(fixture)
  await turn()
  assert.equal(d.watch(id).running, false)
  assert.equal(d.watch(id).paused, true)
  assert.deepEqual(d.row(id).history, [])
})

test('a failed pause prevents credential mutation and a failed vault update leaves X paused', async t => {
  const d = setup(t)
  const id = await d.start(paid)
  const save = t.mock.method(d.engine.store, 'save', () => { throw Error('Disk full') })
  await assert.rejects(d.engine.desk.changeXCredentials(() => assert.fail()), /disk space/i)
  save.mock.restore()
  assert.equal(d.watch(id).paused, false)
  await assert.rejects(d.engine.desk.changeXCredentials(async () => { throw Error('Unavailable') }), /Unavailable/)
  assert.equal(d.watch(id).paused, true)
  assert.equal(d.events.at(-1).state.watches[0].paused, true)
  await d.request('watchResume', { id, confirmUsage:true })
  assert.equal(d.watch(id).paused, false)
})
