import { mkdtempSync, realpathSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { prepareRecovery, writePrivateJSON } from './store.mjs'
import { refresh } from './team.mjs'

const restoreGuide = `Midas Operandi private team backup

Keep this folder private. The team file contains unencrypted conversations,
portraits, mission records, meeting notes, memories and watch history. It may contain personal
information. Do not publish it or add it to a repository.

To restore a copy you trust, quit Midas Operandi. Preserve the existing team folder
separately. Copy team.json into an empty team folder at the location below.
The folder retains its original name so existing teams stay available.
If you use SUBROSA_HOME, use the folder you chose instead.

  macOS     ~/Library/Application Support/Subrosa
  Windows   %APPDATA%\\Subrosa
  Linux     $XDG_DATA_HOME/Subrosa or ~/.local/share/Subrosa

Back up and copy workspace files separately if you need them. They belong
in the workspace subfolder. Leave account files, desktop preferences and
permissions behind. Launch the game, reconnect integrations and check each
watch before resuming it. Review unfinished missions before retrying them.
Jobs and approvals do not carry over. Workspace edits start disabled and
financial displays are hidden.
`

function detachedTeam(source){
  // Copy the committed game records only. Forget transient commands,
  // approvals and active grants even when restoring to the same machine.
  const {version,agents,archived,traderId,tasks,standup,labels,notices,watches,meeting,meetingHistory}=source
  const copy=structuredClone({version,agents,archived,traderId,tasks,standup,
    labels,notices,watches,meeting,meetingHistory,jobs:[],onboarding:false})
  prepareRecovery(copy)
  for(const w of copy.watches||[]){
    w.paused=true
    w.nextAt=0
    delete w.reservedAt
  }
  refresh(copy)
  return copy
}

export function saveBackup(store,parent){
  const destination=realpathSync(parent)
  // The workspace may itself be a link to a different volume.
  for(const privateRoot of [dirname(store.workspace),store.workspace]){
    const sub=relative(realpathSync(privateRoot),destination)
    if(!isAbsolute(sub)&&sub!=='..'&&!sub.startsWith('..'+sep))
      throw Error('Choose a private destination outside the team folder.')
  }
  // A new private subfolder makes repeated saves independent and avoids
  // overwriting any existing files in the directory chosen by the player.
  const copy=detachedTeam(store.data)
  const folder=mkdtempSync(join(destination,'Subrosa-'+new Date().toISOString().slice(0,10)+'-'))
  const guide=join(folder,'RESTORE.txt')
  try{
    writeFileSync(guide,restoreGuide,{flag:'wx',mode:0o600})
    writePrivateJSON(join(folder,'team.json'),copy)
  }catch(error){
    try{unlinkSync(guide)}catch{}
    try{rmdirSync(folder)}catch{}
    throw error
  }
  return {folder:basename(folder),omitted:store.data.unsupportedWatches?.length||0}
}
