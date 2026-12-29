// Electron delivers snapshots to one window in order. Avoid cloning every
// uploaded image through both IPC and the context bridge on every update.
// Keep only the preceding snapshot's portraits and never alter saved data.
const uploaded=value=>typeof value==='string'&&value.startsWith('data:image/png;base64,')

export function portraitEncoder(){
  let last=new Map()
  return (message,full=false)=>{
    if(!message.state)return message
    const next=new Map(),reused=[]
    function encode(agent){
      if(!uploaded(agent.avatar))return agent
      next.set(agent.id,agent.avatar)
      if(full||last.get(agent.id)!==agent.avatar)return agent
      reused.push(agent.id)
      return {...agent,avatar:null}
    }
    const {state}=message
    const agents=state.agents.map(encode),archived=state.archived.map(encode)
    last=next
    return reused.length?{...message,state:{...state,agents,archived},reused}:message
  }
}

export function portraitDecoder(){
  let last=new Map()
  return message=>{
    if(!message.state)return message
    const {state,reused}=message
    const keys=new Set(reused)
    const next=new Map()
    function decode(agent){
      const restore=keys.has(agent.id)
      const avatar=restore?last.get(agent.id):agent.avatar
      if(restore&&!avatar)throw Error('Missing portrait in desktop update.')
      if(uploaded(avatar))next.set(agent.id,avatar)
      return restore?{...agent,avatar}:agent
    }
    const agents=state.agents.map(decode),archived=state.archived.map(decode)
    last=next
    if(!reused)return message
    const {reused:_,...rest}=message
    return {...rest,state:{...state,agents,archived}}
  }
}
