// Public, read-only data for personal watches. Never accept a URL, credentials,
// arbitrary headers or extra parameters from a task.
const maxBytes = 128 * 1024
const place = /^[\p{L}\p{M}\p{N} .'’\-]+$/u
const inRange = (n, low, high) => Number.isFinite(n) && n >= low && n <= high
const price = n => inRange(n, 1e-8, 1e12)
const time = n => Number.isSafeInteger(n) && n > 0 && n <= Date.now()/1000 + 300
const iso = n => new Date(n*1000).toISOString()
class FeedError extends Error {}

export function validateFeedQuery(kind, query) {
  const text = typeof query === 'string' ? query.trim().normalize('NFC') : ''
  if (kind === 'weather') {
    const parts = text.split(',').map(s=>s.trim().replace(/ +/g,' '))
    if (text.length > 80 || parts.length > 2 ||
        parts.some(part=>part.length < 2 || !place.test(part) || !/\p{L}/u.test(part)))
      throw new FeedError('Enter a city, optionally followed by its state or country.')
    return parts.join(', ')
  }
  if (kind === 'stock') {
    if (!/^[a-z0-9]{1,8}(?:[.-][a-z0-9]{1,4})?$/i.test(text))
      throw new FeedError('Enter one ticker, such as AAPL or BRK-B.')
    return text.toUpperCase()
  }
  throw new FeedError('Unknown data source.')
}

// Bound the decoded body even for compressed or chunked responses. Errors
// and unexpected provider content never pass through to the UI or history.
async function json(fetchImpl, signal, endpoint, params) {
  const url = new URL(endpoint)
  url.search = new URLSearchParams(params)
  signal.throwIfAborted()
  const response = await fetchImpl(url, {
    method:'GET', headers:{ Accept:'application/json' },
    signal, redirect:'error', credentials:'omit', cache:'no-store',
  })
  if (!response.ok || Number(response.headers.get('content-length')) > maxBytes) {
    await response.body?.cancel()
    if (response.status === 429) throw new FeedError('Source rate limit reached. Try again later.')
    if (response.status === 404 && url.hostname === 'query1.finance.yahoo.com')
      throw new FeedError('Ticker not found. Check the symbol and exchange suffix.')
    throw new Error()
  }
  const chunks = []
  let bytes = 0
  for await (const chunk of response.body) {
    bytes += chunk.length
    if (bytes > maxBytes) throw new Error()
    chunks.push(chunk)
  }
  signal.throwIfAborted()
  return JSON.parse(Buffer.concat(chunks).toString())
}

// https://open-meteo.com/en/docs#weathervariables
const conditions = {
  0:'Clear', 1:'Mostly clear', 2:'Partly cloudy', 3:'Overcast', 45:'Fog', 48:'Freezing fog',
  51:'Light drizzle', 53:'Drizzle', 55:'Dense drizzle', 56:'Freezing drizzle', 57:'Freezing drizzle',
  61:'Light rain', 63:'Rain', 65:'Heavy rain', 66:'Freezing rain', 67:'Heavy freezing rain',
  71:'Light snow', 73:'Snow', 75:'Heavy snow', 77:'Snow grains', 80:'Light showers', 81:'Showers',
  82:'Heavy showers', 85:'Snow showers', 86:'Heavy snow showers', 95:'Thunderstorm',
  96:'Thunderstorm with hail', 97:'Heavy thunderstorm', 99:'Thunderstorm with heavy hail',
}

async function weather(get, name) {
  const geo = await get('https://geocoding-api.open-meteo.com/v1/search', {name, count:1, language:'en'})
  const city = geo.results?.[0]
  if (!city) throw new FeedError('City not found. Try adding a state or country.')
  const {latitude, longitude, country_code:country} = city
  const labels = [...new Set([city.name,city.admin1,country].filter(Boolean))]
  if (!inRange(latitude,-90,90) || !inRange(longitude,-180,180) || !city.name ||
      typeof country !== 'string' || !/^[A-Z]{2}$/.test(country) ||
      !labels.every(s=>typeof s === 'string' && s.length <= 80 && place.test(s))) throw new Error()
  const {current, current_units:units, hourly, hourly_units:hours} = await get(
    'https://api.open-meteo.com/v1/forecast', {
      latitude, longitude, current:'temperature_2m,weather_code,wind_speed_10m',
      temperature_unit:'fahrenheit', wind_speed_unit:'mph', timeformat:'unixtime',
      hourly:'temperature_2m,precipitation_probability', past_hours:12, forecast_hours:4,
    })
  const {time:at, temperature_2m:metric, weather_code:code, wind_speed_10m:wind} = current
  if (units.time !== 'unixtime' || units.temperature_2m !== '°F' || !['mph','mp/h'].includes(units.wind_speed_10m) ||
      !time(at) || !inRange(metric,-200,180) || !inRange(wind,0,500) ||
      !Number.isInteger(code) || !conditions[code]) throw new Error()
  const details = [conditions[code], 'Wind '+Math.round(wind)+' mph']
  const samples = []
  if (hours?.time === 'unixtime' && Array.isArray(hourly?.time)) {
    const times = hourly.time
    for (const [i,t] of times.entries()) {
      if (!Number.isSafeInteger(t) || (i && t !== times[i-1]+3600)) throw new Error()
      const temp = hourly.temperature_2m?.[i]
      if (hours.temperature_2m==='°F' && t < at && inRange(temp,-200,180)) samples.push(temp)
      if (t > at) {
        // Each hourly probability is for the hour ending at its timestamp.
        const chance = hourly.precipitation_probability?.[i]
        if (t-at <= 3600 && hours.precipitation_probability==='%' && inRange(chance,0,100))
          details.push('Precipitation this hour '+Math.round(chance)+'%')
        break
      }
    }
  }
  return {
    title:labels.join(', '), value:metric+'°F', detail:details.join(' · '),
    source:'Open-Meteo · GeoNames', asOf:iso(at), metric, unit:'°F', samples:[...samples.slice(-12),metric],
  }
}

async function stock(get, symbol) {
  const {chart} = await get('https://query1.finance.yahoo.com/v8/finance/chart/'+symbol,
    {range:'1mo', interval:'1d'})
  if (chart.error || chart.result?.length !== 1) throw new Error()
  const {meta, timestamp:times, indicators} = chart.result[0]
  const {regularMarketTime:at, regularMarketPrice:metric, currency:unit} = meta
  if (!['EQUITY','ETF'].includes(meta.instrumentType))
    throw new FeedError('Choose an equity or ETF ticker.')
  if (meta.symbol !== symbol || !time(at) || !price(metric) || typeof unit !== 'string' ||
      !/^[A-Z]{2}[A-Za-z]$/.test(unit) || typeof meta.exchangeTimezoneName !== 'string' ||
      meta.dataGranularity !== '1d') throw new Error()
  const closes = indicators.quote[0].close
  if (!Array.isArray(times) || !Array.isArray(closes) || times.length !== closes.length || times.length > 32)
    throw new Error()
  // chartPreviousClose precedes the entire month. Find the preceding trading
  // day in exchange time, replacing today's partial candle with the last quote.
  const date = new Intl.DateTimeFormat('en-CA',{timeZone:meta.exchangeTimezoneName})
  const today = date.format(at*1000)
  const samples = []
  let previous
  for (const [i,t] of times.entries()) {
    if (!time(t) || t > at || (i && t <= times[i-1])) throw new Error()
    if (date.format(t*1000) === today) continue
    previous = closes[i]
    if (price(previous)) samples.push(previous)
  }
  const delta = price(previous) ? Number(((metric/previous-1)*100).toFixed(2)) : undefined
  const change = delta == null ? '' : (delta>0?'+':'')+delta.toFixed(2)+'% vs previous close · '
  const digits = metric < 1 ? 8 : 4
  const amount = metric.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:digits})
  return {
    title:symbol, value:unit==='USD'?'$'+amount:amount+' '+unit,
    detail:change+'Daily chart · May be delayed', source:'Yahoo Finance', asOf:iso(at),
    metric, unit, samples:[...samples,metric], ...(delta == null ? {} : {delta}),
  }
}

export async function readFeed(kind, query, {signal, fetchImpl=globalThis.fetch}={}) {
  const normalized = validateFeedQuery(kind,query)
  const timeout = AbortSignal.timeout(12_000)
  const deadline = signal ? AbortSignal.any([signal,timeout]) : timeout
  const get = (endpoint,params)=>json(fetchImpl,deadline,endpoint,params)
  try {
    return await (kind==='weather' ? weather : stock)(get,normalized)
  } catch (error) {
    if (signal?.aborted) throw new DOMException('Watch stopped.','AbortError')
    if (timeout.aborted) throw new FeedError('Source timed out. Try again later.')
    if (error instanceof FeedError) throw error
    throw new FeedError(kind==='weather' ? 'Weather data unavailable.' : 'Stock quote unavailable.')
  }
}
