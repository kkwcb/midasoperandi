// Some macOS windows stay "visible" to the page even after Electron hides
// them. Keep the main process's explicit tray state independent of focus.
const event='subrosa-background'
export const inBackground=()=>document.documentElement.hasAttribute('data-background')
export const hidden=()=>document.hidden||inBackground()

export function setBackground(value){
  if(typeof value!=='boolean'||value===inBackground())return
  document.documentElement.toggleAttribute('data-background',value)
  window.dispatchEvent(new Event(event))
}

export function watchVisibility(change){
  document.addEventListener('visibilitychange',change)
  window.addEventListener(event,change)
  return ()=>{
    document.removeEventListener('visibilitychange',change)
    window.removeEventListener(event,change)
  }
}
