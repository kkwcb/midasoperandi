// Validate only durable planning data. A snapshot may say "working" or
// "queued", but the stored answer stays stopped until feedback is committed.
const record = (value, fields) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).every(key => fields.includes(key))
const list = (rows, max, min=0) => Array.isArray(rows) && rows.length >= min && rows.length <= max
const text = (value, max) => typeof value === 'string' && value.length <= max && !!value.trim()
const id = value => text(value,128) && value.trim() === value
const time = value => Number.isSafeInteger(value) && value >= 0 && value <= 8640000000000000
const role = row => text(row.role,80) && (row.instruction === '' || text(row.instruction,600))

function feedback(answer) {
  // A speaker's name is a snapshot. Legacy profiles predate the 32-character
  // edit limit, and a later rename cannot invalidate a saved conversation.
  if (!record(answer,['agentId','name','status','text','suggestion','at']) ||
      typeof answer.name !== 'string' || !answer.name.trim()) return false
  if (answer.status === 'stopped')
    return answer.text === '' && answer.at === undefined && answer.suggestion === undefined
  if (!time(answer.at) || !text(answer.text,3500)) return false
  if (answer.status === 'failed') return answer.suggestion === undefined
  return answer.status === 'done' && (answer.suggestion === '' || text(answer.suggestion,80))
}

function validRounds(rounds, invitees) {
  const ids = new Set()
  for (const r of rounds) {
    if (!record(r,['id','at','text','answers']) || !id(r.id) || ids.has(r.id) ||
        !time(r.at) || !text(r.text,2000) || !list(r.answers,invitees.length)) return false
    ids.add(r.id)
    const speakers = new Set()
    for (const a of r.answers) {
      if (!feedback(a) || !invitees.includes(a.agentId) || speakers.has(a.agentId)) return false
      speakers.add(a.agentId)
    }
  }
  return true
}

// Project assignments outlive the twelve-meeting archive. Check each group
// independently and index it once, including groups with no meeting left.
function projectsFor(tasks) {
  const groups = new Map()
  for (const task of tasks) {
    const p = task.project
    if (p === undefined) continue
    if (!record(p,['id','goal','role','instruction','inputs']) ||
        !id(p.id) || !text(p.goal,2000) || !role(p)) return null
    if (!groups.has(p.id)) groups.set(p.id,{goal:p.goal, assignments:new Map()})
    const group = groups.get(p.id)
    if (p.goal !== group.goal) return null
    if (p.inputs === undefined) {
      if (group.assignments.size >= 8) return null
      group.assignments.set(task.id,p)
    } else {
      if (group.summary || !list(p.inputs,8,1)) return null
      group.summary = {id:task.id, inputs:p.inputs}
    }
  }
  for (const {assignments,summary} of groups.values()) {
    if (!summary) continue
    if (summary.inputs.length !== assignments.size) return null
    const sources = new Set()
    for (const input of summary.inputs) {
      // A report is frozen at combination time. Its source can subsequently
      // change owner or be retried, so only the project and role must match.
      // Unlike a new question, a saved excerpt can include arbitrary leading
      // whitespace. Preserve it within the writer's raw 5,000-unit limit.
      if (!record(input,['id','role','result']) || !assignments.has(input.id) ||
          sources.has(input.id) || input.role !== assignments.get(input.id).role ||
          typeof input.result !== 'string' || !input.result.length || input.result.length > 5000) return null
      sources.add(input.id)
    }
  }
  return groups
}

function validRoles(m, project) {
  const assigned = m.phase === 'assigned'
  const planned = assigned || m.phase === 'planned'
  if (assigned !== !!project || m.summaryId !== project?.summary?.id) return false
  if (!planned) return m.planId === undefined && m.roles.length === 0
  if (!id(m.planId) || !m.roles.length) return false
  if (assigned && (project.goal !== (m.brief ?? m.goal) || project.assignments.size !== m.roles.length)) return false
  const participants = new Set(), tasks = new Set()
  for (const row of m.roles) {
    if (!record(row,['agentId','role','instruction','taskId']) || !role(row) ||
        !m.invitees.includes(row.agentId) || participants.has(row.agentId)) return false
    participants.add(row.agentId)
    if (assigned) {
      const source = project.assignments.get(row.taskId)
      if (!source || tasks.has(row.taskId) || source.role !== row.role ||
          source.instruction !== row.instruction) return false
      tasks.add(row.taskId)
    } else if (row.taskId !== undefined) return false
  }
  return true
}

function validMeeting(m, historical, members, groups) {
  if (!record(m,['id','phase','invitees','createdAt','endedAt','rounds','goal','brief','roles','planId','summaryId']) ||
      !id(m.id) || !time(m.createdAt) || !['gathering','discussion','planned','assigned','ended'].includes(m.phase) ||
      !list(m.invitees,8,1) || new Set(m.invitees).size !== m.invitees.length ||
      !m.invitees.every(agentId => members.has(agentId)) ||
      !list(m.rounds,12) || !list(m.roles,m.invitees.length)) return false
  const open = m.phase === 'gathering' || m.phase === 'discussion'
  if (open ? m.endedAt !== undefined : !time(m.endedAt)) return false
  if (historical && (open || !m.goal)) return false
  if (!validRounds(m.rounds,m.invitees) || m.goal !== (m.rounds[0]?.text ?? '')) return false
  if (m.phase === 'gathering' && m.goal) return false
  if (!m.goal && m.phase !== 'gathering' && m.phase !== 'ended') return false
  if (m.brief !== undefined && (!m.goal || !text(m.brief,2000))) return false
  return validRoles(m,groups.get(m.id))
}

export function validMeetings(data, members) {
  const {meeting, meetingHistory=[]} = data
  if (!list(meetingHistory,12)) return false
  const projects = projectsFor(data.tasks)
  if (!projects) return false
  const seen = new Set()
  if (meeting != null) {
    if (!validMeeting(meeting,false,members,projects)) return false
    seen.add(meeting.id)
  }
  for (const m of meetingHistory) {
    if (!validMeeting(m,true,members,projects) || seen.has(m.id)) return false
    seen.add(m.id)
  }
  return true
}
