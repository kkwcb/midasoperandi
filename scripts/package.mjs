// Build from an allowlist. The renderer is bundled by Vite. The backend only
// uses Node built-ins, so no development dependencies or user data ship.
// Default builds keep the host layout for CI. On a Mac, use the existing
// dist with node scripts/package.mjs --target linux-x64 (or win32-x64)
// to also create and verify the cross-platform archive.
import { packager } from '@electron/packager'
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'

const args=process.argv.slice(2)
if(args.length&&(args.length!==2||args[0]!=='--target'||!['linux-x64','win32-x64'].includes(args[1])))
  throw Error('Usage: node scripts/package.mjs [--target linux-x64|win32-x64]')
const target=args[1]
const platform=target?target.split('-')[0]:process.platform
const {name,productName,version,devDependencies}=JSON.parse(await readFile('package.json','utf8'))

async function crossOptions(pristine){
  // @electron/get validates downloaded and cached archives against the
  // checksums in the npm-pinned Electron package before running this hook.
  const checksums=JSON.parse(await readFile('node_modules/electron/checksums.json','utf8'))
  const file='electron-v'+devDependencies.electron+'-'+target+'.zip'
  if(!/^[a-f0-9]{64}$/.test(checksums[file]))throw Error('Missing pinned Electron checksum for '+target)
  return {
    platform,arch:'x64',download:{checksums},
    afterExtract:[({buildPath})=>cp(buildPath,pristine,{recursive:true,verbatimSymlinks:true})],
  }
}

async function archiveTarget(folder,pristine){
  const name=basename(folder)
  if(name!=='MidasOperandi-'+target)throw Error('Unexpected package target.')
  const file=name+(platform==='win32'?'.zip':'.tar.gz')
  const temporary=await mkdtemp(join('release','.archive-'))
  const archive=resolve(temporary,file)
  // Exclude host metadata and local account names. Archive the complete
  // runtime directory, including Chromium notices and Linux mode bits.
  const flags=process.platform==='darwin'?
    ['--no-mac-metadata','--no-xattrs','--no-acls','--no-fflags','--uid','0','--gid','0','--uname','root','--gname','root']:[]
  try{
    const format=platform==='win32'?['-a','-cf']:['-czf']
    const tar=process.platform==='win32'?'tar.exe':platform==='win32'&&process.platform==='linux'?'bsdtar':'tar'
    execFileSync(tar,[...format,archive,...flags,'-C','release',name])
    execFileSync(process.execPath,['scripts/verify-package.mjs',archive,'--target',target,pristine],{stdio:'inherit'})
    await rename(archive,resolve(file))
    console.log('Created '+file)
  }finally{
    await rm(temporary,{recursive:true,force:true})
  }
}

const scratch=await mkdtemp(join(tmpdir(),'midas-operandi-package-'))
const stage=join(scratch,'app'), pristine=join(scratch,'runtime')
try {
  await mkdir(stage)
  const copy=path=>cp(path,join(stage,path),{recursive:true})
  await writeFile(join(stage,'package.json'),JSON.stringify({
    name,productName,version,type:'module',main:'desktop/main.mjs'
  }))
  for(const path of ['desktop/main.mjs','desktop/preload.cjs','desktop/vault.mjs','desktop/alerts.mjs','desktop/background.mjs',
    'dist/index.html','dist/agents.png','dist/eye.png','dist/subrosa.png'])await copy(path)
  for(const file of await readdir('server'))if(file.endsWith('.mjs'))await copy('server/'+file)
  for(const file of await readdir('dist'))if(file.endsWith('-LICENSE.txt'))await copy('dist/'+file)
  for(const file of ['music.m4a','chat.wav','permission.wav','complete.wav','radio.wav','grab.wav','fall.wav','baritone.wav','splash.wav'])
    await copy('dist/audio/'+file)
  await mkdir('release',{recursive:true})
  const mac=platform==='darwin'
  // Packager uses the display name for the bundle and executable. Only
  // the enclosing distribution folder and archive omit spaces.
  const [built]=await packager({dir:stage,tmpdir:scratch,out:resolve('release'),name:productName,
    appBundleId:'local.subrosa.electron',electronVersion:devDependencies.electron,
    ...(target?await crossOptions(pristine):{}),
    ...(mac?{icon:resolve('mac/Subrosa.icns')}:platform==='win32'?{icon:resolve('desktop/Subrosa.ico')}:{}),prune:false,asar:true,overwrite:true})
  await cp('desktop/START-HERE.txt',join(built,'START-HERE.txt'))
  if(mac){
    const bundle=join(built,productName+'.app')
    execFileSync('codesign',['--force','--deep','--sign','-',bundle])
    execFileSync('codesign',['--verify','--deep','--strict',bundle])
  }
  const suffix=target||platform+'-'+process.arch
  if(basename(built)!==productName+'-'+suffix)throw Error('Unexpected build target.')
  const folder=resolve('release','MidasOperandi-'+suffix)
  if(built!==folder){
    await rm(folder,{recursive:true,force:true})
    await rename(built,folder)
  }
  console.log('Packaged '+folder)
  if(target)await archiveTarget(folder,pristine)
} finally {
  await rm(scratch,{force:true,recursive:true})
}
