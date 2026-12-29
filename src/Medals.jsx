import React from 'react'

export function awards({missions,shared}){
  return [
    {icon:'first',name:'Debut',goal:'1 mission',earned:missions>0},
    {icon:'team',name:'Teamwork',goal:'1 joint mission',earned:shared>0},
    {icon:'veteran',name:'Veteran',goal:'5 missions',earned:missions>=5}
  ]
}

export function Medal({award}){
  return <svg aria-hidden="true" viewBox="0 0 40 46" className={'medal '+award.icon}>
    <path d="M10 23h20l3 21-13-6-13 6Z" fill="var(--ribbon)" stroke="#10142a" strokeWidth="2"/>
    <path d="M14 26l-2 14m14-14 2 14" stroke="#fff" strokeOpacity=".6" strokeWidth="2"/>
    <circle cx="20" cy="19" r="18" fill="currentColor" stroke="#12162c" strokeWidth="2"/>
    <circle cx="20" cy="19" r="14" fill="#11172c" stroke="#fff" strokeOpacity=".6"/>
    {award.icon==='first'?<path fill="currentColor" d="m20 8 3.4 7.1 7.8 1.1-5.6 5.5 1.3 7.6-6.9-3.6-6.9 3.6 1.3-7.6-5.6-5.5 7.8-1.1Z"/>:
      award.icon==='team'?<g fill="none" stroke="currentColor" strokeWidth="3">
        <circle cx="16" cy="19" r="6"/><circle cx="24" cy="19" r="6"/></g>:
        <path fill="currentColor" d="M9 13l6 5 5-9 5 9 6-5-2.5 10h-17ZM12 25h16v3H12Z"/>}
  </svg>
}

export function ServiceRecord({record,service}){
  return <section ref={service} tabIndex={-1} aria-label="Service record" className="service-record">
    <h2>Service record</h2>
    <p>{record.missions} mission{record.missions===1?'':'s'} completed · {record.shared} with teammates</p>
    <ul>{awards(record).map(award=><li key={award.icon} className={award.earned?'earned':''}>
      <Medal award={award}/><strong>{award.name}</strong>
      <span>{award.earned?'Earned':award.goal}</span>
    </li>)}</ul>
    <p>{record.shared?'Each mission counts once, even after a rerun.':'Complete a mission with another agent to earn the team medal.'}</p>
  </section>
}
