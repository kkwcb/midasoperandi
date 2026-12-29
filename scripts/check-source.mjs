// Preflight for sharing the repository. No network, installation or file
// writes. Check both working copies and staged text even if they differ.
import {execFileSync} from 'node:child_process'
import {existsSync,lstatSync,readFileSync,readdirSync} from 'node:fs'
import {looksPrivate} from '../server/private-text.mjs'

const report=reason=>{console.error(reason);process.exitCode=1}
const git=(...args)=>execFileSync('git',args,{stdio:['ignore','pipe','ignore'],maxBuffer:32*1024*1024})
const generated=/^(?:\.qa|\.git|\.sound-sources|\.DS_Store|release|node_modules|dist|(?:Subrosa|Midas Operandi)\.app|(?:Subrosa|MidasOperandi)-.*\.(?:zip|tar\.gz))$/
const restricted=/(?:^|\/)(?:\.env[^/]*|\.npmrc|\.subrosa\.lock|vault|workspace|desktop-data|\.qa|\.sound-sources|team(?:\.v[12]-[^/]+|\.recovered-[^/]+)?\.json[^/]*|watch-permissions\.json[^/]*|x-bearer\.txt|market-source\.txt[^/]*|integrations(?:-midas)?\.bin|[^/]+\.(?:env|log|key|pem|pfx|p8|p12|mobileprovision))(?:\/|$)/i
const media=/\.(?:png|jpg|jpeg|icns|ico|m4a|wav|woff2)$/i
const encodedAuth=/(?:\b_basic_auth|_authToken|Authorization|[a-z_]+_BEARER_TOKEN|[a-z_]+_SECRET_KEY|[a-z_]+_API_KEY)\s*[:=]\s*["']?(?:Bearer\s+)?[a-z0-9%_./+=-]{20,}/i

function* exported(dir=''){
  for(const item of readdirSync(dir||'.',{withFileTypes:true})){
    if(!dir&&generated.test(item.name))continue
    const path=dir+item.name
    if(item.isDirectory())yield* exported(path+'/')
    else yield path
  }
}
function unsafe(bytes){
  if(bytes.includes(0))return true
  const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)
  return looksPrivate(text)||encodedAuth.test(text)
}
try{
  const tracked=existsSync('.git')
  const files=tracked?git('ls-files','--cached','-z').toString().split('\0').filter(Boolean):Array.from(exported())
  const changed=new Set(tracked?git('diff','--cached','--name-only','--diff-filter=ACMR','-z').toString().split('\0'):[])
  if(!files.includes('package.json')||!files.includes('desktop/main.mjs'))throw Error()
  let risky=0
  for(const file of files){
    if(restricted.test(file)||file.split('/').includes('..')||looksPrivate(file)){risky++;continue}
    const item=lstatSync(file)
    if(!item.isFile()||item.size>32*1024*1024){risky++;continue}
    if(media.test(file))continue
    if(unsafe(readFileSync(file))||changed.has(file)&&unsafe(git('show',':'+file)))risky++
  }
  if(risky)report(risky+' source file(s) need review for private paths, binary data or possible credentials. Inspect your changes locally before sharing.')
  else console.log('Checked '+files.length+' '+(tracked?'tracked':'exported')+' files. No known private records or credential patterns detected in source text.')
}catch{
  report('Source check could not finish. Check that the complete project is present and readable.')
}
