// Inject synthetic responses before the real Electron host loads. Neither
// Ollama nor any model, account, port or live HTTP connection is used.
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,readFile,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {_electron as electron} from 'playwright-core'
import {offlineOptions,closeFixture} from './portable-electron.mjs'

const directory=await mkdtemp(join(tmpdir(),'subrosa-ollama-fixture-'))
const options=offlineOptions(directory)
const boot=join(directory,'start.mjs')
const main=pathToFileURL(resolve('desktop/main.mjs')).href
const sample='List two names for a fictional island.'
const response='Sable Key and Moonreef.'
const output=resolve('.qa','local-chat')
const name='test-llm:small'
const errors=[]
let app,p
const click=label=>p.getByRole('button',{name:label,exact:true}).click()
const shot=label=>p.screenshot({path:join(output,label+'.png')})
const resize=async(width,height)=>{
  await app.evaluate(({BrowserWindow},size)=>BrowserWindow.getAllWindows()[0].setContentSize(...size),[width,height])
  await p.waitForTimeout(250)
}
try{
  await mkdir(output,{recursive:true})
  await writeFile(boot,`
    const requests=globalThis.fixtureCalls=[]
    globalThis.mode='offline'
    const name=${JSON.stringify(name)},digest='a'.repeat(64)
    const model={name,model:name,digest,size:400000123,details:{family:'llama',format:'gguf',parameter_size:'1.5B',quantization_level:'Q4'}}
    globalThis.fetch=async(url,options={})=>{
      const target=new URL(url)
      const data=options.body?JSON.parse(options.body):null
      requests.push({url:target.href,data})
      if(target.origin!=='http://127.0.0.1:11434')throw Error('Unexpected network attempt')
      if(globalThis.mode==='offline')throw Error('INTERNAL_PRIVATE_FAILURE')
      if(target.pathname==='/api/tags')return Response.json({models:globalThis.mode==='empty'?[]:[model]})
      if(target.pathname==='/api/show')return Response.json({details:model.details,
        model_info:{'general.architecture':'llama'},capabilities:['completion']})
      if(target.pathname==='/api/chat'){
        if(globalThis.mode==='wait')return new Promise((_,reject)=>options.signal.addEventListener('abort',()=>{
          globalThis.stopped=true
          reject(new Error('Intentionally canceled'))
        },{once:true}))
        return Response.json({model:name,done:true,done_reason:'stop',message:{role:'assistant',content:${JSON.stringify(response)}}})
      }
      throw Error('Unexpected route')
    }
    await import(${JSON.stringify(main)})
  `)
  app=await electron.launch({...options,args:[...options.args,boot]})
  p=await app.firstWindow({timeout:60000})
  p.setDefaultTimeout(7500)
  p.on('pageerror',e=>errors.push(e.message))
  const calls=()=>app.evaluate(()=>globalThis.fixtureCalls)
  const model=p.getByLabel('Local model',{exact:true})
  const modal=p.locator('dialog.localChat-dialog')
  const ask=()=>modal.getByRole('button',{name:'Ask via Ollama',exact:true}).click()
  const mode=v=>app.evaluate((_,name)=>{globalThis.mode=name},v)
  await p.locator('.welcome').waitFor()
  await resize(800,600)
  await p.locator('.welcome-link').filter({hasText:'Integrations'}).click()
  await click('Ollama')
  await shot('setup')
  await click('Ask via Ollama')
  await modal.waitFor()
  assert.deepEqual(await calls(),[])
  await click('Find models')
  await modal.getByRole('alert').waitFor()
  assert(!(await modal.innerText()).includes('INTERNAL_PRIVATE_FAILURE'))
  await shot('offline')
  await mode('empty')
  await click('Find models')
  await modal.getByText(/Install a trusted local model/).waitFor()
  await mode('success')
  await click('Find models')
  await model.selectOption(name)
  await p.getByLabel('Question',{exact:true}).fill(sample)
  await shot('question')
  assert(await modal.evaluate(el=>el.scrollHeight<=el.clientHeight+1))
  await ask()
  await p.getByText(response,{exact:true}).waitFor()
  assert.equal(await p.locator('.via-local').count(),2)
  assert.match(await p.locator('.composer textarea').getAttribute('placeholder'),/via Codex/)
  const logs=await calls()
  const bodies=logs.filter(r=>r.url.endsWith('/api/chat')).map(r=>r.data)
  assert.equal(bodies.length,1)
  assert.equal(bodies[0].messages.at(-1).content,sample)
  assert(!/Cipher|Vega|test-agent|workspace\//.test(JSON.stringify(bodies)))
  assert(logs.every(r=>r.url.startsWith('http://127.0.0.1:11434/')))
  await shot('reply')
  await resize(1400,900)
  await mode('wait')
  await click('Duties')
  await click('Command menu')
  await p.getByRole('combobox',{name:'Search commands'}).fill('ollama')
  await p.keyboard.press('Enter')
  await click('Find models')
  await model.selectOption(name)
  await p.getByLabel('Question',{exact:true}).fill('A second question with no history.')
  await shot('desktop')
  await ask()
  await p.getByRole('button',{name:'Stop response'}).waitFor()
  for(let i=0;i<50&&(await calls()).filter(r=>r.url.endsWith('/api/chat')).length<2;i++)await p.waitForTimeout(40)
  assert(!(JSON.stringify((await calls()).at(-1)).includes(sample)))
  await click('Stop response')
  await p.getByText('Response stopped by Big Boss.',{exact:true}).waitFor()
  assert.equal(await app.evaluate(()=>globalThis.stopped),true)
  const state=JSON.parse(await readFile(join(directory,'team.json'),'utf8'))
  assert.equal(state.jobs.length,0)
  assert.equal(state.agents.flatMap(a=>a.messages).filter(m=>m.via==='ollama'&&m.localOnly).length,3)
  assert.deepEqual(errors,[])
  console.log('Passed offline Ollama setup, missing service, empty inventory, one-off question, isolated history and stop.')
}catch(error){
  if(p&&!p.isClosed())await shot('failure')
  throw error
}finally{
  await closeFixture(app,directory)
}
