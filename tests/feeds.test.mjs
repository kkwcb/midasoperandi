import test from 'node:test'
import assert from 'node:assert/strict'
import { readFeed, validateFeedQuery } from '../server/feeds.mjs'

const at = Date.parse('2025-11-03T15:30:00Z')/1000
const city = {name:'Chicago', admin1:'Illinois', country_code:'US', latitude:41.85, longitude:-87.65}
const forecast = {
  current_units:{time:'unixtime', temperature_2m:'°F', wind_speed_10m:'mp/h'},
  current:{time:at, temperature_2m:44.3, weather_code:2, wind_speed_10m:13.4},
  hourly_units:{time:'unixtime', temperature_2m:'°F', precipitation_probability:'%'},
  hourly:{
    time:[at-5400,at-1800,at+1800,at+5400],
    temperature_2m:[41,43,45,48], precipitation_probability:[0,20,40,80],
  },
}
const chart = {
  meta:{
    symbol:'AAPL', instrumentType:'EQUITY', currency:'USD', exchangeTimezoneName:'America/New_York',
    dataGranularity:'1d', regularMarketTime:at, regularMarketPrice:101.25, chartPreviousClose:50,
  },
  timestamp:[at-4*86400,at-3*86400,at-3600],
  indicators:{quote:[{close:[96,100,101]}]},
}
function fake(...responses) {
  const calls = []
  const fetchImpl = async (url,init)=>{
    calls.push({url,init})
    const data = responses.shift()
    return data instanceof Response ? data : Response.json(data)
  }
  return {fetchImpl,calls}
}
const quote = data => readFeed('stock','aapl',fake({chart:{result:[data]}}))

test('weather uses only the matched coordinates and reports the provider time, wind and current-hour precipitation',async ()=>{
  const client = fake({results:[city]},forecast)
  const result = await readFeed('weather',' Chicago,IL ',client)
  assert.deepEqual(result,{
    title:'Chicago, Illinois, US', value:'44.3°F', detail:'Partly cloudy · Wind 13 mph · Precipitation this hour 40%',
    source:'Open-Meteo · GeoNames', asOf:'2025-11-03T15:30:00.000Z', metric:44.3, unit:'°F', samples:[41,43,44.3],
  })
  assert.equal(client.calls.length,2)
  const [search,weather] = client.calls
  assert.equal(search.url.origin,'https://geocoding-api.open-meteo.com')
  assert.equal(search.url.searchParams.get('name'),'Chicago, IL')
  assert.equal(weather.url.origin,'https://api.open-meteo.com')
  assert.equal(weather.url.searchParams.get('latitude'),'41.85')
  assert.equal(weather.url.searchParams.get('longitude'),'-87.65')
  assert.equal(weather.url.searchParams.get('name'),null)
  assert.equal(search.init.signal,weather.init.signal)
  for (const {init} of client.calls) {
    assert.equal(init.method,'GET')
    assert.equal(init.redirect,'error')
    assert.equal(init.credentials,'omit')
    assert.deepEqual(init.headers,{Accept:'application/json'})
  }
})

test('stock uses the preceding session, ignoring the chart baseline and partial daily close',async ()=>{
  const client = fake({chart:{result:[chart]}})
  const result = await readFeed('stock',' aapl ',client)
  assert.equal(client.calls[0].url.href,'https://query1.finance.yahoo.com/v8/finance/chart/AAPL?range=1mo&interval=1d')
  assert.equal(client.calls[0].init.redirect,'error')
  assert.equal(client.calls[0].init.credentials,'omit')
  assert.deepEqual(result.samples,[96,100,101.25])
  assert.equal(result.metric,101.25)
  assert.equal(result.value,'$101.25')
  assert.equal(result.unit,'USD')
  assert.equal(result.delta,1.25)
  assert.equal(result.asOf,'2025-11-03T15:30:00.000Z')
  assert.match(result.detail,/May be delayed/)
  const missing = await quote({...chart,indicators:{quote:[{close:[96,null,101]}]}})
  assert.equal(missing.delta,undefined)
  assert.doesNotMatch(missing.detail,/%/)
})

test('stock keeps exchange units and works before the newest session enters the daily chart',async ()=>{
  const result = await quote({
    meta:{...chart.meta,currency:'GBp',regularMarketPrice:97.5},
    timestamp:chart.timestamp.slice(0,2), indicators:{quote:[{close:[96,100]}]},
  })
  assert.equal(result.delta,-2.5)
  assert.equal(result.value,'97.50 GBp')
  assert.deepEqual(result.samples,[96,100,97.5])
})

test('invalid queries and caller cancellation never reach a provider',async ()=>{
  const client = fake()
  for (const [kind,query] of [
    ['stock','https://example.org'],['weather','Chicago&key=bad'],['weather','City\nName'],
    ['stock','AAPL,TSLA'],['stock','../x'],['other','x'],['weather',null],
  ]) await assert.rejects(readFeed(kind,query,client))
  await assert.rejects(readFeed('stock','AAPL',{...client,signal:AbortSignal.abort()}),{name:'AbortError'})
  assert.equal(client.calls.length,0)
  assert.equal(validateFeedQuery('weather',"St. John's, Canada"),"St. John's, Canada")
  assert.equal(validateFeedQuery('stock','brk-b'),'BRK-B')
})

test('malformed data, missing results and transport errors never surface provider diagnostics or become zero',async ()=>{
  await assert.rejects(readFeed('weather','Chicago',fake({})),/City not found/)
  for (const invalid of [
    {...forecast,current:{...forecast.current,temperature_2m:null}},
    {...forecast,current_units:{...forecast.current_units,temperature_2m:'°C'}},
    {...forecast,current:{...forecast.current,time:null}},
  ]) await assert.rejects(readFeed('weather','Chicago',fake({results:[city]},invalid)),/Weather data unavailable/)
  for (const meta of [{symbol:'FAKE'},{regularMarketPrice:null},{regularMarketTime:Infinity}])
    await assert.rejects(quote({...chart,meta:{...chart.meta,...meta}}),/Stock quote unavailable/)
  await assert.rejects(quote({...chart,timestamp:[at,at-300,at-200]}),/Stock quote unavailable/)
  await assert.rejects(readFeed('stock','AAPL',fake(new Response('private',{status:429}))),/rate limit/)
  for (const client of [
    fake(new Response('private')), fake(new Response('x'.repeat(130*1024))),
    {fetchImpl:async()=>{throw Error('private')}},
  ]) await assert.rejects(readFeed('stock','AAPL',client),{message:'Stock quote unavailable.'})
})
