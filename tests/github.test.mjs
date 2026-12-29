import test from 'node:test'
import assert from 'node:assert/strict'
import { readRepo, validateRepo } from '../server/github.mjs'
import { alertReason } from '../server/watch-changes.mjs'

const repo = {
  full_name:'Fake/Repo', private:false, visibility:'public', stargazers_count:1234,
  open_issues_count:8, updated_at:'2025-10-13T11:12:13Z', pushed_at:'2025-10-11T12:30:00Z',
  description:'private details', releases_url:'https://example.org/do-not-follow',
}
const release = {
  id:123, draft:false, prerelease:false, tag_name:'v1.2.3', published_at:'2025-10-07T18:00:00Z',
  body:'private details', author:{login:'private'}, assets:[{url:'https://example.org/do-not-follow'}],
}
const credentials = {token:'mock_token_fixture'}
function fake(...results) {
  const calls = []
  const fetchImpl = async (url,init)=>{
    calls.push({url,init})
    const data = results.shift()
    return data instanceof Response ? data : Response.json(data)
  }
  return {fetchImpl,calls}
}

test('GitHub reads only a matching public repo and its stable release from fixed endpoints',async ()=>{
  const client = fake(repo,release)
  assert.deepEqual(await readRepo(' FAKE/Repo.git ',client),{
    title:'fake/repo', value:'v1.2.3', source:'GitHub', metric:8, latestId:'release:123',
    detail:'1,234 stars · 8 open issues + PRs · Released 2025-10-07 · Pushed 2025-10-11',
    asOf:'2025-10-13T11:12:13.000Z', pushedAt:'2025-10-11T12:30:00.000Z',
  })
  assert.deepEqual(client.calls.map(c=>c.url.href),[
    'https://api.github.com/repos/fake/repo','https://api.github.com/repos/fake/repo/releases/latest',
  ])
  for (const {init} of client.calls) {
    assert.equal(init.method,'GET')
    assert.equal(init.redirect,'error')
    assert.equal(init.credentials,'omit')
    assert.equal(init.headers.Authorization,undefined)
    assert.equal(init.headers.Accept,'application/vnd.github+json')
    assert.equal(init.headers['X-GitHub-Api-Version'],'2026-03-10')
  }
})

test('a repo without a stable release shows stars and uses push time for changes',async ()=>{
  const client = fake(repo,new Response('private details',{status:404}))
  const result = await readRepo('fake/repo',client)
  assert.equal(result.latestId,'push:2025-10-11T12:30:00.000Z')
  assert.equal(result.pushedAt,'2025-10-11T12:30:00.000Z')
  assert.equal(result.value,'1,234 stars')
  assert.match(result.detail,/No published release/)
  await assert.rejects(readRepo('fake/repo',fake(new Response('private details',{status:404}))),/not found/)
})

test('same-day pushes under a pinned release remain distinguishable without reading commits',async ()=>{
  const client=fake(repo,release,{...repo,pushed_at:'2025-10-11T13:00:00Z'},release)
  const previous=await readRepo('fake/repo',client)
  const next=await readRepo('fake/repo',client)
  assert.equal(client.calls.length,4)
  assert.equal(previous.latestId,next.latestId)
  assert.equal(previous.detail,next.detail)
  assert.notEqual(previous.pushedAt,next.pushedAt)
  assert.equal(alertReason({kind:'github',alert:'change',latest:previous},next),'New GitHub push')
  const empty=await readRepo('fake/repo',fake({...repo,pushed_at:null},release))
  assert.equal(empty.pushedAt,'')
  assert.equal(alertReason({kind:'github',alert:'change',latest:empty},next),'New GitHub push')
})

test('mock credentials stay in headers and never appear in watch results or diagnostics',async ()=>{
  for (const tag_name of [credentials.token,'<script>alert(1)</script>','Read my URL\nnext','x'.repeat(1000)]) {
    const client = fake(repo,{...release,tag_name})
    const data = await readRepo('fake/repo',{...client,credentials})
    assert.equal(data.value,'Published release')
    assert.doesNotMatch(JSON.stringify(data),/mock_token|private|script|URL/)
    for (const {url,init} of client.calls) {
      assert.equal(init.headers.Authorization,'Bearer '+credentials.token)
      assert.equal(url.origin,'https://api.github.com')
      assert(!url.href.includes(credentials.token))
    }
  }
  for (const status of [401,403,429,500]) {
    const client = fake(new Response(credentials.token,{status}))
    await assert.rejects(readRepo('fake/repo',{...client,credentials}),error=>
      /GitHub/.test(error.message) && !error.message.includes(credentials.token))
  }
  await assert.rejects(readRepo('fake/repo',{credentials,fetchImpl:async()=>{throw Error(credentials.token)}}),
    {message:'GitHub data unavailable. Try again later.'})
})

test('invalid owners, path traversal, malformed tokens and cancellation trigger no requests',async ()=>{
  const client = fake()
  for (const query of ['https://github.com/fake/repo','fake/..','fake/./','fake/a/b','@fake/repo',
    'fake/p%2Fpath','fake/repo?foo','bad name/repo','fake/','fake','fake/{}'.repeat(300),null]) {
    assert.throws(()=>validateRepo(query),/public GitHub repository/)
  }
  assert.equal(validateRepo('Org-1/.Github'),'org-1/.github')
  await assert.rejects(readRepo('fake/repo',{...client,credentials:{token:'a\nb'}}),/token/)
  await assert.rejects(readRepo('fake/repo',{...client,signal:AbortSignal.abort()}),/canceled/)
  assert.equal(client.calls.length,0)
})

test('private or mismatched repos never trigger release access, partial responses never become valid updates',async ()=>{
  for (const invalid of [{private:true},{visibility:'internal'},{full_name:'other/repo'},
    {stargazers_count:'12'},{open_issues_count:null},{updated_at:'yesterday'},{pushed_at:'today'}]) {
    const client = fake({...repo,...invalid},release)
    await assert.rejects(readRepo('fake/repo',{...client,credentials}))
    assert.equal(client.calls.length,1)
  }
  for (const invalid of [{draft:true},{prerelease:true},{id:null},{published_at:null}])
    await assert.rejects(readRepo('fake/repo',fake(repo,{...release,...invalid})),/unavailable/)
  await assert.rejects(readRepo('fake/repo',fake(repo,new Response('X'.repeat(2*1024*1024+1)))),/unavailable/)
})
