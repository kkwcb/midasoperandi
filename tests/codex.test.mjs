import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { Engine } from '../server/engine.mjs'
import { locateCodex, probeCodex, runCodex } from '../server/codex.mjs'

const fixture = fileURLToPath(new URL('./codex-fixture.mjs', import.meta.url))
const fields = ['reply', 'memory', 'handoffTo', 'handoffNote', 'permissionRequest']

test('Windows resolves a native binary or the npm JS entry without searching the workspace or running shell wrappers',()=>{
  const root = 'C:\\App Data\\Roaming'
  const cli = 'C:\\Code Tools\\codex.exe'
  const npm = root+'\\npm\\node_modules\\@openai\\codex\\bin\\codex.js'
  const env = {Path:';;.;bin;"C:\\Code Tools"',APPDATA:root}
  const exists = file=>[cli,npm,'codex.exe','bin\\codex.exe'].includes(file)
  assert.equal(locateCodex('win32',env,exists),cli)
  assert.equal(locateCodex('win32',{...env,Path:'.;bin'},exists),npm)
  assert.equal(locateCodex('win32',{SUBROSA_CODEX:root+'\\npm\\codex.cmd'},exists),npm)
  assert.equal(locateCodex('win32',{SUBROSA_CODEX:cli},exists),cli)
  for (const name of ['C:\\Scripts\\run.cmd','C:\\Scripts\\run.bat','.\\codex.exe','relative\\codex.js']) {
    assert.throws(()=>locateCodex('win32',{SUBROSA_CODEX:name},()=>true),{code:'ENOENT'})
  }
})

test('Unix CLI resolution skips relative PATH directories and supports GUI app fallback locations',()=>{
  const env = {PATH:':.:bin:/opt/test tools'}
  assert.equal(locateCodex('linux',env,()=>true),'/opt/test tools/codex')
  const app = '/Applications/Codex.app/Contents/Resources/codex'
  assert.equal(locateCodex('darwin',{},file=>file===app),app)
  assert.throws(()=>locateCodex('linux',{},file=>file===app),{code:'ENOENT'})
})

function setup(t) {
  const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'Subrosa test ')))
  t.after(() => rmSync(workspace, { recursive: true, force: true }))
  // Node runs this test file in a dedicated process.
  process.env.SUBROSA_CODEX = fixture
  process.env.SUBROSA_FIXTURE_RECORD = join(workspace, 'request.json')
  delete process.env.SUBROSA_FIXTURE_MODE
  delete process.env.SUBROSA_FIXTURE_RESULT
  return { workspace, prompt: 'Keep this private.\nUnicode 🦀 --flag $(echo test)' }
}

test('login status is safe on success, sign-out and missing executable', async t => {
  const input = setup(t)
  const status = await probeCodex()
  assert.equal(status.available, true)
  assert.doesNotMatch(status.detail, /private/)
  process.env.SUBROSA_FIXTURE_MODE = 'logged-out'
  const loggedOut = await probeCodex()
  assert.equal(loggedOut.available, false)
  assert.match(loggedOut.detail, /codex login/)
  process.env.SUBROSA_CODEX = join(input.workspace, 'missing')
  assert.equal((await probeCodex()).available, false)
  await assert.rejects(runCodex(input), /Install Codex/)
})

test('sends prompts over stdin and returns only the final structured message', async t => {
  const input = setup(t)
  const result = { reply: 'Ready 🦀', memory: 'Use teal', handoffTo: 'Nova', handoffNote: 'Review it', permissionRequest: '' }
  process.env.SUBROSA_FIXTURE_RESULT = JSON.stringify(result)
  for (const write of [undefined, true]) {
    const progress = []
    assert.deepEqual(await runCodex({ ...input, write, onProgress: s => progress.push(s) }), result)
    assert.deepEqual(progress, ['Working on your request', 'Running a command', 'Reviewing results'])
    const { args, cwd, prompt, file, schema } = JSON.parse(readFileSync(process.env.SUBROSA_FIXTURE_RECORD))
    assert.equal(prompt, input.prompt)
    assert.equal(cwd, input.workspace)
    assert.equal(args[args.indexOf('--cd') + 1], input.workspace)
    assert.equal(args[args.indexOf('--sandbox') + 1], write ? 'workspace-write' : 'read-only')
    assert.deepEqual(args.slice(0, 3), ['--ask-for-approval', 'never', 'exec'])
    for (const flag of ['--json', '--ephemeral', '--ignore-user-config', '--skip-git-repo-check']) {
      assert.ok(args.includes(flag))
    }
    assert.doesNotMatch(args.join(' '), /Keep this private|bypass|approve-for-me/)
    assert.equal(args.at(-1), '-')
    assert.deepEqual(schema.required, fields)
    assert.deepEqual(schema.properties.permissionRequest, { type: 'string' })
    assert.equal(schema.additionalProperties, false)
    assert.equal(existsSync(file), false)
  }
})

test('CLI excludes provider environment variables and rejects likely credentials in any response field',async t=>{
  const input=setup(t)
  for(const key of ['GITHUB_TOKEN','POLYMARKET_SECRET_KEY','X_BEARER_TOKEN'])process.env[key]='synthetic'
  const sample='ghp_'+'z'.repeat(30)
  const expected={reply:'Ready',memory:'',handoffNote:'',handoffTo:'',permissionRequest:''}
  for(const field of Object.keys(expected)){
    process.env.SUBROSA_FIXTURE_RESULT=JSON.stringify({...expected,[field]:sample})
    await assert.rejects(runCodex(input),e=>e.message.includes('credential')&&!e.message.includes(sample))
  }
  assert.equal(JSON.parse(readFileSync(process.env.SUBROSA_FIXTURE_RECORD)).unrelatedSecrets,false)
})

test('accepts legacy replies and validates workspace permission requests as strings', async t => {
  const input = setup(t)
  const reply = { reply: 'Waiting for approval', memory: '', handoffTo: '', handoffNote: '' }
  for (const extra of [{}, { permissionRequest: 'Write notes.md' }]) {
    const result = { ...reply, ...extra }
    process.env.SUBROSA_FIXTURE_RESULT = JSON.stringify(result)
    assert.deepEqual(await runCodex(input), result)
  }
  for (const extra of [{ permissionRequest: true }, { permissionRequest: null }, { approved: true }]) {
    process.env.SUBROSA_FIXTURE_RESULT = JSON.stringify({ ...reply, ...extra })
    await assert.rejects(runCodex(input), /incomplete response/)
  }
})

test('rejects partial, failed, incompatible or invalid replies without leaking diagnostics', async t => {
  const input = setup(t)
  for (const [mode, detail] of [['failed', /usage limit/], ['partial', /could not finish/], ['old-cli', /Update Codex/], ['denied', /permission to start its local service/]]) {
    process.env.SUBROSA_FIXTURE_MODE = mode
    await assert.rejects(runCodex(input), e => detail.test(e.message) && !e.message.includes('private'))
  }
  delete process.env.SUBROSA_FIXTURE_MODE
  for (const value of ['plain text', '{"reply":"OK"}', '{"reply":"","memory":"","handoffTo":"","handoffNote":""}']) {
    process.env.SUBROSA_FIXTURE_RESULT = value
    await assert.rejects(runCodex(input), /incomplete response/)
  }
})

test('supports cancellation before and during execution, and a bounded timeout', async t => {
  const input = setup(t)
  process.env.SUBROSA_FIXTURE_MODE = 'hang'
  const controller = new AbortController()
  const signal = controller.signal
  const onProgress = () => controller.abort()
  await assert.rejects(runCodex({ ...input, signal, onProgress, timeoutMs: 3000 }), { name: 'AbortError' })
  await assert.rejects(runCodex({ ...input, signal }), { name: 'AbortError' })
  await assert.rejects(runCodex({ ...input, timeoutMs: 100 }), /timed out/)
  const failedSave = () => { throw new Error('private') }
  await assert.rejects(runCodex({ ...input, onProgress: failedSave, timeoutMs: 3000 }), /local storage/)
})

test('terminating the test operative ends its CLI and command process while other work proceeds', async t => {
  const { workspace } = setup(t)
  process.env.SUBROSA_FIXTURE_MODE = 'worker'
  const engine = new Engine({ directory: workspace })
  try {
    const waitFor = async predicate => {
      for (let i = 0; i < 300; i++) {
        if (predicate()) return
        await delay(10)
      }
      assert.fail('Timed out waiting for a fixture process transition')
    }
    const running = pid => {
      try { return process.kill(pid, 0) }
      catch (error) {
        if (error.code === 'ESRCH') return false
        throw error
      }
    }
    const { agents } = engine.snapshot()
    const agentId = agents.find(a => a.testOperative).id
    await engine.request('assign', { agentId, title: 'Hold this process' })
    await waitFor(() => engine.snapshot().tasks[0].activity === 'Working on your request')
    const { pid, worker } = JSON.parse(readFileSync(process.env.SUBROSA_FIXTURE_RECORD))
    assert.ok(running(pid) && running(worker))
    delete process.env.SUBROSA_FIXTURE_MODE
    await engine.request('message', { agentId: agents[0].id, text: 'Next in queue' })
    const { state } = await engine.request('terminate', { agentId })
    assert.equal(state.archived[0].status, 'Terminated')
    assert.equal(state.tasks[0].status, 'Blocked')
    await waitFor(() => !running(pid) && !running(worker) && !engine.active && !engine.store.data.jobs.length)
    assert.equal(engine.snapshot().agents[0].messages.at(-1).text, 'Fixture reply')
  } finally {
    engine.close()
    delete process.env.SUBROSA_FIXTURE_MODE
  }
})
