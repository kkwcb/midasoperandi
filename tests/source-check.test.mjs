import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,rmSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'

const check=resolve('scripts','check-source.mjs')
const sample='github_pat_'+'z'.repeat(36)
function fixture(t){
  const cwd=mkdtempSync(join(tmpdir(),'subrosa-source-'))
  t.after(()=>rmSync(cwd,{recursive:true,force:true}))
  mkdirSync(join(cwd,'desktop'))
  const save=(name,contents)=>writeFileSync(join(cwd,name),contents)
  save('package.json','{}')
  save('desktop/main.mjs','export const testing=true')
  const env={...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:join(cwd,'missing')}
  for(const key of ['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_OBJECT_DIRECTORY'])delete env[key]
  const run=(cmd,...args)=>spawnSync(cmd,args,{cwd,env,encoding:'utf8'})
  function scan(ok){
    const result=run(process.execPath,check)
    assert.equal(result.status,ok?0:1)
    assert(![result.stderr,result.stdout].join('').includes(sample))
    if(!ok)assert.match(result.stderr,/need review/)
  }
  return {scan,save,run}
}

test('extracted source preflight finds player files and possible credentials without printing them',t=>{
  const {scan,save}=fixture(t)
  scan(true)
  save('desktop/main.mjs',sample)
  scan(false)
  save('desktop/main.mjs','// Clean again')
  scan(true)
  save('team.recovered-demo.json','{}')
  scan(false)
})

test('source preflight also reads a newly staged version when the working file was fixed',t=>{
  const {run,scan,save}=fixture(t)
  if(run('git','--version').status!==0)return t.skip('Git is unavailable')
  assert.equal(run('git','init','-q').status,0)
  save('desktop/main.mjs',sample)
  assert.equal(run('git','add','--','desktop/main.mjs','package.json').status,0)
  save('desktop/main.mjs','// Clean copy')
  scan(false)
  assert.equal(run('git','add','--','desktop/main.mjs').status,0)
  scan(true)
})

test('vault exports stay private even when moved out of the team folder',t=>{
  for(const name of ['integrations.bin','integrations-midas.bin']){
    const {save,scan}=fixture(t)
    save(name,'opaque')
    scan(false)
  }
})
