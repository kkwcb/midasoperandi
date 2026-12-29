import React,{useLayoutEffect,useRef,useState} from 'react'
import {command} from './bridge'
import {Button} from './Shared'

export default function TeamBackup({unsupported}){
  const [busy,setBusy]=useState(false)
  const [folder,saved]=useState('')
  const confirmation=useRef(null)
  useLayoutEffect(()=>{
    if(folder)confirmation.current?.scrollIntoView({block:'nearest'})
  },[folder])

  async function choose(){
    if(busy)return
    saved('')
    setBusy(true)
    const response=await command('teamBackup')
    saved(response?.result?.folder||'')
    setBusy(false)
  }
  return <section>
    <h3>Private team backup</h3>
    <p>Save an unencrypted copy of your roster, chats, memories, missions and watch history. Pick a private folder outside your workspace and any Git repository.</p>
    <p>Back up workspace files separately. The copy skips the vault, account files and job queue. Watches start paused, edits are off and balances are hidden.</p>
    {!!unsupported&&<p>Unsupported watches are excluded. Keep the original team folder for recovery.</p>}
    <Button icon="folder" disabled={busy} onClick={choose}>{busy?'Choosing location…':'Choose backup location'}</Button>
    {folder&&<p className="backup-saved" ref={confirmation} role="status">Saved in <strong>{folder}</strong>. See RESTORE.txt in that folder for instructions.</p>}
  </section>
}
