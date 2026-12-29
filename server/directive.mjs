// Resolve instructions once when assigning a mission. The form previews this
// exact decision and the queue records an id, so a subsequent rename is safe.
export function directive(title, agents, ownerId) {
  if (/\b(?:don['’]t|do not|never|no|without|avoid)\b.{0,60}\b(?:hand[ -]?off|delegate|pass|transfer)/i.test(title)) return {}
  const text = title.trim()
  const command = text.match(/(?:^|[.!?;\n]\s*|\b(?:and|then)\s+)(?:please\s+)?(?:hand[ -]?off|delegate|pass|transfer)(?:\s+(?:it|the (?:task|results?)))?\s+to\s+@?(.+)/i)
  if (command) {
    const target = command[1].toLowerCase()
    const match = agents.filter(({name}) =>
      target.startsWith(name.toLowerCase()) && /^(?:$|[\s.,:!?])/.test(target.slice(name.length))
    ).sort((a,b) => b.name.length - a.name.length)[0]
    if (match && match.id !== ownerId) return { nextAgentId: match.id }
  }
  return /\bdelegate freely\b/i.test(text) ? {autoDelegate:true} : {}
}
