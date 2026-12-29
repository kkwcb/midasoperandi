// Main process only. A local Ollama server can also proxy cloud models.
// https://docs.ollama.com/api/tags
// https://docs.ollama.com/api-reference/show-model-details
// https://docs.ollama.com/api/chat
// https://github.com/ollama/ollama/blob/main/internal/modelref/modelref.go
import { looksPrivate } from './private-text.mjs'

const base = 'http://127.0.0.1:11434/api/'
const instruction = 'Answer this one question in plain text. Give only your final answer. You have no tools, files or conversation history.'
const namePattern = /^(?:[a-z0-9][a-z0-9_-]{0,62}\/)?[a-z0-9][a-z0-9._-]{0,95}(?::[a-z0-9][a-z0-9._-]{0,63})?$/i
const unsuitable = /cloud|remote|embed|rerank|(?:^|[.:/_-])(?:bert|nomic-bert|bge|minilm|clip|whisper|tts|flux|stable-diffusion)(?:[.:/_-]|$)/i
const controls = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069\p{Cs}]/u
const invalid = 'Ollama returned an invalid response.'
const unsupported = 'Choose an installed local Ollama model that supports text completion.'
class OllamaError extends Error {}

function validName(name) {
  return typeof name === 'string' && name.length <= 160 && namePattern.test(name) &&
    !name.includes('..') && !looksPrivate(name) && !unsuitable.test(name) &&
    !/^(?:localhost|https?|file)(?:[:/]|$)|^(\d+\.){3}\d+|:local$|[a-z0-9]{40}/i.test(name)
}

function digestOf(value) {
  if (typeof value === 'string' && /^(?:sha256:)?[0-9a-f]{64}$/i.test(value))
    return value.toLowerCase().replace(/^sha256:/, '')
}

// Always include an explicit tag before the source selector. Avoid treating
// "local" as a different installed tag on an older server. Never retry with
// an unqualified reference if the server does not support this syntax.
const reference = name => (name.includes(':') ? name : name + ':latest') + ':local'
const remote = row => row?.remote_host || row?.remote_model || row?.cloud || row?.remote
function candidate(row) {
  const { details, capabilities } = row
  if (remote(row) || remote(details) || remote(row.model_info)) return false
  if (capabilities !== undefined && !(Array.isArray(capabilities) && capabilities.includes('completion'))) return false
  if (details != null && (typeof details !== 'object' || Array.isArray(details))) return false
  if (details?.families != null && !Array.isArray(details.families)) return false
  return ![details?.family, details?.format, details?.parent_model, row.model_info?.['general.architecture'], ...(details?.families ?? [])]
    .some(value => value != null && (typeof value !== 'string' || unsuitable.test(value)))
}

function installed(data) {
  if (!Array.isArray(data.models)) throw new OllamaError(invalid)
  const names = new Map()
  for (const row of data.models) {
    if (!validName(row?.name)) continue
    const name = row.name, key = reference(name).toLowerCase(), digest = digestOf(row.digest)
    // Conflicting records for a name, including its default-tag alias,
    // leave the selected model ambiguous. Omit the entire entry.
    if (!digest || !candidate(row) || (row.model !== undefined && name !== row.model) ||
        (row.size !== undefined && !(Number.isSafeInteger(row.size) && row.size > 0)) ||
        (names.has(key) && names.get(key)?.digest !== digest)) names.set(key, null)
    else if (!names.has(key)) names.set(key, { name, digest })
  }
  return [...names.values()].filter(Boolean).slice(0, 64)
}

function localResponse(data, model, digest) {
  return !remote(data) && (data.digest === undefined || digestOf(data.digest) === digest) &&
    [data.model, data.name].every(value => value === undefined || value === model ||
      (validName(value) && reference(value) === model))
}

function answer(data) {
  const m = data.message
  if (data.done !== true || m?.role !== 'assistant' || typeof m.content !== 'string' ||
      (m.tool_calls != null && !(Array.isArray(m.tool_calls) && !m.tool_calls.length)) ||
      m.function_call || m.tool_call || data.tool_calls) throw new OllamaError(invalid)
  // Only the final text is returned. Never expose message.thinking, tool
  // payloads or inline model control tokens from a nonstandard template.
  const result = m.content.trim()
  if (looksPrivate(result)) throw new OllamaError('Ollama returned a possible credential. The reply was withheld.')
  if (result.length > 8000 || data.done_reason === 'length')
    throw new OllamaError('Ollama reached the reply limit. Ask for a shorter answer.')
  if (!result || controls.test(result) || /<\|(?:channel|start|end)\||<\/?(?:think(?:ing)?|analysis|reasoning|tool_call|function_call)\b/i.test(result))
    throw new OllamaError('Ollama did not return a plain text answer.')
  return result
}

async function readJSON(response, url, limit, signal) {
  if (response.status !== 200 || response.redirected || (response.url && response.url !== url) ||
      !response.body || Number(response.headers.get('content-length')) > limit || signal.aborted) {
    response.body?.cancel().catch(() => {})
    throw new Error()
  }
  const reader = response.body.getReader()
  const cancel = () => reader.cancel().catch(() => {})
  signal.addEventListener('abort', cancel, { once:true })
  try {
    const chunks = []
    let size = 0
    for (;;) {
      const { done, value } = await reader.read()
      signal.throwIfAborted()
      if (done) break
      if ((size += value.byteLength) > limit) throw new OllamaError(invalid)
      chunks.push(value)
    }
    const parsed = JSON.parse(new TextDecoder('utf-8', { fatal:true }).decode(Buffer.concat(chunks)))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || parsed.error) throw new OllamaError(invalid)
    return parsed
  } catch (error) {
    cancel()
    throw error
  } finally {
    signal.removeEventListener('abort', cancel)
    reader.releaseLock()
  }
}

export function createOllama({ fetchImpl = globalThis.fetch } = {}) {
  async function request(path, signal, payload) {
    const url = base + path
    const limit = path === 'tags' ? 1024 * 1024 : path === 'show' ? 4 * 1024 * 1024 : 128 * 1024
    const deadline = AbortSignal.timeout(path === 'chat' ? 120000 : 10000)
    const stop = signal ? AbortSignal.any([signal, deadline]) : deadline
    let cancel
    try {
      stop.throwIfAborted()
      const aborted = new Promise((_, reject) => {
        cancel = () => reject(new Error())
        stop.addEventListener('abort', cancel, { once:true })
      })
      const send = async () => fetchImpl(url, {
        signal:stop, redirect:'error', credentials:'omit', cache:'no-store',
        ...(payload ? { method:'POST', headers:{ Accept:'application/json', 'Content-Type':'application/json' },
          body:JSON.stringify(payload) } : { method:'GET', headers:{ Accept:'application/json' } }),
      })
      const response = await Promise.race([send(), aborted])
      return await readJSON(response, url, limit, stop)
    } catch (error) {
      if (stop.aborted) throw new OllamaError(signal?.aborted ? 'Ollama request canceled.' : 'Ollama timed out. Try a smaller model.')
      if (error instanceof OllamaError) throw error
      throw new OllamaError(path === 'tags' ? 'Cannot list local models. Check that Ollama is running.' :
        'Cannot use this local model. Check Ollama and refresh the model list.')
    } finally {
      if (cancel) stop.removeEventListener('abort', cancel)
    }
  }

  async function list({ signal } = {}) {
    return installed(await request('tags', signal))
  }

  async function ask({ name, digest, text, signal, onProgress } = {}) {
    const selected = digestOf(digest)
    if (!validName(name) || !selected) throw new OllamaError(unsupported)
    if (typeof text !== 'string' || text.length > 8000 || !text.trim() || controls.test(text))
      throw new OllamaError('Enter a question up to 8,000 characters.')
    if (looksPrivate(text)) throw new OllamaError('Remove possible credentials before asking Ollama.')
    if (signal?.aborted) throw new OllamaError('Ollama request canceled.')
    function progress(status) {
      try { onProgress?.(status) }
      catch { throw new OllamaError('Ollama request stopped.') }
    }
    progress('Checking local model')
    const models = await list({ signal })
    if (!models.some(item => item.name === name && item.digest === selected))
      throw new OllamaError('The installed model changed or is unavailable. Refresh the list and select it again.')
    const model = reference(name)
    const info = await request('show', signal, { model })
    if (!localResponse(info, model, selected) || !candidate(info) || !info.capabilities?.includes('completion') ||
        (info.messages != null && !(Array.isArray(info.messages) && !info.messages.length)) ||
        (typeof info.modelfile === 'string' && /^\s*(?:MESSAGE\b|FROM\s+\S*(?:cloud|remote))/im.test(info.modelfile)))
      throw new OllamaError(unsupported)
    progress('Waiting for local reply')
    const data = await request('chat', signal, {
      model, stream:false, think:false, options:{ num_predict:1536 },
      messages:[{ role:'system', content:instruction }, { role:'user', content:text }],
    })
    if (!localResponse(data, model, selected)) throw new OllamaError(invalid)
    return answer(data)
  }
  return { list, ask }
}
