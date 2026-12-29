// The status providers document /api/v2/summary.json at /api on each
// allowlisted host. One unauthenticated GET per reading, no HTML scraping.
const services = {
  github:['GitHub','www.githubstatus.com'],
  cloudflare:['Cloudflare','www.cloudflarestatus.com'],
  claude:['Claude','status.claude.com'],
  discord:['Discord','discordstatus.com'],
  npm:['npm','status.npmjs.org'],
  reddit:['Reddit','www.redditstatus.com'],
  vercel:['Vercel','www.vercel-status.com'],
}
export const publicServices = Object.freeze(Object.fromEntries(
  Object.entries(services).map(([id,[name]])=>[id,name])
))
export const publicCoins = Object.freeze(['BTC','ETH','SOL','XRP','DOGE','ADA','LTC','BCH','LINK','AVAX'])
const coins = new Set(publicCoins)
const currencies = new Set(('AUD BRL CAD CHF CNY CZK DKK EUR GBP HKD HUF IDR ILS INR ISK '+
  'JPY KRW MXN MYR NOK NZD PHP PLN RON SEK SGD THB TRY USD ZAR').split(' '))
class PublicError extends Error {}

export function normalizePublic(kind,query) {
  const input = typeof query==='string' ? query.trim() : ''
  if (kind==='status') {
    const handle = input.toLowerCase()
    if (!Object.hasOwn(services,handle)) throw new PublicError('Choose a listed service.')
    return handle
  }
  if (kind==='crypto') {
    const symbol = /^([a-z]{3,4})(?:[-/]USD)?$/i.exec(input)?.[1].toUpperCase()
    if (!coins.has(symbol)) throw new PublicError('Choose a supported coin, such as BTC or ETH.')
    return symbol
  }
  if (kind==='fx') {
    const pair = /^([a-z]{3}) *[-/] *([a-z]{3})$/i.exec(input)
    const base = pair?.[1].toUpperCase(), quote = pair?.[2].toUpperCase()
    if (!currencies.has(base) || !currencies.has(quote) || base===quote)
      throw new PublicError('Enter two different ECB currencies, such as EUR/USD.')
    return base+'/'+quote
  }
  throw new PublicError('Unknown public data source.')
}

async function get(url,signal,fetchImpl) {
  signal.throwIfAborted()
  const response = await fetchImpl(url,{
    method:'GET',signal,cache:'no-store',redirect:'error',credentials:'omit',
    headers:{Accept:'application/json','User-Agent':'MidasOperandi/3 (personal status monitor)'},
  })
  const maxBytes = 1024*1024
  if (!response.ok || Number(response.headers.get('content-length')) > maxBytes) {
    await response.body?.cancel()
    if (response.status===429) throw new PublicError('Source rate limit reached. Try again later.')
    throw new Error()
  }
  const chunks=[]
  let bytes=0
  for await (const chunk of response.body) {
    if ((bytes+=chunk.length)>maxBytes) throw new Error()
    chunks.push(chunk)
  }
  signal.throwIfAborted()
  return JSON.parse(Buffer.concat(chunks).toString())
}

function timestamp(raw) {
  if (typeof raw!=='string' || !/^\d{4}-\d\d-\d\dT[0-2]\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(raw) ||
      Number(raw.slice(11,13))>23 || new Date(raw.slice(0,10)).toISOString().slice(0,10)!==raw.slice(0,10))
    throw new Error()
  const ms = Date.parse(raw)
  if (!Number.isFinite(ms) || ms>Date.now()+300_000) throw new Error()
  return new Date(ms).toISOString()
}

const indicators = {
  none:'Operational',minor:'Minor disruption',major:'Major disruption',
  critical:'Critical outage',maintenance:'Maintenance',
}
async function status(handle,read) {
  const [title,host]=services[handle]
  const data=await read(new URL('https://'+host+'/api/v2/summary.json'))
  const level=data.status.indicator
  if (typeof level!=='string' || !Object.hasOwn(indicators,level) ||
      !Array.isArray(data.components) || !Array.isArray(data.incidents)) throw new Error()
  // Count leaf components once. Maintenance is reported separately. Never
  // copy arbitrary incident text, links or component names into saved state.
  const counts={operational:0,degraded_performance:0,partial_outage:0,major_outage:0,under_maintenance:0}
  for (const component of data.components) {
    if (component.group===true) continue
    if (typeof component.status!=='string'||!Object.hasOwn(counts,component.status)) throw new Error()
    counts[component.status]++
  }
  const metric=counts.degraded_performance+counts.partial_outage+counts.major_outage
  const total=metric+counts.operational+counts.under_maintenance
  if (!total) throw new Error()
  const active=data.incidents.length
  const notes=[metric+' of '+total+' components impaired',active+(active===1?' open incident':' open incidents')]
  if (counts.under_maintenance) notes.push(counts.under_maintenance+' under maintenance')
  return {
    title,value:indicators[level],detail:notes.join(' · '),source:title+' Status',
    asOf:timestamp(data.page.updated_at),metric,
    latestId:[active,counts.degraded_performance,counts.partial_outage,counts.major_outage,counts.under_maintenance].join('/'),
  }
}

// https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-ticker
async function crypto(symbol,read) {
  const data=await read(new URL('https://api.exchange.coinbase.com/products/'+symbol+'-USD/ticker'))
  const decimal=text=>typeof text==='string' && /^\d{1,15}(?:\.\d{1,18})?$/.test(text) ? Number(text) : NaN
  const metric=decimal(data.price),volume=decimal(data.volume)
  if (!(metric>=1e-8) || !(volume>=0)) throw new Error()
  const price=metric.toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:8})
  const units=volume.toLocaleString('en-US',{maximumFractionDigits:2})
  return {
    title:symbol+'/USD',value:price,detail:'Last trade · 24h volume '+units+' '+symbol+' · May be delayed',
    source:'Coinbase Exchange',asOf:timestamp(data.time),metric,unit:'USD',
  }
}

// https://frankfurter.dev/ provider route restricts cross-rates to the ECB.
// This is a dated daily reference series, independent of intraday markets.
async function fx(pair,read) {
  const [base,quote]=pair.split('/')
  const url=new URL('https://api.frankfurter.dev/v2/providers/ecb/rates')
  const from=new Date(Date.now()-30*86_400_000).toISOString().slice(0,10)
  url.search=new URLSearchParams({base,quotes:quote,from})
  const rows=await read(url)
  if (!Array.isArray(rows)||!rows.length||rows.length>31) throw new Error()
  const samples=rows.map((row,i)=>{
    if (row.base!==base || row.quote!==quote || !Number.isFinite(row.rate) || row.rate<=0 ||
        typeof row.date!=='string' || !/^\d{4}-\d\d-\d\d$/.test(row.date) ||
        timestamp(row.date+'T00:00:00Z').slice(0,10)!==row.date ||
        (i && row.date<=rows[i-1].date)) throw new Error()
    return row.rate
  })
  const metric=samples.at(-1), date=rows.at(-1).date
  const value=metric.toLocaleString('en-US',{maximumSignificantDigits:8})+' '+quote
  return {
    title:pair,value,detail:'Per 1 '+base+' · Daily reference rate for '+date,
    source:'ECB via Frankfurter',asOf:date+'T00:00:00.000Z',metric,unit:quote,samples,
  }
}

export async function readPublic(kind,query,{signal,fetchImpl=globalThis.fetch}={}) {
  const normalized=normalizePublic(kind,query)
  const timeout=AbortSignal.timeout(12_000)
  const stop=signal ? AbortSignal.any([signal,timeout]) : timeout
  try {
    return await ({status,crypto,fx})[kind](normalized,url=>get(url,stop,fetchImpl))
  } catch(error) {
    if (stop.aborted) throw new PublicError(signal?.aborted?'Check canceled.':'Source timed out. Try again later.')
    if (error instanceof PublicError) throw error
    const source={status:'Service status',crypto:'Crypto price',fx:'Exchange rate'}[kind]
    throw new PublicError(source+' unavailable. Try again later.')
  }
}
