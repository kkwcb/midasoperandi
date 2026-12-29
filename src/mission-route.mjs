// A manual handoff can revisit an agent. The server keeps each ID only once,
// so the last pair is a direct transfer, but earlier IDs are a roster.
// Credits survive retries. They never establish a handoff on their own.
export function missionRoute(task, people) {
  const owner = people.get(task.agentId)
  const path = task.step?.owners
  const owners = Array.isArray(path) && path.at(-1) === task.agentId ? path : []
  const previous = people.get(owners.at(-2))
  const planned = !['Done','Canceled'].includes(task.status) && !task.handoffPending && !retired(owner)
    ? people.get(task.nextAgentId) : null
  const next = planned && planned !== owner && !retired(planned) ? planned : null
  const from = previous && previous !== owner ? previous : null
  const contributors = new Set(Array.isArray(task.contributors) ? task.contributors : [])
  const credits = new Set(Array.isArray(task.credits) ? task.credits.map(c => c?.agentId) : [])
  if (task.status==='Done') for (const id of credits) contributors.add(id)
  const others = [...new Set([...owners, ...contributors, ...credits])]
    .map(id => people.get(id))
    .filter(a => a && a !== owner && a !== from && a !== next)
  return {owner,from,next,others,contributors,credits}
}

export function routeMatches({owner,from,next,others},term) {
  return [owner,from,next,...others].some(a => a?.name.toLowerCase().includes(term))
}

export function retired(agent) {
  return agent.status === 'Fired' || agent.status === 'Terminated'
}
