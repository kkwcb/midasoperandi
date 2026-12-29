import { randomUUID } from 'node:crypto'
import { stopOwnerWatches, watchSummary } from './watches.mjs'
import { delegates } from './prompt.mjs'
import { directive } from './directive.mjs'
import { checkText } from './private-text.mjs'
import { contribute, finishCredits, retainCredits } from './service.mjs'
import { availableName, ceoName, maxAgents, recruit, say, stamp } from './store.mjs'

function field(value, label, max = 8000) {
  if (typeof value !== 'string' || !value.trim()) throw Error(`${label} is required.`)
  if (value.trim().length > max) throw Error(`${label} can have at most ${max} characters.`)
  if(label!=='Portrait')checkText(value)
  return value.trim()
}

function profile(data, p, existing) {
  const name = field(p.name, 'Name', 32)
  if (data.agents.some(a => a !== existing && a.name.toLowerCase() === name.toLowerCase()))
    throw Error('That name is already in use.')
  const former = data.archived?.find(a => a.name.toLowerCase() === name.toLowerCase())
  if (former?.status === 'Terminated')
    throw Error('That name belongs to a terminated agent. Choose a different name.')
  if (former)
    throw Error('That name belongs to a former agent. Rehire them in HR or choose a different name.')
  const avatar = field(p.avatar, 'Portrait', 400000)
  if (!/^[0-7]$/.test(avatar) && !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(avatar))
    throw Error('Choose a portrait or upload a PNG image.')
  const color = field(p.color, 'Color', 7)
  if (!/^#[\da-f]{6}$/i.test(color)) throw Error('Choose a six-digit hex color.')
  return { name, avatar, color, role: field(p.role, 'Role', 80), temperament: field(p.temperament, 'Temperament', 120) }
}

function member(data, id) {
  const agent = data.agents.find(a => a.id === id)
  if (!agent) throw Error('Agent not found.')
  return agent
}

// Historical ownership survives dismissal. Only active members can receive work.
function owner(data, task) {
  return data.archived?.find(a => a.id === task.agentId) || member(data, task.agentId)
}

function mission(data, id) {
  const task = data.tasks.find(t => t.id === id)
  if (!task) throw Error('Mission not found.')
  return task
}

function remember(agent, text) {
  if (!agent.memory.some(entry => entry.text === text))
    agent.memory.push({ id: randomUUID(), ...stamp(text) })
}

function brief(data, agentId, text) {
  data.standup.push({ agentId, ...stamp(text) })
}

// Keep automatic summaries readable in the game without forwarding watch
// subjects, quotes or other provider data into a later conversation.
function statusReport(data,agent,shared=false,suffix=''){
  const entry=stamp(report(data,agent)+suffix)
  if(agent.status==='Watching'||agent.currentKind==='localChat')entry.localOnly=true
  if(shared)data.standup.push({...entry,agentId:agent.id})
  else agent.messages.push({...entry,from:'agent'})
}

export function refresh(data) {
  for (const a of data.agents) {
    const job = data.jobs.find(j => j.agentId === a.id)
    const watch=data.watches?.find(w=>w.agentId===a.id&&!w.paused)
    if(watch)a.watchKind=watch.kind
    else delete a.watchKind
    a.currentKind = job?.kind || ''
    a.currentJobId = job?.id || ''
    const waiting = data.tasks.find(t => t.agentId === a.id && t.status === 'Permission')
      || data.tasks.find(t => t.agentId === a.id && t.status === 'Blocked')
    a.currentTaskId = job ? job.taskId || '' : waiting?.id || ''
    a.arrivesAt = job?.progress === 'Walking to terminal' ? job.arrivesAt : 0
    if (job) {
      a.status = job.progress ? 'Working' : 'Queued'
      const label = job.taskId ? mission(data, job.taskId).title
        : job.kind === 'standup' ? 'Team briefing' : job.kind==='localChat'?'Ollama question':job.watchId ? 'Recurring report' : 'Direct message'
      a.activity = [job.progress, label].filter(Boolean).join(' · ')
    } else if (waiting) {
      a.status = waiting.status
      a.activity = waiting.title + ' · ' + waiting.activity
    } else if (watch) {
      a.status = 'Watching'
      a.currentKind = 'watch'
      a.activity = watchSummary(data,a.id)
    } else {
      a.status = 'Standby'
      a.activity = 'Awaiting orders'
    }
  }
}

function report(data, agent) {
  const count = data.jobs.filter(j => j.agentId === agent.id).length
  const backlog = count > 1 ? ` I have ${count - 1} more in the queue.` : ''
  if (agent.status === 'Watching')return agent.activity + '.'
  if (agent.status === 'Permission') {
    const task = data.tasks.find(t => t.agentId === agent.id && t.status === 'Permission')
    return `I need permission to edit workspace files for “${task.title}”.`
  }
  if (agent.status === 'Blocked') return 'I’m blocked on ' + agent.activity
  if (agent.status === 'Queued') return 'I’m queued for ' + agent.activity + '.' + backlog
  if (agent.status === 'Working') return 'I’m working on ' + agent.activity + '.' + backlog
  const done = data.tasks.find(t => t.agentId === agent.id && t.status === 'Done')
  return done ? `I’m standing by. Completed “${done.title}”.` : 'I’m standing by for your orders.'
}

export function block(data, job, reason) {
  const agent = member(data, job.agentId)
  if (job.taskId) {
    const task = mission(data, job.taskId)
    // Recover an interrupted job saved before missions stored their own step.
    task.step ??= { text: job.text, owners: job.owners }
    task.status = 'Blocked'
    task.activity = reason
    task.history.push(stamp(reason))
    say(agent, `Blocked on “${task.title}”. ${reason}`, 'system')
  } else if (job.kind === 'standup') {
    brief(data, agent.id, reason)
  } else {
    say(agent, reason, 'system')
  }
}

function enqueue(data, codex, agentId, kind, text, taskId, owners = [agentId], approvedChange = '') {
  const write = !!taskId && (data.write || !!approvedChange)
  const job = { id: randomUUID(), agentId, kind, text, taskId, owners, write, approvedChange }
  if (codex.available) data.jobs.push(job)
  else block(data, job, codex.detail)
  return job.id
}

function clearPermission(task) {
  task.permissionRequest = ''
  task.permissionId = ''
}

function terminate(data, agent) {
  stopOwnerWatches(data,agent.id)
  delete agent.watchKind
  // Remove the job before Engine aborts its runner. Late output cannot write
  // memory, finish the task, or schedule another step.
  const reason = `${agent.name} was terminated by ${ceoName}. Hand off unfinished work and check for partial changes.`
  data.jobs = data.jobs.filter(job => {
    if (job.agentId === agent.id) {
      block(data, job, reason)
      return false
    }
    return true
  })
  for (const task of data.tasks) {
    if (task.agentId === agent.id && task.status === 'Permission') {
      clearPermission(task)
      block(data, {taskId:task.id, agentId:agent.id}, reason)
    }
    if (task.nextAgentId === agent.id) {
      task.nextAgentId = ''
      task.handoffPending = true
      task.history.push(stamp(`${agent.name} is no longer available. Choose a new teammate manually.`))
    }
  }
  const wasTrader = data.traderId === agent.id
  if (wasTrader) data.traderId = ''
  data.agents.splice(data.agents.indexOf(agent), 1)
  Object.assign(agent, {
    status: 'Terminated', activity: `Terminated by ${ceoName}`, terminatedAt: new Date().toISOString(), wasTrader,
    currentKind: '', currentJobId: '', currentTaskId: '', arrivesAt: 0,
  })
  data.archived.unshift(agent)
  if (!data.agents.length) {
    data.agents.push(recruit({
      name: availableName(data, 'Reserve'), role: 'Operative', temperament: 'Resourceful',
      avatar: '7', color: '#60f4c3',
    }))
  }
  return agent.id
}

function schedule(data, codex, task, note, owners = [task.agentId], approvedChange = '') {
  // The queue entry disappears on cancellation, interruption or offline assignment.
  // A one-run grant belongs only to that entry, never to the retryable step.
  clearPermission(task)
  task.step = { text: note, owners }
  task.status = 'Queued'
  task.activity = 'Waiting for Codex'
  enqueue(data, codex, task.agentId, 'mission', note, task.id, owners, approvedChange)
}

function transfer(data, codex, task, target, note, owners = task.step?.owners ?? [task.agentId]) {
  const source = owner(data, task)
  if (source === target) throw Error('Choose a different teammate.')
  retainCredits(task)
  const line = `${source.name} → ${target.name}${note ? ' · ' + note : ''}`
  task.history.push(stamp(line))
  say(source, `Handed “${task.title}” to ${target.name}.`, 'system')
  say(target, `Received “${task.title}” from ${source.name}.${note ? ' ' + note : ''}`, 'system')
  task.nextAgentId = ''
  delete task.handoffPending
  task.agentId = target.id
  const prior = owners.filter(id => id !== target.id)
  schedule(data, codex, task, note || 'Continue from the prior work.', [...prior, target.id])
}

export function progress(data, job, text) {
  job.progress = text
  if (job.taskId) Object.assign(mission(data, job.taskId), { status: 'Working', activity: text })
}

export function complete(data, codex, job, answer) {
  const agent = member(data, job.agentId)
  if(job.kind==='localChat'){
    agent.messages.push({...stamp(answer),from:'agent',localOnly:true,via:'ollama'})
    return 'chat'
  }
  if (answer.memory.trim()) remember(agent, answer.memory.trim().slice(0, 8000))
  if (job.kind === 'standup') brief(data, agent.id, answer.reply)
  else say(agent, answer.reply)
  if (!job.taskId) return 'chat'

  const task = mission(data, job.taskId)
  task.history.push(stamp(agent.name + ' · ' + answer.reply))
  const request = answer.permissionRequest?.trim()
  if (request) {
    task.history.push(stamp('Workspace write requested · ' + request))
    if (job.write) {
      block(data, job, 'This step already had workspace write access. Review the request before retrying.')
      return
    }
    task.status = 'Permission'
    task.activity = `Awaiting approval from ${ceoName}`
    task.permissionRequest = request
    task.permissionId = job.id
    return 'permission'
  }
  task.result = answer.reply
  contribute(task,job.agentId)
  if (task.handoffPending) {
    block(data, job, 'This step is complete. Choose a new teammate to continue the mission.')
    return
  }
  const next = delegates(data, job).find(a => task.nextAgentId
    ? a.id === task.nextAgentId
    : a.name.toLowerCase() === answer.handoffTo.trim().toLowerCase())
  if (next) {
    transfer(data, codex, task, next, answer.handoffNote.trim().slice(0, 8000), job.owners)
  } else {
    finishCredits(task)
    task.status = 'Done'
    task.activity = 'Mission complete'
    if (answer.handoffTo.trim()) {
      const message = 'Automatic handoff skipped. Choose a teammate manually to continue.'
      task.history.push(stamp(message))
      say(agent, message, 'system')
    }
    return 'complete'
  }
}

// All mutations occur on a draft. A failed validation cannot interrupt an active job.
export function act(data, codex, action, p) {
  switch (action) {
    case 'notices':
      if(typeof p.show!=='boolean')throw Error('Invalid notification setting.')
      data.notices=p.show
      break
    case 'lowPower':
      if(typeof p.enabled!=='boolean')throw Error('Invalid power setting.')
      data.lowPower=p.enabled
      break
    case 'financePrivacy':
      if(typeof p.hidden!=='boolean')throw Error('Invalid financial privacy setting.')
      data.hideFinances=p.hidden
      break
    case 'labels':
      if(typeof p.show!=='boolean')throw Error('Invalid label setting.')
      data.labels=p.show
      break
    case 'welcomeComplete':
      data.onboarding=false
      break
    case 'fire':
    case 'terminate':
      return terminate(data, member(data, p.agentId))
    case 'rehire': {
      const index = data.archived.findIndex(a => a.id === p.agentId)
      if (index === -1) throw Error('That former agent is unavailable.')
      // Only records from the reversible dismissal system in v2 are eligible.
      if (data.archived[index].status !== 'Fired') throw Error('Termination is permanent. This operative cannot be rehired.')
      if (data.agents.length >= maxAgents) throw Error(`The lair is full (${maxAgents} agents).`)
      const [agent] = data.archived.splice(index, 1)
      if (agent.wasTrader && !data.traderId) data.traderId = agent.id
      delete agent.wasTrader
      delete agent.firedAt
      data.agents.push(agent)
      return agent.id
    }
    case 'setTrader':
      data.traderId = member(data, p.agentId).id
      return data.traderId
    case 'spawn': {
      if (data.agents.length >= maxAgents) throw Error(`The lair is full (${maxAgents} agents).`)
      const agent = recruit(profile(data, p))
      data.agents.push(agent)
      return agent.id
    }
    case 'edit': {
      const agent = member(data, p.agentId)
      Object.assign(agent, profile(data, p, agent))
      break
    }
    case 'remember':
      remember(member(data, p.agentId), field(p.text, 'Note'))
      break
    case 'forget': {
      const agent = member(data, p.agentId)
      const index = agent.memory.findIndex(entry => entry.id === p.memoryId)
      if (index === -1) throw Error('Note not found.')
      agent.memory.splice(index, 1)
      break
    }
    case 'askLocal': {
      const agent=member(data,p.agentId)
      const text=field(p.text,'Question',2000)
      const id=randomUUID()
      agent.messages.push({...stamp(text),from:'user',jobId:id,localOnly:true,via:'ollama'})
      data.jobs.push({id,agentId:agent.id,kind:'localChat',name:p.name,digest:p.digest,text,write:false})
      return id
    }
    case 'message': {
      const agent = member(data, p.agentId)
      const text = field(p.text, 'Message')
      const message = { ...stamp(text), from: 'user' }
      agent.messages.push(message)
      message.jobId = enqueue(data, codex, agent.id, 'message', text)
      break
    }
    case 'report': {
      const agent = member(data, p.agentId)
      statusReport(data,agent)
      break
    }
    case 'stop': {
      const agent = member(data, p.agentId)
      const job = data.jobs.find(j => j.agentId === agent.id)
      if (!job || job.taskId || job.watchId || (p.jobId && job.id !== p.jobId)) throw Error('That response is no longer pending.')
      data.jobs = data.jobs.filter(j => j !== job)
      block(data, job, `Response stopped by ${ceoName}.`)
      break
    }
    case 'endStandup': {
      data.jobs = data.jobs.filter(job => job.kind !== 'standup')
      brief(data, null, 'Stopped the remaining replies.')
      break
    }
    case 'standup': {
      const text = p.text ? field(p.text, 'Briefing') : ''
      brief(data, null, text || 'Team, status report.')
      for (const agent of data.agents) {
        if (text && codex.available) enqueue(data, codex, agent.id, 'standup', text)
        else statusReport(data,agent,true,text?' Offline. Briefing saved locally.':'')
      }
      break
    }
    case 'assign': {
      const agent = member(data, p.agentId)
      const title = field(p.title, 'Mission', 2000)
      if (p.nextAgentId && member(data, p.nextAgentId) === agent)
        throw Error('Choose a different teammate for the next step.')
      const routing = p.noHandoff ? {} : (p.nextAgentId || p.autoDelegate === true)
        ? p : directive(title, data.agents, agent.id)
      const task = {
        id: randomUUID(), title, agentId: agent.id, nextAgentId: routing.nextAgentId || '',
        autoDelegate: routing.autoDelegate === true && !routing.nextAgentId,
        result: '', history: [stamp(`Assigned to ${agent.name}`)],
      }
      data.tasks.unshift(task)
      say(agent, 'Assigned mission · ' + title, 'system')
      schedule(data, codex, task, title)
      return task.id
    }
    case 'runNext': {
      // Move one still-waiting step. An old click must never affect a
      // replacement owner, a retry or a different running job.
      const task=mission(data,p.taskId)
      const index=data.jobs.findIndex(j=>j.id===p.jobId&&j.taskId===task.id)
      if(task.status!=='Queued'||index<2||!data.jobs[0].progress||data.jobs[0].id!==p.activeId)
        throw Error('The queue changed. Check the current mission order.')
      const [step]=data.jobs.splice(index,1)
      data.jobs.splice(1,0,step)
      task.history.push(stamp(`${ceoName} moved this step to the front of the waiting queue.`))
      break
    }
    case 'approve':
    case 'deny': {
      const task = mission(data, p.taskId)
      if (task.status !== 'Permission' || !task.permissionRequest || p.agentId !== task.agentId ||
          !task.permissionId || p.permissionId !== task.permissionId)
        throw Error('That permission request is no longer pending. Reopen the mission.')
      if (action === 'approve') {
        task.history.push(stamp(`${ceoName} approved workspace writes for one run of this step.`))
        schedule(data, codex, task, task.step.text, task.step.owners, task.permissionRequest)
      } else {
        clearPermission(task)
        block(data, { taskId: task.id, agentId: task.agentId }, `Workspace write permission denied by ${ceoName}.`)
      }
      break
    }
    case 'handoff': {
      const task = mission(data, p.taskId)
      if (p.fromAgentId && p.fromAgentId !== task.agentId)
        throw Error('The owner changed. Reopen the mission to check the latest handoff.')
      const target = member(data, p.agentId)
      data.jobs = data.jobs.filter(j => j.taskId !== task.id)
      transfer(data, codex, task, target, p.note ? field(p.note, 'Handoff note') : '')
      break
    }
    case 'cancel': {
      const task = mission(data, p.taskId)
      if (!['Queued', 'Working', 'Blocked', 'Permission'].includes(task.status)) throw Error('Mission is no longer active.')
      data.jobs = data.jobs.filter(j => j.taskId !== task.id)
      clearPermission(task)
      task.status = 'Canceled'
      task.activity = `Canceled by ${ceoName}`
      task.history.push(stamp(task.activity))
      say(owner(data, task), 'Canceled mission · ' + task.title, 'system')
      break
    }
    case 'retry': {
      const task = mission(data, p.taskId)
      const agent = owner(data, task)
      if (agent.status === 'Terminated') throw Error('This operative was terminated. Hand off the mission to another agent.')
      if (agent.status === 'Fired') throw Error('Hand off this task or rehire its owner before retrying.')
      if (task.status === 'Permission') throw Error('Respond to the permission request before retrying.')
      if (['Queued', 'Working'].includes(task.status)) throw Error('Mission is already active.')
      retainCredits(task)
      task.history.push(stamp(`Retried by ${ceoName}`))
      const step = task.status === 'Done' ? null : task.step
      schedule(data, codex, task, step?.text ?? 'Retry the current step of this mission.', step?.owners)
      break
    }
    case 'settings': {
      if (typeof p.write !== 'boolean') throw Error('Invalid workspace setting.')
      data.write = p.write
      if (!data.write) {
        data.jobs = data.jobs.filter(job => {
          if (job.progress && job.write) {
            block(data, job, 'Workspace writes were disabled. Check for partial changes before retrying.')
            return false
          }
          job.write = false
          job.approvedChange = ''
          return true
        })
      }
      break
    }
    default: throw Error('Unknown action.')
  }
}
