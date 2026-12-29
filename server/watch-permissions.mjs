// A restored team file is data, not authorization to make API calls. Only
// grants created by a local action can restart an assigned check. Keep the
// grant list separate from exported teams, credentials, and agent workspaces.
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { writePrivateJSON } from './store.mjs'

export function watchPermissions(directory) {
  // Scope consent to this folder, even when a user copies an entire
  // profile including its sidecar files. A new folder needs review.
  const root=realpathSync(directory)
  const scope=[root,String(statSync(root,{bigint:true}).ino)]
  function fingerprint(w) {
    return createHash('sha256').update(JSON.stringify([scope,w.id,w.kind,w.agentId,w.query,w.every,w.dayTime,w.remaining,w.authorization,w.grantId])).digest('hex')
  }
  const file=join(directory,'watch-permissions.json')
  let grants=new Set()
  try{
    const saved=JSON.parse(readFileSync(file,'utf8'))
    if(saved.version===1&&Array.isArray(saved.grants))grants=new Set(saved.grants)
  }catch{/* Missing or damaged permissions never activate saved watches. */}
  function authorize(list,approvedId){
    const next=new Set()
    for(const w of list){
      // A fresh grant must only match the version of team.json written
      // alongside it, even if a crash splits the two atomic renames.
      if(w.id===approvedId&&!w.paused&&!w.needsConsent)w.grantId=randomUUID()
      const hash=fingerprint(w)
      if(!w.paused&&!w.needsConsent&&(w.id===approvedId||grants.has(hash)))next.add(hash)
    }
    if(next.size===grants.size&&[...next].every(hash=>grants.has(hash)))return
    const before=grants
    const commit=value=>{
      writePrivateJSON(file,{version:1,grants:[...value]})
      grants=value
    }
    commit(next)
    return ()=>commit(before)
  }
  return {authorize,has:w=>grants.has(fingerprint(w))}
}
