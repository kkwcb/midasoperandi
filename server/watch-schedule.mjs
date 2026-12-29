// Local wall time is optional for a 24-hour schedule. Preserve the calendar
// day across DST changes rather than adding 86,400 seconds to the last run.
export function validSchedule(spec,{every,dayTime,remaining}){
  if(!spec.every.includes(every))throw Error('Select a supported interval.')
  if(dayTime!=null&&dayTime!==''&&!(every===86400&&typeof dayTime==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(dayTime)))
    throw Error('Choose a valid daily time.')
  if(remaining!=null&&(!Number.isInteger(remaining)||remaining<1||remaining>1000))
    throw Error('Choose 1 to 1,000 checks or leave the limit empty.')
}

export function nextCheck(w,now){
  if(!w.dayTime)return now+w.every*1000
  const [hours,minutes]=w.dayTime.split(':').map(Number)
  const next=new Date(now)
  next.setHours(hours,minutes,0,0)
  if(+next<=now){
    next.setDate(next.getDate()+1)
    next.setHours(hours,minutes,0,0)
  }
  return +next
}

export function reserve(w,now){
  if(w.remaining===0)throw Error('This watch reached its limit.')
  if(w.remaining!=null)w.remaining--
  w.nextAt=nextCheck(w,now)
}
