// Only the Node process accesses the optional X token. This module has no
// default home or arbitrary URL input. Bluesky never touches credentials.
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const tokenPath = directory => join(directory, 'x-bearer.txt')
const validFile = file => file.isFile() && file.size > 0 && file.size <= 4096

export function xConfigured(directory) {
  if (!directory) return false
  try { return validFile(lstatSync(tokenPath(directory))) }
  catch { return false }
}

class FeedError extends Error {}
export function validXToken(token) {
  return typeof token === 'string' && token.length <= 4096 && /^[A-Za-z0-9%_.~+/=-]+$/.test(token)
}

function bearer(directory, credentials) {
  // Only an absent credential enables the legacy file fallback. A damaged
  // vault entry must never switch a paid watch to a different account.
  if (credentials !== undefined) {
    if (validXToken(credentials?.token)) return credentials.token
    throw new FeedError('Check the saved X bearer token.')
  }
  if (xConfigured(directory)) {
    let fd
    try {
      fd = openSync(tokenPath(directory), constants.O_RDONLY | constants.O_NOFOLLOW)
      if (validFile(fstatSync(fd))) {
        const token = readFileSync(fd, 'utf8').trim()
        if (validXToken(token)) return token
      }
    } catch { /* Report only a local configuration problem. */ }
    finally { if (fd !== undefined) closeSync(fd) }
  }
  throw new FeedError('Set up the X bearer token in x-bearer.txt before starting this watch.')
}

export function socialHandle(kind, query) {
  const handle = typeof query === 'string' ? query.trim().replace(/^@/, '').toLowerCase() : ''
  if (kind === 'x') {
    if (!/^[a-z0-9_]{1,20}$/.test(handle)) throw new FeedError('Enter an X handle, such as @NASA.')
  } else if (kind === 'bluesky') {
    const labels = handle.split('.')
    if (handle.length > 253 || labels.length < 2 || !/^[a-z]/.test(labels.at(-1)) ||
        !labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))
      throw new FeedError('Enter a Bluesky handle, such as @bsky.app.')
  } else throw new FeedError('Unknown social network.')
  return handle
}

async function body(response) {
  if (!response.ok) {
    await response.body?.cancel()
    if (response.status === 402) throw new FeedError('Check your X API credits before resuming.')
    if ([401,403].includes(response.status)) throw new FeedError('Access denied. Check API access and account visibility.')
    if (response.status === 429) throw new FeedError('The social feed reached its rate limit. Try again later.')
    if ([400,404].includes(response.status)) throw new FeedError('Could not find this public account. Check the handle.')
    throw new Error()
  }
  const chunks = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > 1024 * 1024) throw new Error()
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

function post(id, raw, time) {
  if (typeof raw !== 'string' || typeof time !== 'string' || !Number.isFinite(Date.parse(time))) throw new Error()
  const line = raw.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/gu, ' ').trim()
  const chars = Array.from(line)
  const text = chars.length > 180 ? chars.slice(0,179).join('')+'…' : line
  return { id, text:text || 'Post without text', at:new Date(time).toISOString() }
}

function blueskyPosts(data, handle) {
  if (!Array.isArray(data.feed)) throw new Error()
  const posts = []
  // The public author feed includes boosts of other people's posts.
  for (const row of data.feed) {
    if (row.reason || row.reply) continue
    const { author, record, uri } = row.post
    if (author.handle.toLowerCase() !== handle) continue
    if (typeof uri !== 'string' || !/^at:\/\/did:[\w.:%-]+\/app\.bsky\.feed\.post\/[a-z0-9_.~:-]{1,256}$/i.test(uri))
      throw new Error()
    if (!posts.some(p => p.id === uri)) posts.push(post(uri, record.text, record.createdAt))
    if (posts.length === 3) break
  }
  return posts
}

function xPosts(result, handle, token) {
  const account = result.data
  if (!account || result.errors?.length || account.username.toLowerCase() !== handle)
    throw new FeedError('Could not read this public X account. Check its handle and API access.')
  if (account.protected) throw new FeedError('Choose a public X account.')
  const rows = result.includes?.posts ?? result.includes?.tweets ?? []
  if (!rows.length && !account.most_recent_post_id) return []
  const row = rows.find(p => !account.most_recent_post_id || p.id === account.most_recent_post_id)
  if (typeof row?.id !== 'string' || !/^\d{1,20}$/.test(row.id) || row.text.includes(token)) throw new Error()
  return [post(row.id, row.text, row.created_at)]
}

export async function readSocial(kind, query, { signal, fetchImpl=globalThis.fetch, directory, credentials } = {}) {
  const handle = socialHandle(kind, query)
  const x = kind === 'x', source = x ? 'X' : 'Bluesky'
  const deadline = AbortSignal.timeout(12_000)
  const stop = signal ? AbortSignal.any([signal,deadline]) : deadline
  try {
    stop.throwIfAborted()
    // A single lookup expands the latest X post. No retries, additional
    // timeline requests, media downloads or automatic credit purchases.
    const token = x ? bearer(directory,credentials) : null
    const url = x ? new URL('https://api.x.com/2/users/by/username/'+handle) :
      new URL('https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed')
    url.search = new URLSearchParams(x ?
      {'user.fields':'protected', expansions:'most_recent_post_id', 'post.fields':'created_at'} :
      {actor:handle, limit:'20', filter:'posts_no_replies'})
    const headers = { Accept:'application/json' }
    if (x) headers.Authorization = 'Bearer '+token
    const result = await body(await fetchImpl(url, {
      method:'GET', headers, signal:stop, redirect:'error', cache:'no-store', credentials:'omit'
    }))
    stop.throwIfAborted()
    const posts = x ? xPosts(result,handle,token) : blueskyPosts(result,handle)
    return {
      title:'@'+handle, value:posts.length+(posts.length===1?' post':' posts'),
      detail:posts[0]?.text || 'No recent public posts found.', source,
      asOf:new Date().toISOString(), metric:posts.length, latestId:posts[0]?.id || '', posts
    }
  } catch (error) {
    if (error instanceof FeedError) throw error
    if (stop.aborted) throw new FeedError(signal?.aborted ? 'Social check canceled.' : source+' took too long to respond.')
    throw new FeedError('Could not read the '+source+' feed. Try again later.')
  }
}
