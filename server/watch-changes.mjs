// Change descriptions can appear outside the watch that produced them.
// Compare remote text only for equality. Render fixed labels, numbers and
// known currency units, never the provider's title, prose or diagnostics.
const currencies=new Set([...Intl.supportedValuesOf('currency'),'GBp','ZAc','ILA'])
const finite=Number.isFinite
const numericNames={stock:'Price',crypto:'Price',fx:'Rate',weather:'Temperature'}
const changed=(a,b)=>a.metric!==b.metric||a.latestId!==b.latestId||a.value!==b.value

function amount(kind,value,unit){
  if(kind==='weather')unit='°F'
  else if(kind==='crypto')unit='USD'
  else if(!currencies.has(unit))unit=''
  const dollars=unit==='USD'&&kind!=='fx'
  const magnitude=Math.abs(value)
  const number=magnitude>1e12||magnitude>0&&magnitude<1e-8
    ? magnitude.toExponential(4)
    : magnitude.toLocaleString('en-US',{minimumFractionDigits:dollars?2:0,maximumFractionDigits:8})
  const suffix=dollars||!unit?'':unit==='°F'?'°F':' '+unit
  return (value<0?'-':'')+(dollars?'$':'')+number+suffix
}

function threshold(w,result){
  const {kind,threshold,latest}=w
  if(!Object.hasOwn(numericNames,kind)||!finite(threshold))return ''
  const above=w.alert==='above'
  const reached=v=>finite(v)&&(above?v>=threshold:v<=threshold)
  if(!reached(result.metric)||reached(latest?.metric))return ''
  const target=amount(kind,threshold,result.unit)
  return numericNames[kind]+' '+amount(kind,result.metric,result.unit)+' · '+(above?'At or above ':'At or below ')+target
}

function numericChange(kind,previous,current){
  const name=numericNames[kind]
  if(previous.metric!==current.metric&&finite(previous.metric)&&finite(current.metric)){
    const before=amount(kind,previous.metric,previous.unit??current.unit)
    const after=amount(kind,current.metric,current.unit)
    return before===after?name+' changed':name+' '+before+' → '+after
  }
  if(kind==='weather'){
    const conditions=row=>typeof row.detail==='string'?row.detail.split(' · ',1)[0]:''
    if(conditions(previous)!==conditions(current))return 'Weather conditions changed'
  }
  return changed(previous,current)?name+' changed':''
}

// Pulse and service status readings encode small counters separated by
// slashes. Do not display the identifier itself, even for restored watches.
function counts(id,size){
  if(typeof id!=='string'||id.length>80)return
  const values=id.split('/')
  if(values.length===size&&values.every(v=>/^\d{1,12}$/.test(v)))return values.map(Number)
}
function countChange(label,before,after){
  return [before,after].every(n=>Number.isSafeInteger(n)&&n>=0)
    ? label+' '+before+' → '+after : label+' changed'
}

function pulse(previous,current){
  const from=counts(previous.latestId,4),to=counts(current.latestId,4)
  if(from&&to){
    const labels=['Running jobs','Queued jobs','Awaiting approval','Completed tasks']
    for(const i of [2,3,0,1])if(from[i]!==to[i])return countChange(labels[i],from[i],to[i])
  }
  return 'Team activity changed'
}

function status(previous,current){
  if(previous.value!==current.value){
    switch(current.value){
      case 'Operational':return previous.value==='Maintenance'?'Maintenance ended':'Service recovered'
      case 'Maintenance':return 'Maintenance started'
      case 'Critical outage':return 'Critical outage reported'
      case 'Major disruption':return 'Major disruption reported'
      case 'Minor disruption':return 'Minor disruption reported'
    }
  }
  if(previous.metric!==current.metric)return countChange('Impaired components',previous.metric,current.metric)
  const from=counts(previous.latestId,5),to=counts(current.latestId,5)
  if(from&&to){
    if(from[0]!==to[0])return countChange('Open incidents',from[0],to[0])
    if(from[4]!==to[4])return countChange('Under maintenance',from[4],to[4])
  }
  return 'Service status changed'
}

function github(previous,current){
  const release=r=>typeof r.latestId==='string'&&r.latestId.startsWith('release:')
  if(previous.latestId!==current.latestId){
    if(release(current))return 'New GitHub release'
    if(release(previous))return 'Latest release unavailable'
    if(current.latestId)return 'New GitHub push'
  }
  // Old saved release readings did not track push time independently.
  // Establish a baseline on upgrade without signalling a historical push.
  if(previous.pushedAt!=null&&current.pushedAt&&previous.pushedAt!==current.pushedAt)return 'New GitHub push'
  if(previous.metric!==current.metric)return 'Open issue and pull request count changed'
  if(previous.value!==current.value)return release(current)?'Release tag changed':'Star count changed'
  return ''
}

function describe(kind,previous,current){
  if(kind==='codex')return previous.detail!==current.detail?'Report updated':''
  if(kind==='npm')return current.latestId!==previous.latestId?'Published package version changed':''
  if(kind==='bluesky'||kind==='x'||kind==='news'){
    const id=current.latestId
    if(typeof id!=='string'||!id||id===previous.latestId)return ''
    if(Array.isArray(previous.posts)&&previous.posts.some(p=>p?.id===id))return ''
    // A deleted post may expose an older item at the top of the feed.
    if(Date.parse(current.posts?.[0]?.at)<Date.parse(previous.posts?.[0]?.at))return ''
    if(kind==='news')return 'New Hacker News story'
    return kind==='x'?'New post on X':'New original post on Bluesky'
  }
  if(kind==='github')return github(previous,current)
  if(Object.hasOwn(numericNames,kind))return numericChange(kind,previous,current)
  if(!changed(previous,current))return ''
  if(kind==='status')return status(previous,current)
  if(kind==='pulse')return pulse(previous,current)
  if(kind==='workspace')return previous.metric===current.metric?'Workspace files changed':
    countChange('Visible files',previous.metric,current.metric)
  return 'Reading changed'
}

// Call before recording this check. A failed read keeps the last good value
// as the comparison point, including for inclusive threshold crossings.
export function alertReason(w,result,error=''){
  if(w.alert==='off')return ''
  // Consent and handoff notices may also occupy w.error. Only a failed
  // check starts a streak of failures or warrants a recovery notice.
  const failed=w.error&&(!w.history||w.history[0]?.error)
  if(error){
    if(failed)return ''
    return w.kind==='x'||w.kind==='codex'?'Check failed · Watch paused':'Check failed'
  }
  if(!result)return ''
  if(w.kind==='reminder')return 'Reminder due'
  if(w.alert==='above'||w.alert==='below')return threshold(w,result)
  if(w.alert!=='change')return ''
  const reason=w.latest?describe(w.kind,w.latest,result):''
  return reason||(failed?'Checks working again':'')
}
