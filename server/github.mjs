// Public repository metadata and latest published release only.
// https://docs.github.com/en/rest/repos/repos#get-a-repository
// https://docs.github.com/en/rest/releases/releases#get-the-latest-release
class RepoError extends Error {}
const maxBytes = 2 * 1024 * 1024
const count = n => Number.isSafeInteger(n) && n >= 0
const number = n => n.toLocaleString('en-US')

export function validateRepo(query) {
  const text = typeof query === 'string' ? query.trim().replace(/\.git$/i,'') : ''
  if (!/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?\/[a-z0-9._-]{1,100}$/i.test(text) ||
      /\/\.+$/.test(text))
    throw new RepoError('Enter a public GitHub repository, such as openai/codex.')
  return text.toLowerCase()
}

function timestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value))
    throw new Error()
  return new Date(value).toISOString()
}

// Read a bounded body even if the provider omits Content-Length. Never
// display provider errors, redirects, file URLs or release descriptions.
async function body(response, release) {
  if (!response.ok || Number(response.headers.get('content-length')) > maxBytes) {
    await response.body?.cancel()
    if (response.status === 404) {
      if (release) return null
      throw new RepoError('Public repository not found. Check the owner and name.')
    }
    if (response.status === 429 || response.headers.get('x-ratelimit-remaining') === '0' ||
        response.headers.has('retry-after'))
      throw new RepoError('GitHub rate limit reached. Try again later.')
    if (response.status === 401 || response.status === 403)
      throw new RepoError('GitHub denied access. Check your token and read permissions.')
    throw new Error()
  }
  const chunks = []
  let bytes = 0
  for await (const chunk of response.body) {
    bytes += chunk.length
    if (bytes > maxBytes) throw new Error()
    chunks.push(chunk)
  }
  const result = JSON.parse(Buffer.concat(chunks).toString())
  if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error()
  return result
}

export async function readRepo(query,{signal,fetchImpl=globalThis.fetch,credentials}={}) {
  const title = validateRepo(query)
  const deadline = AbortSignal.timeout(12_000)
  const stop = signal ? AbortSignal.any([signal,deadline]) : deadline
  const headers = {
    Accept:'application/vnd.github+json', 'User-Agent':'MidasOperandi', 'X-GitHub-Api-Version':'2026-03-10',
  }
  const token = credentials?.token
  if (credentials != null) {
    if (typeof token !== 'string' || !/^[a-zA-Z0-9_.-]{1,4096}$/.test(token))
      throw new RepoError('Check the saved GitHub token.')
    headers.Authorization = 'Bearer '+token
  }
  async function get(release=false) {
    stop.throwIfAborted()
    const url = new URL('https://api.github.com/repos/'+title+(release?'/releases/latest':''))
    const response = await fetchImpl(url,{
      method:'GET', headers, signal:stop, redirect:'error', cache:'no-store', credentials:'omit',
    })
    const data = await body(response,release)
    stop.throwIfAborted()
    return data
  }
  try {
    const repo = await get()
    if (repo.private !== false || repo.visibility !== 'public')
      throw new RepoError('Choose a public GitHub repository.')
    const {stargazers_count:stars,open_issues_count:metric} = repo
    if (repo.full_name.toLowerCase() !== title || !count(stars) || !count(metric)) throw new Error()
    const asOf = timestamp(repo.updated_at)
    const pushed = repo.pushed_at == null ? '' : timestamp(repo.pushed_at)
    const release = await get(true)
    const popularity = number(stars)+(stars===1?' star':' stars')
    const details = [number(metric)+' open issues + PRs']
    let value = popularity, latestId = pushed ? 'push:'+pushed : ''
    if (release) {
      if (release.draft !== false || release.prerelease !== false || !count(release.id) || !release.id)
        throw new Error()
      const tag = release.tag_name
      // Keep only a compact tag. Reject prose, URL syntax, control characters
      // and any reflected credential. Release notes stay out of the watch.
      value = typeof tag === 'string' && /^[a-zA-Z0-9._+/-]{1,32}$/.test(tag) && !(token && tag.includes(token))
        ? tag : 'Published release'
      latestId = 'release:'+release.id
      details.unshift(popularity)
      details.push('Released '+timestamp(release.published_at).slice(0,10))
    } else details.push('No published release')
    if (pushed) details.push('Pushed '+pushed.slice(0,10))
    // Keep a separate push timestamp. A new push can happen on the same
    // date as a previous push without changing the release or its tag.
    return {title,value,detail:details.join(' · '),source:'GitHub',asOf,metric,latestId,pushedAt:pushed}
  } catch (error) {
    if (stop.aborted) throw new RepoError(signal?.aborted ? 'GitHub check canceled.' : 'GitHub took too long to respond.')
    if (error instanceof RepoError) throw error
    throw new RepoError('GitHub data unavailable. Try again later.')
  }
}
