import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizePublic, publicServices, readPublic } from '../server/public-feeds.mjs'

const summary = {
  page:{updated_at:'2025-01-15T10:20:03.653-08:00'},
  status:{indicator:'major',description:'UNTRUSTED'},
  components:[
    {group:true,status:'major_outage'},
    {status:'operational',name:'UNTRUSTED'},
    {status:'degraded_performance'},
    {status:'partial_outage'},
    {status:'under_maintenance'},
  ],
  incidents:[{name:'UNTRUSTED'}],
}
const ticker = {price:'93112.23',volume:'1234.560011',time:'2025-01-15T18:20:03.123456789Z'}
const rows = [18.24,18.15,18.16018].map((rate,i)=>({
  base:'USD',quote:'ZAR',rate,date:'2025-01-'+(13+i),
}))

function fake(data) {
  const calls = []
  const fetchImpl = async (url,init)=>{
    calls.push({url,init})
    return data instanceof Response ? data : Response.json(data)
  }
  return {fetchImpl,calls}
}

function request(client) {
  assert.equal(client.calls.length,1)
  const [{url,init}] = client.calls
  assert.equal(init.method,'GET')
  assert.equal(init.credentials,'omit')
  assert.equal(init.redirect,'error')
  assert.equal(init.cache,'no-store')
  assert.equal(init.body,undefined)
  assert.deepEqual(Object.keys(init.headers).sort(),['Accept','User-Agent'])
  assert.ok(init.signal instanceof AbortSignal)
  return url
}

test('sources normalize known aliases and reject arbitrary URLs, extra parameters and unsupported pairs before network use',async ()=>{
  assert.equal(normalizePublic('status',' GitHub '),'github')
  for(const coin of ['BTC','ETH','SOL','XRP','DOGE','ADA','LTC','BCH','LINK','AVAX']){
    assert.equal(normalizePublic('crypto',coin),coin)
    assert.equal(normalizePublic('crypto',coin.toLowerCase()+'-usd'),coin)
    assert.equal(normalizePublic('crypto',' '+coin+'/USD '),coin)
  }
  assert.equal(normalizePublic('fx','eur / usd'),'EUR/USD')
  assert.equal(normalizePublic('fx',' usd-zar '),'USD/ZAR')
  const client = fake(null)
  for(const [kind,query] of [
    ['other','github'],['__proto__','github'],['status','constructor'],['status','__proto__'],
    ['status','https://www.githubstatus.com'],['status','github/../'],['status',['github']],
    ['crypto','BTC/EUR'],['crypto','DOGE-USD?x=1'],['crypto','BTC-USD-USD'],['crypto','ABC'],
    ['fx','USD/USD'],['fx','ABC/EUR'],['fx','EUR/USD&extra=1'],['fx','EUR\n/USD'],['fx',null],
  ]) await assert.rejects(readPublic(kind,query,client))
  assert.equal(client.calls.length,0)
})

test('each supported status page uses one fixed HTTPS summary and includes only aggregate data',async ()=>{
  const hosts = {
    github:'www.githubstatus.com',cloudflare:'www.cloudflarestatus.com',claude:'status.claude.com',
    discord:'discordstatus.com',npm:'status.npmjs.org',reddit:'www.redditstatus.com',vercel:'www.vercel-status.com',
  }
  assert.deepEqual(Object.keys(publicServices).sort(),Object.keys(hosts).sort())
  assert.ok(Object.isFrozen(publicServices))
  for(const [handle,host] of Object.entries(hosts)){
    const client = fake(summary)
    const reading = await readPublic('status',handle,client)
    assert.equal(request(client).href,'https://'+host+'/api/v2/summary.json')
    assert.deepEqual(reading,{
      title:publicServices[handle],source:publicServices[handle]+' Status',value:'Major disruption',
      detail:'2 of 4 components impaired · 1 open incident · 1 under maintenance',
      metric:2,latestId:'1/1/1/0/1',asOf:'2025-01-15T18:20:03.653Z',
    })
  }
})

test('aggregate status identifiers track severity changes and ignore page refreshes',async ()=>{
  const read = updates=>readPublic('status','github',fake({...summary,...updates}))
  const current = await read()
  const refreshed = await read({page:{updated_at:'2025-01-15T18:21:00Z'}})
  assert.equal(refreshed.latestId,current.latestId)
  const worsened = await read({components:summary.components.map(c=>c.status==='partial_outage'?{status:'major_outage'}:c)})
  assert.equal(worsened.metric,current.metric)
  assert.notEqual(worsened.latestId,current.latestId)
  const healthy = await read({components:[{status:'operational'}],incidents:[],status:{indicator:'none'}})
  assert.equal(healthy.value,'Operational')
  assert.equal(healthy.metric,0)
  for(const bad of [
    {components:[]},{components:[{group:true}]},{components:[{status:'constructor'}]},
    {incidents:null},{status:{indicator:'__proto__'}},{page:{updated_at:'2025-02-30T00:00:00Z'}},
  ]) await assert.rejects(read(bad),/Service status unavailable/)
})

test('Coinbase reflects the last USD trade with the supplied time and base-asset 24h volume',async ()=>{
  const client = fake(ticker)
  const reading = await readPublic('crypto','btc-usd',client)
  assert.equal(request(client).href,'https://api.exchange.coinbase.com/products/BTC-USD/ticker')
  assert.deepEqual(reading,{
    title:'BTC/USD',value:'$93,112.23',metric:93112.23,unit:'USD',source:'Coinbase Exchange',
    detail:'Last trade · 24h volume 1,234.56 BTC · May be delayed',asOf:'2025-01-15T18:20:03.123Z',
  })
  const small = await readPublic('crypto','DOGE',fake({...ticker,price:'0.00123456'}))
  assert.equal(small.value,'$0.00123456')
  for(const bad of [
    {price:5},{price:'0'},{price:'0.000000001'},{price:'-5'},{price:'5 USD'},{price:'5e8'},
    {volume:null},{volume:'-10'},{time:'2100-01-01T12:00:00Z'},{time:'2025-01-01T12:00:00'},
  ]) await assert.rejects(readPublic('crypto','ETH',fake({...ticker,...bad})),/Crypto price unavailable/)
})

test('Frankfurter restricts the series to ECB rates and preserves provider reference dates and order',async ()=>{
  const client = fake(rows)
  const series = await readPublic('fx','usd/zar',client)
  const url = request(client)
  assert.equal(url.origin+url.pathname,'https://api.frankfurter.dev/v2/providers/ecb/rates')
  const from = url.searchParams.get('from')
  assert.match(from,/^\d{4}-\d\d-\d\d$/)
  assert.deepEqual(Object.fromEntries(url.searchParams),{base:'USD',quotes:'ZAR',from})
  assert.deepEqual(series,{
    title:'USD/ZAR',value:'18.16018 ZAR',metric:18.16018,unit:'ZAR',source:'ECB via Frankfurter',
    detail:'Per 1 USD · Daily reference rate for 2025-01-15',asOf:'2025-01-15T00:00:00.000Z',
    samples:[18.24,18.15,18.16018],
  })
  const row = rows[0]
  for(const bad of [
    [],null,[{...row,base:'EUR'}],[{...row,quote:'JPY'}],[{...row,rate:null}],[{...row,rate:0}],
    [{...row,date:'2025-02-29'}],[{...row,date:'2100-01-01'}],[row,row],[...rows].reverse(),
  ]) await assert.rejects(readPublic('fx','USD/ZAR',fake(bad)),/Exchange rate unavailable/)
})

test('cancellation, rate limits, oversized responses and malformed payloads suppress raw diagnostics',async ()=>{
  const read = client=>readPublic('crypto','BTC',client)
  const client = fake(ticker)
  await assert.rejects(read({...client,signal:AbortSignal.abort('private')}),{message:'Check canceled.'})
  assert.equal(client.calls.length,0)
  const controller = new AbortController()
  await assert.rejects(read({signal:controller.signal,fetchImpl:async ()=>{
    controller.abort('private')
    return Response.json(ticker)
  }}),{message:'Check canceled.'})
  await assert.rejects(read(fake(new Response('private',{status:429}))),{message:'Source rate limit reached. Try again later.'})
  for(const bad of [
    fake(new Response('private')),fake(new Response('private',{status:502})),
    fake(Response.json(ticker,{headers:{'content-length':'2000000'}})),
    fake({...ticker,padding:'x'.repeat(1024*1024)}),
    {fetchImpl:async ()=>{throw Error('private')}},
  ]) await assert.rejects(read(bad),{message:'Crypto price unavailable. Try again later.'})
})
