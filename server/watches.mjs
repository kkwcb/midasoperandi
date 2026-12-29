import { randomUUID } from 'node:crypto'
import { readdir, lstat } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { dailyBrief } from './briefing.mjs'
import { alertReason } from './watch-changes.mjs'
import { nextCheck, reserve, validSchedule } from './watch-schedule.mjs'
import { watchPermissions } from './watch-permissions.mjs'
import { types, watchLabel } from './watch-types.mjs'
import { normalizePublic, readPublic } from './public-feeds.mjs'
import { readFeed, validateFeedQuery } from './feeds.mjs'
import { readSocial, socialHandle, xConfigured } from './social.mjs'
import { readRepo, validateRepo } from './github.mjs'
import { normalizeTech, readTech } from './tech-feeds.mjs'
import { checkText } from './private-text.mjs'

const maxWatches = 24
const limit = 48
const batchWindowMs = 150
const dueNow = Date.now
const interruptedX = 'X check interrupted before the result was saved. Usage may apply. Review before resuming.'
const publicFeed = kind => ['status','crypto','fx'].includes(kind)
const techFeed = kind => kind==='news'||kind==='npm'
const social = kind => kind==='bluesky'||kind==='x'
const current = (data,id) => data.watches?.find(w=>w.id===id)
const member = (data,id) => data.agents.some(a=>a.id===id)
const booked = (data,w) => data.jobs.some(j=>j.watchId===w.id)
const isOnDuty = (data,w) => !w.paused && !w.needsConsent && member(data,w.agentId)
export const watchCommands = new Set(['watchStart','watchPause','watchResume','watchRun','watchAssign','watchRemove','watchSeen','watchEdit','watchReadAll','watchPauseAll'])

function normalize(kind,query){
  checkText(query)
  if(kind==='weather'||kind==='stock')return validateFeedQuery(kind,query)
  if(publicFeed(kind))return normalizePublic(kind,query)
  if(techFeed(kind))return normalizeTech(kind,query)
  if(social(kind))return socialHandle(kind,query)
  if(kind==='github')return validateRepo(query)
  if(kind==='reminder'){
    if(typeof query!=='string'||!query.trim()||query.trim().length>160||/\p{Cc}/u.test(query))
      throw Error('Enter a single-line reminder of up to 160 characters.')
    return query.trim()
  }
  if(kind==='codex'){
    if(typeof query!=='string'||!query.trim()||query.length>1600)throw Error('Give this report up to 1,600 characters of instructions.')
    return query.trim()
  }
  return ''
}


function validAlert(spec,alert,threshold){
  return ['off','change'].includes(alert)||
    (spec.numeric&&['above','below'].includes(alert)&&Number.isFinite(threshold)&&Math.abs(threshold)<=1e12)
}
const text=(value,size=6000)=>typeof value==='string'&&value.length<=size
const stamp=t=>Number.isSafeInteger(t)&&t>=0&&t<=8640000000000000
const optional=(value,check)=>value==null||check(value)
function validReading(row,latest=false){
  if(!row||Array.isArray(row)||typeof row!=='object'||
    !optional(row.metric,Number.isFinite)||!optional(row.asOf,v=>text(v,64)&&Number.isFinite(Date.parse(v))))return false
  if(!latest){
    if(!optional(row.reason,v=>text(v,256))||!stamp(row.at)||!text(row.agentId,128)||typeof row.alert!=='boolean'||!text(row.error))return false
    if(row.error)return true
  }else if(!text(row.title,512)||!text(row.source,128)||!text(row.asOf,64)||
    !optional(row.latestId,v=>text(v,512))||
    !optional(row.samples,v=>Array.isArray(v)&&v.length<=365&&v.every(Number.isFinite))||
    !optional(row.posts,v=>Array.isArray(v)&&v.length<=3&&v.every(p=>p&&text(p.id,512)&&text(p.text,512)&&
      text(p.at,64)&&Number.isFinite(Date.parse(p.at)))))return false
  return text(row.value,512)&&text(row.detail)
}

function validSaved(w){
  return w&&text(w.id,128)&&w.id&&text(w.agentId,128)&&typeof w.kind==='string'&&Object.hasOwn(types,w.kind)&&
    types[w.kind].every.includes(w.every)&&validAlert(types[w.kind],w.alert,w.threshold)&&
    normalize(w.kind,w.query)===w.query&&typeof w.paused==='boolean'&&
    optional(w.reservedAt,t=>stamp(t)&&w.kind!=='codex'&&(w.kind==='x'||w.remaining!=null))&&
    typeof w.unread==='boolean'&&optional(w.lastAlert,r=>r&&stamp(r.at)&&text(r.reason,256))&&text(w.error)&&stamp(w.nextAt)&&stamp(w.lastAt)&&stamp(w.createdAt)&&
    Number.isSafeInteger(w.checks)&&w.checks>=0&&Array.isArray(w.history)&&
    w.history.length<=Math.min(w.checks,limit)&&w.history.every(h=>validReading(h))&&
    optional(w.latest,v=>validReading(v,true))
}

function validateAssignment(data,p,now){
  const {agentId,kind,every,alert='change',threshold}=p
  if(!member(data,agentId))throw Error('Choose an active agent.')
  if(typeof kind!=='string'||!Object.hasOwn(types,kind))throw Error('Unknown watch type.')
  const spec=types[kind]
  validSchedule(spec,p)
  if(spec.usage&&p.confirmUsage!==true)throw Error('Confirm the usage of this recurring check.')
  if(!validAlert(spec,alert,threshold))
    throw Error('Enter a valid alert threshold.')
  if(data.watches?.length>=maxWatches)throw Error('Remove a watch before adding more.')
  const query=normalize(kind,p.query)
  if(data.watches?.some(w=>w.kind===kind&&w.query.toLowerCase()===query.toLowerCase()))
    throw Error('This watch is already on the desk.')
  const dayTime=p.dayTime||''
  const remaining=kind==='reminder'&&p.remaining===undefined?1:p.remaining??null
  const nextAt=dayTime||kind==='reminder'?nextCheck({dayTime,every},now):now
  return {id:randomUUID(),agentId,kind,query,every,dayTime,remaining,alert,threshold:spec.numeric&&['above','below'].includes(alert)?threshold:null,
    createdAt:now,paused:false,checks:0,nextAt,lastAt:0,history:[],error:'',latest:null,unread:false}
}

export function stopOwnerWatches(data,agentId){
  for(const w of data.watches||[])if(w.agentId===agentId){
    delete w.reservedAt
    w.paused=true
    w.error='Owner terminated. Assign a new agent to resume.'
    w.nextAt=0
  }
  data.jobs=data.jobs.filter(j=>!(j.watchId&&j.agentId===agentId))
}

function apply(data,action,p,running,now){
  if(action==='watchStart'){
    const w=validateAssignment(data,p,now)
    ;(data.watches??=[]).unshift(w)
    return w.id
  }
  if(action==='watchPauseAll'){
    for(const watch of data.watches||[])if(!watch.paused)apply(data,'watchPause',{id:watch.id},false,now)
    return
  }
  if(action==='watchReadAll'){
    for(const watch of data.watches||[])watch.unread=false
    return
  }
  const w=current(data,p.id)
  if(!w)throw Error('Watch not found.')
  const cancel=()=>{
    delete w.reservedAt
    data.jobs=data.jobs.filter(j=>j.watchId!==w.id)
  }
  switch(action){
    case 'watchEdit':{
      if(running||booked(data,w))throw Error('Wait for this check to finish or pause the watch first.')
      const spec=types[w.kind]
      if(!w.paused&&spec.usage&&p.confirmUsage!==true)throw Error('Confirm the updated recurring check.')
      validSchedule(spec,p)
      if(!validAlert(spec,p.alert,p.threshold))throw Error('Enter a valid alert threshold.')
      const timeChanged=w.every!==p.every||w.dayTime!==(p.dayTime||'')
      w.every=p.every
      w.dayTime=p.dayTime||''
      w.alert=p.alert
      w.threshold=['above','below'].includes(p.alert)?p.threshold:null
      if(p.remaining!==undefined)w.remaining=p.remaining
      if(!w.paused&&timeChanged)w.nextAt=nextCheck(w,now)
      break
    }
    case 'watchPause':
      cancel()
      w.paused=true
      w.nextAt=0
      break
    case 'watchAssign':
      if(!member(data,p.agentId))throw Error('Choose an active agent.')
      if(w.agentId===p.agentId)throw Error('Choose a different teammate.')
      cancel()
      if(!member(data,w.agentId))w.error=''
      w.agentId=p.agentId
      if(w.remaining===0)w.paused=true
      if(w.paused)w.nextAt=0
      else if(w.kind!=='reminder')w.nextAt=nextCheck(w,now)
      break
    case 'watchResume':
    case 'watchRun':
      if(!member(data,w.agentId))throw Error('Hand this watch to an active agent first.')
      if(running||booked(data,w))throw Error('A check is already in progress.')
      if(w.remaining===0)throw Error('Set a new check limit before resuming.')
      if(w.paused&&action==='watchRun')throw Error('Resume this watch first.')
      if(!w.paused&&action==='watchResume')throw Error('This watch is already active.')
      if((types[w.kind].usage||w.needsConsent)&&p.confirmUsage!==true)throw Error('Confirm this recurring check first.')
      delete w.needsConsent
      w.paused=false
      w.nextAt=action==='watchResume'&&(w.dayTime||w.kind==='reminder')?nextCheck(w,now):now
      break
    case 'watchSeen':
      w.unread=false
      break
    case 'watchRemove':
      cancel()
      data.watches=data.watches.filter(x=>x!==w)
      break
    default: throw Error('Unknown watch command.')
  }
  return w.id
}

// Store compact, bounded evidence of each run. Never mix feed text or API
// credentials into a chat, agent memory, standup message or model prompt.
function historyEntry(w,result,error,now,reason){
  const alert=!!reason
  w.checks++
  w.lastAt=now
  w.history.unshift({at:now,agentId:w.agentId,error,alert,reason,value:result?.value,
    detail:result?.detail,metric:result?.metric,asOf:result?.asOf})
  w.history.length=Math.min(limit,w.history.length)
  w.error=error
  if(!error)w.latest=result
  if(alert){w.unread=true;w.lastAlert={at:now,reason};return 'chat'}
}

export function recordCheck(data,id,result,error,now=dueNow()){
  const w=current(data,id)
  if(!w||!isOnDuty(data,w))return
  delete w.reservedAt
  if(w.remaining===0||(error&&types[w.kind].usage))w.paused=true
  w.nextAt=w.paused?0:nextCheck(w,now)
  const cue=historyEntry(w,result,error,now,alertReason(w,result,error))
  // A completed assignment can be worth hearing about even when nothing
  // crossed a threshold. Keep the event out of the change history.
  if(!cue&&!error&&w.remaining===0&&w.alert!=='off')return 'complete'
  return cue
}

function interruptRead(w){
  const at=w.reservedAt
  delete w.reservedAt
  if(w.paused)return
  const paid=w.kind==='x'
  const error=paid?interruptedX:'Check interrupted before the result was saved. This attempt counted toward the limit.'
  const reason=alertReason(w,null,error)?(paid?'X check interrupted · Watch paused':'Check interrupted'):''
  historyEntry(w,null,error,at,reason)
  // Keep the reserved next appointment for free checks with attempts left.
  if(paid||w.remaining===0){w.paused=true;w.nextAt=0}
  if(paid)w.needsConsent=true
}

export function reportResult(data,job,answer,error,now){
  const detail=answer?.reply?.trim().slice(0,6000)
  return recordCheck(data,job.watchId,detail&&{
    title:'Codex report',value:'Brief ready',detail,source:'Codex CLI',asOf:new Date(now).toISOString()
  },error||(!detail?'No report returned.':''),now)
}

export function watchSummary(data,agentId) {
  const mine=(data.watches||[]).filter(w=>w.agentId===agentId&&!w.paused)
  if(!mine.length)return ''
  const first=mine[0]
  const extra=mine.length>1?' and '+(mine.length-1)+' more':''
  if(first.kind==='reminder')return 'Reminder set'+extra
  return 'Monitoring '+watchLabel(first)+extra+(first.error?' · Check failed':
    first.latest&&['pulse','workspace','weather','stock','status','crypto','fx'].includes(first.kind)?' · '+first.latest.value:'')
}

async function workspaceCheck(folder,signal){
  // Top-level visible files only. Names and file contents stay out of state.
  const entries=await readdir(folder,{withFileTypes:true})
  const files=entries.filter(f=>f.isFile()&&!f.name.startsWith('.'))
  if(files.length>2000)throw Error('More than 2,000 top-level files. Use a smaller workspace.')
  let bytes=0,latest=0
  for(let i=0;i<files.length;i+=32){
    signal.throwIfAborted()
    const stats=await Promise.all(files.slice(i,i+32).map(f=>lstat(join(folder,f.name)).catch(()=>null)))
    for(const f of stats)if(f?.isFile()){
      bytes+=f.size
      latest=Math.max(latest,f.mtimeMs)
    }
  }
  return {title:'Workspace',value:files.length+(files.length===1?' file':' files'),metric:files.length,latestId:latest+'-'+bytes,
    detail:bytes.toLocaleString('en-US')+' bytes · Top-level files only',asOf:new Date().toISOString(),source:'Local workspace'}
}
function pulse(data){
  const active=data.jobs.filter(j=>j.progress).length
  const queued=data.jobs.length-active
  const waiting=data.tasks.filter(t=>t.status==='Permission').length
  const done=data.tasks.filter(t=>t.status==='Done').length
  return {title:'Team pulse',value:active+' running',detail:queued+' queued · '+waiting+' awaiting approval · '+done+' completed',
    metric:active+queued,latestId:[active,queued,waiting,done].join('/'),source:'Local mission log',asOf:new Date().toISOString()}
}

export class WatchDesk {
  constructor(engine,{read,clock=dueNow,credential=async()=>undefined}={}){
    this.engine=engine
    this.clock=clock
    this.credential=credential
    this.directory=dirname(engine.store.workspace)
    this.permissions=watchPermissions(this.directory)
    this.running=new Map()
    this.stopped=false
    this.pauseVersion=0
    this.xVersion=0
    this.changingX=false
    this.interruptedRead=false
    this.read=read||this.provider
  }
  restore(data){
    if(data.watches===undefined)return false
    if(!Array.isArray(data.watches))throw Error('Invalid saved watches.')
    const restored=[]
    const seen=new Set()
    let changed=false
    for(const w of data.watches){
      // Preserve unsupported rows outside the scheduler. They stay on disk
      // for recovery, without reaching UI, providers or prompts.
      try {
        if(!validSaved(w)||seen.has(w.id)||restored.length>=maxWatches)throw Error()
        validSchedule(types[w.kind],{...w,remaining:w.remaining===0?null:w.remaining})
      }catch{
        if(!Array.isArray(data.unsupportedWatches))data.unsupportedWatches=[]
        data.unsupportedWatches.push(w)
        changed=true
        continue
      }
      seen.add(w.id)
      if(w.reservedAt!=null){
        interruptRead(w)
        this.interruptedRead=true
        changed=true
      }
      if(w.remaining===0&&!w.paused&&!booked(data,w)){
        w.paused=true
        w.nextAt=0
        changed=true
      }
      if(w.needsConsent||(!w.paused&&!this.permissions.has(w))){
        w.paused=true
        w.nextAt=0
        w.needsConsent=true
        if(w.error!==interruptedX)w.error='Restored watch. Review the source and schedule before resuming.'
        changed=true
      }
      if(!member(data,w.agentId)){
        w.paused=true
        w.nextAt=0
        w.error='Assign a new agent to resume.'
        changed=true
      }
      // Keep future wall-clock runs at the selected local time when a
      // laptop changes time zone while closed. Preserve a single overdue run.
      const now=this.clock()
      if(!w.paused&&w.dayTime&&w.nextAt>now){
        const expected=nextCheck(w,now)
        if(w.nextAt!==expected){w.nextAt=expected;changed=true}
      }
      restored.push(w)
    }
    data.watches=restored
    return changed
  }
  async provider(w,signal){
    if(w.kind==='reminder')return {
      title:w.query,value:'Reminder due',detail:'Open the schedule to change the next reminder.',
      source:'Local clock',asOf:new Date(this.clock()).toISOString()
    }
    if(w.kind==='brief')return dailyBrief(this.engine.store.data,this.clock())
    if(w.kind==='pulse')return pulse(this.engine.store.data)
    if(w.kind==='workspace')return workspaceCheck(this.engine.store.workspace,signal)
    if(publicFeed(w.kind))return readPublic(w.kind,w.query,{signal})
    if(techFeed(w.kind))return readTech(w.kind,w.query,{signal})
    if(social(w.kind)){
      const credentials=w.kind==='x'?await this.credential('x'):undefined
      signal.throwIfAborted()
      if(w.kind==='x' && w.authorization!==(credentials?'vault':'file'))
        throw Error('The X credential source changed. Review Integrations and resume to authorize it.')
      return readSocial(w.kind,w.query,{signal,directory:this.directory,credentials})
    }
    if(w.kind==='github')return readRepo(w.query,{signal,credentials:await this.credential('github')})
    return readFeed(w.kind,w.query,{signal})
  }
  snapshot(){
    const {data}=this.engine.store
    return (data.watches||[]).map(({grantId,reservedAt,...w})=>({...w,running:this.running.has(w.id)||booked(data,w)}))
  }
  async changeXCredentials(update){
    if(this.engine.closed)throw Error('Midas Operandi is closing.')
    if(this.changingX)throw Error('Wait for the X integration update to finish.')
    // Invalidate approvals still waiting for the keychain, including new
    // watches that have no row to pause yet. Keep the gate closed through save.
    this.changingX=true
    this.xVersion++
    try{
      const active=w=>w.kind==='x'&&!w.paused
      if(this.engine.store.data.watches?.some(active)){
        this.engine.change(data=>{
          for(const w of data.watches.filter(active))apply(data,'watchPause',{id:w.id})
        })
        this.reconcile()
        // A keychain prompt can stall or fail after the durable pause.
        this.engine.send({state:this.engine.snapshot()})
      }
      return await update()
    }finally{this.changingX=false}
  }
  async command(action,p){
    const engine=this.engine
    const version=this.pauseVersion
    const w=current(engine.store.data,p.id)
    const kind=action==='watchStart'?p.kind:w?.kind
    let authorization
    if(['watchStart','watchRun','watchResume'].includes(action)){
      if(kind==='x'){
        if(p.confirmUsage!==true)throw Error('Confirm this paid check first.')
        if(this.changingX)throw Error('Wait for the X integration update to finish.')
        const credentialsVersion=this.xVersion
        const hasVault=!!await this.credential('x')
        if(credentialsVersion!==this.xVersion)throw Error('X credentials changed. Review the watch and try again.')
        if(!hasVault&&!xConfigured(this.directory))throw Error('Connect X in Integrations first.')
        authorization=hasVault?'vault':'file'
        if(action==='watchRun'&&w.authorization!==authorization)
          throw Error('The X credential source changed. Pause, then review and resume this watch.')
      }
      if(kind==='codex'&&!engine.codex.available)throw Error('Connect Codex first.')
    }
    if(engine.closed)throw Error('Midas Operandi is closing.')
    if(version!==this.pauseVersion)throw Error('Watches were paused. Review the schedule before retrying.')
    if(action==='watchPauseAll')this.pauseVersion++
    return engine.change(data=>{
      const id=apply(data,action,p,this.running.has(p.id),this.clock())
      if(authorization)current(data,id).authorization=authorization
      return id
    },{grantWatch:['watchStart','watchAssign','watchResume','watchEdit'].includes(action)})
  }
  reconcile(){
    const {data}=this.engine.store
    for(const [id,request] of this.running){
      const w=current(data,id)
      if(!w||!isOnDuty(data,w)||request.agentId!==w.agentId){
        this.running.delete(id)
        request.controller.abort()
      }
    }
    if(this.batch&&![...this.running.values()].some(request=>request.ready)){
      clearTimeout(this.batch)
      this.batch=null
    }
    this.plan()
  }
  readingCount(){
    // Finished reads stay cancellable until their results are committed, but
    // no longer occupy a provider slot.
    let count=0
    for(const request of this.running.values())if(!request.ready)count++
    return count
  }
  nextAppointment(data){
    return (data.watches||[]).filter(w=>isOnDuty(data,w)&&!this.running.has(w.id)&&!booked(data,w))
      .sort((a,b)=>a.nextAt-b.nextAt)[0]
  }
  plan(){
    clearTimeout(this.timer)
    const {closed,store:{data}}=this.engine
    if(closed||this.stopped||this.readingCount()>=3)return
    const next=this.nextAppointment(data)
    if(!next)return
    // Bounded sleep rechecks the wall clock after laptop wake. Never replay
    // every missed check, especially for usage-based services.
    this.timer=setTimeout(()=>this.tick(),Math.max(0,Math.min(30000,next.nextAt-this.clock())))
    this.timer.unref()
  }
  tick(){
    const engine=this.engine,{data}=engine.store
    if(engine.closed||this.stopped)return
    const now=this.clock()
    let started=false,reserved=false
    try{
      for(const w of data.watches||[]){
        if(this.readingCount()>=3)break
        if(!isOnDuty(data,w)||w.nextAt>now||this.running.has(w.id)||booked(data,w))continue
        if(w.kind==='codex'){
          reserved=true
          engine.change(draft=>{
            reserve(current(draft,w.id),now)
            if(!engine.codex?.available)recordCheck(draft,w.id,null,'Codex is offline. Connect and resume.',now)
            else draft.jobs.push({id:randomUUID(),kind:'watch',agentId:w.agentId,watchId:w.id,text:w.query,write:false,owners:[w.agentId]})
            return w.id
          },{grantWatch:true})
          engine.schedule()
        }else{
          // Reserve a potentially billable read on disk before calling X.
          // Closing the app mid-request must not trigger a duplicate at startup.
          const limited=w.kind==='x'||w.remaining!=null
          if(limited)reserved=true
          if(limited)engine.change(draft=>{
            const row=current(draft,w.id)
            reserve(row,now)
            row.reservedAt=now
            return w.id
          },{grantWatch:true})
          const request={agentId:w.agentId,controller:new AbortController()}
          this.running.set(w.id,request)
          this.check(w,request)
        }
        started=true
      }
      if(started&&(reserved||!this.batch))engine.send({state:engine.snapshot()})
      this.plan()
    }catch{this.failed()}
  }
  failed(){
    this.stopped=true
    this.close()
    this.engine.send({error:'Watch checks stopped. Check the team folder and disk space, then reopen Midas Operandi.'})
  }
  async check(w,request){
    let result,error=''
    try{
      result=await this.read(w,request.controller.signal)
    }catch(err){
      error=err?.message && !err.code?err.message.slice(0,200):'Unable to read this source.'
    }
    const engine=this.engine
    if(engine.closed||this.running.get(w.id)!==request)return
    const now=this.clock()
    request.ready={result,error,now}
    // On wake a whole desk can finish in a burst. Save one team snapshot
    // for nearby results, without delaying paid or capped reservations.
    // Independent providers can finish a few milliseconds apart and carry
    // that spacing into the next cycle. Wait for near-due checks, but never
    // dispatch early or shift the actual timestamps in a reading's history.
    const next=this.nextAppointment(engine.store.data)
    if(w.kind==='x'||w.remaining!=null||(!this.readingCount()&&
      (!next||next.nextAt>now+batchWindowMs)))return this.flush()
    this.batch??=setTimeout(()=>this.flush(),batchWindowMs)
    this.plan()
  }
  flush(){
    clearTimeout(this.batch)
    this.batch=null
    const {engine}=this
    const ready=[]
    for(const [id,request] of this.running){
      if(!request.ready)continue
      this.running.delete(id)
      ready.push({id,agentId:request.agentId,...request.ready})
    }
    if(!ready.length)return
    try{
      const notice=engine.change(draft=>{
        const alerts=[]
        let finished
        for(const {id,agentId,result,error,now} of ready){
          if(current(draft,id)?.agentId!==agentId)continue
          const cue=recordCheck(draft,id,result,error,now)
          if(cue==='chat')alerts.push({kind:current(draft,id).kind==='reminder'?'reminder':'watch',watchId:id,agentId})
          if(cue==='complete')finished={kind:'watchDone',watchId:id,agentId}
        }
        return alerts.length>1?{kind:'watch',watchIds:alerts.map(a=>a.watchId)}:alerts[0]||finished
      })
      if(engine.closed)return
      const sound=notice?.kind==='watchDone'?'complete':notice?'chat':undefined
      engine.send({state:engine.snapshot(),sound,notice})
      this.plan()
    }catch{this.failed()}
  }
  close(){
    clearTimeout(this.timer)
    clearTimeout(this.batch)
    if(this.engine.closed&&!this.stopped)this.flush()
    for(const request of this.running.values())request.controller.abort()
    this.running.clear()
    // Quitting deliberately cancels outstanding reads. Preserve the spent
    // attempt and its next interval. A failed result save must still recover.
    if(this.engine.closed&&!this.stopped&&this.engine.store.data.watches?.some(w=>w.reservedAt!=null)){
      try{
        this.engine.change(data=>{
          for(const w of data.watches)if(w.reservedAt!=null){
            delete w.reservedAt
            if(w.remaining===0){w.paused=true;w.nextAt=0}
          }
        })
      }catch{/* Leave the committed reservation for recovery on next launch. */}
    }
  }
}
