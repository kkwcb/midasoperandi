import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readSocial, socialHandle, xConfigured } from '../server/social.mjs'

const now = '2026-12-28T20:30:00.000Z'
const token = 'fixture%2Ftoken.not-real'
function home(t) {
  const directory = mkdtempSync(join(tmpdir(),'subrosa-social-'))
  t.after(()=>rmSync(directory,{force:true,recursive:true}))
  return {directory,path:join(directory, 'x-bearer.txt')}
}
const item = (id, text='Example update',handle='example.test')=>({post:{
  uri:'at://did:plc:123/app.bsky.feed.post/'+id, author:{handle},
  record:{text, createdAt:now, attachments:['excluded']},
}})
const xUser = {data:{username:'Example', most_recent_post_id:'15'},includes:{
  posts:[{id:'15', text:'New release', created_at:now, media:'excluded'}]
}}

test('public Bluesky excludes boosts, replies, duplicates, controls and unrelated fields',async t=>{
  const {directory,path} = home(t)
  writeFileSync(path,token)
  let request
  const fetchImpl = async (url, init)=>{
    request = {url,init}
    return Response.json({feed:[
      {...item('6'),reason:{}}, {...item('5'),reply:{}},item('4','excluded','someone.test'),
      item('3','Update\n\u202e today'),item('3'),item('2','⭐'.repeat(300)),item('1',''),item('0')
    ]})
  }
  const result = await readSocial('bluesky',' @EXAMPLE.test ',{fetchImpl,directory})
  assert.equal(request.url.origin,'https://public.api.bsky.app')
  assert.equal(request.url.pathname,'/xrpc/app.bsky.feed.getAuthorFeed')
  assert.equal(request.url.searchParams.get('actor'),'example.test')
  assert.equal(request.init.method,'GET')
  assert.equal(request.init.redirect,'error')
  assert.equal(request.init.headers.Authorization,undefined)
  assert.equal(result.title,'@example.test')
  assert.equal(result.metric,3)
  assert.equal(result.value,'3 posts')
  assert.equal(result.detail,'Update today')
  assert.equal(result.latestId,item('3').post.uri)
  assert.equal(result.posts[0].at,now)
  assert.equal(Array.from(result.posts[1].text).length,180)
  assert.equal(result.posts[2].text,'Post without text')
  assert.doesNotMatch(JSON.stringify(result),/excluded|not-real/)
})

test('X uses one fixed-origin read with an isolated token and exposes only the newest post',async t=>{
  const {directory,path} = home(t)
  assert.equal(xConfigured(directory),false)
  writeFileSync(path,token+'\n',{mode:0o600})
  assert.equal(xConfigured(directory),true)
  const requests = []
  const result = await readSocial('x','@Example',{directory,fetchImpl:async(url,init)=>{
    requests.push({url,init})
    return Response.json(xUser)
  }})
  assert.equal(requests.length,1)
  const [{url,init}] = requests
  assert.equal(url.origin,'https://api.x.com')
  assert.equal(url.pathname,'/2/users/by/username/example')
  assert.equal(url.searchParams.get('expansions'),'most_recent_post_id')
  assert.equal(url.searchParams.get('post.fields'),'created_at')
  assert.equal(init.method,'GET')
  assert.equal(init.redirect,'error')
  assert.equal(init.headers.Authorization,'Bearer '+token)
  assert.deepEqual(result.posts,[{id:'15',text:'New release',at:now}])
  assert.equal(result.latestId,'15')
  assert.doesNotMatch(JSON.stringify(result),/not-real|excluded/)
})

test('invalid handles, missing or invalid tokens, symlinks and cancellation cannot send requests',async t=>{
  const {directory,path} = home(t)
  let calls = 0
  const options = {directory, fetchImpl:async()=>{calls++}}
  for(const [kind,query] of [['x','@@user'],['x','name?q=foo'],['x','user/extra'],['bluesky','127.0.0.1'],
    ['bluesky','user.test/?abc'],['bluesky','test.-org'],['bluesky','user'],['other','test']])
    assert.throws(()=>socialHandle(kind,query))
  await assert.rejects(readSocial('x','example',options),/token/)
  writeFileSync(path,'bad token')
  await assert.rejects(readSocial('x','example',options),/token/)
  rmSync(path)
  if(process.platform!=='win32'){
    const dummy = join(directory,'dummy')
    writeFileSync(dummy,token)
    symlinkSync(dummy,path)
    assert.equal(xConfigured(directory),false)
    await assert.rejects(readSocial('x','example',options),/token/)
  }
  await assert.rejects(readSocial('bluesky','example.test',{...options, signal:AbortSignal.abort()}),/canceled/)
  assert.equal(calls,0)
})

test('access, rate, malformed and network failures cannot leak credentials or raw messages',async t=>{
  const {directory,path} = home(t)
  writeFileSync(path,token)
  const fixtures = [
    ()=>{throw Error('Transport '+token)},
    ()=>new Response(token,{status:429}),
    ()=>new Response(token,{status:403}),
    ()=>new Response(token,{status:402}),
    ()=>Response.json({errors:[{message:token}]}),
    ()=>Response.json({...xUser,data:{username:'Example',protected:true}}),
    ()=>Response.json({...xUser,includes:{posts:[{id:'15',created_at:now,text:token}]}}),
    ()=>Response.json({...xUser,includes:{posts:[{id:'15',created_at:token,text:'example'}]}}),
    ()=>Response.json({...xUser,includes:{posts:[]}}),
    ()=>new Response('a'.repeat(1024*1024+1))
  ]
  for (const fetchImpl of fixtures) {
    await assert.rejects(readSocial('x','example',{directory,fetchImpl}),e=>!e.message.includes(token))
  }
})

test('a valid empty feed is distinct from a failed read',async()=>{
  const result = await readSocial('bluesky','example.test',{fetchImpl:async()=>Response.json({feed:[]})})
  assert.equal(result.metric,0)
  assert.equal(result.latestId,'')
  assert.deepEqual(result.posts,[])
  await assert.rejects(readSocial('bluesky','example.test',{fetchImpl:async()=>Response.json({})}),/Could not read/)
})
