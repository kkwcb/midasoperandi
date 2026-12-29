import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Engine } from '../server/engine.mjs'
import { openStore, writePrivateJSON } from '../server/store.mjs'
import { watchPermissions } from '../server/watch-permissions.mjs'

const windows = process.platform === 'win32'
const primary = 'team.json', pending = primary + '.tmp', grants = 'watch-permissions.json'

// All reads, writes, credential lookups and model calls are isolated.
function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'subrosa-recovery-'))
  const file = name => join(directory, name)
  const bytes = (name = primary) => readFileSync(file(name))
  const team = () => JSON.parse(bytes())
  const place = (name, value) => writeFileSync(file(name), Buffer.isBuffer(value) || typeof value === 'string'
    ? value : JSON.stringify(value), { mode:0o600 })
  const copies = () => readdirSync(directory).filter(name => /^team\.(v[12]|recovered)-/.test(name))
  const calls = []
  const network = t.mock.method(globalThis, 'fetch', async () => { throw Error('Unexpected network call') })
  let engine
  function close() { engine?.close(); engine = undefined }
  function open() {
    close()
    engine = new Engine({
      directory, probe:async () => ({ available:true }),
      run:async () => { calls.push('Codex'); throw Error('Unexpected model call') },
      watchOptions:{
        clock:() => Date.UTC(2026, 4, 8),
        credential:async () => ({ token:'synthetic' }),
        read:async () => { calls.push('watch'); throw Error('Unexpected provider call') },
      }
    })
    return engine
  }
  t.after(() => {
    try { close() } finally { rmSync(directory, { recursive:true, force:true }) }
    assert.deepEqual(calls, [])
    assert.equal(network.mock.callCount(), 0)
  })
  const data = openStore(directory).data
  return { directory, data, file, bytes, team, place, copies, close, open }
}

function privateFile(path) {
  if (!windows) assert.equal(statSync(path).mode & 0o777, 0o600)
}

test('legacy or missing portraits fall back in the display without overwriting the original save',t=>{
  const {data,place,bytes,open}=fixture(t)
  delete data.agents[0].avatar
  data.agents[1].avatar=3
  data.agents[2].avatar=null
  data.agents[3].avatar='unknown'
  data.archived.push({...data.agents[1],id:'former',name:'Former agent',status:'Fired'})
  place(primary,data)
  const original=bytes()
  const state=open().snapshot()
  assert.deepEqual(state.agents.slice(0,4).map(a=>a.avatar),['0','3','0','0'])
  assert.equal(state.archived[0].avatar,'3')
  assert.deepEqual(bytes(),original)
})

test('a committed team wins over any staging files and new team and grant writes use private files', async t => {
  const d = fixture(t)
  d.place(pending, { ...d.data, write:true })
  d.place(grants + '.tmp', 'old')
  if (!windows) for (const name of [primary, pending, grants + '.tmp']) chmodSync(d.file(name), 0o644)
  const original = d.bytes(pending)
  const engine = d.open()
  assert.equal(engine.snapshot().write, false)
  privateFile(d.file(primary))
  await engine.request('watchStart', { kind:'pulse', agentId:d.data.agents[0].id, every:15 })
  d.close()
  privateFile(d.file(primary))
  privateFile(d.file(grants))
  assert.deepEqual(d.bytes(pending), original)
  assert.equal(d.bytes(grants + '.tmp').toString(), 'old')
  assert.deepEqual(d.copies(), [])
})

test('a failed promotion only cleans its own staging file', t => {
  const d = fixture(t)
  const destination = d.file('blocked')
  mkdirSync(destination)
  d.place('blocked.tmp', 'previous')
  const before = readdirSync(d.directory).sort()
  assert.throws(() => writePrivateJSON(destination, { value:1 }))
  assert.deepEqual(readdirSync(d.directory).sort(), before)
  assert.equal(d.bytes('blocked.tmp').toString(), 'previous')
})

test('malformed, undecodable, nested or future primary data never falls back to a valid pending file', t => {
  const d = fixture(t)
  d.place(pending, d.data)
  const candidate = d.bytes(pending)
  const [agent] = d.data.agents
  const invalidUTF8 = d.bytes()
  invalidUTF8[invalidUTF8.indexOf('Vega')] = 255
  for (const invalid of [
    '{', null, invalidUTF8, { ...d.data, version:99 }, { ...d.data, jobs:[null] },
    { ...d.data, agents:[] }, { ...d.data, agents:[agent, agent] },
    { ...d.data, agents:[{ ...agent, messages:null }] }, { ...d.data, tasks:[{}] },
    { ...d.data, standup:[null] }, { ...d.data, watches:{} }
  ]) {
    d.place(primary, invalid)
    const before = d.bytes()
    assert.throws(d.open, /damaged|invalid saved watches/i)
    assert.deepEqual(d.bytes(), before)
    assert.deepEqual(d.bytes(pending), candidate)
  }
  assert.deepEqual(d.copies(), [])
})

test('unreadable or ambiguous pending teams never seed a new roster or consume a candidate', t => {
  const d = fixture(t)
  unlinkSync(d.file(primary))
  d.place(pending, '{"version":')
  assert.throws(d.open, /damaged/i)
  assert.equal(d.bytes(pending).toString(), '{"version":')
  d.place(pending, d.data)
  const second = primary + '.' + randomUUID() + '.tmp'
  d.place(second, { ...d.data, write:true })
  assert.throws(d.open, /saved copies/i)
  assert.equal(existsSync(d.file(primary)), false)
  assert.equal(JSON.parse(d.bytes(second)).write, true)
  assert.equal(JSON.parse(d.bytes(pending)).write, false)
})

test('a linked primary or pending team is neither read nor replaced', { skip:windows }, t => {
  const d = fixture(t)
  d.place('other', d.data)
  const original = d.bytes('other')
  unlinkSync(d.file(primary))
  for (const name of [primary, pending]) {
    symlinkSync(d.file('other'), d.file(name))
    assert.throws(d.open, /damaged/i)
    assert.deepEqual(d.bytes('other'), original)
    unlinkSync(d.file(name))
  }
})

test('invalid v2 job and watch records fail before migration, leaving the exact original available', t => {
  const d = fixture(t)
  d.data.version = 2
  d.data.agents.pop()
  const job = { id:'j', agentId:d.data.agents[0].id, kind:'mission', taskId:'missing', text:'Draft' }
  for (const fields of [{ jobs:[job] }, { watches:{} }]) {
    d.place(primary, JSON.stringify({ ...d.data, ...fields }, null, 2))
    const before = d.bytes()
    assert.throws(d.open)
    assert.deepEqual(d.bytes(), before)
    assert.deepEqual(d.copies(), [])
  }
})

for (const version of [1, 2]) {
  test('v' + version + ' migration is deferred and stores one byte-for-byte private backup', t => {
    const d = fixture(t)
    d.data.version = version
    d.data.write = true
    d.data.agents.pop()
    if (version === 1) {
      d.data.agents.pop()
      delete d.data.archived
      delete d.data.traderId
    }
    d.place(primary, '\uFEFF' + JSON.stringify(d.data, null, 2))
    const before = d.bytes()
    const staged = openStore(d.directory)
    assert.equal(staged.pendingSave, true)
    assert.equal(staged.data.version, 3)
    assert.deepEqual(d.bytes(), before)
    assert.deepEqual(d.copies(), [])
    const first = d.open().snapshot()
    assert.equal(first.write, true)
    assert.equal(first.agents.length, 6)
    assert.equal(d.team().version, 3)
    assert.deepEqual(d.open().snapshot(), first)
    assert.equal(d.copies().length, 1)
    const [backup] = d.copies()
    assert.ok(backup.startsWith('team.v' + version + '-'))
    assert.deepEqual(d.bytes(backup), before)
    privateFile(d.file(backup))
    d.close()
    unlinkSync(d.file(primary))
    assert.throws(d.open, /saved copies/i)
    assert.deepEqual(d.bytes(backup), before)
    assert.equal(existsSync(d.file(primary)), false)
  })
}

test('recovery preserves the pending team, disables writes and blocks jobs, orphaned work and permissions', async t => {
  const d = fixture(t)
  const first = d.open()
  const agentId = first.snapshot().agents[0].id
  await first.request('remember', { agentId, text:'Keep this synthetic memory.' })
  await first.request('settings', { write:true })
  await first.request('assign', { agentId, title:'Draft the fixture' })
  const saved = d.team()
  d.close()
  assert.equal(saved.jobs[0].write, true)
  saved.tasks.push({ ...saved.tasks[0], id:'orphan', status:'Working' },
    { ...saved.tasks[0], id:'permission', status:'Permission', permissionId:'old', permissionRequest:'Edit' })
  d.place(pending, saved)
  if (!windows) chmodSync(d.file(pending), 0o644)
  const before = d.bytes(pending)
  unlinkSync(d.file(primary))
  const restored = d.open().snapshot()
  assert.equal(restored.write, false)
  assert.equal(restored.hideFinances, true)
  assert.equal(restored.agents[0].id, agentId)
  assert.equal(restored.agents[0].memory[0].text, 'Keep this synthetic memory.')
  assert.ok(restored.tasks.every(task => task.status === 'Blocked' && !task.permissionId && !task.permissionRequest))
  assert.deepEqual(d.team().jobs, [])
  assert.equal(restored.recovered, true)
  assert.deepEqual(d.open().snapshot(), { ...restored, recovered:false })
  assert.equal(d.copies().length, 1)
  const [backup] = d.copies()
  assert.match(backup, /^team\.recovered-/)
  assert.deepEqual(d.bytes(backup), before)
  privateFile(d.file(backup))
  privateFile(d.file(primary))
})

test('even matching grants in the same folder cannot activate a recovered paid check or a queued report', async t => {
  const d = fixture(t)
  const engine = d.open(), agentId = d.data.agents[0].id
  const paid = { every:3600, agentId, confirmUsage:true, remaining:1 }
  await engine.request('watchStart', { ...paid, kind:'x', query:'fixture' })
  await engine.request('watchStart', { ...paid, kind:'codex', query:'Summarize progress.' })
  const saved = d.team()
  const [report, social] = saved.watches
  assert.equal(watchPermissions(d.directory).has(social), true)
  saved.jobs.push({ id:'j', kind:'watch', agentId, watchId:report.id, text:report.query, write:false })
  saved.watches.push({ kind:'future-provider' })
  d.close()
  const staged = primary + '.' + randomUUID() + '.tmp'
  d.place(staged, saved)
  unlinkSync(d.file(primary))
  for (let pass = 0; pass < 2; pass++) {
    const restored = d.open()
    await restored.request('get')
    restored.desk.tick()
    assert.equal(restored.snapshot().unsupportedWatches, 1)
    const next = d.team()
    assert.equal(next.watches.length, 2)
    for (const w of next.watches) {
      assert.equal(w.paused, true)
      assert.equal(w.needsConsent, true)
      assert.equal(w.nextAt, 0)
      assert.equal(w.grantId, undefined)
      assert.equal(w.authorization, undefined)
      await assert.rejects(restored.request('watchResume', { id:w.id }), /confirm/i)
    }
    assert.deepEqual(next.jobs, [])
    assert.deepEqual(JSON.parse(d.bytes(grants)).grants, [])
  }
})

test('a recovered team without queued jobs still revokes all grants before returning', async t => {
  const d = fixture(t)
  const engine = d.open()
  await engine.request('watchStart', { kind:'pulse', every:15, agentId:d.data.agents[0].id })
  d.close()
  const [original] = d.team().watches
  d.place(pending, d.bytes())
  assert.equal(watchPermissions(d.directory).has(original), true)
  unlinkSync(d.file(primary))
  const restored = d.open()
  restored.desk.tick()
  assert.equal(watchPermissions(d.directory).has(original), false)
  assert.equal(d.team().watches[0].needsConsent, true)
  assert.equal(d.team().watches[0].paused, true)
  assert.equal(d.team().write, false)
  assert.deepEqual(d.team().jobs, [])
})
