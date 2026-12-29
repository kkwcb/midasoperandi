import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { locateCodex } from '../server/codex.mjs'
import { claimTeam, teamHome } from '../server/host.mjs'
import { offlineOptions } from './portable-electron.mjs'

function isolated(t) {
  const root=mkdtempSync(join(tmpdir(),'Subrosa portable '))
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:5}))
  return join(root,'Team α')
}

test('desktop boot fixture cannot select an installed Codex from PATH',t=>{
  const directory=isolated(t)
  const {env,offline,chromiumSandbox}=offlineOptions(directory)
  assert.equal(env.SUBROSA_HOME,directory)
  assert.equal(offline,true)
  assert.equal(chromiumSandbox,true)
  const seen=[]
  assert.throws(()=>locateCodex(process.platform,env,path=>{
    seen.push(path)
    return path!==env.SUBROSA_CODEX
  }),{code:'ENOENT'})
  assert.deepEqual(seen,[join(directory,'missing-cli.exe')])
})

test('player data roots stay outside the launch folder when OS locations are relative',()=>{
  const home='/home/player'
  assert.equal(teamHome('linux',{XDG_DATA_HOME:'state'},home),home+'/.local/share/Subrosa')
  assert.equal(teamHome('linux',{XDG_DATA_HOME:'/data/player one'},home),'/data/player one/Subrosa')
  assert.equal(teamHome('darwin',{XDG_DATA_HOME:'state'},home),home+'/Library/Application Support/Subrosa')
  assert.equal(teamHome('win32',{APPDATA:'profiles'},'C:/Player'),'C:\\Player\\AppData\\Roaming\\Subrosa')
  assert.equal(teamHome('win32',{APPDATA:'D:/Data'},'C:/Player'),'D:\\Data\\Subrosa')
  assert.equal(teamHome('linux',{SUBROSA_HOME:'/private/game',XDG_DATA_HOME:'/data'},home),'/private/game')
})

test('both hosts can open a team with spaces and Unicode in its path, one at a time',t=>{
  const directory=isolated(t)
  const original=process.env.SUBROSA_HOME
  try {
    process.env.SUBROSA_HOME=directory
    assert.equal(teamHome(),directory)
  } finally {
    if(original===undefined)delete process.env.SUBROSA_HOME
    else process.env.SUBROSA_HOME=original
  }
  const release=claimTeam(directory)
  assert.throws(()=>claimTeam(directory),{code:'EEXIST'})
  release()
  const next=claimTeam(directory)
  assert.throws(()=>claimTeam(directory),{code:'EEXIST'})
  next()
})

test('a damaged ownership file is preserved on startup and shutdown',t=>{
  const directory=isolated(t)
  const release=claimTeam(directory)
  const lock=join(directory,'.subrosa.lock')
  writeFileSync(lock,'unrecognized')
  release()
  assert.throws(()=>claimTeam(directory),{code:'EEXIST'})
  assert.equal(readFileSync(lock,'utf8'),'unrecognized')
})
