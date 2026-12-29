import React,{useEffect,useState} from 'react'

// The backend supplies the start time of the current step. No polling or
// writes are needed to keep the visible clock running across room changes.
export default function JobTime({job}){
  const [now,setNow]=useState(Date.now)
  const start=job?.startedAt
  useEffect(()=>{
    if(!start)return
    setNow(Date.now())
    const tick=setInterval(()=>setNow(Date.now()),1000)
    return ()=>clearInterval(tick)
  },[start])
  if(!job)return null
  if(!start)return <b className="job-time">#{job.position} in queue</b>
  const seconds=Math.max(0,Math.floor((now-start)/1000))
  const hours=Math.floor(seconds/3600)
  const stamp=[Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,'0')).join(':')
  return <time className="job-time" dateTime={'PT'+seconds+'S'} title="Elapsed time for this step" aria-live="off">
    {hours>0?hours+':':''}{stamp}</time>
}
