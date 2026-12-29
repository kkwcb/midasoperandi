import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, randomBytes, randomUUID, verify } from 'node:crypto'
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { createVault, hasLegacyMacVault } from '../desktop/vault.mjs'
import { readMarkets } from '../server/markets.mjs'
import { readSocial } from '../server/social.mjs'

const x = {token:'fictional.x%2Fbearer%3Dfixture'}
const github = {token:'github_pat_'+'example'.repeat(9)}
const none = {x:false,polymarket:false,github:false}
function signingKey() {
  const {publicKey,privateKey} = generateKeyPairSync('ed25519')
  return {publicKey,credentials:{keyId:randomUUID(),secretKey:privateKey.export({format:'jwk'}).d}}
}

// The fake keychain maps opaque byte strings to memory only. Never use an OS
// keychain, a shared user directory, real tokens or a network connection here.
function mockStorage() {
  const records = new Map()
  return {
    checks:0, rotate:false,
    getSelectedStorageBackend:()=>'gnome_libsecret',
    async isAsyncEncryptionAvailable() { this.checks++; return true },
    async encryptStringAsync(text) {
      const bytes = randomBytes(64)
      records.set(bytes.toString('hex'),text)
      return bytes
    },
    async decryptStringAsync(bytes) {
      const result = records.get(bytes.toString('hex'))
      if (!result) throw Error('keyring details '+x.token)
      return {result,shouldReEncrypt:this.rotate}
    }
  }
}
function setup(t, platform=process.platform) {
  const directory = mkdtempSync(join(tmpdir(),'subrosa-vault-'))
  t.after(()=>rmSync(directory,{recursive:true,force:true}))
  const folder = join(directory,'vault'), file = join(folder,platform==='darwin'?'integrations-midas.bin':'integrations.bin')
  const safeStorage = mockStorage()
  const open = (options={})=>createVault({directory,safeStorage,platform,...options})
  return {directory,folder,file,safeStorage,open,vault:open()}
}

test('encrypted settings survive reopening, expose flags only and support individual removal',async t=>{
  const {folder,file,open,vault,safeStorage} = setup(t)
  assert.equal(await vault.get('x'),undefined)
  assert.equal(safeStorage.checks,0)
  assert.deepEqual(await vault.status(),{available:true, configured:none, error:''})
  assert(!existsSync(folder))
  const {credentials} = signingKey()
  const reports = await Promise.all([
    vault.save('x',{token:'  '+x.token+'\n'}),
    vault.save('polymarket',credentials),
    vault.save('github',github)
  ])
  assert.deepEqual(reports[0].configured,{...none,x:true})
  assert.deepEqual(reports[2].configured,{x:true,polymarket:true,github:true})
  assert.deepEqual(readdirSync(folder),[basename(file)])
  if (process.platform !== 'win32') {
    assert.equal(statSync(folder).mode & 0o777,0o700)
    assert.equal(statSync(file).mode & 0o777,0o600)
  }
  const reopened = open()
  assert.deepEqual(await reopened.status(),reports[2])
  for (const [provider,value] of Object.entries({x,polymarket:credentials,github})) {
    const secret = await reopened.get(provider)
    assert.deepEqual(structuredClone(secret),{})
    assert.equal(JSON.stringify(secret),'{}')
    for (const [key,field] of Object.entries(value)) {
      assert(secret[key] === field)
      assert(!readFileSync(file).includes(field))
      assert(!JSON.stringify(reports).includes(field))
    }
  }
  assert.deepEqual((await reopened.remove('x')).configured,{x:false,polymarket:true,github:true})
  assert.equal(await reopened.get('x'),undefined)
  const rotated = {token:'ghp_'+'fixture'.repeat(5)}
  await reopened.save('github',rotated)
  assert((await reopened.get('github')).token===rotated.token)
  assert((await reopened.get('polymarket')).secretKey===credentials.secretKey)
  await reopened.remove('polymarket')
  await reopened.remove('github')
  assert(!existsSync(file))
  assert.deepEqual((await reopened.remove('github')).configured,none)
})

test('Mac vaults keep their original Keychain identity until the last old credential is removed and the app restarts',async t=>{
  const {directory,folder,file,open} = setup(t,'darwin')
  const original = join(folder,'integrations.bin')
  const oldService = mockStorage()
  const legacy = ()=>hasLegacyMacVault(directory,'darwin')
  assert(!legacy())
  await open({legacyMac:true,safeStorage:oldService}).save('x',x)
  assert.deepEqual(readdirSync(folder),['integrations.bin'])
  assert(legacy())
  assert(!hasLegacyMacVault(directory,'linux'))
  assert(!hasLegacyMacVault(directory,'win32'))
  const prior = readFileSync(original)
  await assert.rejects(open().save('github',github),/Cannot read/)
  assert.deepEqual(readFileSync(original),prior)
  const reopened = open({safeStorage:oldService,legacyMac:legacy()})
  assert((await reopened.get('x')).token===x.token)
  await reopened.remove('x')
  await reopened.save('github',github)
  assert(legacy())
  await reopened.remove('github')
  assert(!legacy())
  await open().save('x',x)
  assert.deepEqual(readdirSync(folder),[basename(file)])
  assert(!legacy())
  assert((await open().get('x')).token===x.token)
})

test('a competing Mac vault blocks reads and writes, including changes during a Keychain prompt',async t=>{
  const {directory,folder,file,safeStorage,vault,open} = setup(t,'darwin')
  const original = join(folder,'integrations.bin')
  await vault.save('x',x)
  const prior = readFileSync(file)
  const other = randomBytes(64)
  const encode = safeStorage.encryptStringAsync
  safeStorage.encryptStringAsync = async text=>{
    writeFileSync(original,other,{mode:0o600})
    return encode(text)
  }
  await assert.rejects(vault.save('github',github),/Could not update/)
  assert(!hasLegacyMacVault(directory,'darwin'))
  const checks = safeStorage.checks
  for(const blocked of [open(),open({legacyMac:true})]){
    assert(!(await blocked.status()).available)
    await assert.rejects(blocked.get('x'),/Cannot read/)
    await assert.rejects(blocked.remove('x'),/Cannot read/)
    await assert.rejects(blocked.save('github',github),/Cannot read/)
  }
  assert.equal(safeStorage.checks,checks)
  assert.deepEqual(readFileSync(file),prior)
  assert.deepEqual(readFileSync(original),other)
})

test('invalid inputs never overwrite or echo a saved credential',async t=>{
  const {vault,file} = setup(t)
  const {credentials} = signingKey()
  await vault.save('x',x)
  const prior = readFileSync(file)
  const invalid = [
    ['constructor',x],['__proto__',x],['../outside',x],['https://example.test/',x],
    ['x',{token:'Bearer '+x.token}], ['x',{token:'new\nheader'+x.token}], ['x',github],
    ['x',{token:'a'.repeat(4097)}],['x',{token:x.token,extra:1}],['x',{}],['x',null],
    ['x',{token:x.token+'%G9'}],['x',{token:'_'.repeat(50)}],
    ['github',x],['github',{token:'github_pat_'}], ['polymarket',{...credentials,keyId:'123'}],
    ['polymarket',{...credentials,secretKey:credentials.secretKey+'=='}],
    ['polymarket',{...credentials,secretKey:x.token}], ['polymarket',{...credentials,secretKey:'a'.repeat(45)}]
  ]
  for (const [provider,entry] of invalid) {
    await assert.rejects(vault.save(provider,entry),error=>!error.message.includes(x.token) &&
      !error.message.includes(credentials.secretKey) && !error.message.includes(credentials.keyId))
  }
  await assert.rejects(vault.remove('toString'),/Unknown/)
  assert.deepEqual(readFileSync(file),prior)
  assert((await vault.get('x')).token === x.token)
  await vault.save('polymarket',{...credentials,secretKey:randomBytes(64).toString('base64')})
})

test('locked and insecure keyrings cannot read or change saved credentials',async t=>{
  const {vault,open,file,safeStorage} = setup(t,'linux')
  await vault.save('x',x)
  const prior = readFileSync(file)
  for (const fake of [
    ...['basic_text','unknown','other'].map(name=>({...safeStorage,getSelectedStorageBackend:()=>name})),
    {...safeStorage,getSelectedStorageBackend:undefined},
    {...safeStorage,isAsyncEncryptionAvailable:async()=>false},
    {...safeStorage,isAsyncEncryptionAvailable:async()=>{throw Error(x.token)}},
    {...safeStorage,encryptStringAsync:undefined}
  ]) {
    const locked = open({safeStorage:fake,platform:'linux'})
    const status = await locked.status()
    assert(!status.available && !status.error.includes(x.token))
    assert.deepEqual(status.configured,none)
    await assert.rejects(locked.get('x'),/Secure storage is unavailable/)
    await assert.rejects(locked.save('github',github),/Secure storage is unavailable/)
    await assert.rejects(locked.remove('x'),/Secure storage is unavailable/)
    assert.deepEqual(readFileSync(file),prior)
  }
  const linux = open({platform:'linux'})
  assert((await linux.get('x')).token===x.token)
})

test('corrupt, unreadable or newer formats fail closed without overwriting the original',async t=>{
  const {file,vault,safeStorage} = setup(t)
  await vault.save('x',x)
  const cases = [Buffer.alloc(0),randomBytes(55),Buffer.alloc(65537)]
  for(const payload of [
    '{', '{"version":1,"entries":{"x":null}}', '{"version":2,"entries":{}}',
    '{"version":1,"entries":{"future":{}}}', '{"version":1,"entries":{},"future":true}',
    '{"version":1,"entries":[]}', '{"version":1,"entries":{},"entries":{}}'
  ]) cases.push(await safeStorage.encryptStringAsync(payload))
  for(const prior of cases){
    writeFileSync(file,prior)
    const status = await vault.status()
    assert(!status.available && !status.error.includes(x.token))
    await assert.rejects(vault.save('x',x),/Cannot read/)
    await assert.rejects(vault.get('polymarket'),/Cannot read/)
    await assert.rejects(vault.remove('x'),/Cannot read/)
    assert.deepEqual(readFileSync(file),prior)
  }
})

test('failed key rotation, plaintext output and concurrent file changes preserve the existing data',async t=>{
  const {file,vault,safeStorage,open} = setup(t)
  await vault.save('x',x)
  const first = readFileSync(file)
  safeStorage.rotate = true
  assert((await vault.get('x')).token===x.token)
  safeStorage.rotate = false
  const prior = readFileSync(file)
  assert(!first.equals(prior))
  for (const encryptStringAsync of [
    async text=>Buffer.from(text),
    async ()=>randomBytes(128),
    async ()=>{throw Error('provider returned '+x.token)}
  ]) {
    const broken = open({safeStorage:{...safeStorage,encryptStringAsync}})
    await assert.rejects(broken.save('github',github),error=>/Could not update/.test(error.message) && !error.message.includes(x.token))
    assert.deepEqual(readFileSync(file),prior)
  }
  const original = safeStorage.encryptStringAsync
  safeStorage.encryptStringAsync = async text=>{
    writeFileSync(file,first)
    return original(text)
  }
  await assert.rejects(vault.save('github',github),/Could not update/)
  assert.deepEqual(readFileSync(file),first)
  assert((await vault.get('x')).token===x.token)
})

test('insecure permissions, linked vaults and unexpected file types are refused',{skip:process.platform==='win32'},async t=>{
  const {directory,folder,file,vault} = setup(t)
  await vault.save('x',x)
  const prior = readFileSync(file)
  chmodSync(file,0o644)
  await assert.rejects(vault.get('x'),/Cannot read/)
  chmodSync(file,0o600)
  const other = join(directory,'other')
  linkSync(file,other)
  await assert.rejects(vault.remove('x'),/Cannot read/)
  rmSync(file)
  symlinkSync(other,file)
  await assert.rejects(vault.save('x',x),/Cannot read/)
  rmSync(file)
  mkdirSync(file)
  await assert.rejects(vault.get('x'),/Cannot read/)
  rmSync(folder,{recursive:true})
  symlinkSync(directory,folder)
  await assert.rejects(vault.save('x',x),/Cannot read/)
  assert.deepEqual(readFileSync(other),prior)
})

test('trusted X reads override files, invalid inputs never use fallback and public feeds receive no authorization',async t=>{
  const {directory,vault} = setup(t)
  await vault.save('x',x)
  const priorToken='legacy-file-value'
  writeFileSync(join(directory,'x-bearer.txt'),priorToken)
  const auth = []
  const fetchImpl = async (url,init)=>{
    auth.push(init.headers.Authorization)
    return Response.json(url.origin==='https://api.x.com'?{data:{username:'Example'}}:{feed:[]})
  }
  const credentials = await vault.get('x')
  const result = await readSocial('x','example',{credentials,fetchImpl,directory})
  assert(!JSON.stringify(result).includes(x.token))
  await readSocial('bluesky','example.test',{credentials,fetchImpl,directory})
  await assert.rejects(readSocial('x','example',{credentials:null,fetchImpl,directory}),/saved X/)
  await vault.remove('x')
  await readSocial('x','example',{credentials:await vault.get('x'),fetchImpl,directory})
  assert(auth.length===3 && auth[0]==='Bearer '+x.token && auth[1]===undefined && auth[2]==='Bearer '+priorToken)
})

test('trusted Polymarket credentials sign fixed-origin GETs and cannot be replaced by a fallback after a bad input',async t=>{
  const {directory,vault} = setup(t)
  const {credentials,publicKey} = signingKey()
  await vault.save('polymarket',credentials)
  const credentialsPath = join(directory,'local.env')
  const fallback = signingKey().credentials
  writeFileSync(credentialsPath,`POLYMARKET_KEY_ID=${fallback.keyId}\nPOLYMARKET_SECRET_KEY=${fallback.secretKey}`)
  const checks = []
  const fetcher = async (url,{headers,method})=>{
    const message = Buffer.from(headers['X-PM-Timestamp']+'GET'+url.pathname)
    const signature = Buffer.from(headers['X-PM-Signature'],'base64')
    checks.push(url.origin==='https://api.polymarket.us' && method==='GET' &&
      headers['X-PM-Access-Key']===credentials.keyId && verify(null,message,publicKey,signature))
    return Response.json(url.pathname.endsWith('/balances') ?
      {balances:[{currency:'USD',currentBalance:1,buyingPower:1}]} : {activities:[],eof:true})
  }
  const result = await readMarkets({credentials:await vault.get('polymarket'),credentialsPath,fetcher})
  assert.equal(result.walletBalance,1)
  assert(!JSON.stringify(result).includes(credentials.keyId) && !JSON.stringify(result).includes(credentials.secretKey))
  const invalid = await readMarkets({credentials:{},credentialsPath,fetcher})
  assert.equal(invalid.tradesAvailable,false)
  assert.deepEqual(checks,[true,true])
})
