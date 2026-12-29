import { setTimeout as delay } from 'node:timers/promises'
import { checkReply, probeCodex, runCodex } from './codex.mjs'
import { buildPrompt } from './prompt.mjs'
import { ceoName, openStore } from './store.mjs'
import { WatchDesk, reportResult, watchCommands } from './watches.mjs'
import { act, block, complete, progress, refresh } from './team.mjs'
import { MeetingDesk, meetingCommands } from './meeting.mjs'

const interrupted = 'Midas Operandi closed before this request finished. Check for partial work before retrying.'

// Older profiles can store a stock portrait as a number or omit it.
// Render a stock fallback without rewriting a player's original file.
function displayAgent(agent){
  const {avatar}=agent
  if(typeof avatar==='string'&&(/^[0-7]$/.test(avatar)||avatar.startsWith('data:image/png;base64,')))return agent
  return {...agent,avatar:Number.isInteger(avatar)&&avatar>=0&&avatar<=7?String(avatar):'0'}
}

export class Engine {
  constructor({ directory, watchOptions, localAI, probe = probeCodex, run = runCodex, send = () => {}, travelMs = 0 } = {}) {
    this.store = openStore(directory)
    this.probe = probe
    this.run = run
    this.send = send
    this.travelMs = travelMs
    this.localAI = localAI
    this.desk = new WatchDesk(this, watchOptions)
    this.meetings = new MeetingDesk(this)
    if(this.desk.restore(this.store.data))refresh(this.store.data)
    if (this.store.data.jobs.length) this.interrupt()
    else if(this.store.recovered||this.desk.interruptedRead)this.change(()=>{})
    else if(this.store.pendingSave)this.store.save(this.store.data)
  }

  snapshot() {
    const { agents, archived, traderId, tasks, standup, write } = this.store.data
    const pendingStandup = this.store.data.jobs.some(j => j.kind === 'standup')
    // Show position and elapsed time without copying the queued prompts or grants.
    const queue=this.store.data.jobs.map(({id,taskId},i)=>({
      id, taskId:taskId||'', position:i+1, startedAt:this.active?.id===id?this.active.startedAt:0
    }))
    return { ceoName, agents:agents.map(displayAgent), archived:archived.map(displayAgent), traderId, tasks, standup, pendingStandup, write, queue,
      recovered:!!this.store.recovered,onboarding:this.store.data.onboarding===true, watches:this.desk.snapshot(),
      meeting:this.meetings.snapshot(),meetingHistory:this.store.data.meetingHistory||[],
      unsupportedWatches:this.store.data.unsupportedWatches?.length||0,
      labels:this.store.data.labels!==false,notices:this.store.data.notices!==false,hideFinances:this.store.data.hideFinances===true,
      lowPower:this.store.data.lowPower===true,
      localAI:!!this.localAI&&!this.codex?.training, codex: this.codex, workspace: this.store.workspace }
  }

  change(fn,{grantWatch=false}={}) {
    const draft = structuredClone(this.store.data)
    const result = fn(draft)
    refresh(draft)
    // Grant only the explicitly selected watch. Any change that stops a
    // schedule (including termination or a failed paid run) revokes its grant.
    let rollback
    try{rollback=this.desk.permissions.authorize(draft.watches||[],grantWatch?result:undefined)}
    catch{throw Error('Could not save watch permissions. Check the team folder.')}
    try {
      this.store.save(draft)
    } catch {
      try{rollback?.()}catch{/* A mismatched grant stays inactive on restart. */}
      throw Error('Could not save the team. Check disk space and access to the team folder.')
    }
    this.store.data = draft
    return result
  }

  async request(action, payload = {}) {
    if (this.closed) throw Error('The team is offline. Reopen Midas Operandi.')
    if (action === 'probe' && this.check) throw Error('Wait for the Codex test to finish.')
    if (!this.codex || action === 'probe') this.codex = await this.probe()
    if (this.closed) throw Error('Midas Operandi is closing.')
    let result
    if(meetingCommands.has(action)){
      result=this.meetings.command(action,payload||{})
    } else if(action==='localModels'||action==='askLocal'){
      if(!this.localAI||this.codex.training)throw Error('Ollama is unavailable in this session.')
      if(action==='localModels'){
        if(this.lookup)throw Error('A model lookup is already running.')
        this.lookup=new AbortController()
        this.models=[]
        try{
          const list=await this.localAI.list({signal:this.lookup.signal})
          if(this.closed)throw Error('Midas Operandi is closing.')
          this.models=list.map(({name,digest})=>({name,digest}))
          result=structuredClone(this.models)
        }finally{this.lookup=null}
      }else{
        if(!this.models?.some(m=>m.name===payload?.name&&m.digest===payload?.digest))
          throw Error('Find the installed model again before sending your question.')
        result=this.change(data=>act(data,this.codex,action,payload))
      }
    } else if (action === 'testReply') {
      if (!this.codex.available) throw Error(this.codex.detail)
      if (this.check || this.active || this.store.data.jobs.length || this.meetings.pending.size) throw Error('Wait for the current work to finish before testing Codex.')
      this.testReply()
    } else if (action === 'cancelTest') {
      this.check?.abort()
    } else if (action !== 'get' && action !== 'probe') {
      result = watchCommands.has(action) ? await this.desk.command(action,payload || {})
        : this.change(data => act(data, this.codex, action, payload || {}))
      if (this.active && !this.store.data.jobs.some(job => job.id === this.active.id))
        this.active.controller.abort()
    }
    this.meetings.reconcile()
    // Send the command's snapshot before subsequent async progress snapshots.
    this.schedule()
    this.desk.reconcile()
    return { state: this.snapshot(), result }
  }

  async testReply() {
    this.check = new AbortController()
    const {signal} = this.check
    this.codex = {...this.codex, checking:true, lastError:'', tested:false}
    let lastError = ''
    try {
      await checkReply(this.run,signal)
    } catch (error) {
      if (!signal.aborted) lastError = error.message
    }
    this.check = null
    if (this.closed) return
    this.codex = {...this.codex, checking:false, lastError, tested:!lastError && !signal.aborted}
    this.send({state:this.snapshot()})
    this.schedule()
  }

  schedule() {
    if (this.closed || this.check || this.active || this.scheduled || !this.store.data.jobs.length) return
    if (this.meetings.busy(this.store.data.jobs[0].agentId))return
    this.scheduled = setImmediate(() => {
      this.scheduled = null
      this.pump().catch(error => {
        this.closed = true
        this.meetings.close()
        this.desk.close()
        this.send({ error: error.message })
      })
    })
  }

  // One workspace run at a time keeps handoffs ordered and prevents conflicting edits.
  async pump() {
    if (this.closed || this.check || this.active || !this.store.data.jobs.length) return
    const job = this.store.data.jobs[0]
    if(this.meetings.busy(job.agentId))return
    const current = () => !this.closed && job.id === this.store.data.jobs[0]?.id
    const controller = new AbortController()
    this.active = { id: job.id, controller, startedAt: Date.now() }
    const onProgress = text => {
      if (!current() || this.store.data.jobs[0].progress === text) return
      // Progress is transient. Persist only when a request or run changes state.
      progress(this.store.data, this.store.data.jobs[0], text)
      refresh(this.store.data)
      this.send({ state: this.snapshot() })
    }
    let answer, failure
    try {
      if (job.taskId && this.travelMs > 0) {
        this.store.data.jobs[0].arrivesAt = Date.now() + this.travelMs
        onProgress('Walking to terminal')
        await delay(this.travelMs, undefined, { signal: controller.signal })
      }
      if(job.kind==='localChat'){
        onProgress('Checking Ollama')
        // A separate text-only route. Never construct a Codex prompt,
        // append chat history, expose a workspace or fall back to the CLI.
        answer=await this.localAI.ask({name:job.name,digest:job.digest,text:job.text,signal:controller.signal,onProgress})
      }else{
        onProgress(this.codex.training?'Starting rehearsal':'Starting Codex')
        answer = await this.run({
          prompt: buildPrompt(this.store.data, job, job.write), workspace: this.store.workspace,
          write: job.write, signal: controller.signal, onProgress,
        })
      }
    } catch (error) {
      failure = error.message || (job.kind==='localChat'?'Ollama could not answer.':'Codex could not complete the request.')
    }
    this.active = null
    // A canceled, reassigned or interrupted run can still return after abort.
    if (current()) {
      if(job.kind!=='localChat')this.codex = {...this.codex, lastError:failure||'', tested:!failure}
      const sound = this.change(draft => {
        const finished = draft.jobs.shift()
        if (finished.watchId) return reportResult(draft,finished,answer,failure,this.desk.clock())
        if (failure) block(draft, finished, failure)
        else return complete(draft, this.codex, finished, answer)
      })
      const state = this.snapshot()
      // A visual cue only needs the destination. No message body, task
      // content or provider payload belongs in notification metadata.
      const notice=job.watchId?{kind:sound==='complete'?'watchDone':'watch',agentId:job.agentId,watchId:job.watchId}:
        job.taskId?{kind:sound,agentId:job.agentId,taskId:job.taskId}:
        {kind:job.kind==='standup'?'standup':'chat',agentId:job.agentId}
      this.send(sound ? { state,sound,notice } : { state })
    }
    this.schedule()
    this.desk.plan()
  }

  interrupt() {
    this.change(data => {
      for (const job of data.jobs) {
        if(job.watchId)reportResult(data,job,null,'Report interrupted. Resume to run again.',this.desk.clock())
        else block(data, job, interrupted)
      }
      data.jobs = []
    })
  }

  close() {
    this.closed = true
    this.meetings.close()
    this.desk.close()
    clearImmediate(this.scheduled)
    this.check?.abort()
    this.lookup?.abort()
    this.active?.controller.abort()
    if (this.store.data.jobs.length) this.interrupt()
  }
}
