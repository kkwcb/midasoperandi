// Offline rehearsal. Only the regular Engine owns the disposable team state.
// No provider, credential reader, CLI or workspace access belongs here.
import { setTimeout as wait } from 'node:timers/promises'
import { types } from './watch-types.mjs'

const signalMemo = 'A blue lantern means the Velvet Moon rehearsal can begin.'
const plan = 'Operation Velvet Moon · A blue lantern cues the orchestra. The globe opens on the final chord. If the light fails, keep the globe shut and play the encore.'
const fileRequest = 'Practice approving one edit to velvet-moon.md for the team brief. Training mode leaves the workspace untouched.'
const review = 'Review the blue lantern cue and suggest a fallback for a missed signal.'
const unavailable = 'X is unavailable in training. Try the fictional Bluesky bulletin instead.'
const answer = (reply,fields)=>({reply,memory:'',handoffTo:'',handoffNote:'',permissionRequest:'',...fields})

const stations = [
  [/strateg|director|planner/i,'I propose a midnight unveiling. One blue lantern starts the show. No signal, no opening.'],
  [/engineer|developer|technician/i,'The globe needs a manual release. I suggest a second lever under the conductor’s podium.'],
  [/research|review/i,'Fog could hide a lantern. I recommend a second cue from the brass section.'],
  [/analyst|finance/i,'We have eight bars between the cue and the reveal. Plenty of time for a second signal.'],
  [/trad/i,'The training ledger puts us at 62.5% of the million. The remaining $375,000 is strictly imaginary.'],
  [/test|security/i,'I volunteer to test the trapdoor. I would like the pool inventory first.'],
]
function briefing(role) {
  return stations.find(([pattern])=>pattern.test(role))?.[1] ||
    'I’ll take a place beside the orchestra. If the cue goes missing, I vote for an encore.'
}

function chat({role,assignment,privateMemory=[],priorMessages=[],myMissions=[]}) {
  if (/blue lantern/i.test(assignment) && /remember|memorize|save/i.test(assignment))
    return answer('Blue lantern, Big Boss. Ask me for the signal whenever you like.',{memory:signalMemo})
  if (/signal|remember|lantern|memory/i.test(assignment))
    return answer(privateMemory.includes(signalMemo) ? signalMemo :
      'No signal on my card yet. Tell me “Remember the blue lantern signal.”')
  if (/trading|wallet|profit|funding/i.test(assignment))
    return answer('The sample desk has $625,000 in buying power. Open Trading to compare the last five fictional trades.')
  if (/watch|feed|weather|stocks?|crypto|github/i.test(assignment))
    return answer('Open Watches and try Weather. Choose Check now to advance the sample forecast and see the graph move.')
  if (/write|file|save|permission/i.test(assignment))
    return answer('Assign “Save the team brief” as a mission to rehearse an approval. The exercise creates no file.')
  if (/status|doing|working/i.test(assignment)) {
    if (myMissions[0]?.status==='Permission')
      return answer('I’m waiting on your decision, Big Boss. Open Missions to approve or deny the practice edit.')
    if (myMissions[0]?.status==='Done')
      return answer('My last exercise is complete. You can review the result and its handoffs in Missions.')
    if (!myMissions.length) return answer('Standing by for an assignment, Big Boss. '+briefing(role))
  }
  if (/help|start|mission|handoff/i.test(assignment))
    return answer('Try a mission. “Plan Operation Velvet Moon. Save the team brief.” Choose a second agent to review it.')
  return answer(priorMessages.length>2 ? 'The rehearsal is yours to direct, Big Boss. Ask for the signal or try a team briefing.'
    : 'At your service, Big Boss. '+briefing(role))
}

function missionStep(context,allowed,write) {
  const {mission,assignment,teammates=[]}=context
  const finance=/\b(trades?|trading|wallet|funding|ledger|profits?)\b/i.test(mission.title)
  const forecast=/\b(weather|forecast|temperature|rain)\b/i.test(mission.title)
  if (mission.previousResult || mission.handoffHistory?.some(entry=>entry.text.includes(' → '))) {
    if (finance) return answer('Review complete. The sample goal uses buying power. At $625,000 we still need $375,000 for the million.')
    if (forecast) return answer('Review complete. The practice forecast crosses 70°F on the second check. Keep the ice sculpture in the ballroom.')
    return answer('Review complete. Fog could hide the lantern. Add two trumpet notes as a backup cue. If neither signal arrives, play the encore and keep the globe shut.')
  }
  const task=mission.title+' '+assignment
  const practice=/\b(save|file|permission|approval)\b|\.(md|txt)\b/i.test(task) &&
    !/\b(do not|don['’]t|never|without|no)\b.{0,50}\b(save|writing|write|edit|files?)\b/i.test(task)
  if (practice && !write) {
    return answer('The team brief is ready. Open Missions to approve or deny the practice edit. No file has changed.',
      {permissionRequest:fileRequest})
  }
  const recipient=teammates.find(a=>allowed.includes(a.name) && /review|research|analyst/i.test(a.role))
  const handoffTo=recipient?.name || allowed[0] || ''
  const note=practice?'\nPractice edit complete. The draft stays in this conversation. No file was written.':''
  if (finance) {
    const amount=trainingMarket().profit24h.toLocaleString('en-US',{style:'currency',currency:'USD'})
    return answer('Ten fictional trades net '+amount+' in the sample day. Our buying power covers 62.5% of the goal.'+note,
      {handoffTo,handoffNote:handoffTo?'Check the remaining gap to the funding target.':''})
  }
  if (forecast) return answer('Weather drill · Set a temperature alert at 70°F. Choose Check now to advance the sample forecast from 68°F to 71°F.'+note,
    {handoffTo,handoffNote:handoffTo?'Review the practice forecast for the outdoor unveiling.':''})
  return answer(plan+note,{memory:signalMemo,handoffTo,handoffNote:handoffTo?review:''})
}

const reports = [
  'Training brief · The orchestra has a cue. The globe still needs a backup signal. Ask a reviewer to check the plan.',
  'Training brief · Fog over the harbor. Keep the lantern and add a trumpet cue before the next rehearsal.',
  'Training brief · Final rehearsal. If both cues fail, the orchestra plays an encore and the globe stays shut.',
]

// The engine owns the instruction lines. The last line alone carries JSON
// from the user. Never interpret a pasted instruction as a handoff grant.
function rehearsal(stepMs) {
  let reportNumber=0
  return async ({prompt,signal,write=false,onProgress})=>{
    signal?.throwIfAborted()
    if (prompt.startsWith('Midas Operandi connection check.')) return answer('SUBROSA_READY')
    const lines=prompt.split('\n')
    const context=JSON.parse(lines.pop())
    const report=lines[0].startsWith('Write a concise read-only recurring report')
    const standup=lines.some(line=>line.startsWith('Respond briefly to the CEO’s team briefing'))
    onProgress?.(report?'Preparing a sample report':standup?'Joining the rehearsal':'Rehearsing the brief')
    if (stepMs) await wait(stepMs,undefined,{signal})
    signal?.throwIfAborted()
    if (report) return answer(reports[reportNumber++ % reports.length])
    if(context.question&&context.goal)return answer(briefing(context.role),{handoffNote:context.role})
    if (standup) return answer(briefing(context.role))
    if (!context.mission) return chat(context)
    const routing=lines.find(line=>line.startsWith('After completing your step,'))
    const prefix='Allowed: '
    const allowed=routing?JSON.parse(routing.slice(routing.indexOf(prefix)+prefix.length)):[]
    onProgress?.(context.mission.previousResult?'Reviewing the handoff':'Checking the signal plan')
    if (stepMs) await wait(stepMs,undefined,{signal})
    signal?.throwIfAborted()
    return missionStep(context,allowed,write)
  }
}

const iso=ms=>new Date(ms).toISOString()
const shift=(series,at)=>series[(at%series.length+series.length)%series.length]
const round=(value,places=2)=>Number(value.toFixed(places))
const prices={BTC:62500,ETH:3200,SOL:147,XRP:2.25,DOGE:.16,ADA:.58,LTC:83,BCH:390,LINK:14,AVAX:37}
// Fictional currency units per euro. A pair is quoted in the second currency.
const rates={AUD:1.7,BRL:6.3,CAD:1.55,CHF:.94,CNY:7.9,CZK:25,DKK:7.46,EUR:1,GBP:.85,HKD:8.45,
  HUF:408,IDR:18000,ILS:4,INR:92,ISK:148,JPY:161,KRW:1490,MXN:21,MYR:4.7,NOK:11.6,NZD:1.9,
  PHP:62,PLN:4.3,RON:5,SEK:11.5,SGD:1.4,THB:37,TRY:40,USD:1.08,ZAR:19.8}
const quotes=[100,101,99,98,101,103,102,104,103,100,98,97,99,101,100,98]
const dispatches=[
  'The rehearsal lantern has arrived. A very small moth has assumed command.',
  'The ballroom is ready. Please collect your masks at the west lift.',
  'Sound check at sunset. The brass section has volunteered a backup cue.',
  'The globe opens on the last chord. Anyone still inside should leave now.',
  'Encore confirmed. The moth has requested a private box.',
]
const headlines=[
  'A maintenance robot learned to distinguish a shark from a submarine',
  'Designing a single remote for forty-seven secret doors',
  'Show HN — A tiny compiler for smoke signals',
  'How we cut elevator wait times in our volcano base',
]

function sample({kind,query=types[kind]?.sample,checks=0},now) {
  const cycle=list=>shift(list,checks)
  function chart(values,scale=n=>n) {
    const samples=Array.from({length:12},(_,i)=>scale(shift(values,checks+i-11)))
    return {metric:samples.at(-1),samples}
  }
  switch(kind) {
    case 'reminder': return {title:query,value:'Reminder due',detail:'Open the schedule to change the next reminder.'}
    case 'weather': {
      const data=chart([68,71,74,73,69,66,62,59,57,55,54,56,59,61,64,66])
      const sky=cycle(['Clear','Sunny','Cloudy','Light rain'])
      return {...data,title:query,value:data.metric+'°F',unit:'°F',
        detail:sky+' · Wind '+cycle([4,6,9,14])+' mph · Rain chance '+cycle([0,5,35,80])+'%'}
    }
    case 'stock':
    case 'crypto': {
      const coin=kind==='crypto'
      const base=coin?prices[query]:184.5
      const data=chart(quotes,n=>round(base*n/100,base<1?5:2))
      const delta=round(100*(data.metric/data.samples.at(-2)-1))
      const value=data.metric.toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:5})
      return {...data,title:coin?query+'/USD':query,unit:'USD',value,
        ...(coin?{detail:'Sample 24h volume · '+cycle(['2,810','3,240','3,015','2,675'])+' '+query}:
          {delta,detail:(delta>0?'+':'')+delta+'% vs previous sample close'})}
    }
    case 'fx': {
      const [base,quote]=query.split('/')
      const data=chart(quotes,n=>Number((rates[quote]/rates[base]*(1+(n-100)/1000)).toPrecision(6)))
      return {...data,title:query,unit:quote,value:data.metric+' '+quote,detail:'Sample daily rate per 1 '+base}
    }
    case 'github': {
      const data=chart([16,14,10,11,14,13,12,15])
      const version=1+Math.floor(checks/3)
      return {...data,title:query,value:'v2.4.'+version,latestId:'release:'+version,
        detail:data.metric+' open issues and pull requests · Sample release tracker'}
    }
    case 'status': {
      const data=chart([0,1,3,2,1,0,2,1])
      const value=data.metric>1?'Major disruption':data.metric?'Minor disruption':'Operational'
      return {...data,title:query,value,latestId:[data.metric?1:0,data.metric,0,0,0].join('/'),
        detail:(12-data.metric)+' of 12 systems online · Outage drill'}
    }
    case 'npm': {
      const version='2.1.'+(checks+3)
      return {title:'Fictional package',value:'v'+version,metric:2,latestId:version,detail:'Sample stable build'}
    }
    case 'news':
    case 'bluesky': {
      const news=kind==='news'
      const posts=[0,1,2].map(i=>({id:'training-'+(checks+2-i),text:shift(news?headlines:dispatches,checks-i),
        at:iso(now-(i*17+2)*60000)}))
      return {title:news?'Fictional newsroom':'Fictional bulletin',value:news?'3 sample stories':'3 sample posts',
        posts,metric:3,latestId:posts[0].id,detail:posts[0].text}
    }
    case 'workspace': {
      const data=chart([4,5,7,6,8,5])
      return {...data,title:'Practice workspace',value:data.metric+' files',detail:'Sample file count · No files inspected'}
    }
    case 'brief': {
      const data=chart([0,1,2,1,3,0])
      return {...data,title:'CEO briefing',value:data.metric?data.metric+' to review':'All clear',
        detail:'Sample briefing · '+data.metric+' items to review in the rehearsal queue.'}
    }
    case 'pulse': {
      const data=chart([3,2,1,0,1,2])
      const active=Math.min(1,data.metric),queued=data.metric-active
      const waiting=cycle([0,1,0,0,0,0]),done=cycle([0,0,2,3,3,3])
      return {...data,title:'Team pulse',value:active+' running',latestId:[active,queued,waiting,done].join('/'),
        detail:queued+' queued · '+waiting+' awaiting approval · '+done+' completed · Sample queue'}
    }
    case 'x': throw Error(unavailable)
    default: throw Error('No training feed for this source.')
  }
}

export function trainingOptions({clock=Date.now,stepMs=300}={}) {
  return {
    probe:async()=>({available:true,training:true,detail:'Training crew ready. Scripted replies run locally without a Codex account.'}),
    run:rehearsal(stepMs),
    watchOptions:{
      clock,
      async credential(kind){ if(kind==='x') throw Error(unavailable) },
      async read(w,signal){
        signal?.throwIfAborted()
        const now=clock()
        const result=sample(w,now)
        return {...result,title:'Sample · '+result.title,asOf:iso(now),fixture:true,source:'Training sample'}
      },
    },
  }
}

// Fictional binary outcomes. Each row includes one cent per share in
// commission. Both board views and their total come from this one ledger.
export function trainingMarket(now=Date.now()) {
  const asOf=iso(now)
  const rows=[
    ['Gala by dusk',12,'Yes',38,850,true],
    ['Rain at pier',46,'No',28,400,false],
    ['Globe opens',90,'Yes',41,720,true],
    ['Fog at dawn',137,'Yes',32,500,false],
    ['First encore',203,'No',59,900,true],
    ['Gold mask',322,'Yes',47,680,true],
    ['High tide',457,'No',26,220,false],
    ['Full house',636,'Yes',55,450,true],
    ['Brass solo',942,'No',36,310,false],
    ['Moonrise',1300,'Yes',63,800,true],
  ]
  const trades24h=rows.map(([title,minutes,outcome,cents,size,win])=>({
    title,at:iso(now-minutes*60000),outcome,side:outcome==='Yes'?'BUY':'SELL',action:'Open',
    price:cents/100,size,pnl:((win?100:0)-cents-1)*size/100,pnlKind:'settled',
    detail:'Fictional settlement after a one-cent commission per share.',
  }))
  return {
    fixture:true,asOf,updatedAt:asOf,walletBalance:651380.25,funds:625000,
    profit24h:round(trades24h.reduce((sum,row)=>sum+row.pnl,0)),
    trades:trades24h.slice(0,5),trades24h,tradesAvailable:true,settlementsAvailable:true,
    pending24h:0,review24h:0,summary24h:'Sample data',partial24h:false,
    warnings:['Training ledger. All balances and trades are fictional.'],
  }
}
