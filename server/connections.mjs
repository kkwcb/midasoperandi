import { homedir } from 'node:os'
import { join } from 'node:path'
import { lstatSync,readFileSync } from 'node:fs'
import { writePrivate } from './store.mjs'
import { readMarkets } from './markets.mjs'

// The interactive source selector can choose a predefined file, never a
// supplied path. A custom team home cannot use another profile's bot files.
export function marketFiles(directory,{isolated=!!process.env.SUBROSA_HOME,home=homedir()}={}){
  const policy=join(directory,'market-source.txt')
  const files={local:join(directory,'polymarket.env')}
  if(!isolated)files.legacy=join(home,'polymarket-bot','.env')
  function present(key){
    try{
      const st=lstatSync(files[key])
      return st.isFile()&&st.size>0&&st.size<=64*1024
    }catch{return false}
  }
  function setting(){
    try{
      const entry=lstatSync(policy)
      if(!entry.isFile()||entry.nlink!==1||entry.size>64)return 'off'
      const key=readFileSync(policy,'utf8').trim()
      return Object.hasOwn(files,key)?key:'off'
    }catch(error){
      return error.code==='ENOENT'&&present('local')?'local':'off'
    }
  }
  function select(key){
    if(key!=='off'&&(typeof key!=='string'||!Object.hasOwn(files,key)||!present(key)))
      throw Error('That credential file is unavailable.')
    try{
      writePrivate(policy,key)
    }catch{throw Error('Cannot save the market data source.')}
  }
  function state(){
    const key=setting()
    return {active:present(key)?key:'off',local:present('local'),legacy:present('legacy')}
  }
  return {
    select,state,
    read(credentials,fetcher){
      const key=setting()
      const credentialsPath=present(key)?files[key]:undefined
      return readMarkets({credentialsPath,credentials,fetcher})
    }
  }
}
