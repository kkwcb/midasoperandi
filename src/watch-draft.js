// Build an editable, unsent suggestion from counters and numbers. A reading,
// social post, permission, member name or watch query is never an instruction.
const nextSteps={
  weather:'Prepare a short contingency checklist for an outdoor team event. Include what to verify in an updated local forecast.',
  stock:'Explain the difference between a quote and an execution price. List the time and source checks needed before comparing prices. No trade recommendations.',
  crypto:'Outline how to compare the latest quoted price and volume across exchanges. Flag stale data risks. No trade recommendations.',
  fx:'Explain how to use a dated reference rate in a planning budget and what could cause a bank conversion to differ.',
  status:'Draft a service interruption checklist covering impact, fallback, owner and when to verify recovery.',
  github:'Prepare a release review checklist covering compatibility, test scope and rollback. Do not assume what changed in a release.',
  npm:'Draft an upgrade checklist for a public package including dependencies, migration risk and rollback. Treat the version as unverified.',
  news:'Prepare three questions to evaluate a technology headline and a short source-verification plan. No story content was shared.',
  x:'Draft a short checklist for verifying a public post before sharing it with the team. No post content was shared.',
  bluesky:'Draft a short checklist for verifying a public post before sharing it with the team. No post content was shared.',
  brief:'Prepare a two-minute executive briefing agenda for the next standup. Prioritize blocked work and permission requests.',
  pulse:'Suggest how to triage the current mission queue. Separate urgent approvals, blocked work and tasks that can wait.',
  workspace:'Suggest a checklist for organizing team deliverables and identifying what changed. No filenames or file contents were supplied.',
  codex:'Prepare three review questions for a workspace report. Identify assumptions and evidence gaps to check. The original report is private.'
}
const measures={
  weather:'Temperature in °F',stock:'Stock quote',crypto:'Crypto quote in USD',fx:'Daily exchange rate',
  status:'Impaired components',github:'Open issues and pull requests',pulse:'Running and queued jobs',
  workspace:'Visible top-level files',brief:'Items to review'
}
export function watchDraft(w){
  if(!Object.hasOwn(nextSteps,w.kind))return ''
  const result=w.latest
  const value=result?.metric
  const label=measures[w.kind]
  const parts=[]
  if(w.error)parts.push('The last check failed. The previous result may be stale.')
  if(label&&Number.isFinite(value)&&Math.abs(value)<=1e12){
    const unit=w.kind==='stock'&&['USD','EUR','GBP','JPY','CAD','ZAR','AUD','CHF','CNY','HKD'].includes(result.unit)?' '+result.unit:''
    const date=typeof result.asOf==='string'?Date.parse(result.asOf):NaN
    const when=Number.isFinite(date)?' as of '+new Date(date).toISOString().slice(0,w.kind==='fx'?10:16).replace('T',' ')+(w.kind==='fx'?'':' UTC'):''
    parts.push(label+' = '+value+unit+when+'.')
    if(['above','below'].includes(w.alert)&&Number.isFinite(w.threshold)){
      parts.push('Alert threshold set at '+w.threshold+unit+' or '+w.alert+'.')
    }
  }
  parts.push(nextSteps[w.kind])
  parts.push('Use only the information in this brief. Do not browse, change files, send messages or take external actions.')
  return parts.join('\n\n')
}
