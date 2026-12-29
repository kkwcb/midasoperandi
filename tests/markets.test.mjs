import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, randomUUID, verify } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readMarkets } from '../server/markets.mjs'

const now = Date.parse('2026-12-28T21:00:00Z')
const day = 86_400_000
const iso = ago => new Date(now-ago).toISOString()
const usd = value => ({currency:'USD',value:String(value)})
const balance = {balances:[
  {currency:'GBP',buyingPower:50,currentBalance:80},
  {currency:'USD',buyingPower:'123.45',currentBalance:175.21,pendingWithdrawals:[{id:'private-data'}]},
]}
const activity = (activities,nextCursor='') => ({activities,nextCursor,eof:!nextCursor})
const slug = 'cpc-eth-eth-updown-5m-fixture'

function fill(id,{market=slug,ago=5000,order=id,size=10,price='.7',fee='.04',
    side='BUY',aggressor=true,realized=null}={}) {
  const execution = {
    transactTime:iso(ago),lastShares:String(size),lastPx:usd(price),commissionNotionalCollected:usd(fee),
    order:{id:'test-order-'+order,side:'ORDER_SIDE_'+side},
  }
  return {type:'ACTIVITY_TYPE_TRADE',trade:{
    id:'test-fill-'+id,marketSlug:market,createTime:iso(ago),state:'TRADE_STATE_CLEARED',
    price:usd(price),qtyDecimal:String(size),isAggressor:aggressor,
    realizedPnl:realized===null ? null : usd(realized),
    [aggressor ? 'aggressorExecution' : 'passiveExecution']:execution,
  }}
}

function resolution({market=slug,ago=500,size=10,fees='.04',gross=3,winner='LONG'}={}) {
  return {type:'ACTIVITY_TYPE_POSITION_RESOLUTION',positionResolution:{
    marketSlug:market,updateTime:iso(ago),side:'POSITION_RESOLUTION_SIDE_'+winner,
    beforePosition:{netPositionDecimal:String(size),fees:usd(fees),realized:usd(0)},
    afterPosition:{netPositionDecimal:'0',realized:usd(gross)},
  }}
}

// Generate disposable keys. Even failing tests cannot read the bot or reach the network.
function client(t) {
  const directory = mkdtempSync(join(tmpdir(),'subrosa-markets-'))
  t.after(()=>rmSync(directory,{recursive:true,force:true}))
  const {privateKey,publicKey} = generateKeyPairSync('ed25519')
  const credentialsPath = join(directory,'.env')
  const keyId = randomUUID(), seed = privateKey.export({format:'jwk'}).d
  writeFileSync(credentialsPath,'POLYMARKET_PRIVATE_KEY="'+seed+'"\nPOLYMARKET_KEY_ID='+keyId+'\n',{mode:0o600})
  const calls = []
  async function run({fills=[],resolutions=[],reply}={}) {
    const fetcher = async (url,init) => {
      const {headers,method,redirect} = init
      const signature = Buffer.from(headers['X-PM-Signature'],'base64')
      const stamp = headers['X-PM-Timestamp']
      const signed = verify(null,Buffer.from(stamp+'GET'+url.pathname),publicKey,signature)
      calls.push({url,method,signed,redirect,hasBody:!!init.body,validKey:headers['X-PM-Access-Key']===keyId})
      if (reply) return reply(url)
      if (url.pathname==='/v1/account/balances') return Response.json(balance)
      return Response.json(activity(url.searchParams.get('types')==='ACTIVITY_TYPE_TRADE' ? fills : resolutions))
    }
    const result = await readMarkets({credentialsPath,fetcher,now})
    const body = JSON.stringify(result)
    assert(!body.includes(seed) && !body.includes(keyId))
    assert.doesNotMatch(body,/test-fill-|test-order-|X-PM-|private-data/)
    return result
  }
  return {calls,run,credentialsPath}
}

test('Polymarket US signs only fixed-origin GETs and groups split fills without double counting fees',async t=>{
  const {run,calls} = client(t)
  const snapshot = await run({
    fills:[
      fill(1,{order:1,size:6,fee:'.02',aggressor:false,realized:'.001'}),
      fill(2,{order:1,size:4,fee:'.02',ago:6000,realized:'-.001'}),
    ],
    resolutions:[resolution()],
  })
  assert.equal(snapshot.funds,123.45)
  assert.equal(snapshot.walletBalance,175.21)
  assert.deepEqual(snapshot.trades24h,snapshot.trades)
  assert.equal(snapshot.profit24h,2.96)
  assert.equal(snapshot.trades.length,1)
  assert.equal(snapshot.trades[0].size,10)
  assert.equal(snapshot.trades[0].at,iso(6000))
  assert.equal(snapshot.trades[0].title,'ETH 5m')
  assert.equal(snapshot.trades[0].outcome,'Up')
  assert.equal(snapshot.partial24h,false)
  assert.deepEqual(snapshot.warnings,[])
  assert.equal(calls.length,3)
  for (const call of calls) {
    assert.equal(call.url.origin,'https://api.polymarket.us')
    assert(['/v1/account/balances','/v1/portfolio/activities'].includes(call.url.pathname))
    assert.equal(call.method,'GET')
    assert.equal(call.redirect,'error')
    assert(call.signed && call.validKey && !call.hasBody)
  }
})

test('wallet balance and buying power are independently available USD amounts',async t=>{
  const {run} = client(t)
  for (const [balances,wallet,funds] of [
    [[{currency:'USD',currentBalance:'0.00',buyingPower:'0.00'}],0,0],
    [[{currency:'USD',currentBalance:'125.75',buyingPower:null}],125.75,null],
    [[{currency:'USD',currentBalance:'',buyingPower:340}],null,340],
    [[{currency:'USD',currentBalance:'NaN',buyingPower:3}],null,3],
    [[...balance.balances,...balance.balances],null,null],
  ]) {
    const snap = await run({reply:url=>Response.json(url.pathname.endsWith('/balances') ? {balances} : activity([]))})
    assert.equal(snap.walletBalance,wallet)
    assert.equal(snap.funds,funds)
    assert.equal(snap.warnings.length,wallet===null || funds===null ? 1 : 0)
    assert.equal(snap.tradesAvailable,true)
  }
})

test('short orders use the complement price, plus actual commission, including losses',async t=>{
  const {run} = client(t)
  const snap = await run({
    fills:[fill(1,{side:'SELL',price:'.1234',fee:'.0135'})],
    resolutions:[resolution({size:-10,fees:'.0135',gross:'-8.766'})],
  })
  assert.equal(snap.trades[0].outcome,'Down')
  assert.equal(snap.trades[0].pnl,-8.7795)
  assert.equal(snap.profit24h,-8.7795)
})

test('a reconciled flat pair books costs once and marks the closing order',async t=>{
  const {run} = client(t)
  const fills = [fill(2,{side:'SELL',price:'.82',realized:'1.12'}),fill(1,{ago:7000})]
  const closed = await run({fills})
  assert.equal(closed.trades[0].action,'Close')
  assert.equal(closed.trades[0].outcome,'Up')
  assert.equal(closed.trades[0].pnl,1.16)
  assert.equal(closed.trades[1].pnl,-.04)
  assert.equal(closed.profit24h.toFixed(2),'1.12')
  for (const exit of [
    fill(2,{side:'SELL',price:'.82',realized:'1.5'}),
    fill(2,{side:'SELL',price:'.82',realized:'1.12',size:11}),
    fill(2,{side:'SELL',price:'.82',realized:'1.12',ago:7000}),
    fill(2,{side:'SELL',price:'.82'}),
  ]) {
    const review = await run({fills:[exit,fills[1]]})
    assert.equal(review.review24h,2)
    assert.equal(review.profit24h,null)
    assert(review.trades.every(t=>t.pnl===null))
  }
})

test('pending, unresolved and unverified positions remain distinct from zero and losses',async t=>{
  const {run} = client(t)
  const snap = await run({
    fills:[fill(1),fill(2,{market:'pending'}),fill(3,{market:'bad-fees'}),fill(4,{market:'bad-size'})],
    resolutions:[resolution(),resolution({market:'bad-fees',fees:1}),resolution({market:'bad-size',size:12})],
  })
  assert.equal(snap.profit24h,2.96)
  assert.equal(snap.summary24h,'1 pending · 2 under review')
  assert.equal(snap.partial24h,true)
  assert.deepEqual(snap.trades.map(t=>t.pnlKind),['settled','pending','review','review'])
  assert.deepEqual(snap.trades.map(t=>t.pnl),[2.96,null,null,null])
})

test('a failed settlement page preserves the full trade list and withholds unverified returns',async t=>{
  const {run} = client(t)
  const fills = [fill(1),fill(2,{market:'other'})]
  const snap = await run({reply:url=>{
    if (url.pathname.endsWith('/balances')) return Response.json(balance)
    if (url.searchParams.get('types')==='ACTIVITY_TYPE_TRADE') return Response.json(activity(fills))
    return new Response('private-data',{status:503})
  }})
  assert.equal(snap.walletBalance,175.21)
  assert.equal(snap.tradesAvailable,true)
  assert.equal(snap.settlementsAvailable,false)
  assert.equal(snap.profit24h,null)
  assert.equal(snap.partial24h,true)
  assert.deepEqual(snap.trades24h.map(t=>t.pnlKind),['review','review'])
  assert.match(snap.warnings[0],/Settlement history/)

  const partial = await run({fills,resolutions:[resolution(),resolution({market:'other',gross:'invalid'})]})
  assert.equal(partial.tradesAvailable,true)
  assert.equal(partial.partial24h,true)
  assert.equal(partial.profit24h,2.96)
  assert.deepEqual(partial.trades24h.map(t=>t.pnl),[2.96,null])
})

test('24-hour window is based on order execution time, independent of latest-five display and pages',async t=>{
  const {run,calls} = client(t)
  const fills = [1000,2000,3000,4000,5000,day,day+1].map((ago,i)=>fill(i,{market:'M'+i,ago}))
  const settlements = fills.map((_,i)=>resolution({market:'M'+i}))
  const result = await run({reply:url=>{
    if (url.pathname==='/v1/account/balances') return Response.json(balance)
    const trade = url.searchParams.get('types')==='ACTIVITY_TYPE_TRADE'
    const rows = trade ? fills : settlements
    return Response.json(url.searchParams.has('cursor') ? activity(rows.slice(3)) : activity(rows.slice(0,3),'next'))
  }})
  assert.equal(calls.length,5)
  assert.equal(result.profit24h.toFixed(2),'17.76')
  assert.deepEqual(result.trades.map(t=>t.title),['M0','M1','M2','M3','M4'])
  assert.deepEqual(result.trades24h.map(t=>t.title),['M0','M1','M2','M3','M4','M5'])
  assert.equal(result.trades24h.at(-1).at,iso(day))
})

test('the daily board shows only in-window executions even for an order split across midnight and the cutoff',async t=>{
  const {run} = client(t)
  const snap = await run({
    fills:[
      fill(0,{market:'future',ago:0}),
      fill(1,{size:2,price:'.8',fee:'.01'}),
      fill(2,{size:4,price:'.6',fee:'.01',order:1,ago:day}),
      fill(3,{size:4,price:'.75',fee:'.02',order:1,ago:day+1}),
      fill(4,{market:'old',ago:day+2}),
    ],
    resolutions:[resolution()],
  })
  assert.equal(snap.trades.length,2)
  assert.equal(snap.trades[0].size,10)
  assert.equal(snap.trades[0].pnl,2.96)
  assert.equal(snap.trades24h.length,1)
  assert.equal(snap.trades24h[0].size,6)
  assert.equal(snap.trades24h[0].at,iso(day))
  assert.equal(snap.trades24h[0].pnl,1.98)
  assert.equal(snap.profit24h,1.98)
})

test('a day with no fills stays empty even when the latest five are populated',async t=>{
  const {run} = client(t)
  const fills = Array.from({length:6},(_,i)=>fill(i,{market:'M'+i,ago:day+i+1}))
  const snap = await run({fills})
  assert.equal(snap.trades.length,5)
  assert.equal(snap.profit24h,0)
  assert.equal(snap.tradesAvailable,true)
  assert.deepEqual(snap.trades24h,[])
})

test('duplicated, truncated, malformed and out-of-order histories never become a daily result',async t=>{
  const {run} = client(t)
  for (const page of [
    activity([fill(1),fill(1)]),activity([fill(1)],'repeated'),
    activity([fill(2,{price:'NaN'})]),activity([fill(2),fill(3,{ago:3000})]),
    {activities:[],eof:false},
  ]) {
    const snap = await run({reply:url=>Response.json(url.pathname.endsWith('/balances') ? balance : page)})
    assert.equal(snap.funds,123.45)
    assert.equal(snap.profit24h,null)
    assert.equal(snap.tradesAvailable,false)
    assert.deepEqual(snap.trades24h,[])
    assert(snap.warnings.length)
  }
})

test('no records, missing USD, rejected credentials, and transport failures have safe distinct states',async t=>{
  const {run,calls,credentialsPath} = client(t)
  const empty = await run({reply:url=>Response.json(url.pathname.endsWith('/balances') ? {balances:[]} : activity([]))})
  assert.equal(empty.funds,null)
  assert.equal(empty.tradesAvailable,true)
  assert.equal(empty.profit24h,0)
  const denied = await run({reply:()=>new Response('private-data',{status:401})})
  assert.match(denied.warnings[0],/denied/)
  assert.equal(denied.profit24h,null)
  const offline = await run({reply:()=>{throw Error('private-data')}})
  assert.equal(offline.funds,null)
  assert.equal(offline.tradesAvailable,false)
  const count = calls.length
  writeFileSync(credentialsPath,'POLYMARKET_KEY_ID=invalid\nPOLYMARKET_PRIVATE_KEY=private-data')
  const invalid = await run()
  assert.equal(invalid.tradesAvailable,false)
  assert.equal(calls.length,count)
})
