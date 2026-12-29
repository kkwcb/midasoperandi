import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, posix, win32 } from 'node:path'

export function teamHome(platform=process.platform,env=process.env,home=homedir()){
  const path=platform==='win32'?win32:posix
  if(env.SUBROSA_HOME)return path.resolve(env.SUBROSA_HOME)
  // A relative data root must not put player files into the install folder
  // or source checkout just because the app was launched there.
  const base=platform==='win32'
    ? (path.isAbsolute(env.APPDATA||'')?env.APPDATA:path.join(home,'AppData','Roaming'))
    : platform==='darwin'?path.join(home,'Library','Application Support')
    : path.isAbsolute(env.XDG_DATA_HOME||'')?env.XDG_DATA_HOME:path.join(home,'.local','share')
  return path.resolve(base,'Subrosa')
}

// Both desktop shells may be installed. Only one can own a team at a time.
export function claimTeam(directory) {
  mkdirSync(directory,{recursive:true,mode:0o700})
  const file=join(directory,'.subrosa.lock')
  const claim=()=>writeFileSync(file,String(process.pid),{flag:'wx',mode:0o600})
  try {claim()} catch (error) {
    if(error.code!=='EEXIST')throw error
    const pid=Number(readFileSync(file,'utf8'))
    if(!Number.isSafeInteger(pid)||pid<=0)throw error
    try {process.kill(pid,0);throw error} catch (probe) {
      if(probe.code!=='ESRCH')throw error
      unlinkSync(file)
      claim()
    }
  }
  return ()=>{
    try {if(readFileSync(file,'utf8')===String(process.pid))unlinkSync(file)} catch {}
  }
}
