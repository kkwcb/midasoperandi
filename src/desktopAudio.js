// Electron's sandboxed page can only play packaged clips from this list.
// The native WebKit shell has an equivalent AVFoundation player.
import {hidden,inBackground,watchVisibility} from './visibility'
const alerts=['chat','permission','complete']
const scene=['radio','grab','fall','baritone','splash']
const clips=new Map()
let levels
const valid=n=>Number.isFinite(n)&&n>=0&&n<=1
function clip(name){
  if(!clips.has(name)){
    const music=name==='music'
    const player=new Audio('./audio/'+name+(music?'.m4a':'.wav'))
    player.loop=music
    clips.set(name,player)
  }
  return clips.get(name)
}
function play(name,volume){
  if(!volume||inBackground())return
  const sound=clip(name)
  if(!sound.paused)return
  sound.volume=volume
  if(name!=='music')sound.currentTime=0
  sound.play().catch(()=>{})
}
function stopScene(){
  for(const name of scene)clips.get(name)?.pause()
}
function mix(){
  for(const [name,player] of clips)player.volume=name==='music'?levels.music:levels.effects
  if(levels.music)play('music',levels.music)
  else clips.get('music')?.pause()
}
export function desktopPlayback(message,action){
  if(['audioGet','audioSet'].includes(action)&&valid(message.result?.music)&&valid(message.result?.effects)){
    levels=message.result
    mix()
  }
  if(message.sound && alerts.includes(message.sound))play(message.sound,levels?.effects)
}
export function desktopAudio(action,payload){
  if(!['audioGet','audioSet','sceneSound','audioPreview'].includes(action))return
  if(!levels){
    levels={music:.18,effects:.65}
    watchVisibility(()=>{
      if(hidden())stopScene()
      if(inBackground())for(const player of clips.values())player.pause()
      else mix()
    })
  }
  if(action==='audioSet'||action==='audioGet')return
  const {sound}=payload
  if(action==='audioPreview'&&alerts.includes(sound))play(sound,levels.effects)
  if(action==='sceneSound'){
    if(!sound||sound==='stop'||sound==='radio')stopScene()
    if(!document.hidden&&scene.includes(sound))play(sound,levels.effects)
  }
  return {result:levels}
}
