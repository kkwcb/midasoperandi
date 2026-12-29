import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {command} from './bridge'
import {hidden,inBackground,watchVisibility} from './visibility'
import {Button,Tool} from './Shared'
import Icon from './Icon'
import {recordTrainingLedger} from './Training'
import './markets.css'

const target=1_000_000
const dollar=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'})
const shares=new Intl.NumberFormat('en-US',{maximumFractionDigits:8})
const dateTime=new Intl.DateTimeFormat([],{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})
const money=value=>Number.isFinite(value)?dollar.format(value):'—'
const clock=iso=>iso?new Date(iso).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):''
function Amount({value,kind}){
  const label=kind==='pending'?'Pending':kind==='review'?'Review':'—'
  const amount=Math.abs(value)<.005 && value!==0 ? '<$0.01' : money(value)
  return <b className={value>0?'gain':value<0?'loss':'flat'}>
    {Number.isFinite(value)?(value>0?'+':value<0&&amount[0]==='<'?'−':'')+amount:label}
  </b>
}

function Goal({funds}) {
  const pct=Number.isFinite(funds)?funds/target*100:null
  return <span className="funds-goal">
    <span className="goal-title">World domination</span>
    <strong>{money(target).replace('.00','')}</strong>
    <span className="fund-track" role={pct===null?undefined:'meter'} aria-label="Funding progress" aria-valuemin="0" aria-valuemax={target} aria-valuenow={pct===null?undefined:Math.max(0,Math.min(target,funds))}>
      <i style={{width:Math.max(0,Math.min(100,pct||0))+'%'}}/>
    </span>
    <span><b>{money(funds)}</b> available{pct!==null && ' · '+(pct>0 && pct<.001?'<0.001':pct.toFixed(3))+'%'}</span>
  </span>
}

function Summary({data,loading}){
  return <span className="ticker-summary">
    <span className="market-label">{data.fixture?'Sample data':'Polymarket US'}</span>
    <span>Wallet balance</span>
    <b className="wallet-balance">{money(data.walletBalance)}</b>
    <span>24h verified P/L</span>
    <span className="market-figure" style={Math.abs(data.profit24h)>=10000?{fontSize:'1.33em'}:undefined}><Amount value={data.profit24h}/></span>
    <small>{loading?'Refreshing…':data.summary24h || (data.tradesAvailable?'As of '+clock(data.asOf):'Data unavailable')}</small>
  </span>
}

export function Report({data,loading,refresh,close,connect,training}) {
  const dialog=useRef(null)
  const [daily,setDaily]=useState(true)
  const rows=daily?data.trades24h:data.trades
  useLayoutEffect(()=>{
    const node=dialog.current
    node.showModal()
    return ()=>node.close()
  },[])
  useEffect(()=>{
    if(training&&data.fixture&&!data.masked&&dialog.current?.open&&Number.isFinite(data.walletBalance))
      recordTrainingLedger()
  },[training,data.fixture,data.masked,data.walletBalance])
  return <dialog ref={dialog} className="ledger" aria-label="Trading report" onCancel={close}>
    <div className="dialog-title"><Icon name="trade"/><h2>Trading report</h2>
      <span className="ledger-source">{data.fixture?'Sample data':'Polymarket US'} · Read only</span>
      <Tool icon="x" label="Close board" onClick={close}/>
    </div>
    {data.masked?<section className="private-ledger">
      <Icon name="shield" size="3.6rem"/><h3>Balances and trades hidden</h3>
      <p>Account updates are paused. Showing the boards will resume updates and display the wallet, profit and trades.</p>
      <Button icon="trade" onClick={()=>command('financePrivacy',{hidden:false})}>Show balances and trades</Button>
    </section>:<>
    <div className="totals">
      <div>
        <span className="market-label">Wallet balance</span>
        <strong className="wallet-balance">{money(data.walletBalance)}</strong>
        <small>Current balance in USD</small>
      </div>
      <div>
        <span className="market-label">24h verified P/L</span>
        <strong className="market-figure"><Amount value={data.profit24h}/></strong>
        <small className={data.partial24h?'notice':''}>{data.summary24h || (data.tradesAvailable?'After commissions':loading?'Refreshing…':'Data unavailable')}</small>
      </div>
      <Goal funds={data.funds}/>
    </div>
    {data.disconnected&&<div className="market-tools">
      <span>Connect Polymarket US to display your own account.</span>
      <Button onClick={()=>{close();connect()}} icon="radio">Set up trading</Button>
    </div>}
    {data.warnings?.map(w=><p className="notice" key={w}>{w}</p>)}
    <div className="ledger-range" role="group" aria-label="Trade history">
      <button aria-pressed={daily} onClick={()=>setDaily(true)}>Last 24 hours {data.tradesAvailable&&<b>{data.trades24h.length}</b>}</button>
      <button aria-pressed={!daily} onClick={()=>setDaily(false)}>Last five trades</button>
    </div>
    {rows.length>0?<div key={String(daily)} className="table-scroll" tabIndex="0" role="region"
      aria-label={daily?'Trades in the last 24 hours':'Last five trades'}><table><thead><tr>
      <th>Market</th><th>First fill</th><th>Position</th><th>Size</th><th>Avg price</th><th>Net P/L</th>
    </tr></thead>
    <tbody>{rows.map((t,i)=><tr key={i} title={t.detail}>
      <td>{t.title}</td><td><time dateTime={t.at}>{dateTime.format(new Date(t.at))}</time></td>
      <td>{t.action} · {t.outcome}</td><td>{shares.format(t.size)}</td><td>{(t.price*100).toFixed(2)}¢</td>
      <td><Amount value={t.pnl} kind={t.pnlKind}/></td>
    </tr>)}</tbody></table></div>:
      <p className="ledger-empty">{loading?'Refreshing…':!data.tradesAvailable?'Trade history unavailable.':
        daily?'No trades in the last 24 hours.':'No trades found.'}</p>}
    <div className="market-tools">
      <span>{loading?'Refreshing…':data.asOf && 'As of '+dateTime.format(new Date(data.asOf))}</span>
      <Button icon="shield" onClick={()=>command('financePrivacy',{hidden:true})}>Hide balances and trades</Button>
      <Button icon="refresh" disabled={loading} onClick={refresh}>Refresh board</Button>
    </div>
    <details><summary>How the totals work</summary>
      <p>The daily view groups fills from the last 24 hours by order. Times are local. Verified P/L includes commissions and books matched price changes on exit. It excludes pending trades, orders under review and separate rebates.</p>
      <p>Wallet balance is the current USD balance. The goal tracks available buying power, including deposits. The trading desk only reads reports. Terminating a trader leaves external bots and orders unchanged.</p>
    </details>
    </>}
  </dialog>
}

const empty={trades:[],trades24h:[],walletBalance:null,funds:null,profit24h:null,tradesAvailable:false,warnings:[]}

// Keep the account snapshot out of team state, storage and prompts.
const hiddenBoard={...empty,masked:true}
const hiddenTraining={...hiddenBoard,fixture:true}
export function useMarkets(masked=false,training=false) {
  const [data,set]=useState(empty)
  const [loading,busy]=useState(true)
  const pending=useRef(false)
  const generation=useRef(0)
  const mounted=useRef(false)
  async function refresh(){
    if(masked||pending.current||inBackground())return
    pending.current=true
    busy(true)
    const seq=generation.current
    const reply=await command('markets')
    if(seq!==generation.current)return
    pending.current=false
    if(!mounted.current) return
    set({...empty,...(reply?.result||{warnings:['Could not reach the market service.']})})
    busy(false)
  }
  useEffect(()=>{
    mounted.current=true
    if(masked){
      set(empty)
      busy(false)
      return
    }
    refresh()
    const invalidate=()=>{
      generation.current++
      pending.current=false
      set(empty)
      refresh()
    }
    window.addEventListener('market-source',invalidate)
    // WebKit may mount before its first visible frame. Keep the initial
    // snapshot independent of focus and gate subsequent automatic reads.
    const visible=()=>{if(!hidden())refresh()}
    const interval=setInterval(visible,60000)
    const stopWatching=watchVisibility(visible)
    return ()=>{
      window.removeEventListener('market-source',invalidate)
      mounted.current=false
      pending.current=false
      generation.current++
      clearInterval(interval)
      stopWatching()
    }
  },[masked])
  return {data:masked?(training?hiddenTraining:hiddenBoard):data,loading:masked?false:loading,refresh,training}
}
