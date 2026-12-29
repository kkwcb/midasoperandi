// A backstop for recognizable pastes. Only Integrations accepts credentials.
// This is intentionally narrow. Ordinary instructions about tokens, examples
// with placeholders and public stock symbols should still work.
const token=/\b(?:gh[pousr]_[a-z0-9_]{20,}|github_pat_[a-z0-9_]{20,}|sk-(?:proj-|svcacct-)?[a-z0-9_-]{24,}|npm_[a-z0-9]{30,}|xox[baprs]-[a-z0-9-]{22,}|AKIA[A-Z0-9]{16}\b)/i
const labeled=/\b(?:bearer\s+|(?:POLYMARKET_(?:SECRET_KEY|KEY_ID)|X_BEARER_TOKEN|GITHUB_TOKEN|OPENAI_API_KEY)\s*[:=]\s*['"]?)[a-z0-9%_.+/=-]{16,}/i
const privateKey=/-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/
export const looksPrivate=value=>typeof value==='string'&&
  (token.test(value)||labeled.test(value)||privateKey.test(value))
export const keyWarning='That looks like a credential. Keep keys out of team messages and watches. Use Settings → Manage integrations.'
export function checkText(value){
  if(looksPrivate(value))throw Error(keyWarning)
}

// An old profile may predate the input checks. Do not modify its history.
export const promptJSON=context=>JSON.stringify(context,(_key,value)=>
  looksPrivate(value)?'[Possible credential omitted]':value)
