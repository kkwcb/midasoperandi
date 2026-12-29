// Electron main process only. The caller owns the team lock and supplies a
// trusted absolute directory. Only status(), save() and remove() are IPC-safe.
import { randomUUID } from 'node:crypto'
import { closeSync, constants, fstatSync, fsyncSync, lstatSync, mkdirSync,
  openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { validMarketCredentials } from '../server/markets.mjs'
import { validXToken } from '../server/social.mjs'

const providers = ['x', 'polymarket', 'github']
const maxBytes = 64 * 1024
const unavailable = 'Secure storage is unavailable. Unlock the system keychain or enable a supported keyring.'
const unreadable = 'Cannot read the credential vault. Check keychain access and file permissions or restore a backup.'
const unsaved = 'Could not update the credential vault. Check keychain access and folder permissions.'
class VaultError extends Error {}
function check(condition, message=unreadable) {
  if (!condition) throw new VaultError(message)
}

const fields = {
  x:['token'], github:['token'], polymarket:['keyId','secretKey']
}
function validate(provider, input) {
  check(providers.includes(provider), 'Unknown integration.')
  const keys = fields[provider]
  check(input && typeof input === 'object' && !Array.isArray(input) &&
    Object.keys(input).length === keys.length && keys.every(key=>Object.hasOwn(input,key) &&
      typeof input[key] === 'string' && input[key].length <= 4096), 'Check the credential fields.')
  const value = Object.fromEntries(keys.map(key=>[key,input[key].trim()]))
  if (provider === 'polymarket') {
    check(validMarketCredentials(value), 'Enter a Polymarket US key ID and a base64 signing key.')
  } else if (provider === 'github') {
    check(/^(github_pat_|ghp_)[A-Za-z0-9][A-Za-z0-9_]{19,243}$/.test(value.token),
      'Enter a GitHub personal access token.')
  } else {
    check(validXToken(value.token) && value.token.length >= 16 && /[A-Za-z0-9]/.test(value.token) &&
      !/^(gh\w_|github_pat_)/.test(value.token) && !/%(?![A-Fa-f0-9]{2})/.test(value.token),
      'Enter the X bearer token without an Authorization header.')
  }
  return value
}

// Defense in depth against inadvertently cloning a main-process secret into a
// snapshot. Trusted readers access named properties directly, never by spread.
function privateValue(value) {
  if (!value) return undefined
  const result = Object.create(null)
  for (const key of Object.keys(value)) Object.defineProperty(result,key,{value:value[key]})
  return Object.freeze(result)
}

function report(entries, error='') {
  const configured = Object.fromEntries(providers.map(name=>[name,Object.hasOwn(entries,name)]))
  return {available:!error, configured, error}
}

// Do not turn a missing keyring or Linux's basic_text provider into a
// plaintext fallback. Electron 45 provides the asynchronous OS-backed API.
async function requireEncryption(storage, platform) {
  let available = false
  try {
    if (platform === 'linux') {
      const backend = storage.getSelectedStorageBackend()
      if (!['gnome_libsecret','kwallet','kwallet5','kwallet6'].includes(backend)) throw new Error()
    }
    available = await storage.isAsyncEncryptionAvailable() === true &&
      typeof storage.encryptStringAsync === 'function' && typeof storage.decryptStringAsync === 'function'
  } catch { /* OS and provider exceptions may include private details. */ }
  check(available, unavailable)
}

const serialize = entries=>JSON.stringify({version:1,entries})
async function decode(storage, bytes) {
  try {
    const {result, shouldReEncrypt} = await storage.decryptStringAsync(bytes)
    const record = JSON.parse(result)
    check(record.version === 1 && record.entries && typeof record.entries === 'object' && !Array.isArray(record.entries))
    const entries = Object.fromEntries(Object.entries(record.entries).map(([provider,input])=>
      [provider,validate(provider,input)]))
    // Unknown schemas, duplicate keys and partial records are read failures.
    check(serialize(entries) === result)
    return {entries,rotate:shouldReEncrypt === true}
  } catch { throw new VaultError(unreadable) }
}

async function encode(storage, entries) {
  try {
    const text = serialize(entries)
    const bytes = await storage.encryptStringAsync(text)
    check(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= maxBytes)
    for (const credentials of Object.values(entries)) {
      for (const field of Object.values(credentials)) check(!bytes.includes(field))
    }
    // Verify the replacement before the existing file can be touched.
    check((await storage.decryptStringAsync(bytes)).result === text)
    return bytes
  } catch { throw new VaultError(unsaved) }
}

function privateOwner(info) {
  return process.platform === 'win32' || (info.uid === process.getuid() && (info.mode & 0o077) === 0)
}

// Keep each Mac Keychain identity tied to a different ciphertext filename.
// Probe only metadata. A broken or conflicting vault is rejected by read().
const originalName = 'integrations.bin'
const midasName = 'integrations-midas.bin'
export function hasLegacyMacVault(directory, platform=process.platform) {
  if (platform !== 'darwin') return false
  const folder = join(directory,'vault')
  try {
    const parent = lstatSync(folder,{throwIfNoEntry:false})
    if (!parent?.isDirectory() || !privateOwner(parent)) return false
    const old = lstatSync(join(folder,originalName),{throwIfNoEntry:false})
    return !!old?.isFile() && !lstatSync(join(folder,midasName),{throwIfNoEntry:false})
  } catch { return false }
}

function files(directory, platform, legacyMac) {
  const folder = join(directory,'vault')
  const midas = platform === 'darwin' && !legacyMac
  const file = join(folder,midas ? midasName : originalName)
  const alternate = join(folder,midas ? originalName : midasName)
  function read() {
    const parent = lstatSync(folder,{throwIfNoEntry:false})
    if (!parent) return
    check(parent.isDirectory() && privateOwner(parent))
    if (platform === 'darwin') check(!lstatSync(alternate,{throwIfNoEntry:false}))
    const info = lstatSync(file,{throwIfNoEntry:false})
    if (!info) return
    check(info.isFile() && info.nlink === 1 && privateOwner(info) && info.size > 0 && info.size <= maxBytes)
    const fd = openSync(file,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const current = fstatSync(fd)
      check(current.ino === info.ino && current.dev === info.dev && current.size === info.size)
      const bytes = readFileSync(fd)
      check(bytes.length === info.size)
      return bytes
    } finally { closeSync(fd) }
  }

  function replace(prior, next) {
    try {
      if (next) mkdirSync(folder,{recursive:true,mode:0o700})
      // Keychain requests can take a while. Keep an externally modified file
      // intact if it changed while the app was waiting for a response.
      const current = read()
      check(prior ? current?.equals(prior) : !current)
      if (!next) return unlinkSync(file)
      const pending = join(folder,randomUUID()+'.tmp')
      const fd = openSync(pending,'wx',0o600)
      try {
        try {
          writeFileSync(fd,next)
          fsyncSync(fd)
        } finally { closeSync(fd) }
        renameSync(pending,file)
      } catch {
        try { unlinkSync(pending) } catch {}
        throw new VaultError(unsaved)
      }
    } catch { throw new VaultError(unsaved) }
  }
  return {read,replace}
}

export function createVault({directory,safeStorage,platform=process.platform,legacyMac}) {
  check(typeof directory === 'string' && isAbsolute(directory), 'Invalid team directory.')
  const file = files(directory,platform,legacyMac ?? hasLegacyMacVault(directory,platform))
  // Keep async read-modify-write operations in order, without caching any
  // decrypted values or retaining a failed request in the promise chain.
  let tail = Promise.resolve()
  function run(action, provider, input) {
    const operation = tail.then(async()=>{
      if (action !== 'status') check(providers.includes(provider),'Unknown integration.')
      const incoming = action === 'save' ? validate(provider,input) : undefined
      const prior = file.read()
      // No saved keys means the legacy file reader can work even on systems
      // without a keyring. Do not initialize Keychain for this case.
      if (!prior && action === 'get') return undefined
      await requireEncryption(safeStorage,platform)
      const {entries,rotate} = prior ? await decode(safeStorage,prior) : {entries:{}}
      const remove = action === 'remove' && Object.hasOwn(entries,provider)
      if (remove) delete entries[provider]
      if (incoming) entries[provider] = incoming
      if (remove || incoming || rotate) {
        const next = Object.keys(entries).length ? await encode(safeStorage,entries) : null
        file.replace(prior,next)
      }
      return action === 'get' ? privateValue(entries[provider]) : report(entries)
    }).catch(error=>{
      const message = error instanceof VaultError ? error.message : unreadable
      if (action === 'status') return report({},message)
      throw new Error(message)
    })
    tail = operation.then(()=>{},()=>{})
    return operation
  }

  return Object.freeze({
    status:()=>run('status'),
    save:(provider,credentials)=>run('save',provider,credentials),
    remove:provider=>run('remove',provider),
    get:provider=>run('get',provider)
  })
}
