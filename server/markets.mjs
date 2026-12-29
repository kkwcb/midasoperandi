// Private, read-only Polymarket US dashboard. This snapshot must stay separate
// from team state, task prompts and logs. Neither API credentials nor provider
// account, order or trade identifiers leave this module.
import { createPrivateKey, sign } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { parseEnv } from 'node:util'

const balances = '/v1/account/balances'
const activities = '/v1/portfolio/activities'
const day = 86_400_000
const maxPages = 40

class Incomplete extends Error {}
class AccessError extends Error {}
function check(condition) {
  if (!condition) throw new Incomplete()
}

// We accept a 32-byte seed or 64-byte expanded secret. Node's base64
// decoder silently ignores malformed input, so check the encoding as well.
export function validMarketCredentials(credentials) {
  const id = credentials?.keyId, secret = credentials?.secretKey
  if (typeof id !== 'string' || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id) ||
      typeof secret !== 'string' || secret.length > 88 || !/^[a-z\d+/_-]+={0,2}$/i.test(secret)) return false
  const bytes = Buffer.from(secret,'base64')
  try {
    if (bytes.length !== 32 && bytes.length !== 64) return false
    const normalized = secret.replaceAll('-','+').replaceAll('_','/')
    const encoded = bytes.toString('base64')
    return normalized === encoded || normalized === encoded.replace(/=+$/, '')
  } finally { bytes.fill(0) }
}

// https://docs.polymarket.us/api-reference/authentication
async function reader(credentialsPath, fetcher, credentials) {
  if (credentials === undefined) {
    const env = parseEnv(await readFile(credentialsPath, 'utf8'))
    credentials = {keyId:env.POLYMARKET_KEY_ID, secretKey:env.POLYMARKET_SECRET_KEY || env.POLYMARKET_PRIVATE_KEY}
  }
  check(validMarketCredentials(credentials))
  const id = credentials.keyId, key = Buffer.from(credentials.secretKey,'base64')
  // RFC 8410 PrivateKeyInfo for an Ed25519 seed. Node does all signing.
  const encoded = Buffer.concat([Buffer.from('302e020100300506032b657004220420','hex'), key.subarray(0,32)])
  key.fill(0)
  let privateKey
  try { privateKey = createPrivateKey({format:'der', type:'pkcs8', key:encoded}) }
  finally { encoded.fill(0) }
  const signal = AbortSignal.timeout(12_000)
  return async (path, params) => {
    check(path === activities || path === balances)
    const url = new URL(path, 'https://api.polymarket.us')
    if (params) url.search = new URLSearchParams(params).toString()
    const stamp = String(Date.now())
    // Query parameters are deliberately excluded from the signed message.
    const response = await fetcher(url, {
      method:'GET', signal, redirect:'error', cache:'no-store', credentials:'omit',
      headers:{
        Accept:'application/json',
        'X-PM-Access-Key':id,
        'X-PM-Timestamp':stamp,
        'X-PM-Signature':sign(null, Buffer.from(stamp+'GET'+path), privateKey).toString('base64'),
      },
    })
    if (!response.ok) {
      await response.body?.cancel()
      if ([401,403].includes(response.status)) throw new AccessError()
      throw new Error()
    }
    return response.json()
  }
}

function number(value) {
  check(typeof value === 'number' || (typeof value === 'string' && /^-?(?:\d+\.?\d*|\.\d+)$/.test(value)))
  const n = Number(value)
  check(Number.isFinite(n))
  return n
}

function usd(amount) {
  check(amount?.currency === 'USD')
  return number(amount.value)
}

function timestamp(value) {
  check(typeof value === 'string' && /(?:Z|[+-]\d\d:\d\d)$/.test(value))
  return number(Date.parse(value))
}

// Polymarket US returns separate USD wallet and available buying power fields.
// A missing or malformed field must never turn into zero or the other field.
async function account(get) {
  const response = await get(balances)
  const rows = response.balances.filter(row=>row.currency==='USD')
  check(rows.length === 1)
  function amount(value) {
    try { return number(value) } catch { return null }
  }
  return {walletBalance:amount(rows[0].currentBalance),funds:amount(rows[0].buyingPower)}
}

// Stop only once we've crossed the window AND collected the last five orders.
// Read another page for ties, and never report a partial ledger as a full day.
async function history(get, kind, asOf, through) {
  const trading = kind === 'TRADE'
  const params = {limit:100, types:'ACTIVITY_TYPE_'+kind, sortOrder:'SORT_ORDER_DESCENDING'}
  const cursors = new Set(), seen = new Set(), orders = new Set()
  const rows = []
  let oldest = Infinity
  for (let page = 0; page < maxPages; page++) {
    const result = await get(activities,params)
    check(Array.isArray(result.activities))
    for (const record of result.activities) {
      check(record.type === params.types)
      const row = trading ? record.trade : record.positionResolution
      const time = timestamp(trading ? row.createTime : row.updateTime)
      check(time <= oldest)
      oldest = time
      if (time >= asOf) continue
      const id = trading ? row.id : row.marketSlug
      check(typeof id === 'string' && id && !seen.has(id))
      seen.add(id)
      if (trading) {
        if (['TRADE_STATE_BUSTED','TRADE_STATE_REJECTED'].includes(row.state)) continue
        const fill = execution(row)
        if (fill.time >= asOf) continue
        orders.add(fill.id)
        rows.push(fill)
      } else rows.push(row)
    }
    if (result.eof === true || (oldest < through && (!trading || orders.size > 5))) return rows
    const cursor = result.nextCursor
    check(result.activities.length && typeof cursor === 'string' && cursor && !cursors.has(cursor))
    cursors.add(cursor)
    params.cursor = cursor
  }
  throw new Incomplete()
}

function execution(trade) {
  check(['TRADE_STATE_NEW','TRADE_STATE_CLEARED'].includes(trade.state))
  check(typeof trade.isAggressor === 'boolean')
  const mine = trade.isAggressor ? trade.aggressorExecution : trade.passiveExecution
  const {id,side} = mine.order
  const size = number(trade.qtyDecimal)
  const yes = usd(trade.price)
  const fee = mine.commissionNotionalCollected == null ? 0 : usd(mine.commissionNotionalCollected)
  const slug = trade.marketSlug
  check(typeof id === 'string' && id && typeof slug === 'string' && slug)
  check(side === 'ORDER_SIDE_BUY' || side === 'ORDER_SIDE_SELL')
  check(size>0 && size===number(mine.lastShares) && yes>=0 && yes<=1 && yes===usd(mine.lastPx) && fee>=0)
  const long = side === 'ORDER_SIDE_BUY'
  const cost = (long ? yes : 1-yes)*size
  const realized = trade.realizedPnl == null ? 0 : usd(trade.realizedPnl)
  return {id,slug,long,size,cost,fee,realized,hasRealized:trade.realizedPnl!=null,time:timestamp(mine.transactTime)}
}

// Match the US trade monitor's binary settlement convention. The realized
// delta is gross. Allocate payout only when *all* fills reconcile to the
// position and subtract each fill's actual commission exactly once.
const close = (a,b) => Math.abs(a-b) < 1e-8
function settle(position, resolution) {
  if (position.mixed) return 'review'
  if (!resolution) return 'pending'
  const {beforePosition:before,afterPosition:after,side} = resolution
  const win = side === 'POSITION_RESOLUTION_SIDE_LONG'
  if (!win && side !== 'POSITION_RESOLUTION_SIDE_SHORT') return 'review'
  const gross = usd(after.realized)-usd(before.realized)
  const payout = win===position.long ? position.size : 0
  if (timestamp(resolution.updateTime)<position.last ||
      !close(number(before.netPositionDecimal),position.long ? position.size : -position.size) ||
      number(after.netPositionDecimal)!==0 ||
      !close(before.fees == null ? 0 : usd(before.fees),position.fees) ||
      !close(position.cost+gross,payout)) return 'review'
  return payout ? 'win' : 'loss'
}

// A fully offset binary position need not receive a settlement event. Pair
// only one unambiguous entry and exit, never overlapping orders or reversals
// through zero. Each matched Yes/No pair returns $1. Derive the gross from
// the executions and check against the exchange within half a cent.
function roundTrip(orders) {
  if (orders.length!==2) return
  const [entry,exit] = [...orders].sort((a,b)=>a.time-b.time)
  if (entry.last>=exit.time || entry.long===exit.long || !close(entry.size,exit.size) ||
      !close(entry.realized,0) || !exit.hasRealized) return
  const gross = entry.size-entry.cost-exit.cost
  const net = gross-entry.fees-exit.fees
  if (Math.min(Math.abs(exit.realized-net),Math.abs(exit.realized-gross)) > .005) return
  entry.result = 'entry'
  exit.result = 'exit'
  exit.gross = gross
}

function describe(order) {
  const candle = /^cpc-?([a-z]{2,8})-[a-z]+-updown-(\d+[mh])-/.exec(order.slug)
  const title = candle ? candle[1].toUpperCase()+' '+candle[2]
    : order.slug.replace(/[^a-zA-Z0-9 .-]/g,'').replaceAll('-',' ').trim().slice(0,96) || 'Market'
  const closing = order.result==='exit'
  const long = closing ? !order.long : order.long
  const outcome = candle ? (long ? 'Up' : 'Down') : (long ? 'Yes' : 'No')
  const settled = order.result === 'win' || order.result === 'loss'
  const opening = order.result==='entry'
  const pnl = closing ? order.gross-order.fees : opening ? -order.fees
    : settled ? (order.result==='win' ? order.size : 0)-order.cost-order.fees : null
  return {
    title, outcome, side:order.long ? 'BUY' : 'SELL', at:new Date(order.time).toISOString(),
    action:closing ? 'Close' : order.result==='review' ? 'Review' : 'Open',
    price:closing ? 1-order.cost/order.size : order.cost/order.size, size:order.size,
    pnl:pnl==null ? null : Number(pnl.toFixed(10)),
    pnlKind:pnl==null ? order.result : 'settled',
    detail:opening ? 'Entry commission. Trading P/L is booked on exit.'
      : closing ? 'Price change less exit commission. The entry fee is shown separately.'
      : settled ? 'Settlement payout less purchase cost and commission.' : '',
  }
}

async function ledger(get, asOf) {
  const start = asOf-day
  const fills = await history(get,'TRADE',asOf,start)
  const orders = new Map(), positions = new Map()
  for (const fill of fills) {
    const {id,slug,long,time} = fill
    if (!positions.has(slug)) positions.set(slug,{slug,long,last:time,cost:0,size:0,fees:0,orders:[]})
    if (!orders.has(id)) {
      const entry = {slug,long,time,last:time,cost:0,size:0,fees:0,realized:0}
      orders.set(id,entry)
      positions.get(slug).orders.push(entry)
    }
    const order = orders.get(id), position = positions.get(slug)
    check(order.slug===slug && order.long===long)
    order.time = Math.min(order.time,time)
    order.last = Math.max(order.last,time)
    position.last = Math.max(position.last,time)
    order.realized += fill.realized
    order.hasRealized ||= fill.hasRealized
    if (long!==position.long) position.mixed = true
    const totals = [order,position]
    if (time>=start) {
      // Split orders can straddle the cutoff. Apply the window to each fill
      // while keeping all fills for settlement and latest-five P/L.
      order.window ||= {time,cost:0,size:0,fees:0}
      order.window.time = Math.min(order.window.time,time)
      totals.push(order.window)
    }
    for (const entry of totals) {
      entry.cost += fill.cost
      entry.size += fill.size
      entry.fees += fill.fee
    }
  }
  // Split fills can carry offsetting realized adjustments. Only consume a
  // zero net adjustment within the same order. A true close/reversal needs
  // its original inventory and opening fees, so don't guess at its return.
  for (const order of orders.values()) {
    if (!close(order.realized,0)) positions.get(order.slug).mixed = true
  }
  const recent = [...orders.values()].sort((a,b)=>b.time-a.time)
    .filter((order,index)=>index<5 || order.window)
  // The execution history can be complete even if a separate settlement
  // request fails. Keep the trade list usable but withhold unverified P/L.
  const resolutions = recent.length
    ? await history(get,'POSITION_RESOLUTION',asOf,recent.at(-1).time).catch(()=>null) : []
  const settled = new Map(resolutions?.map(row=>[row.marketSlug,row]))
  for (const position of positions.values()) {
    const resolution = settled.get(position.slug)
    let result = 'review'
    if (resolutions) {
      try { result = settle(position,resolution) }
      catch { /* Malformed amounts make only this market unverifiable. */ }
    }
    for (const order of position.orders) order.result = result
    if (resolutions && !resolution && position.mixed) roundTrip(position.orders)
  }
  const trades = recent.slice(0,5).map(describe)
  const dayRows = recent.filter(order=>order.window)
    .sort((a,b)=>b.window.time-a.window.time)
    .map(order=>{
      // A realized exit spanning both periods can't be allocated reliably.
      const result = order.result==='exit' && order.time<start ? 'review' : order.result
      return describe({...order,...order.window,result})
    })
  const pending24h = dayRows.filter(row=>row.pnlKind==='pending').length
  const review24h = dayRows.filter(row=>row.pnlKind==='review').length
  const verified = dayRows.filter(row=>row.pnlKind==='settled')
  const profit24h = review24h && !verified.length ? null : verified.reduce((sum,row)=>sum+row.pnl,0)
  const summary24h = [pending24h && pending24h+' pending',review24h && review24h+' under review']
    .filter(Boolean).join(' · ')
  return {profit24h,trades,trades24h:dayRows,tradesAvailable:true,settlementsAvailable:!!resolutions,
    pending24h,review24h,summary24h,partial24h:!!summary24h}
}

// The caller passes only local configuration, never a path from web content.
export async function readMarkets({
  credentialsPath,
  credentials,
  fetcher = fetch, now = Date.now(),
} = {}) {
  const asOf = new Date(now).toISOString()
  const snapshot = {
    asOf,updatedAt:asOf,funds:null,walletBalance:null,profit24h:null,
    trades:[],trades24h:[],tradesAvailable:false,settlementsAvailable:false,warnings:[],
    pending24h:null,review24h:null,summary24h:'',partial24h:false,
  }
  if(!credentialsPath && credentials===undefined){
    snapshot.disconnected=true
    return snapshot
  }
  let get
  try { get = await reader(credentialsPath,fetcher,credentials) }
  catch {
    snapshot.warnings.push('Check the local Polymarket US credentials.')
    return snapshot
  }
  const [balance,report] = await Promise.allSettled([account(get),ledger(get,now)])
  if (balance.status==='fulfilled') Object.assign(snapshot,balance.value)
  if (report.status==='fulfilled') Object.assign(snapshot,report.value)
  if (balance.reason instanceof AccessError || report.reason instanceof AccessError) {
    snapshot.warnings.push('Polymarket US denied access. Check credentials and the system clock.')
  } else {
    if (snapshot.walletBalance===null && snapshot.funds===null) snapshot.warnings.push('USD account balances unavailable.')
    else if (snapshot.walletBalance===null) snapshot.warnings.push('USD wallet balance unavailable.')
    else if (snapshot.funds===null) snapshot.warnings.push('USD buying power unavailable.')
    if (report.status==='rejected') snapshot.warnings.push('Trade history unavailable or incomplete.')
    else if (!snapshot.settlementsAvailable) snapshot.warnings.push('Settlement history unavailable or incomplete.')
    else if (snapshot.profit24h===null) snapshot.warnings.push('Some orders could not be reconciled.')
  }
  snapshot.updatedAt = new Date().toISOString()
  return snapshot
}
