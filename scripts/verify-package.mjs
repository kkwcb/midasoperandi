// After npm run package, compare the bundle with the pinned Electron runtime
// and the project sources. CI also supplies the ZIP or tarball before upload.
import { extractFile, getRawHeader } from '@electron/asar'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, createReadStream, lstatSync, openSync, readFileSync, readdirSync, readlinkSync, readSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

// Host builds compare against the installed runtime. For a foreign target,
// package.mjs passes a snapshot of the checksum-verified target extraction.
const [archive,...options]=process.argv.slice(2)
const [flag,target,reference]=options
if(options.length&&(options.length!==3||flag!=='--target'||!['linux-x64','win32-x64'].includes(target)||!reference))
  throw Error('Invalid package verification arguments.')
const [platform,arch]=target?target.split('-'):[process.platform,process.arch]
const mac = platform === 'darwin', windows = platform === 'win32'
const name = 'MidasOperandi-'+platform+'-'+arch
const root = join('release',name)
const original = reference || join('node_modules','electron','dist')
const asar = mac ? 'Midas Operandi.app/Contents/Resources/app.asar' : 'resources/app.asar'
const executable = mac ? 'Midas Operandi.app/Contents/MacOS/Midas Operandi' : windows ? 'Midas Operandi.exe' : 'Midas Operandi'
const notices = ['LICENSE','LICENSES.chromium.html']
const guide = 'START-HERE.txt'
const {version,devDependencies} = JSON.parse(readFileSync('package.json','utf8'))
const manifest = {name:'midas-operandi',productName:'Midas Operandi',version,type:'module',main:'desktop/main.mjs'}

class VerificationError extends Error {}
function check(ok,reason) {
  if (!ok) throw new VerificationError(reason)
}

// Do not follow framework symlinks. Compare each target with Electron's own
// link, and refuse new files anywhere in the bundle, even outside app.asar.
function inventory(folder,prefix='',files=new Map()) {
  for (const entry of readdirSync(folder,{withFileTypes:true})) {
    const path = join(folder,entry.name)
    const key = prefix+entry.name
    if (entry.isDirectory()) {
      files.set(key+'/',null)
      inventory(path,key+'/',files)
    } else {
      check(entry.isFile() || entry.isSymbolicLink(),'Unexpected file type in the runtime.')
      files.set(key,entry.isSymbolicLink() ? readlinkSync(path) : null)
    }
  }
  return files
}

// Check the actual CPU and executable format, independently of the folder
// name. Read only the ELF header or the DOS and PE headers.
function verifyX64(file){
  const fd=openSync(file,'r')
  const read=(offset,size)=>{
    const bytes=Buffer.alloc(size)
    check(readSync(fd,bytes,0,size,offset)===size,'Incomplete executable header.')
    return bytes
  }
  try{
    const header=read(0,64)
    if(windows){
      check(header.readUInt16LE(0)===0x5a4d,'Missing Windows executable header.')
      const pe=read(header.readUInt32LE(0x3c),26)
      check(pe.readUInt32LE(0)===0x4550&&pe.readUInt16LE(4)===0x8664&&pe.readUInt16LE(24)===0x20b,
        'Expected a Windows x64 executable.')
    }else{
      check(header.readUInt32BE(0)===0x7f454c46&&header[4]===2&&header[5]===1&&header.readUInt16LE(18)===62,
        'Expected a Linux x64 executable.')
    }
  }finally{closeSync(fd)}
}

async function digest(file){
  const hash=createHash('sha256')
  for await(const chunk of createReadStream(file))hash.update(chunk)
  return hash.digest('hex')
}

async function verifyRuntime() {
  const expected = new Map()
  expected.set(guide,null)
  for (const [file,link] of inventory(original)) {
    const dest = mac ? file.replaceAll('Electron.app','Midas Operandi.app')
      .replaceAll('Electron Helper','Midas Operandi Helper').replaceAll('Contents/MacOS/Electron','Contents/MacOS/Midas Operandi')
      : file.replace(/^electron(?:\.exe)?$/,executable)
    expected.set(dest.replace(/\/default_app\.asar$/,'/app.asar'),link)
  }
  const actual = inventory(root)
  for (const [file,link] of actual) {
    // Ad hoc signing creates one CodeResources file for each signed bundle.
    if (mac && link === null && /\/(?:Contents|Versions\/A)\/_CodeSignature\/(?:CodeResources)?$/.test(file)) continue
    check(expected.get(file) === link,'Unexpected runtime file or symlink.')
  }
  for (const file of expected.keys()) check(actual.has(file),'Missing an Electron runtime file.')
  const help=readFileSync(join(root,guide))
  check(help.length&&help.equals(readFileSync(join('desktop',guide)))&&!sensitive.some(pattern=>pattern.test(help.toString())),
    'Missing, stale or unsafe player guide.')
  for (const file of [...notices,'version']) {
    const bytes = readFileSync(join(root,file))
    check(bytes.length && bytes.equals(readFileSync(join(original,file))),'Runtime versions or notices differ.')
  }
  check(readFileSync(join(root,'version'),'utf8').trim().replace(/^v/,'') === devDependencies.electron,
    'Electron version does not match package.json.')
  const entry = lstatSync(join(root,executable))
  check(entry.isFile() && entry.size && (windows || (entry.mode & 0o111)), 'Missing or invalid executable.')
  if(!mac&&arch==='x64')verifyX64(join(root,executable))
  if(target){
    // Only the app ASAR and the Windows PE resources should change.
    for(const [file,link] of actual){
      if(link!==null||file.endsWith('/')||file===asar||file===guide||(windows&&file===executable))continue
      const source=file===executable?'electron':file
      check(await digest(join(root,file))===await digest(join(original,source)),'Unexpected changed runtime file.')
    }
  }
  return actual
}

function sources() {
  const names = ['desktop/main.mjs','desktop/preload.cjs','desktop/vault.mjs','desktop/alerts.mjs','desktop/background.mjs','dist/index.html',
    'dist/agents.png','dist/eye.png','dist/subrosa.png','dist/DM-Sans-LICENSE.txt','dist/React-LICENSE.txt',
    'dist/Three-LICENSE.txt','dist/Object-Assign-LICENSE.txt']
  for (const clip of ['music.m4a','chat.wav','permission.wav','complete.wav','radio.wav',
    'grab.wav','fall.wav','baritone.wav','splash.wav']) names.push('dist/audio/'+clip)
  for (const entry of readdirSync('server',{withFileTypes:true})) {
    if (!entry.name.endsWith('.mjs')) continue
    check(entry.isFile() && /^[a-z][a-z0-9-]*\.mjs$/.test(entry.name) &&
      !/(?:^|-)(?:tests?|dev|fixtures?|secrets?|mocks?)(?:-|\.)/.test(entry.name),'Unexpected server module.')
    names.push('server/'+entry.name)
  }
  return new Set(names)
}

// Guard against accidental credential literals in approved code and the
// inlined renderer. Never print a match or the contents of an unknown file.
const sensitive = [
  /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/,
  /\b(?:gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_[a-zA-Z0-9_]{40,}|sk-(?:proj-)?[a-zA-Z0-9_-]{25,}|AKIA[A-Z0-9]{16})/,
  /(?:POLYMARKET_(?:SECRET_KEY|PRIVATE_KEY|KEY_ID)|X_BEARER_TOKEN|GITHUB_TOKEN)\s*[:=]\s*["']?[a-zA-Z0-9%_./+-]{16,}/,
  /["']Bearer [a-zA-Z0-9%_./+-]{20,}/,
]

function verifyApp() {
  const file = join(root,asar)
  const {header,headerSize} = getRawHeader(file)
  const remaining = sources()
  remaining.add('package.json')
  const folders = new Set(['desktop','dist','dist/audio','server'])
  let count = 0, bytes = 0
  function visit(files,prefix='') {
    for (const [key,item] of Object.entries(files)) {
      const path = prefix+key
      check(!item.unpacked && !('link' in item) && !/[/\\]/.test(key),'Unexpected ASAR entry.')
      if (item.files) {
        check(folders.delete(path),'Unexpected ASAR directory.')
        visit(item.files,path+'/')
        continue
      }
      check(remaining.delete(path),'Unexpected file in app.asar.')
      // The archive inventory uses slashes. ASAR looks up nested directories
      // using the separator of the host running the verifier.
      const data = extractFile(file,join(...path.split('/')),false)
      check(data.length && item.size === data.length,'Empty or truncated ASAR file.')
      count++
      bytes += data.length
      if (path === 'package.json') {
        check(isDeepStrictEqual(JSON.parse(data),manifest),'Unexpected app manifest, scripts or dependencies.')
        continue
      }
      const source = path === 'dist/index.html' ? path : path.replace(/^dist\//,'public/')
      check(lstatSync(source).isFile() && data.equals(readFileSync(source)),'Missing or stale copy of '+path+'.')
      if (/\.(mjs|cjs|html)$/.test(path)) {
        const text = data.toString()
        check(!sensitive.some(pattern=>pattern.test(text)),'Possible credential in application code.')
      }
    }
  }
  visit(header.files)
  check(!remaining.size && !folders.size,'Missing application files: '+[...remaining].join(', '))
  check(lstatSync(file).size === 8+headerSize+bytes,'Unexpected trailing data in app.asar.')
  return count
}

function verifyArchive(path,files) {
  // Read the archive without extracting it to disk. Both Windows and macOS
  // provide bsdtar for ZIP, and the Linux job creates a gzip-compressed tar.
  const command=process.platform==='win32'?'tar.exe':windows&&process.platform==='linux'?'bsdtar':'tar'
  const tar = (...args)=>execFileSync(command,args,
    {maxBuffer:64*1024*1024,stdio:['ignore','pipe','pipe']})
  const pending = new Set([...files.keys()].filter(file=>!file.endsWith('/')).map(file=>name+'/'+file))
  for (const entry of tar('-tf',path).toString().split(/\r?\n/)) {
    const file = entry.replaceAll('\\','/')
    if (!file || file === name+'/') continue
    if (file.endsWith('/')) {
      check(file.startsWith(name+'/') && files.has(file.slice(name.length+1)),'Unexpected archive directory.')
      continue
    }
    check(pending.delete(file),'Unexpected or duplicate file in the release archive.')
  }
  check(!pending.size,'Release archive is missing files.')
  for (const file of [asar,...notices,'version',guide]) {
    const packed = tar('-xOf',path,name+'/'+file)
    check(packed.equals(readFileSync(join(root,file))),'Application or notices changed during archiving.')
  }
}

try {
  const files = await verifyRuntime()
  const count = verifyApp()
  if (archive) {
    verifyArchive(archive,files)
    console.log('Archive SHA-256 '+await digest(archive))
  }
  console.log('Verified '+name+', '+count+' application files, runtime notices'+(archive?' and archive.':'.'))
} catch (error) {
  // File system, JSON and tar errors may contain private paths or file contents.
  console.error(error instanceof VerificationError ? error.message :
    'Package verification failed. Check the local Electron installation, build output and archive.')
  process.exitCode = 1
}
