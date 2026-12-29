import * as T from 'three'
import {briefingStats} from '../server/briefing.mjs'
import {centers} from './layout.js'
import {types} from '../server/watch-types.mjs'

// The face and housing share a cut-corner outline. Draw the glass in logical
// pixels, then upload a mipmapped 2K texture so it stays legible at a distance.
const width=1600, height=800, metres=10.1/width, cut=48
const gold='#ffce67', white='#f5fbff', mint='#54f5b1', cyan='#60e6ff', muted='#b4cce6'
const dollars=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'})
const shares=new Intl.NumberFormat('en-US',{maximumFractionDigits:8})
const clock=new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit'})
const money=n=>Number.isFinite(n)?dollars.format(n):'—'
const time=iso=>iso?clock.format(new Date(iso)):'—'
const target=1_000_000, perPage=5, pageSeconds=8

function gradient(ctx,top,bottom,...colors){
  const fill=ctx.createLinearGradient(0,top,0,bottom)
  colors.forEach((c,i)=>fill.addColorStop(i/(colors.length-1),c))
  return fill
}

function text(c,value,x,y,size,color=white,align='left',max=width,weight=850){
  c.font=weight+' '+size+'px DM, -apple-system, sans-serif'
  c.textAlign=align
  c.textBaseline='middle'
  c.fillStyle=color
  c.fillText(value,x,y,max)
}

function panel(c,x,y,w,h,corner,fill){
  c.beginPath()
  c.moveTo(x+corner,y)
  c.lineTo(x+w-corner,y)
  c.lineTo(x+w,y+corner)
  c.lineTo(x+w,y+h-corner)
  c.lineTo(x+w-corner,y+h)
  c.lineTo(x+corner,y+h)
  c.lineTo(x,y+h-corner)
  c.lineTo(x,y+corner)
  c.closePath()
  c.fillStyle=fill
  c.fill()
}

function frame(c,title,status,large=false){
  c.fillStyle='#7d4018'
  c.fillRect(0,0,width,height)
  panel(c,0,0,width,height,cut,gradient(c,0,height,'#fff4a2','#f49a28','#8b4316','#ffd570','#b35c18'))
  panel(c,10,10,width-20,height-20,cut-6,gradient(c,0,height,'#8a430e','#ffc24c','#ffea97'))
  panel(c,20,20,width-40,height-40,cut-12,'#0a101e')
  panel(c,34,34,width-68,height-68,cut-20,gradient(c,34,766,'#113450','#071a33','#061226'))
  c.fillStyle='#69e3ff0b'
  for(let x=80;x<1550;x+=48)c.fillRect(x,40,2,720)
  for(let y=138;y<750;y+=48)c.fillRect(40,y,1520,2)
  c.save()
  c.shadowBlur=18
  c.shadowColor='#14d9ff'
  for(const x of [26,width-32]){
    c.fillStyle=cyan
    c.fillRect(x,98,6,604)
  }
  for(const x of [68,1200]){
    panel(c,x,24,332,7,3,cyan)
    panel(c,x,769,332,7,3,cyan)
  }
  c.restore()

  // Station eye, station title, update time and expand mark.
  c.fillStyle='#ff4238'
  c.beginPath()
  c.moveTo(70,87)
  c.quadraticCurveTo(118,35,166,87)
  c.quadraticCurveTo(118,139,70,87)
  c.fill()
  c.fillStyle='#09132a'
  c.beginPath()
  c.arc(118,87,20,0,Math.PI*2)
  c.fill()
  if(title)text(c,title,190,88,large?57:48,white,'left',791,950)
  if(status)text(c,status,1424,88,large?52:38,muted,'right',391,700)
  c.fillStyle=cyan
  for(const x of [1460,1512])for(const y of [62,114]){
    c.fillRect(x,y,x===1460?20:-20,y===62?6:-6)
    c.fillRect(x,y,x===1460?6:-6,y===62?20:-20)
  }
  c.fillStyle='#347697'
  c.fillRect(70,135,1460,3)
}

function marketStatus(data,loading){
  const available=data.tradesAvailable||Number.isFinite(data.funds)||Number.isFinite(data.walletBalance)
  return data.masked?'Hidden':data.fixture?'Sample data':loading?'Refreshing…':available&&data.asOf?'As of '+time(data.asOf):'Offline'
}

function finance(c,data,loading){
  frame(c,'WORLD DOMINATION',marketStatus(data,loading))
  const funds=data.masked?null:data.funds
  const available=Number.isFinite(funds)
  const ratio=available?T.MathUtils.clamp(funds/target,0,1):0
  const percent=ratio>0&&ratio<.00001?'<0.001%':ratio<1&&ratio>.99999?'>99.999%':(ratio*100).toFixed(3)+'%'
  // Wireframe globe reflected behind the gold objective.
  c.strokeStyle='#36d9ff3b'
  c.lineWidth=2
  for(const r of [60,146,203,236]){
    c.beginPath()
    c.ellipse(800,423,r,236,0,0,Math.PI*2)
    c.stroke()
    c.beginPath()
    c.ellipse(800,423,236,r,0,0,Math.PI*2)
    c.stroke()
  }
  text(c,ratio===1?'TARGET SECURED':'FUNDING TARGET',800,215,47,cyan,'center')
  c.save()
  c.shadowColor='#fd8c244a'
  c.shadowBlur=40
  text(c,'$1,000,000',800,348,176,gradient(c,270,414,'#fffbe4','#ffe388','#ffb232'),'center',1360,1000)
  c.restore()

  const span=1344
  panel(c,112,474,1376,103,22,'#ffcf73')
  panel(c,117,479,1366,93,19,'#020a1a')
  panel(c,128,490,span,71,12,'#173150')
  if(ratio>0){
    c.save()
    c.beginPath()
    c.rect(128,490,span*ratio,71)
    c.clip()
    panel(c,128,490,span,71,12,gradient(c,490,561,'#fffbb1','#ffcf31','#ef7b12'))
    c.restore()
  }
  c.fillStyle='#03142599'
  for(let i=1;i<20;i++)c.fillRect(128+i*span/20-2,490,4,71)
  if(available){
    text(c,'BUYING POWER',118,631,38,muted)
    text(c,money(funds),118,696,64,white,'left',850)
    text(c,'PROGRESS',1482,631,38,muted,'right')
    text(c,percent,1482,696,64,gold,'right')
  }else{
    text(c,data.masked?'Buying power hidden':loading?'Reading buying power…':'Buying power unavailable',800,663,53,muted,'center')
  }
}

function pnl(c,row,x,y,size,max){
  const value=row.pnl
  const amount=Math.abs(value)<.005&&value!==0?'<$0.01':money(Math.abs(value))
  const label=row.pnlKind==='pending'?'Pending':row.pnlKind==='review'?'Review':'—'
  const signed=(value>0?'+':value<0?'−':'')+amount
  text(c,Number.isFinite(value)?signed:label,x,y,size,value>0?mint:value<0?'#ff7974':muted,'right',max)
}

function trading(c,data,loading,page,pages){
  frame(c,data.fixture?'TRADING FLOOR':'POLYMARKET US',marketStatus(data,loading))
  if(data.masked){
    text(c,'Balances hidden',800,353,115,gold,'center',1290)
    text(c,'Account updates paused',800,508,62,white,'center')
    return
  }
  text(c,'WALLET BALANCE · USD',80,186,40,gold)
  text(c,money(data.walletBalance),80,257,77,white,'left',671)
  c.fillStyle='#31587d'
  c.fillRect(799,165,3,126)
  text(c,'24H VERIFIED P/L',1520,186,40,gold,'right')
  pnl(c,{pnl:data.profit24h},1520,257,77,665)
  if(data.partial24h)text(c,'PARTIAL',856,186,37,'#ffa26a','left',236)
  const rows=data.trades24h||[]
  const count=data.tradesAvailable?'  ·  '+rows.length:''
  panel(c,54,320,1492,66,11,'#154260')
  text(c,'LAST 24H'+count,80,354,38,cyan,'left',282)
  if(pages>1)text(c,(page+1)+'/'+pages,473,354,35,white,'right',105)
  text(c,'TIME',525,354,36,cyan)
  text(c,'POSITION',710,354,36,cyan)
  text(c,'SIZE',1160,354,36,cyan,'right')
  text(c,'NET P/L',1520,354,36,cyan,'right')
  if(!rows.length){
    const empty=data.tradesAvailable
    text(c,loading?'Refreshing…':empty?'No trades in the last 24 hours':'Trade history unavailable',
      800,522,59,white,'center',1370)
    text(c,loading?'Polymarket US':empty?'Select for the last five trades':data.warnings?.[0]||'Select to refresh',
      800,611,41,muted,'center',1360,650)
    return
  }
  rows.slice(page*perPage,(page+1)*perPage).forEach((row,i)=>{
    const y=423+i*73
    if(i%2)panel(c,54,y-36,1492,72,8,'#122c49')
    c.font='850 44px DM, -apple-system, sans-serif'
    let title=row.title
    while(title.length>1&&c.measureText(title+'…').width>414)title=title.slice(0,-1)
    text(c,title+(title!==row.title?'…':''),80,y,44,white,'left',415)
    text(c,time(row.at),525,y,43,muted,'left',150,700)
    text(c,row.action+' · '+row.outcome,710,y,42,white,'left',303,700)
    text(c,shares.format(row.size),1160,y,42,white,'right',128,700)
    pnl(c,row,1520,y,48,323)
  })
}

const asOf=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
const sampleTime=iso=>Number.isFinite(Date.parse(iso))?asOf.format(new Date(iso)):''
function short(value,max=26){
  const chars=Array.from(String(value).replace(/[\p{Cc}\p{Cf}]/gu,' ').trim())
  return chars.length<=max?chars.join(''):chars.slice(0,max-1).join('')+'…'
}

// Only project compact readings onto the shared wall. Keep social posts,
// instructions, results, file names and provider failures in the full view.
function watchReading(w,agents){
  if(!w)return null
  const {kind,latest,paused,running,error,nextAt}=w
  const label=types[kind]?.name||'Watch'
  const owner=agents.find(a=>a.id===w.agentId)?.name
  const checks=Number.isSafeInteger(w.checks)?w.checks:0
  const count=checks.toLocaleString('en-US')+(checks===1?' check':' checks')
  const due=Number.isFinite(nextAt)&&nextAt>0?'Next '+time(nextAt):'Scheduled'
  const status=paused?'Paused':running?'Checking…':error?'Check failed':due
  const state=paused?muted:running?cyan:error?'#ff7974':mint
  const social=kind==='bluesky'||kind==='x'
  const chart=['weather','stock','crypto','fx'].includes(kind)
  const local={brief:'CEO briefing',workspace:'Team files',pulse:'Mission queue',codex:'Agent brief',reminder:'Private reminder'}
  const title=social?'@'+w.query:kind==='news'||kind==='npm'?w.query:
    chart||kind==='github'||kind==='status'?latest?.title||w.query:local[kind]
  const reading={owner:short(owner||'Unassigned',17),label,count,status,state,asOf:sampleTime(latest?.asOf),
    title:short(title||label,23),value:'—',note:error?'Open Watches to review':paused?'Checks paused':'Awaiting first check'}
  if(!latest)return reading
  const metric=latest.metric
  reading.note=''
  if(chart||kind==='github'||kind==='status'){
    reading.value=short(latest.value||'—',17)
    if(chart&&Array.isArray(latest.samples))reading.points=latest.samples.filter(Number.isFinite).slice(-32)
    if(kind==='fx'){
      reading.asOf=sampleTime(latest.asOf)?new Date(latest.asOf).toISOString().slice(0,10):''
      reading.note='ECB daily reference'
    }else if(kind==='crypto'){
      reading.note='Last trade · May be delayed'
      reading.points=(w.history||[]).map(h=>h.metric).filter(Number.isFinite).slice(0,32).reverse()
    }else if(kind==='status'){
      reading.note=Number.isSafeInteger(metric)?metric+' components impaired':''
      reading.tone=metric>0?'#ff7974':mint
    }else if(kind==='stock'){
      const delta=latest.delta
      reading.note=(Number.isFinite(delta)?(delta>0?'+':'')+delta.toFixed(2)+'%  ·  ':'')+'May be delayed'
      if(delta)reading.tone=delta>0?mint:'#ff7974'
    }else if(kind==='weather')reading.note=short(String(latest.detail||'').split(' · ').slice(0,2).join(' · '),32)
    else if(Number.isSafeInteger(metric))reading.note=metric.toLocaleString('en-US')+' open issues + PRs'
  }else if(kind==='npm'){
    if(typeof latest.value==='string'&&/^v\d{1,10}\.\d{1,10}\.\d{1,10}$/.test(latest.value)){
      reading.value=short(latest.value,17)
      reading.note='Latest stable tag'
    }
  }else if(kind==='news'&&Number.isSafeInteger(metric)&&metric>=0){
    reading.value=metric+(metric===1?' story':' stories')
    reading.note='Open Watches to read'
  }else if(social&&Number.isSafeInteger(metric)){
    reading.value=metric+(metric===1?' post':' posts')
    reading.note='Open Watches to read'
  }else if(kind==='workspace'&&Number.isSafeInteger(metric)){
    reading.value=metric+(metric===1?' file':' files')
    reading.note='Top-level files only'
  }else if(kind==='brief'){
    reading.value=Number.isSafeInteger(metric)&&metric>0?metric+' to review':'All clear'
    reading.note='Open Watches to review'
  }else if(kind==='pulse'){
    reading.value=short(latest.value)
    reading.note=short(String(latest.detail||'').split(' · ').slice(0,2).join(' · '),32)
  }else if(kind==='codex'){
    reading.value='Ready'
    reading.note='Open Watches to read'
  }else if(kind==='reminder'){
    reading.value=w.unread?'Due':'Checked'
    reading.note='Open Watches to read'
  }
  return reading
}

function radar(c,x,y){
  c.save()
  c.translate(x,y)
  c.scale(1,1.16)
  c.strokeStyle='#197598'
  c.lineWidth=5
  for(const r of [72,142,211]){
    c.beginPath()
    c.arc(0,0,r,0,2*Math.PI)
    c.stroke()
  }
  c.beginPath()
  c.moveTo(0,0)
  c.arc(0,0,210,-1.76,-.55)
  c.fillStyle=gradient(c,-195,-40,'#24cada18','#3adacb8c')
  c.fill()
  c.lineWidth=9
  c.strokeStyle=mint
  c.beginPath()
  c.moveTo(0,0)
  c.lineTo(182,-112)
  c.stroke()
  for(const [u,v] of [[0,0],[115,-93],[-133,77]]){
    c.fillStyle=mint
    c.beginPath()
    c.arc(u,v,15,0,2*Math.PI)
    c.fill()
  }
  c.restore()
}

function trace(c,points,tone){
  const min=Math.min(...points),max=Math.max(...points)
  const top=235,bottom=513,x=961,w=508
  panel(c,x-40,top-48,w+80,bottom-top+96,31,'#03172b')
  c.fillStyle='#183954'
  for(let i=0;i<=4;i++)c.fillRect(x,top+i*(bottom-top)/4,w,4)
  c.beginPath()
  let last
  points.forEach((point,i)=>{
    const y=max===min?(top+bottom)/2:bottom-(point-min)/(max-min)*(bottom-top)
    c.lineTo(x+i*w/(points.length-1),y)
    last=y
  })
  c.strokeStyle=tone
  c.lineWidth=12
  c.lineJoin='round'
  c.stroke()
  c.lineTo(x+w,bottom+20)
  c.lineTo(x,bottom+20)
  c.fillStyle=gradient(c,top,bottom+20,tone+'70',tone+'00')
  c.fill()
  c.fillStyle=white
  c.beginPath()
  c.arc(x+w,last,17,0,2*Math.PI)
  c.fill()
}

function watchBoard(c,row,page,total){
  frame(c,'WATCHES',total?(page+1)+' / '+total:'',true)
  if(!row){
    radar(c,1235,433)
    text(c,'No watches yet',104,310,108,white,'left',848)
    panel(c,104,446,785,141,19,'#124e64')
    text(c,'Assign a watch  ›',496,516,77,mint,'center',712)
    return
  }
  const {label,title,owner,value,note,points,asOf,status,state,count,tone=cyan}=row
  text(c,label.toUpperCase(),92,212,56,cyan)
  text(c,title,88,310,96,white,'left',788)
  text(c,value,84,461,153,gold,'left',788)
  text(c,note,92,593,57,muted,'left',788,700)
  if(points?.length>1)trace(c,points,tone)
  else{
    c.save()
    c.translate(1215,373)
    c.scale(.72,.72)
    radar(c,0,0)
    c.restore()
  }
  text(c,asOf,1215,593,51,muted,'center',558,700)
  panel(c,56,651,1488,94,14,'#143953')
  text(c,owner,92,697,60,white,'left',491)
  text(c,count,790,697,59,muted,'center',375)
  text(c,status,1508,697,63,state,'right',489)
}

function missionReading(tasks,agents,now){
  // Use the same completion window as the CEO briefing, including reopened
  // missions. Only the owner, state and counts belong on the shared wall.
  const {working,queued,permissions,blocked,completed24h}=briefingStats({tasks},now)
  const status=permissions?'Permission':working?'Working':blocked?'Blocked':queued?'Queued':completed24h?'Done':null
  const task=status&&tasks.find(t=>t?.status===status&&(status!=='Done'||briefingStats({tasks:[t]},now).completed24h))
  const owner=task&&short(agents.find(a=>a.id===task.agentId)?.name||'Unassigned',16)
  return {taskId:task?.id,row:{working,queued,permissions,blocked,completed24h,status,owner}}
}

function missionBoard(c,{working,queued,permissions,blocked,completed24h,status,owner}){
  frame(c)
  text(c,'MISSIONS',190,88,78,white,'left',620,950)
  text(c,completed24h+' DONE · 24H',1424,88,72,mint,'right',610)
  const red='#ff8276'
  const columns=[['Running',working,cyan],['Queued',queued,white],['Approval',permissions,gold],['Blocked',blocked,red]]
  columns.forEach(([label,n,color],i)=>{
    const x=248+i*368
    if(i){
      c.fillStyle='#27506f'
      c.fillRect(x-186,197,4,307)
    }
    text(c,String(n),x,302,212,n?color:muted,'center',320,950)
    text(c,label,x,474,76,n?white:muted,'center',335)
  })
  panel(c,56,563,1488,180,14,'#143953')
  const [caption,color]={
    Permission:['Needs approval',gold],Working:['Running',cyan],Blocked:['Blocked',red],Queued:['Queued',white],Done:['Done',mint]
  }[status]||['Open log',cyan]
  text(c,owner||'No active missions',91,650,88,white,'left',727)
  text(c,caption+'  ›',1509,650,82,color,'right',687)
}

export function createScreens(scene,doc=document){
  const w=width*metres,h=height*metres,k=cut*metres
  const outline=new T.Shape([
    [-w/2+k,h/2],[w/2-k,h/2],[w/2,h/2-k],[w/2,-h/2+k],
    [w/2-k,-h/2],[-w/2+k,-h/2],[-w/2,-h/2+k],[-w/2,h/2-k],
  ].map(([x,y])=>new T.Vector2(x,y)))
  const face=new T.ShapeGeometry(outline)
  const {position,uv}=face.attributes
  for(let i=0;i<uv.count;i++)uv.setXY(i,position.getX(i)/w+.5,position.getY(i)/h+.5)
  const housing=new T.ExtrudeGeometry(outline,{depth:.2,bevelSegments:1,bevelThickness:.036,bevelSize:.035})
  housing.translate(0,0,-.25)
  const metal=new T.MeshPhongMaterial({color:0x845738,specular:0xe9b45e,shininess:36})
  const meshes=['finance','trading','it','work'].map(room=>{
    const canvas=doc.createElement('canvas')
    canvas.width=2048
    canvas.height=1024
    const c=canvas.getContext('2d',{alpha:false})
    c.scale(canvas.width/width,canvas.height/height)
    const map=new T.CanvasTexture(canvas)
    map.colorSpace=T.SRGBColorSpace
    map.anisotropy=4
    const mesh=new T.Mesh(face,new T.MeshBasicMaterial({map,toneMapped:false,fog:false}))
    mesh.add(new T.Mesh(housing,metal))
    mesh.userData.room=room
    if(room==='it'){
      // The uninterrupted west wall keeps the HR doorway clear. Suspend the
      // display above head height, behind the racks and their access aisle.
      mesh.position.set(centers.it.x-4.95,4.39,centers.it.z)
      mesh.scale.y=.755
      mesh.rotation.set(-.29,Math.PI/2,0,'YXZ')
    }else if(room==='work'){
      // Keep the north doorway and both aisles clear underneath the display.
      mesh.position.set(centers.work.x,4.50,centers.work.z-4.95)
      mesh.scale.y=.86
      mesh.rotation.x=-.47
    }else{
      mesh.position.set(centers[room].x,3.35,centers[room].z-4.84)
      mesh.rotation.x=-.26
    }
    scene.add(mesh)
    return mesh
  })
  let previous,wasLoading,previousPage=-1,reading=false,first=0
  const [goal,desk,monitor,missions]=meshes.map(mesh=>mesh.material.map)
  const empty=[]
  let watchFirst=0,visiting=false,watchPage=-1,roster,list,displayed
  let taskList,crew,summary,refreshedAt=0
  doc.fonts?.load('900 44px DM').then(()=>{previousPage=watchPage=-1;summary=null},()=>{})
  function update(data,loading,t,camera,focus,following=false,watches=empty,agents=empty,tasks=empty,now=Date.now()){
    for(const mesh of meshes){
      const room=mesh.userData.room
      const axis=room==='it'?'x':'z'
      const wall=centers[room][axis]-5.8
      mesh.visible=camera.position[axis]>focus[axis]&&wall<=focus[axis]+(following?-1.8:3.5)
    }
    const inIT=Math.hypot(centers.it.x-focus.x,centers.it.z-focus.z)<6
    if(inIT&&(!visiting||watches[0]?.id!==list?.[0]?.id))watchFirst=t
    visiting=inIT
    const index=Math.floor((t-watchFirst)/pageSeconds)%Math.max(1,watches.length)
    if(meshes[2].visible&&(watchPage!==index||roster!==agents||list!==watches)){
      meshes[2].userData.watchId=watches[index]?.id
      const row=watchReading(watches[index],agents)
      // Ignore unrelated snapshots for chats, progress and market updates.
      const identity=JSON.stringify([row,index,watches.length])
      if(watchPage<0||identity!==displayed){
        watchBoard(monitor.image.getContext('2d'),row,index,watches.length)
        monitor.needsUpdate=true
        displayed=identity
      }
      roster=agents
      list=watches
      watchPage=index
    }
    // Keep the click target current even when two tasks have identical labels.
    if(meshes[3].visible&&(taskList!==tasks||crew!==agents||Math.abs(now-refreshedAt)>=1000||!summary)){
      const {taskId,row}=missionReading(tasks,agents,now)
      meshes[3].userData.taskId=taskId
      const identity=JSON.stringify(row)
      if(summary!==identity){
        missionBoard(missions.image.getContext('2d'),row)
        missions.needsUpdate=true
        summary=identity
      }
      taskList=tasks
      crew=agents
      refreshedAt=now
    }
    if(!meshes[0].visible&&!meshes[1].visible)return
    const pages=Math.max(1,Math.ceil((data.trades24h?.length||0)/perPage))
    const deskCenter=centers.trading
    const near=Math.hypot(deskCenter.x-focus.x,deskCenter.z-focus.z)<6
    if(near&&!reading)first=t
    reading=near
    const page=Math.floor((t-first)/pageSeconds)%pages
    const changed=previous!==data||wasLoading!==loading||previousPage<0
    if(!changed&&page===previousPage)return
    if(changed){
      finance(goal.image.getContext('2d'),data,loading)
      goal.needsUpdate=true
    }
    trading(desk.image.getContext('2d'),data,loading,page,pages)
    desk.needsUpdate=true
    previous=data
    wasLoading=loading
    previousPage=page
  }
  function dispose(){
    previous=roster=list=taskList=crew=null
    for(const mesh of meshes){
      scene.remove(mesh)
      const {map}=mesh.material
      map.image.width=map.image.height=1
      map.dispose()
      mesh.material.dispose()
    }
    face.dispose()
    housing.dispose()
    metal.dispose()
  }
  return {update,meshes,dispose}
}
