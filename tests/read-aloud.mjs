// Run with node tests/read-aloud.mjs. The hidden window probes capability
// only. All button presses use synthetic voices and a silent speech queue.
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {build} from 'vite'
import {viteSingleFile} from 'vite-plugin-singlefile'
import { _electron as electron } from 'playwright-core'
import {closeFixture,offlineOptions} from './portable-electron.mjs'

await mkdir('.qa',{recursive:true})
const root=await mkdtemp(join(process.cwd(),'.qa','read-aloud-'))
let app
try{
  await writeFile(join(root,'index.html'),'<html lang="en"><body><div id="root"></div><script type="module" src="./view.jsx"></script></body></html>')
  await writeFile(join(root,'view.jsx'),[
    "import React from 'react'",
    "import ReactDOM from 'react-dom'",
    "import ReadAloud from '../../src/ReadAloud'",
    "import {setBackground} from '../../src/visibility'",
    "window.background=setBackground",
    "window.signals=[]",
    "window.show=rows=>ReactDOM.render(<>{rows.map(([agentId,text],i)=>",
    "<ReadAloud key={i} agentId={agentId} name={agentId} text={text} onSpeak={id=>signals.push(id)}/>)}</>,document.getElementById('root'))",
    "window.group=(key,answers)=>ReactDOM.render(<>",
    "<ReadAloud key={key} answers={answers} onSpeak={id=>signals.push(id)}/>",
    "<ReadAloud text='One answer' name='B' agentId='B' onSpeak={id=>signals.push(id)}/>",
    "<button id='other'>Other action</button></>,document.getElementById('root'))",
    "show([['A','Sample answer']])",
  ].join('\n'))
  await build({root,base:'./',configFile:false,envDir:false,publicDir:false,logLevel:'error',
    cacheDir:join(root,'cache'),plugins:[viteSingleFile()]})
  await mkdir(join(root,'profile'))
  await writeFile(join(root,'main.cjs'),[
    "const {app,BrowserWindow}=require('electron')",
    "if(process.platform==='darwin')app.setActivationPolicy('accessory')",
    "app.setPath('userData',__dirname+'/profile')",
    "let win",
    "app.whenReady().then(()=>{",
    "win=new BrowserWindow({show:false,skipTaskbar:true,webPreferences:{sandbox:true,contextIsolation:true}})",
    "win.webContents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},(_,reply)=>reply({cancel:true}))",
    "win.loadFile(__dirname+'/dist/index.html')",
    "})",
  ].join('\n'))
  const options=offlineOptions(root)
  Object.assign(options.env,{HOME:root,TMPDIR:root+'/',USER:'qa'})
  app=await electron.launch({...options,cwd:root,args:[...options.args,join(root,'main.cjs')]})
  const page=await app.firstWindow()
  const errors=[]
  page.on('pageerror',()=>errors.push('page error'))
  await page.waitForFunction(()=>window.show)
  const supported=await page.evaluate(async()=>{
    const local=()=>window.speechSynthesis?.getVoices().some(v=>v.localService===true&&/^en(?:[-_]|$)/i.test(v.lang))
    if(!local())await new Promise(resolve=>setTimeout(resolve,2000))
    if(!window.SpeechSynthesisUtterance||!local())return false
    const voice=speechSynthesis.getVoices().find(v=>v.localService===true&&/^en(?:[-_]|$)/i.test(v.lang))
    const line=new SpeechSynthesisUtterance('')
    line.voice=voice
    line.lang=voice.lang
    return line.voice===voice
  })
  assert.equal(await page.locator('.meeting-listen').count(),Number(supported))
  const results=await page.evaluate(()=>{
    show([])
    const rows=[['A','First'],['B','Second'],['B','Another answer']]
    const buttons=()=>[...document.querySelectorAll('.meeting-listen')]
    const labels=()=>buttons().map(b=>b.getAttribute('aria-label'))
    const checks={}
    const synth=new EventTarget(),lines=[]
    let available=[],cancels=0
    const update=list=>{
      available=list
      synth.dispatchEvent(new Event('voiceschanged'))
    }
    synth.getVoices=()=>available
    synth.speak=line=>lines.push(line)
    synth.cancel=()=>{cancels++}
    Object.defineProperty(window,'speechSynthesis',{value:synth})
    Object.defineProperty(window,'SpeechSynthesisUtterance',{value:class{constructor(text){this.text=text}}})
    show(rows)
    const ineligible=[{localService:false,lang:'en'},{localService:true,lang:'fr'},{lang:'en'}]
    const local=[{localService:true,lang:'en-US'},{localService:true,lang:'en-GB'}]
    update(ineligible)
    checks.hidden=buttons().length===0
    update([...ineligible,...local])
    checks.noAutoplay=!lines.length&&!signals.length
    checks.labels=labels()
    buttons()[0].click()
    const late=lines[0].onend
    checks.first=labels()
    buttons()[1].click()
    late()
    checks.switched=labels()
    buttons()[2].click()
    checks.repeat=labels()
    checks.distinct=lines[0].voice!==lines[1].voice&&lines[1].voice===lines[2].voice
    lines[2].onend()
    checks.ended=labels()
    buttons()[0].click()
    buttons()[0].click()
    checks.manual=cancels===3
    buttons()[0].click()
    background(true)
    buttons()[1].click()
    checks.background=cancels===4&&lines.length===5&&signals.at(-1)===null
    background(false)
    buttons()[0].click()
    show([['A','Replacement']])
    checks.changed=cancels===5&&labels()[0]==='Listen to A'
    buttons()[0].click()
    show([])
    checks.unmount=cancels===6&&signals.at(-1)===null
    show(rows)
    buttons()[0].click()
    update(ineligible)
    checks.removed=cancels===7&&!buttons().length
    update(local)
    available=ineligible
    buttons()[0].click()
    checks.stale=!buttons().length&&lines.length===8
    update(local)
    buttons()[2].click()
    lines.at(-1).onerror()
    checks.error=signals.at(-1)===null&&labels()[2]==='Listen to B'
    buttons()[1].click()
    window.dispatchEvent(new Event('blur'))
    checks.blur=cancels===8&&signals.at(-1)===null
    buttons()[2].click()
    window.dispatchEvent(new Event('pagehide'))
    checks.pagehide=cancels===9&&signals.at(-1)===null
    synth.speak=()=>{throw Error('Unavailable')}
    buttons()[2].click()
    checks.unavailable=cancels===10&&signals.at(-1)===null&&labels()[2]==='Listen to B'
    checks.localOnly=lines.every(line=>local.includes(line.voice)&&line.lang===line.voice.lang)
    checks.signals=signals.slice(0,6)
    return checks
  })
  const idle=['Listen to A','Listen to B','Listen to B']
  assert.deepEqual(results,{
    hidden:true,noAutoplay:true,labels:idle,first:['Stop reading',...idle.slice(1)],
    switched:['Listen to A','Stop reading','Listen to B'],repeat:['Listen to A','Listen to B','Stop reading'],
    distinct:true,ended:idle,manual:true,background:true,changed:true,unmount:true,removed:true,
    stale:true,error:true,blur:true,pagehide:true,unavailable:true,localOnly:true,signals:['A',null,'B',null,'B',null],
  })
  const queue=await page.evaluate(()=>{
    show([])
    signals.length=0
    // Reuse the synthetic speech object installed above. No real utterance
    // is ever submitted, even if the host has a compatible voice installed.
    const synth=window.speechSynthesis
    const local=[{localService:true,lang:'en-GB'},{localService:true,lang:'en-US'}]
    const remote={localService:false,lang:'en-US'}
    const lines=[],checks={}
    let installed=[remote],cancels=0
    const update=list=>{
      installed=list
      synth.dispatchEvent(new Event('voiceschanged'))
    }
    synth.getVoices=()=>installed
    synth.speak=line=>lines.push(line)
    synth.cancel=()=>{cancels++}
    const done=Array.from('ABCDEF',agentId=>({agentId,name:agentId,status:'done',text:'Reply '+agentId}))
    const skip=['stopped','failed','working','queued','done'].map(status=>({
      agentId:'X',name:'X',status,text:status==='done'?'   ':'Do not read'
    }))
    const rows=[...skip,...done]
    const button=()=>document.querySelector('.meeting-listen')
    const labels=()=>Array.from(document.querySelectorAll('.meeting-listen'),el=>el.getAttribute('aria-label'))
    const idle=()=>labels()[0]==='Hear everyone'
    group('one',rows)
    checks.remoteHidden=!button()
    update([remote,...local])
    group('one',skip)
    checks.empty=labels().join()==='Listen to B'
    group('one',rows)
    checks.initial=idle()&&button().textContent==='Hear everyone'&&!lines.length&&!signals.length
    button().click()
    const first=lines[0].onend,failed=lines[0].onerror
    group('one',structuredClone(rows))
    checks.single=lines.length===1&&labels()[0]==='Stop reading'&&button().textContent==='Stop 1/6'
    first();first();failed()
    checks.advanced=button().textContent==='Stop 2/6'&&lines.length===2&&signals.join()==='A,B'
    for(let i=1;i<6;i++)lines[i].onend()
    checks.finished=idle()&&lines.length===6&&cancels===0
    checks.sequence=signals.splice(0)
    checks.local=lines.every((line,i)=>line.text===done[i].text&&local.includes(line.voice)&&line.lang===line.voice.lang)
    button().click()
    const late=lines.at(-1).onend
    document.querySelectorAll('.meeting-listen')[1].click()
    late()
    checks.individual=idle()&&labels()[1]==='Stop reading'&&lines.at(-1).voice===lines[1].voice
    button().click()
    button().dispatchEvent(new Event('pointerdown',{bubbles:true}))
    button().click()
    checks.switch=idle()&&lines.length===9&&cancels===3&&signals.join()==='A,,B,,A,'

    function interrupted(action) {
      group('one',rows)
      update(local)
      signals.length=0
      const before=lines.length
      button().click()
      const end=lines.at(-1).onend
      action()
      end()
      background(false)
      update(local)
      return lines.length===before+1&&signals.length===2&&signals[0]==='A'&&signals[1]===null&&
        !labels().includes('Stop reading')
    }
    checks.error=interrupted(()=>lines.at(-1).onerror())
    checks.blur=interrupted(()=>window.dispatchEvent(new Event('blur')))
    checks.leave=interrupted(()=>window.dispatchEvent(new Event('pagehide')))
    checks.background=interrupted(()=>{background(true);button().click()})
    checks.removed=interrupted(()=>update([remote]))
    checks.nextRemoved=interrupted(()=>update([lines.at(-1).voice]))
    checks.silentRemoval=interrupted(()=>{installed=[remote]})
    checks.round=interrupted(()=>group('new',rows))
    checks.changed=interrupted(()=>group('one',rows.slice(0,-1)))
    checks.otherAction=interrupted(()=>document.getElementById('other').click())
    checks.keyboard=interrupted(()=>button().dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})))
    checks.unmount=interrupted(()=>show([]))
    group('one',rows)
    button().click()
    const last=lines.length
    synth.speak=()=>{throw Error('Unavailable')}
    lines.at(-1).onend()
    checks.unavailable=idle()&&lines.length===last&&signals.at(-1)===null
    return checks
  })
  assert.deepEqual(queue.sequence,['A','B','C','D','E','F',null])
  for(const [name,passed] of Object.entries(queue))if(name!=='sequence')assert.equal(passed,true,name)
  assert.deepEqual(errors,[])
  console.log('Local speech control '+(supported?'available':'hidden')+'. Silent individual and group playback and cancellation checks passed.')
}finally{
  await closeFixture(app,root)
}
