// A credit represents a contribution to a mission that eventually finished.
// Keep it on the mission so repeated runs cannot inflate the service record.
// Earlier saves establish who finished, but cannot reliably tell who worked
// before a manual handoff. Never infer contributions from a log's prose.
function credits(task){
  if(Array.isArray(task.credits))return task.credits
  return task.status==='Done'?[{agentId:task.agentId,shared:false}]:[]
}

export function retainCredits(task){
  if(task.status==='Done')task.credits=credits(task)
}

export function contribute(task,agentId){
  if(!Array.isArray(task.contributors))task.contributors=[]
  if(!task.contributors.includes(agentId))task.contributors.push(agentId)
}

export function finishCredits(task){
  const entries=credits(task)
  const shared=task.contributors.length>1
  for(const agentId of task.contributors){
    const existing=entries.find(c=>c?.agentId===agentId)
    if(!existing)entries.push({agentId,shared})
    else if(shared)existing.shared=true
  }
  task.credits=entries
  delete task.contributors
}

export function serviceRecord(tasks,agentId){
  let missions=0,shared=0
  for(const task of tasks){
    const entry=credits(task).find(c=>c?.agentId===agentId)
    if(!entry)continue
    missions++
    if(entry.shared)shared++
  }
  return {missions,shared}
}

const titles=['Plotter','Schemer','Ringleader','Kingpin','Mastermind','Overlord']
const rankTitle=level=>titles[level-1]||'Overlord '+(level-titles.length+1)
const needed=300

// A mission contributes only once to the team, including after a retry or
// retirement. Separate solo finishes can credit several agents. Only an
// explicit shared credit proves they worked together on a completed run.
function rank(tasks,agentId){
  const finishedIds=new Set(),sharedIds=new Set()
  for(const task of tasks){
    if(typeof task?.id!=='string'||!task.id)continue
    for(const entry of credits(task)){
      if(typeof entry?.agentId!=='string'||!entry.agentId)continue
      if(agentId!==undefined&&entry.agentId!==agentId)continue
      finishedIds.add(task.id)
      if(entry.shared===true)sharedIds.add(task.id)
    }
  }
  const finished=finishedIds.size,shared=sharedIds.size
  const xp=100*finished+50*shared,level=1+Math.floor(xp/needed)
  return {level,xp,progress:xp%needed,needed,finished,shared,title:rankTitle(level),nextTitle:rankTitle(level+1)}
}

export function teamRank(tasks){
  return rank(tasks)
}

export function agentRank(tasks,agentId){
  return rank(tasks,agentId??'')
}
