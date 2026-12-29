import {desktopAudio,desktopPlayback} from './desktopAudio'
import {setBackground} from './visibility'
import {portraitDecoder} from '../server/portrait-stream.mjs'
// Commands are acknowledged by id. Snapshots can also arrive mid-run.
let sequence = 0
const documentId=window.subrosaDesktop?crypto.randomUUID()+'/':''
const waiting = new Map()
let update, report

export function connect(onState, onError) {
  update = onState
  report = onError
}

window.receiveSubrosa = ({id, state, error, result, notice, away}) => {
  if (state) update(state,notice,away)
  const request = waiting.get(id)
  if (error) report(error)
  if (request) {
    clearTimeout(request.timer)
    waiting.delete(id)
    request.resolve(error ? null : { state, result })
  }
}

const decode=portraitDecoder()
let refreshing
window.subrosaDesktop?.receive(message=>{
  setBackground(message.background)
  desktopPlayback(message,waiting.get(message.id)?.action)
  let restored
  try{restored=decode(message)}
  catch{
    // A renderer reload can lose a delta. Ask for a complete snapshot,
    // never repeat the command that produced the original update.
    refreshing??=command('get').finally(()=>{refreshing=null})
    refreshing.then(fresh=>window.receiveSubrosa(fresh?{...message,state:fresh.state}
      :{id:message.id,error:'Could not refresh the team. Check the last change before trying again.'}))
    return
  }
  window.receiveSubrosa(restored)
})

export function command(action, payload = {}) {
  return new Promise(resolve => {
    const id = documentId+String(++sequence)
    const fail = error => window.receiveSubrosa({ id, error })
    const timer = ['portrait','teamBackup'].includes(action) ? null : setTimeout(() => fail('The local process has not responded. Reopen Midas Operandi and check the last change.'), 30000)
    waiting.set(id, { resolve, timer, action })
    try {
      if(window.subrosaDesktop){
        const audio=desktopAudio(action,payload)
        if(audio)window.receiveSubrosa({id,...audio})
        else window.subrosaDesktop.send({id,action,payload})
      }else window.webkit.messageHandlers.subrosa.postMessage({id, action, payload})
    } catch {
      fail('Open the Midas Operandi desktop app to connect to the local team.')
    }
  })
}
