import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeTech, readTech } from '../server/tech-feeds.mjs'

const privateText='PRIVATE_FIXTURE'
const packageData={
  name:'react',version:'19.2.1',readme:privateText,description:privateText,scripts:{install:privateText},
  dist:{tarball:'https://invalid.test/private.tgz'},maintainers:[{email:privateText}],
}
const item=(id,minute,fields={})=>({
  objectID:String(id),created_at:'2025-01-10T12:'+String(minute).padStart(2,'0')+':00Z',
  title:'Example '+id,_tags:['story','front_page'],url:'https://invalid.test/private',author:privateText,
  story_text:privateText,_highlightResult:{title:{value:privateText}},...fields,
})
function fake(data){
  const calls=[]
  const fetchImpl=async(url,init)=>{
    calls.push({url,init})
    return data instanceof Response?data:Response.json(data)
  }
  return {fetchImpl,calls}
}
function request(client){
  assert.equal(client.calls.length,1)
  const [{url,init}]=client.calls
  assert.equal(init.method,'GET')
  assert.equal(init.credentials,'omit')
  assert.equal(init.redirect,'error')
  assert.equal(init.cache,'no-store')
  assert.equal(init.body,undefined)
  assert.ok(init.signal instanceof AbortSignal)
  assert.deepEqual(Object.keys(init.headers).sort(),['Accept','User-Agent'])
  assert.equal(init.headers.Accept,'application/json')
  assert.equal(url.protocol,'https:')
  return url
}
const news=hits=>readTech('news','robotics',fake({hits}))

test('public terms normalize before lookup and reject malformed names, credentials and custom endpoints',async ()=>{
  assert.equal(normalizeTech('npm',' React '),'react')
  assert.equal(normalizeTech('npm',' @Acme/my-lib.js '),'@acme/my-lib.js')
  assert.equal(normalizeTech('news',' C++   robotics  '),'C++ robotics')
  assert.equal(normalizeTech('news','C# .NET'),'C# .NET')
  assert.equal(normalizeTech('news','Cafe\u0301 AI'),'Café AI')
  const client=fake({})
  for(const [kind,query] of [
    ['npm','../name'],['npm','name/other'],['npm','@scope/..'],['npm','@scope/%2f'],
    ['npm','@a/extra/part'],['npm','npm:react'],['npm','react@beta'],['npm','react?token=bad'],
    ['npm','https://registry.npmjs.org/react'],['npm','a'.repeat(215)],['npm',null],
    ['news',''],['news','    '],['news','#++'],['news','a'.repeat(81)],['news','a\nb'],
    ['news','https://invalid.test'],['news','robotics&tags=comment'],['news',{title:'test'}],
    ['news','npm_'+'x'.repeat(30)],['npm','ghp_'+'x'.repeat(30)],['__proto__','test'],
  ])await assert.rejects(readTech(kind,query,client))
  assert.equal(client.calls.length,0)
})

test('npm returns only a stable tag and the registry modification date without installing or following a tarball',async ()=>{
  const client=fake(Response.json(packageData,{headers:{'Last-Modified':'Fri, 10 Jan 2025 12:30:01 GMT'}}))
  const result=await readTech('npm','React',client)
  assert.equal(request(client).href,'https://registry.npmjs.org/react/latest')
  assert.deepEqual(result,{
    title:'react',value:'v19.2.1',detail:'npm latest tag · Registry updated 2025-01-10',source:'npm registry',
    asOf:'2025-01-10T12:30:01.000Z',metric:19,latestId:'19.2.1',
  })
  const bare=await readTech('npm','react',fake(packageData))
  assert.equal(bare.detail,'npm latest tag')
  assert.equal(bare.latestId,result.latestId)
  assert.ok(Number.isFinite(Date.parse(bare.asOf)))
})

test('scoped npm packages occupy one encoded path segment and patch releases have distinct IDs',async ()=>{
  const data={name:'@types/node',version:'22.1.9'}
  const client=fake(data)
  const before=await readTech('npm',data.name,client)
  assert.equal(request(client).href,'https://registry.npmjs.org/@types%2fnode/latest')
  const after=await readTech('npm',data.name,fake({...data,version:'22.1.10'}))
  assert.equal(before.metric,after.metric)
  assert.notEqual(before.latestId,after.latestId)
})

test('a private or mismatched package, malformed version or prerelease cannot look like a stable update',async ()=>{
  for(const fields of [
    {name:'unexpected'},{private:true},{version:null},{version:'1.2'},{version:2},{version:'01.2.3'},
    {version:'1.0.3-alpha.1'},{version:'2.3.4\n'+privateText},{version:'<script>1.2.3</script>'},
  ])await assert.rejects(readTech('npm','react',fake({...packageData,...fields})),error=>
    /unavailable|stable version/.test(error.message)&&!error.message.includes(privateText))
  await assert.rejects(readTech('npm','react',fake(new Response(privateText,{status:404}))),/not found/)
})

test('Hacker News returns the three newest distinct stories as bounded text, never HTML, URLs or comments',async ()=>{
  const hits=[
    item(11,10),item(13,12),item(15,13,{_tags:['comment']}),item(9,9),item(14,12,{
      title:' \u202eRobot\t maintenance \n <img src="bad">  https://invalid.test/private  ',
    }),item(12,11),item(14,12,{title:'Robot maintenance'}),
  ]
  const client=fake({query:'C++ robotics',hits})
  const result=await readTech('news','C++  robotics',client)
  const url=request(client)
  assert.equal(url.origin+url.pathname,'https://hn.algolia.com/api/v1/search_by_date')
  assert.deepEqual(Object.fromEntries(url.searchParams),{query:'C++ robotics',tags:'story',hitsPerPage:'10'})
  assert.deepEqual(result,{
    title:'C++ robotics',value:'3 stories',detail:'Robot maintenance',source:'Hacker News via Algolia',
    asOf:'2025-01-10T12:12:00.000Z',metric:3,latestId:'14',
    posts:[
      {id:'14',text:'Robot maintenance',at:'2025-01-10T12:12:00.000Z'},
      {id:'13',text:'Example 13',at:'2025-01-10T12:12:00.000Z'},
      {id:'12',text:'Example 12',at:'2025-01-10T12:11:00.000Z'},
    ],
  })
  assert.equal((await news([...hits].reverse())).latestId,result.latestId)
  const long=await news([item(16,12,{title:'🚀'.repeat(300)})])
  assert.equal(long.value,'1 story')
  assert.equal(Array.from(long.posts[0].text).length,180)
  assert(long.posts[0].text.endsWith('…'))
})

test('empty results stay distinct from invalid or mismatched search responses',async ()=>{
  const empty=await news([])
  assert.equal(empty.metric,0)
  assert.equal(empty.latestId,'')
  assert.deepEqual(empty.posts,[])
  assert.match(empty.detail,/No matching/)
  for(const data of [
    null,{query:'different',hits:[item(1,5)]},{hits:null},{hits:[null]},{hits:Array(11).fill(item(1,5))},
    {hits:[item('bad',5)]},{hits:[item(1,5,{title:null})]},{hits:[item(1,5,{_tags:['comment']})]},
    {hits:[item(1,5,{created_at:'2025-02-29T00:00:00Z'})]},{hits:[item(1,5,{created_at:'2100-01-01T00:00:00Z'})]},
  ])await assert.rejects(readTech('news','robotics',fake(data)),{message:'Hacker News unavailable. Try again later.'})
})

test('cancellation, cumulative streaming limits and provider errors hide all raw diagnostics',async ()=>{
  const read=client=>readTech('npm','react',client)
  const client=fake(packageData)
  await assert.rejects(read({...client,signal:AbortSignal.abort(privateText)}),{message:'Check canceled.'})
  assert.equal(client.calls.length,0)
  const controller=new AbortController()
  await assert.rejects(read({signal:controller.signal,fetchImpl:async()=>{
    controller.abort(privateText)
    return Response.json(packageData)
  }}),{message:'Check canceled.'})
  await assert.rejects(read(fake(new Response(privateText,{status:429}))),{message:'Source rate limit reached. Try again later.'})
  const stream=new ReadableStream({start(controller){
    controller.enqueue(Buffer.from(JSON.stringify(packageData)))
    for(let i=0;i<3;i++)controller.enqueue(Buffer.alloc(192*1024,32))
    controller.close()
  }})
  for(const bad of [
    fake(new Response(stream)),fake(Response.json(packageData,{headers:{'Content-Length':'999999'}})),
    fake(new Response(privateText)),fake(new Response(privateText,{status:500})),
    {fetchImpl:async()=>{throw Error(privateText)}},
  ])await assert.rejects(read(bad),{message:'npm registry unavailable. Try again later.'})
})
