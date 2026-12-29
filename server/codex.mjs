import { execFile, spawn } from 'node:child_process'
import { looksPrivate } from './private-text.mjs'
import { accessSync, constants, realpathSync, statSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join, posix, win32 } from 'node:path'
import { createInterface } from 'node:readline'

function executable(file) {
  try {
    accessSync(file, /\.m?js$/i.test(file) ? constants.R_OK : constants.X_OK)
    return statSync(file).isFile()
  } catch { return false }
}

// Resolve an absolute executable before changing into the agents' writable
// workspace. On Windows use npm's actual CLI entry point, never a .cmd shell.
export function locateCodex(platform=process.platform, env=process.env, exists=executable) {
  const windows = platform === 'win32'
  const path = windows ? win32 : posix
  const name = env.SUBROSA_CODEX || 'codex'
  const npmEntry = dir => path.join(dir,'node_modules','@openai','codex','bin','codex.js')
  const candidates = []
  if (path.isAbsolute(name)) {
    if (windows && /^codex\.cmd$/i.test(path.basename(name))) candidates.push(npmEntry(path.dirname(name)))
    else if (!windows || /\.(exe|m?js)$/i.test(name)) candidates.push(name)
  } else if (name === path.basename(name) && !/\.(bat|cmd|ps1)$/i.test(name)) {
    const dirs = (env.PATH || env.Path || '').split(path.delimiter)
    if (windows && env.USERPROFILE) dirs.push(path.join(env.USERPROFILE,'.local','bin'))
    if (windows && env.APPDATA) dirs.push(path.join(env.APPDATA,'npm'))
    if (!windows) dirs.push(join(homedir(),'.local/bin'),join(homedir(),'.volta/bin'),'/usr/local/bin','/usr/bin')
    if (platform === 'darwin') dirs.push('/opt/homebrew/bin','/Applications/Codex.app/Contents/Resources')
    for (const entry of dirs) {
      const dir = windows ? entry.replace(/^"(.*)"$/,'$1') : entry
      if (!path.isAbsolute(dir)) continue
      candidates.push(path.join(dir,windows && !/\.(exe|m?js)$/i.test(name) ? name+'.exe' : name))
      if (windows && name === 'codex') candidates.push(npmEntry(dir))
    }
  }
  const file = candidates.find(exists)
  if (!file) throw Object.assign(new Error('Codex CLI not found'),{code:'ENOENT'})
  return file
}

function launch(args, options) {
  // Resolve npm's Unix symlink so the launcher also works in a GUI process
  // without a separate node binary on PATH. Preserve ordinary binary shims.
  const entry = locateCodex()
  const real = process.platform === 'win32' ? entry : realpathSync(entry)
  const file = /\.m?js$/i.test(real) ? real : entry
  const script = /\.m?js$/i.test(file)
  // A shell-launched game can inherit provider secrets. Keep credentials
  // belonging to other integrations out of the CLI and any child commands.
  const env={...process.env}
  for(const key of Object.keys(env))if(/^(?:GH_TOKEN|GITHUB_TOKEN|X_BEARER_TOKEN|TWITTER_BEARER_TOKEN|POLYMARKET_.+)$/i.test(key))delete env[key]
  if(script && process.versions.electron)env.ELECTRON_RUN_AS_NODE='1'
  return spawn(script ? process.execPath : file, script ? [file,...args] : args, {
    ...options, env, windowsHide:true, detached:process.platform !== 'win32',
  })
}

function stopTree(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return
  if (process.platform === 'win32') {
    // An absolute path keeps taskkill out of the workspace search path.
    const tool = join(process.env.SystemRoot || 'C:\\Windows','System32','taskkill.exe')
    execFile(tool,['/PID',String(child.pid),'/T','/F'],{windowsHide:true,timeout:4000},error=>{
      if (error && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
    })
  } else {
    try { process.kill(-child.pid,'SIGKILL') } catch { child.kill('SIGKILL') }
  }
}

const loginHint = 'Run codex login in a terminal, then check the connection again.'
function launchProblem(error) {
  if (error.code === 'ENOENT') return 'Codex CLI was not found. Install Codex and reopen Midas Operandi.'
  if (error.code === 'EACCES') return 'Cannot launch Codex. Check its executable permissions.'
  return 'Cannot start Codex. Check the CLI installation and workspace.'
}

export async function probeCodex() {
  try {
    // Login status may include an account identifier. Discard both streams.
    await new Promise((resolve,reject)=>{
      const child = launch(['login','status'],{stdio:'ignore'})
      const timer = setTimeout(()=>{
        stopTree(child)
        reject({killed:true})
      },8000)
      child.once('error',reject)
      child.once('close',code=>{
        clearTimeout(timer)
        if (code === 0) resolve()
        else reject({code})
      })
    })
    return { available: true, detail: 'Codex CLI is installed and signed in.' }
  } catch (error) {
    const detail = error.killed ? 'Codex login check timed out. Try again.'
      : Number.isInteger(error.code) ? loginHint : launchProblem(error)
    return { available: false, detail }
  }
}

const legacyFields = ['reply', 'memory', 'handoffTo', 'handoffNote']
const fields = [...legacyFields, 'permissionRequest']
const schema = {
  type: 'object',
  properties: Object.fromEntries(fields.map(key => [key, { type: 'string' }])),
  required: fields,
  additionalProperties: false
}

function parseReply(text) {
  let value
  try { value = JSON.parse(text) } catch { /* handle malformed output below */ }
  const expected = value?.permissionRequest === undefined ? legacyFields : fields
  if (!expected.every(key => typeof value?.[key] === 'string') || !value.reply.trim()
      || Object.keys(value).length !== expected.length) {
    throw new Error('Codex returned an incomplete response. Please retry.')
  }
  if(Object.values(value).some(looksPrivate))
    throw Error('A Codex response appeared to contain a credential. Its contents were discarded.')
  return value
}

function failureDetail(message) {
  if (/failed to initialize in-process app-server client.*(?:operation not permitted|permission denied)/i.test(message))
    return process.platform === 'darwin'
      ? 'macOS denied Codex permission to start its local service. Open Midas Operandi directly from Finder and retry.'
      : 'The system denied Codex permission to start its local service. Check the CLI installation.'
  if (/failed to initialize in-process app-server client/i.test(message))
    return 'Codex could not start its local service. Check the CLI installation in Terminal and retry.'
  if (/not logged in/i.test(message)) return loginHint
  if (/unauthori[sz]ed|\b401\b|log in|login|signed out|token expired/i.test(message)) return loginHint
  if (/usage limit|quota|rate limit|\b429\b/i.test(message)) return 'Codex usage limit reached. Try again later.'
  if (/connect|network|stream disconnected|timed out|dns/i.test(message)) return 'Codex lost its connection. Check your network and retry.'
  if (/unexpected argument|unrecognized (subcommand|option)/i.test(message)) return 'Update Codex CLI and try again.'
  return 'Codex could not finish this request. Check the CLI in Terminal and retry.'
}

const progress = new Map([
  ['command_execution', 'Running a command'],
  ['file_change', 'Editing workspace files'],
  ['web_search', 'Searching the web'],
  ['mcp_tool_call', 'Using a tool'],
  ['todo_list', 'Planning next steps']
])

function cancelled() {
  return new DOMException('Codex request cancelled.', 'AbortError')
}

// The optional Settings check never includes team context or a project path.
export async function checkReply(run,signal) {
  let workspace
  try { workspace = await mkdtemp(join(tmpdir(), 'subrosa-check-')) }
  catch { throw Error('Could not create a temporary folder for the Codex test.') }
  try {
    const answer = await run({
      workspace, write: false, signal, timeoutMs: 60000,
      prompt: 'Midas Operandi connection check. Do not use tools or read files. Set reply to SUBROSA_READY and all other fields to empty strings.'
    })
    if (answer.reply.trim() !== 'SUBROSA_READY') throw Error('Unexpected response to the Codex check. Please retry.')
  } finally {
    await rm(workspace, {recursive:true,force:true}).catch(() => {
      throw Error('Could not clean up the temporary Codex test folder.')
    })
  }
}

export async function runCodex({ prompt, workspace, write = false, signal, onProgress, timeoutMs = 20 * 60_000 }) {
  if (signal?.aborted) throw cancelled()
  if (!workspace || !prompt?.trim()) throw new Error('A workspace and instructions are required.')
  const scratch = await mkdtemp(join(tmpdir(), 'subrosa-'))
  try {
    const file = join(scratch, 'response.json')
    await writeFile(file, JSON.stringify(schema), { mode: 0o600 })
    if (signal?.aborted) throw cancelled()
    const args = [
      '--ask-for-approval', 'never', 'exec', '--json', '--ephemeral', '--ignore-user-config',
      '--skip-git-repo-check', '--sandbox', write === true ? 'workspace-write' : 'read-only',
      '-c', 'shell_environment_policy.inherit="core"',
      '--cd', workspace, '--output-schema', file, '-'
    ]
    const text = await new Promise((resolve, reject) => {
      let child
      try { child = launch(args,{cwd:workspace}) }
      catch (err) { reject(new Error(launchProblem(err))); return }
      let error, answer, diagnostic = '', failed = false, completed = false
      function stop(reason) {
        if (error) return
        error = reason
        stopTree(child)
      }
      const cancel = () => stop(cancelled())
      signal?.addEventListener('abort', cancel, { once: true })
      const timer = setTimeout(() => stop(new Error('Codex timed out. Try a smaller task.')), timeoutMs)
      child.on('error', err => { error ??= new Error(launchProblem(err)) })
      const interrupted = () => stop(new Error('Lost communication with Codex. Please retry.'))
      child.stderr.on('error', interrupted)
      child.stderr.setEncoding('utf8').on('data', chunk => {
        diagnostic = (diagnostic + chunk).slice(-4096)
      })
      const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
      lines.on('error', interrupted)
      lines.on('line', line => {
        if (error) return
        let event
        try { event = JSON.parse(line) } catch { return }
        const { type, item } = event ?? {}
        if (type === 'turn.failed' || type === 'error') {
          if (type === 'turn.failed') failed = true
          diagnostic = String(event.error?.message || event.message || diagnostic).slice(-4096)
        } else if (type === 'turn.completed') completed = true
        else if (type === 'item.completed' && item?.type === 'agent_message') answer = item.text
        // Never surface reasoning, command text, tool outputs or intermediate messages.
        const status = type === 'turn.started' ? 'Working on your request'
          : type === 'item.started' ? progress.get(item?.type)
          : type === 'item.completed' && progress.has(item?.type) ? 'Reviewing results' : null
        if (status) {
          try { onProgress?.(status) } catch { stop(new Error('Could not record agent progress. Check local storage.')) }
        }
      })
      child.on('close', code => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', cancel)
        if (error) reject(error)
        else if (failed || code !== 0 || !completed) reject(new Error(failureDetail(diagnostic)))
        else resolve(answer)
      })
      // A rejected CLI invocation can close stdin before the prompt is written.
      child.stdin.on('error', () => { /* report the CLI's exit status above */ })
      child.stdin.end(prompt)
    })
    return parseReply(text)
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}
