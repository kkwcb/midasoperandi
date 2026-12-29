// Public metadata only. These checks never use local npm settings, install
// packages, open stories or follow a URL returned by either service.
// https://github.com/npm/registry/blob/main/docs/REGISTRY-API.md
// https://hn.algolia.com/api
const maxBytes=512*1024
const packageName=/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/i
const keywords=/^[\p{L}\p{N}\p{M} .+#'-]+$/u
const credential=/(?:^|\b)(?:(?:npm_|gh[pousr]_|github_pat_|sk-|xox[baprs]-)[a-z0-9_-]{16,}|AKIA[A-Z0-9]{16})/i
class TechError extends Error {}

export function normalizeTech(kind,query){
  const input=typeof query==='string'?query.trim().normalize('NFC'):''
  if(credential.test(input))throw new TechError('Use only public names or search terms.')
  if(kind==='npm'){
    if(input.length>214||!packageName.test(input)||input.includes('..'))
      throw new TechError('Enter a public npm name such as react or @types/node.')
    return input.toLowerCase()
  }
  if(kind==='news'){
    const topic=input.replace(/ +/g,' ')
    if(topic.length>80||!keywords.test(topic)||!/[\p{L}\p{N}]/u.test(topic))
      throw new TechError('Enter up to 80 characters of public search terms.')
    return topic
  }
  throw new TechError('Unknown developer feed.')
}

async function request(kind,query,signal,fetchImpl){
  const npm=kind==='npm'
  const url=npm?new URL('https://registry.npmjs.org/'+query.replace('/','%2f')+'/latest'):
    new URL('https://hn.algolia.com/api/v1/search_by_date')
  if(!npm)url.search=new URLSearchParams({query,tags:'story',hitsPerPage:'10'})
  signal.throwIfAborted()
  const response=await fetchImpl(url,{
    signal,method:'GET',credentials:'omit',redirect:'error',cache:'no-store',
    headers:{Accept:'application/json','User-Agent':'MidasOperandi/3 (personal development watch)'},
  })
  if(!response.ok||Number(response.headers.get('content-length'))>maxBytes){
    await response.body?.cancel()
    if(response.status===429)throw new TechError('Source rate limit reached. Try again later.')
    if(npm&&response.status===404)throw new TechError('Public package or latest tag not found.')
    throw new Error()
  }
  let size=0
  const chunks=[]
  for await(const chunk of response.body){
    signal.throwIfAborted()
    if((size+=chunk.length)>maxBytes)throw new Error()
    chunks.push(chunk)
  }
  signal.throwIfAborted()
  const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)))
  return npm?release(query,data,response.headers):stories(query,data)
}

function release(title,data,headers){
  const version=data.version
  if(data.name!==title||data.private===true||typeof version!=='string')throw new Error()
  // A maintainer can point latest at a prerelease. Keep this a stable
  // version watch and never interpret or display arbitrary suffixes.
  if(!/^(?:0|[1-9]\d{0,9})(?:\.(?:0|[1-9]\d{0,9})){2}$/.test(version))
    throw new TechError('The npm latest tag has no stable version.')
  const modified=Date.parse(headers.get('last-modified'))
  const dated=Number.isFinite(modified)&&modified>0&&modified<=Date.now()+300_000
  const asOf=new Date(dated?modified:Date.now()).toISOString()
  // Last-Modified dates the registry response, not necessarily publication.
  return {
    title,value:'v'+version,detail:'npm latest tag'+(dated?' · Registry updated '+asOf.slice(0,10):''),
    source:'npm registry',asOf,metric:Number(version.split('.')[0]),latestId:version,
  }
}

function headline(raw){
  if(typeof raw!=='string'||raw.length>4096||credential.test(raw))return ''
  const text=raw.normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu,' ')
    .replace(/<[^<>]{1,512}>/g,' ').replace(/(?:https?:\/\/|www\.)\S+/gi,' ')
    .replace(/\s+/g,' ').trim()
  const chars=Array.from(text)
  return chars.length>180?chars.slice(0,179).join('')+'…':text
}

function story(hit){
  const id=hit?.objectID,created=hit?.created_at
  if(typeof id!=='string'||!/^[1-9]\d{0,14}$/.test(id)||
    !Array.isArray(hit._tags)||!hit._tags.includes('story')||
    typeof created!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(created))return
  const time=Date.parse(created)
  if(!Number.isFinite(time)||time<=0||time>Date.now()+300_000)return
  const at=new Date(time).toISOString(),text=headline(hit.title)
  if(text&&at.slice(0,19)===created.slice(0,19))return {id,text,at}
}

function stories(title,data){
  if(!Array.isArray(data.hits)||data.hits.length>10||(data.query!=null&&data.query!==title))throw new Error()
  const items=data.hits.map(story).filter(Boolean)
  if(data.hits.length&&!items.length)throw new Error()
  // Resolve ties consistently even if the search index reorders hits.
  items.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)||Number(b.id)-Number(a.id))
  const posts=[]
  for(const item of items){
    if(!posts.some(p=>p.id===item.id))posts.push(item)
    if(posts.length===3)break
  }
  return {
    title,value:posts.length+(posts.length===1?' story':' stories'),
    detail:posts[0]?.text||'No matching submissions found.',source:'Hacker News via Algolia',
    asOf:posts[0]?.at||new Date().toISOString(),metric:posts.length,latestId:posts[0]?.id||'',posts,
  }
}

export async function readTech(kind,query,{signal,fetchImpl=globalThis.fetch}={}){
  const normalized=normalizeTech(kind,query)
  const timeout=AbortSignal.timeout(12_000)
  const stop=signal?AbortSignal.any([signal,timeout]):timeout
  try{
    return await request(kind,normalized,stop,fetchImpl)
  }catch(error){
    if(stop.aborted)throw new TechError(signal?.aborted?'Check canceled.':'Source timed out. Try again later.')
    if(error instanceof TechError)throw error
    const source=kind==='npm'?'npm registry':'Hacker News'
    throw new TechError(source+' unavailable. Try again later.')
  }
}
