import React, {useEffect, useLayoutEffect, useRef, useState} from 'react'
import {Button} from './Shared'
import Icon from './Icon'
import {command} from './bridge'
import {types} from '../server/watch-types.mjs'
import './connections.css'

const services = {
  public:{name:'No key needed',icon:'layers',tag:'Local and public'},
  codex:{name:'Codex CLI',icon:'terminal',tag:'Local sign-in'},
  ollama:{name:'Ollama',icon:'brain',tag:'Local model'},
  polymarket:{
    name:'Polymarket US',icon:'trade',tag:'Read only',
    about:'Saving can immediately display your wallet, recent trades and 24-hour profit or loss on the Trading board. Midas Operandi never places orders.',
    fields:[['keyId','Key ID'],['secretKey','Secret key']],
    help:'Where do I get these keys?',
    steps:['Sign in to the Polymarket US developer portal with your verified account.',
      'Create an API key. Copy its Key ID and Secret Key together. The portal shows the secret only once.'],
    native:<>Put <code>POLYMARKET_KEY_ID</code> and <code>POLYMARKET_SECRET_KEY</code> in <code>polymarket.env</code> in the team folder. An existing bot file can be linked below.</>
  },
  x:{
    name:'X / Twitter',icon:'socialX',tag:'Paid reads',
    about:'Follow an account’s latest public post. Saving the token is local. Running a watch can use X API credits.',
    fields:[['token','Bearer token']],
    help:'Where do I get a bearer token?',
    steps:['Open your app in the X Developer Console. Find the bearer token under Keys and tokens.',
      'Use just the token, without the word Bearer. Check your API credits and spending limit before you start a watch.'],
    native:<>The Mac app reads the bearer token from <code>~/Library/Application Support/Subrosa/x-bearer.txt</code>. Use one line containing only the token.</>
  },
  github:{
    name:'GitHub',icon:'repo',tag:'Optional token',
    about:'Follow releases, pushes and open issue counts on public repositories. Add a token if you reach the public API rate limit.',
    fields:[['token','Personal access token']],
    help:'Which permissions do I need?',
    steps:['In GitHub Settings, open Developer settings and select Personal access tokens.',
      'Create a fine-grained token with read-only access to public repositories. Set an expiration date.'],
    native:<>The Mac app reads public repositories without a token. Use the Electron edition to save an optional GitHub token.</>
  },
}
const sources = ['pulse','reminder','brief','workspace','weather','status','fx','github','bluesky','npm','news','stock','crypto']

// Both hosts expose the same sanitized probe detail. Only suggest installation
// on an explicit missing CLI, never on a timeout or failed test reply.
export function codexStatus(codex) {
  const issue = codex.lastError || (!codex.available && codex.detail)
  if (/Codex CLI (was )?not found/i.test(issue)) return 'CLI not found'
  if (/run codex login\b/i.test(issue)) return 'Sign-in needed'
  if (codex.checking) return 'Testing reply'
  return codex.available && !codex.lastError ? 'Signed in' : 'Needs attention'
}

export function CodexSteps({status}) {
  const missing = status==='CLI not found'
  if (!missing && status!=='Sign-in needed') return null
  return <ol className="codex-steps">
    {missing&&<li>Open <code>https://developers.openai.com/codex/cli/</code> in your browser and follow the install guide for your system.</li>}
    <li>Run <code>codex login</code> in Terminal or PowerShell and complete sign-in.</li>
    <li>{missing?'Reopen Midas Operandi. ':''}In Settings, choose <strong>Check sign-in</strong>.</li>
  </ol>
}

function labelFor(id,desktop,vault,codex) {
  if(id==='public')return 'Local and public'
  if(id==='codex')return codexStatus(codex)
  if(id==='ollama')return 'On demand'
  if(!desktop)return id==='github'?'Public access':'File setup'
  if(!vault)return services[id].tag
  if(!vault.available)return 'Vault unavailable'
  if(vault.configured[id])return 'Saved locally'
  if(vault.legacy?.[id])return 'File detected'
  return id==='github'?'Token optional':'Setup needed'
}

function SecretFields({service,editing,busy,cancel,save}) {
  const form = useRef(null)
  useLayoutEffect(()=>{
    const node = form.current
    return ()=>node.reset()
  },[])
  function submit(event) {
    event.preventDefault()
    if(busy)return
    // No names, draft state or prefilled values. Clear the fields before
    // awaiting the one IPC request that carries the new credential.
    const node = form.current
    const credentials = Object.fromEntries(service.fields.map(([key],i)=>[key,node.elements[i].value]))
    node.reset()
    save(credentials)
  }
  return <form className="integration-form" autoComplete="off" ref={form} onSubmit={submit}>
    {service.fields.map(([key,title],i)=><label key={key}>
      {editing?'New '+title[0].toLowerCase()+title.slice(1):title}
      <input type="password" autoComplete="off" autoCapitalize="none" autoCorrect="off"
        spellCheck={false} required maxLength={4096} autoFocus={editing&&i===0} disabled={busy}/>
    </label>)}
    <div className="integration-buttons">
      {editing && <Button disabled={busy} onClick={cancel}>Cancel</Button>}
      <Button className="primary" type="submit" disabled={busy} icon="shield">
        {busy?'Saving…':editing?'Save replacement':'Save securely'}
      </Button>
    </div>
  </form>
}

function Integration({id,vault,desktop,mode,change,busy,notice,run}) {
  const service = services[id]
  const saved = vault?.configured?.[id], file = vault?.legacy?.[id]
  return <>
    <p>{service.about}</p>
    <details className="integration-guide">
      <summary><Icon name="down" size="1em"/>{service.help}</summary>
      <ol>{service.steps.map(step=><li key={step}>{step}</li>)}</ol>
    </details>
    {id==='polymarket'&&!saved&&(vault?.files?.local||vault?.files?.legacy)&&
      <div className={'integration-info'+(vault.files.active==='off'?'':' linked-source')}>
        <strong>{vault.files.active==='off'?'Local credential file available':'Linked file'}</strong>
        {vault.files.active==='off'?<div className="integration-buttons">
          {vault.files.local&&<Button onClick={()=>run('marketSource',null,'local')} disabled={busy}>Use team file</Button>}
          {vault.files.legacy&&<Button onClick={()=>run('marketSource',null,'legacy')} disabled={busy}>Use polymarket-bot/.env</Button>}
        </div>:<>
          <p>{vault.files.active==='legacy'?'~/polymarket-bot/.env':'Team folder · polymarket.env'}</p>
          <Button onClick={()=>run('marketSource',null,'off')} disabled={busy}>Disconnect file</Button>
        </>}
      </div>}
    {!desktop ? <div className="integration-info">
      <p>{service.native}</p>
      {id!=='github' && <p>These files contain plain text. Limit access to your user account. Encrypted storage requires the Electron edition.</p>}
    </div> : !vault ? <p role="status">Checking secure storage…</p> : !vault.available ?
      <div className="integration-info">
        <p role="status">{vault.error || 'Secure storage is unavailable.'}</p>
        <Button disabled={busy} icon="refresh" onClick={()=>run('connections')}>Try again</Button>
      </div> :
      <>
        {notice && !saved && <p className="integration-success" role="status"><Icon name="check"/>{notice}</p>}
        {file && id!=='polymarket' && <p className="integration-file">{saved
          ? 'Removing the saved credentials restores the local file as the source.'
          : 'Local file detected. Saving here takes priority and leaves that file unchanged.'}</p>}
        {id==='x' && <p className="integration-warning">Changing credentials pauses active X watches. Resume them in Watches.</p>}
        {mode==='remove' ? <div className="integration-info">
          <strong>Remove the saved {service.name} credentials?</strong>
            <p>This removes the encrypted copy from this device. Your provider account stays unchanged.</p>
          <div className="integration-buttons">
            <Button disabled={busy} onClick={()=>change('')}>Cancel</Button>
            <Button disabled={busy} className="danger" onClick={()=>run('forgetService')}>{busy?'Removing…':'Confirm removal'}</Button>
          </div>
        </div> : saved && mode!=='replace' ?
          <div className="integration-info">
            <strong role="status"><Icon name={notice?'check':'shield'}/>{notice||'Saved on this device'}</strong>
            <p>{id==='polymarket'?'Check the Trading board for the latest refresh.':'The next watch check will verify access.'}</p>
            <div className="integration-buttons">
              <Button disabled={busy} icon="edit" onClick={()=>change('replace')}>Replace</Button>
              <Button disabled={busy} className="danger" onClick={()=>change('remove')}>Remove</Button>
            </div>
          </div> :
          <SecretFields service={service} editing={mode==='replace'} busy={busy} cancel={()=>change('')}
            save={credentials=>run('connectService',credentials)}/>}
      </>}
  </>
}

export default function Connections({data,agent,open,close,report,modal}) {
  const desktop = !!window.subrosaDesktop
  const choices = Object.entries(services).filter(([key])=>key!=='ollama'||data.localAI)
  const [id,pick] = useState(choices.some(([key])=>key===modal.provider)?modal.provider:'public')
  const [vault,update] = useState(null)
  const [mode,setMode] = useState('')
  const [pending,setPending] = useState('')
  const [notice,setNotice] = useState('')
  const mounted = useRef(false), lock = useRef(false)
  const service = services[id]
  const label = key=>labelFor(key,desktop,vault,data.codex)
  function change(next) {
    setMode(next)
    report('')
    setNotice('')
  }
  function choose(key) {
    if(key!==id){change('');pick(key)}
  }
  function run(action,credentials,source) {
    if(lock.current||(!desktop&&!['connections','marketSource'].includes(action)))return
    lock.current = true
    setPending(action)
    setNotice('')
    report('')
    const payload = action==='connections'?{}:{provider:id}
    if(credentials)payload.credentials = credentials
    if(source)payload.source=source
    const request = command(action,payload)
    // Electron copies the message synchronously. Release the renderer copy.
    if(credentials)for(const key of Object.keys(credentials))credentials[key]=''
    request.then(response=>{
      if(response?.result&&id==='polymarket'&&action!=='connections')window.dispatchEvent(new Event('market-source'))
      if(!mounted.current)return
      lock.current = false
      setPending('')
      if(response?.result){
        update(response.result)
        setMode('')
        if(action==='forgetService')setNotice('Removed from secure storage.')
        if(action==='connectService')setNotice('Credentials saved.')
      }else if(action==='connections')update({available:false})
    })
  }
  useEffect(()=>{
    mounted.current = true
    return ()=>{mounted.current=false}
  },[])
  useEffect(()=>{
    // Browsing local watches or Codex setup must not prompt for a keychain.
    if (service.fields && !vault) run('connections')
  },[id,vault])
  function go(where,props){ close(); open(where,props) }
  function watch(kind){
    const item=!types[kind].label&&data.watches?.find(w=>w.kind===kind)
    close()
    open('Watches',item?{id:item.id}:{kind})
  }
  const busy = !!pending
  return <div className="connections-body">
    <div className="integration-layout">
      <div className="integration-list" role="group" aria-label="Services">
        {choices.map(([key,s])=><button key={key} type="button" disabled={busy}
          aria-label={s.name} aria-describedby={'connection-status-'+key}
          aria-pressed={id===key} onClick={()=>choose(key)}>
          <Icon name={s.icon} size="1.55em"/><span>{s.name}
            <small id={'connection-status-'+key} className={vault?.configured?.[key]||key==='codex'&&data.codex.available&&!data.codex.lastError?'saved':''}>{label(key)}</small>
          </span>
        </button>)}
      </div>
      <select className="integration-picker" value={id} onChange={e=>choose(e.target.value)} disabled={busy} aria-label="Service">
        {choices.map(([key,s])=><option key={key} value={key}>{s.name} · {label(key)}</option>)}
      </select>
      <section key={id} className="integration-detail" aria-labelledby="integration-service">
        <div className="integration-head">
          <h3 id="integration-service">{service.name}</h3>
          <span className={id==='x'?'metered':''}>{service.tag}</span>
        </div>
        {id==='public'? <ul className="integration-sources">{sources.map(kind=>
          <li key={kind}><button onClick={()=>watch(kind)}><Icon name={types[kind].icon}/>
            <span><b>{types[kind].name}</b>{types[kind].source}</span><Icon name="next"/></button></li>)}</ul>
        : id==='codex'? <>
          <p>Use your Codex account for agent chat, missions and recurring workspace reports. These requests count toward your plan.</p>
          <div className="integration-info">
            <strong>{label('codex')}</strong>
            <CodexSteps status={label('codex')}/>
            {label('codex')==='Needs attention'&&<p>{data.codex.lastError||data.codex.detail}</p>}
            <Button icon="settings" onClick={()=>go('settings')}>Open settings</Button>
          </div>
        </> : id==='ollama'? <>
          <p>Ask one question using an installed model. Regular chat, missions and recurring AI reports still use Codex.</p>
          <div className="integration-info">
            <strong><Icon name="terminal"/>On this computer</strong>
            <ol className="codex-steps">
              <li>Run your own trusted Ollama service at <code>127.0.0.1:11434</code> with a local model you trust.</li>
              <li>Choose <strong>Ask via Ollama</strong>, then <strong>Find models</strong> to list installed models. Midas Operandi never starts Ollama or downloads a model.</li>
              <li>Select a model and ask your question. The exchange stays in the agent’s local conversation and is excluded from Codex prompts.</li>
            </ol>
          </div>
        </> : <Integration {...{id,vault,desktop,mode,change,busy,notice,run}}/>}
      </section>
    </div>
    <div className="integration-footer">
      <span><Icon name="shield"/>{id==='public'?'Pulse, reminders, briefings and workspace checks run locally. Public feeds need internet access.':
        id==='ollama'?'Only your question goes to Ollama. Midas Operandi includes no history, files or keys.':
        desktop?'Keys saved here are encrypted on this device. Keep keys out of chat, memory and the team workspace.':'The Swift edition uses local files. Keep credentials out of agent messages.'}</span>
      {id==='ollama'?
        <Button icon="brain" disabled={busy} onClick={()=>go('localChat',{agentId:agent?.id})}>Ask via Ollama</Button>:
        ['github','x','codex'].includes(id)?
        <Button icon="Watches" disabled={busy} onClick={()=>watch(id)}>{id==='codex'?'Set up report':'Set up watch'}</Button>:
        <Button icon="Watches" disabled={busy} onClick={()=>go('Watches')}>Open watches</Button>}
    </div>
  </div>
}
