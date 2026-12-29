import { createInterface } from 'node:readline'
import { claimTeam, teamHome } from './host.mjs'
import { Engine } from './engine.mjs'
import { marketFiles } from './connections.mjs'

process.umask(0o077)
const send = message => process.stdout.write(JSON.stringify(message) + '\n')
const input = createInterface({ input: process.stdin, crlfDelay: Infinity })
let engine, release
const markets=marketFiles(teamHome())
let accountRead
function reportMarkets(id) {
  // Never pass a path or URL from web content. Keep the authenticated read
  // out of the mission queue, Codex prompts, persistence and state snapshots.
  if(engine.store.data.hideFinances===true)return send({id,result:{masked:true}})
  const pending=accountRead??=markets.read()
  pending.then(result=>{
    if(engine)send({id,result:pending===accountRead?result:{masked:true}})
  },()=>{
    if(engine)send({id,error:'Unable to refresh the Polymarket US board.'})
  }).finally(()=>{if(accountRead===pending)accountRead=null})
}
function close() {
  if (engine) {
    try { engine.close() } catch { /* unfinished runs are recovered on the next open */ }
    engine = null
    release?.()
  }
  input.close()
  process.stdin.destroy()
}

input.once('close', close)
process.once('SIGTERM', close)
process.once('SIGINT', close)
process.stdout.once('error', close)

for await (const line of input) {
  let id
  if (input.closed) break
  try {
    let request
    try { request = JSON.parse(line) } catch { throw Error('Invalid request.') }
    id = request?.id
    if (typeof id !== 'string' || !id || typeof request.action !== 'string')
      throw Error('Missing request ID or action.')
    if (!engine) {
      try {
        const directory=teamHome()
        release??=claimTeam(directory)
        engine = new Engine({ directory, send, travelMs: 2600 })
      }
      catch { throw Error('Close any other copy of Midas Operandi and check the team folder.') }
    }
    if (request.action==='markets') reportMarkets(id)
    else if(request.action==='financePrivacy'){
      const response=await engine.request(request.action,request.payload)
      accountRead=null
      send({id,...response})
    }
    else if(request.action==='connections'||request.action==='marketSource'){
      if(request.action==='marketSource'){
        markets.select(request.payload?.source)
        accountRead=null
      }
      send({id,result:{available:false,configured:{},files:markets.state()}})
    }
    else send({ id, ...await engine.request(request.action, request.payload) })
  } catch (error) {
    send({ id, error: error.message })
  }
}
