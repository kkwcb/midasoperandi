import * as T from 'three'

// The profile points below use millimetres in head space, with +Z forward.
// All shapes are indexed and copied into the character's single skin at bind.
const {PI,sin,cos}=Math
const black=0x101123,ink=0x08081a,navy=0x24314f,gold=0xffb530,brass=0xb66915
const pearl=0xfff4de,cyan=0x57ffff,red=0xe91c32
const sides=[-1,1]
const saved=new Map()
const v=(...p)=>new T.Vector3(...p)
const power=(x,k)=>Math.sign(x)*Math.pow(Math.abs(x),k)

function cached(name,make){
  if(!saved.has(name)) saved.set(name,make())
  return saved.get(name)
}
export function disposeHeads(){
  for(const geo of saved.values())geo.dispose()
  saved.clear()
}

function surface(count,sides,rim){
  const positions=[],index=[]
  for(let i=0;i<count;i++){
    const vertex=rim(i)
    for(let j=0;j<sides;j++){
      const p=vertex(j*2*PI/sides)
      positions.push(p.x,p.y,p.z)
      if(i===0)continue
      const a=(i-1)*sides+j,b=(i-1)*sides+(j+1)%sides
      index.push(a,b,a+sides,b,b+sides,a+sides)
    }
  }
  // End caps are useful on flat visors, the fringe and the chin.
  const last=(count-1)*sides
  for(let j=1;j<sides-1;j++)index.push(0,j+1,j,last,last+j,last+j+1)
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geo.setIndex(index)
  geo.computeVertexNormals()
  return geo
}

// Horizontal cross sections [height, half-width, back, front, roundness].
// The character's jaw, cheekbones and brow share one uninterrupted surface.
function sculpt(rows,n=18){
  return cached('s'+n+':'+rows,()=>surface(rows.length,n,i=>{
    const [y,x,b,f,k=1]=rows[i]
    return a=>v(x*power(sin(a),k),y,(f+b)/2+(f-b)*.5*power(cos(a),k))
  }))
}

// Tapered locks, brows, straps and ear loops. Transport an elliptical section
// along each centreline so the tip can curl back over itself without flipping.
function sweep(path,n=7){
  return cached('p'+n+':'+path,()=>{
    const curve=new T.CatmullRomCurve3(path.map(([x,y,z])=>v(x,y,z)))
    const steps=(n>=9?3:2)*(path.length-1)
    let across
    return surface(steps+1,n,i=>{
      const p=curve.getPoint(i/steps),t=curve.getTangent(i/steps)
      if(!across) across=t.clone().cross(Math.abs(t.z)>.91?v(0,1,0):v(0,0,1))
      across.addScaledVector(t,-across.dot(t)).normalize()
      const normal=across.clone().cross(t)
      const u=(path.length-1)*i/steps
      const a=path[Math.floor(u)],b=path[Math.ceil(u)],f=u%1
      const w=a[3]*(1-f)+b[3]*f,h=(a[4]??a[3])*(1-f)+(b[4]??b[3])*f
      return r=>p.clone().addScaledVector(across,w*sin(r)).addScaledVector(normal,h*cos(r))
    })
  })
}

const skinShade=(base,k)=>new T.Color(base).multiplyScalar(k)
const lockColors=[
  [0x790f28,0xde152e,0xff4839],[0x10101d,0x272439,0x42374b],
  [0xac7353,0xffd9a2,0xfff1d2],[0x100e1b,0x18152a,0x252036],
  [0x080918,0x171729,0x343248],[0x968496,0xece4d6,0xfff8df],
  [0x421459,0x86288b,0xc655bd]
]

function hairstyle({shape,stroke,orb,box},style,chief){
  const [low,mid,high]=lockColors[style]
  const lock=(c,p)=>stroke(c,p,9)
  if(style===3)return
  // Give each cut a continuous scalp beneath the overlapping swept locks.
  const long=style===0||style===6
  shape(low,[[-166,105,-214,-56],[-78,220,-276,-41],[22,275,-274,20],
    [109,274,-256,127],[186,262,-224,189],[265,212,-176,176],[319,123,-104,109],[340,15,-19,30]])
  if(long){
    const wave=style===6
    shape(mid,[[-191,159,-247,-93],[-168,269,-292,-47],[-92,318,-305,-27],
      [61,304,-305,38],[197,272,-257,110],[287,206,-187,163],[333,133,-127,142],[357,27,-32,50]])
    for(const s of sides){
      lock(low,[[s*67,313,-107,1],[s*130,185,-237,5],[s*158,33,-266,5],[s*172,-106,-264,4],[s*141,-185,-200,1]])
      lock(mid,[[s*104,220,-184,11],[s*170,161,-195,60],[s*235,0,-119,87],[s*225,-108,-121,46],[s*132,-167,-151,8]])
      lock(mid,[[s*79,300,-17,26],[s*224,206,51,87],[s*280,-17,17,72],[s*253,-118,10,62],[s*144,-193,-31,2]])
      lock(low,[[s*126,301,-97,3],[s*259,194,-116,41],[s*333,-25,-109,36],[s*309,-114,-68,22],[s*241,-172,-56,1]])
      if(wave)lock(mid,[[s*149,230,-117,7],[s*267,136,-173,83],[s*315,9,-142,90],[s*275,-69,-124,73],[s*332,-161,-98,60],[s*205,-259,-62,1]])
    }
    lock(mid,[[111,231,75,13],[102,260,155,59],[-6,255,217,91,64],[-152,145,228,85,70],[-222,32,161,70,69],[-222,-96,145,43],[-157,-180,70,3]])
    lock(mid,[[17,297,128,31],[-116,272,149,82],[-241,135,121,78],[-273,21,112,63],[-211,-105,123,22]])
    lock(mid,[[95,204,112,7],[166,253,118,51],[228,175,115,43],[272,67,72,31],[248,11,55,3]])
    lock(high,[[116,306,184,1],[52,311,243,13],[-64,262,284,11],[-148,200,283,3]])
    lock(low,[[95,264,225,1],[20,266,288,6],[-93,212,297,5],[-175,105,284,1]])
    if(wave){
      lock(mid,[[149,257,96,3],[105,324,114,68],[-12,324,97,68],[-201,219,133,70],[-291,169,98,61],[-339,42,39,3]])
      lock(mid,[[-139,159,206,6],[-235,93,185,65],[-264,-9,165,72],[-211,-136,202,64],[-244,-228,169,48],[-321,-219,126,2]])
      lock(high,[[-205,125,241,1],[-274,-4,238,12],[-237,-88,262,8],[-223,-146,261,1]])
      lock(mid,[[103,220,124,5],[236,205,126,56],[312,125,43,63],[308,-7,40,4]])
      lock(high,[[160,251,145,1],[255,224,132,9],[312,159,87,2]])
    }
  }else if(style===1){
    for(const s of sides){
      lock(mid,[[s*127,248,14,12],[s*243,188,36,64],[s*292,71,-24,55],[s*257,-7,-62,34],[s*187,-69,-86,6]])
      lock(mid,[[s*156,192,-84,9],[s*245,121,-104,64],[s*268,-11,-129,65],[s*193,-123,-96,3]])
    }
    lock(mid,[[164,224,89,4],[116,301,81,72],[-30,311,136,78],[-167,218,173,94],[-240,164,111,63],[-326,218,54,2]])
    lock(mid,[[112,245,204,4],[84,323,203,54],[-4,318,232,69],[-97,214,233,53],[-208,169,191,4]])
    lock(mid,[[115,179,124,1],[164,241,186,54],[243,196,140,51],[248,46,87,4]])
    lock(high,[[86,377,176,2],[-20,354,281,11],[-112,233,280,7],[-168,200,244,1]])
  }else if(style===4){
    // Straight fringe, tucked sides, high tied tail.
    shape(mid,[[114,262,-220,258,.74],[135,270,-219,258,.76],[183,269,-215,234,.81],
      [258,219,-167,184],[310,138,-113,110],[344,32,-24,42]])
    for(let k=-2;k<=2;k++)lock(high,[[k*36,313,69,1],[k*74,215,205-Math.abs(k)*19,5],[k*83,121,258-Math.abs(k)*23,1]])
    orb(gold,0,241,-213,205,184,164)
    lock(mid,[[0,245,-225,42],[0,314,-300,98],[0,231,-381,107],[0,35,-416,103],[0,-163,-413,66],[0,-300,-372,7]])
    lock(high,[[18,343,-342,2],[98,253,-372,8],[97,141,-404,11],[51,-170,-423,1]])
  }else{
    const curls=style===2
    // Tapered temple fade with layered opposing comb lines.
    shape(curls?0x372430:low,[[-107,169,-248,-108],[2,263,-256,-12],[114,271,-238,119],[176,251,-189,177],[242,148,-112,97]])
    shape(mid,[[109,195,-246,97],[177,255,-247,205],[245,245,-225,226],[308,218,-180,173],[345,122,-89,84],[358,24,-25,28]])
    for(const s of sides)lock(mid,[[s*130,313,-93,31],[s*200,258,-92,51],[s*241,209,-89,44],[s*255,142,-90,2]])
    for(let i=0;i<4;i++){
      const x=187-i*86
      lock(i%2?mid:high,[[x-61,193,159,4],[x,224,156,54],[x+4,294,77,76],[x-46,307,-95,70],[x-76,214,-180,40],[x-82,125,-169,1]])
    }
    lock(high,[[199,149,149,5],[142,254,184,62],[11,306,176,79],[-136,263,192,70],[-237,236,81,50],[-296,269,48,4]])
    lock(mid,[[179,153,168,1],[42,205,250,29],[-137,197,232,41],[-270,178,116,8]])
    lock(high,[[-49,287,103,2],[-165,255,146,66],[-230,164,115,63],[-207,20,114,4]])
    if(curls){
      lock(mid,[[101,263,174,2],[-20,294,221,56],[-132,230,255,72],[-148,124,261,53],[-117,75,240,2]])
      lock(high,[[-134,322,145,3],[-242,262,155,76],[-275,136,162,85],[-227,48,161,58],[-289,32,72,1]])
      lock(high,[[51,285,259,3],[-63,293,282,33],[-160,199,297,21],[-160,101,275,1]])
    }
    if(chief){
      shape(gold,[[299,173,-145,145],[311,188,-156,156],[361,183,-154,154],[367,178,-143,143]],14)
      for(let i=0;i<7;i++){
        const angle=i*2*PI/7,x=166*sin(angle),z=136*cos(angle)
        box('point',gold,x,398,z,144,144,117,.21*cos(angle),0,-.21*sin(angle))
        orb(gold,x*1.07,464,z*1.07,36,36,36)
      }
      orb(red,0,350,152,64,73,29)
    }
  }
}

export function createHead({head,part,joint,style,skin,spy,chief,guard,index,kind,robot,heavy}){
  const box=(type,c,x,y,z,w,h,d,rx=0,ry=0,rz=0,b=head)=>part(b,type,c,x*.001,y*.001,z*.001,w*.001,h*.001,d*.001,rx,ry,rz)
  const orb=(c,...args)=>box('orb',c,...args)
  const form=(geo,c,b=head)=>box(geo,c,0,0,0,1,1,1,0,0,0,b)
  const shape=(c,rows,n)=>form(sculpt(rows,n),c)
  const stroke=(c,points,n,b)=>form(sweep(points,n),c,b)
  const eyes=[],brows=[]
  let lips
  const actor={eyes,brows,style,guard,staff:kind==='npc'}
  if(robot){
    shape(gold,[[-225,41,-66,82],[-197,164,-187,150],[-123,254,-219,215],[-30,292,-251,236],
      [108,275,-218,215],[187,225,-162,172],[245,123,-119,108],[259,24,-21,26]])
    shape(ink,[[-131,112,133,254,.69],[-107,204,118,273,.69],[-47,241,78,291,.67],
      [58,244,98,293,.65],[129,215,112,269,.67],[151,125,133,243,.73]])
    for(const s of sides){
      box('band',brass,s*273,0,0,255,76,249,0,0,PI/2)
      box('band',gold,s*307,0,0,182,34,182,0,0,PI/2)
      box('band',navy,s*329,0,0,90,15,90,0,0,PI/2)
      const eye=joint(head,.102*s,.009,.285)
      eyes.push(eye)
      orb(cyan,0,0,2,73,146,39,0,s*.24,0,eye)
      orb(pearl,0,31,18,35,49,16,0,s*.24,0,eye)
    }
    box('band',gold,184,255,-16,26,224,26,0,0,-.54)
    orb(red,242,354,-16,66,66,66)
    stroke(0x487188,[[-178,102,247,1],[-107,125,262,4],[38,126,268,3],[93,122,269,1]],5)
    return actor
  }
  const femme=[0,2,4,6].includes(style)
  const cheek=skinShade(skin,.69)
  const brow=femme?0x311422:0x181222
  shape(skin,[[-217,51,-27,128],[-197,111,-109,173,.9],[-144,heavy?219:femme?156:187,-164,202,.81],
    [-69,heavy?244:213,-203,218,.89],[-22,247,-215,229,.9],[31,251,-222,220,.91],
    [82,254,-226,226,.9],[157,237,-212,197],[215,195,-191,163],[262,109,-112,96],[274,12,-13,14]],22)
  // Small planar nose with a warm underside, cheek and ear details.
  shape(skin,[[-56,12,214,239],[-45,33,204,264],[-23,29,203,heavy?288:274],[2,21,204,250],[62,14,197,226]],9)
  stroke(cheek,[[-24,-45,251,2],[0,-49,259,5],[27,-43,249,2]],5)
  for(const s of sides){
    orb(skin,s*245,-15,-8,85,118,85,0,s*.4,-s*.16)
    orb(cheek,s*263,-14,16,43,64,35,0,s*.38)
    if(femme&&spy){
      const hoop=style===2||style===4
      if(hoop)box('hoop',gold,s*265,-113,14,109,137,105,0,s*.59)
      orb(gold,s*258,-58,22,49,41,43)
      if(!hoop)orb(style===0?red:0xf7b4ea,s*260,-91,24,34,53,36)
      if(style===6)orb(gold,s*278,-29,13,26,24,23)
    }
    if(guard)continue
    const eye=joint(head,.102*s,.018,.205)
    eyes.push(eye)
    const yaw=s*.365, cant=s*(femme?.142:heavy?-.239:.035)
    orb(pearl,0,0,0,femme?139:128,style===1?87:femme?62:66,42,0,yaw,cant,eye)
    orb(ink,-2*s,2,17,femme?59:54,style===1?76:56,32,0,yaw,0,eye)
    orb(0xfffdf6,-8,14,33,18,18,9,0,yaw,0,eye)
    stroke(ink,[[-53*s,femme?-6:12,22,2],[-12*s,26,19,8],[37*s,femme?34:22,5,11],[s*(femme?90:66),femme?45:2,-26,1]],6,eye)
    const arch=joint(head,s*.103,.1,.211)
    brows.push(arch)
    stroke(brow,[[-72*s,heavy?-25:-9,16,5],[-45*s,heavy?-20:-3,13,femme?10:17],
      [26*s,heavy?4:21,-11,femme?13:19],[68*s,heavy?14:19,-37,9],[85*s,heavy?16:6,-56,1]],6,arch)
    if(style===1||chief){
      box('hoop',black,s*106,24,238,198,169,106,0,s*.21)
      stroke(black,[[s*189,36,215,12],[s*229,48,152,10],[s*255,29,7,9]],6)
      if(s===1)box('box',black,0,43,258,43,14,11)
    }
  }
  if(heavy){
    shape(black,[[-225,82,-52,142,.72],[-193,173,-89,195,.72],[-151,226,-109,228,.78],
      [-97,234,-124,239,.81],[-63,176,-92,224]])
    for(const s of sides){
      stroke(0x1d1623,[[s*5,-62,237,9],[s*47,-68,233,22],[s*110,-93,219,20],[s*165,-114,193,2]])
      stroke(black,[[s*155,-155,182,10],[s*210,-99,97,49],[s*231,-35,30,27],[s*233,44,16,2]])
    }
  }
  lips=joint(head,0,-.105,heavy?.243:.214)
  const lipColor=style===6?0x681855:femme?0xb61a3a:0x612322
  orb(lipColor,0,-1,2,femme?126:111,femme?33:23,20,0,0,heavy?0:.065,lips)
  orb(0x350e1e,0,1,10,98,12,11,0,0,heavy?0:.062,lips)
  stroke(lipColor,[[-46,0,5,4],[3,0,9,7],[53,heavy?-2:7,2,6],[75,heavy?-11:21,-9,1]],6,lips)
  actor.lips=lips
  if(spy){
    // A second mouth pose opens from the jaw for a startled vocalization.
    const mouth=joint(head,0,-.108,heavy?.244:.214)
    orb(lipColor,0,0,0,132,110,27,0,0,0,mouth)
    orb(0x250d1c,0,0,8,121,97,21,0,0,0,mouth)
    orb(pearl,0,31,16,90,24,11,0,0,0,mouth)
    orb(0xe74c61,0,-23,19,71,28,10,0,0,0,mouth)
    actor.mouth=mouth
  }
  if(kind==='npc'){
    // The crew wear short cuts that tuck under their helmets and headsets.
    if(style!==3){
      const tint=[0x69312e,0x171929,0x392229,0x725046,0x99281e][index%5]
      shape(tint,[[-123,147,-242,-92],[-24,243,-269,-17],[40,261,-256,89],[107,268,-240,157],
        [157,244,-230,222],[205,223,-193,198],[281,129,-133,88],[303,45,-55,39]])
      if(index%3!==0){
        stroke(tint,[[134,154,136,15],[95,208,156,53],[-32,201,186,71],[-164,155,163,62],[-226,65,80,8]],8)
        if(femme)orb(tint,0,121,-224,312,278,199)
      }
    }
  }else hairstyle({shape,stroke,orb,box},style,chief)
  if(style===5&&spy){
    orb(black,107,25,229,176,162,55,0,.31)
    stroke(black,[[64,82,223,15],[-54,133,233,12],[-175,187,174,11],[-222,196,115,3]],7)
    stroke(black,[[150,64,212,13],[227,109,138,13],[261,104,19,6]],7)
    stroke(navy,[[57,73,254,1],[89,84,257,6],[141,71,245,1]],6)
  }
  if(guard){
    shape(black,[[-34,164,144,239,.62],[-5,223,114,253,.52],[71,230,129,256,.56],[88,168,147,241,.66]])
    for(const s of sides){
      stroke(0x374568,[[24*s,27,253,3],[77*s,34,255,15],[168*s,49,227,15],[216*s,58,196,3]],6)
      stroke(red,[[40*s,28,266,4],[110*s,37,269,11],[176*s,47,239,2]],5)
      box('band',ink,s*263,-1,1,133,58,151,0,0,PI/2)
    }
    shape(navy,[[115,256,-237,227],[143,269,-233,230],[208,313,-269,270],[265,316,-255,296],
      [302,271,-208,231],[315,43,-56,85]])
    shape(ink,[[112,272,-241,234],[173,283,-251,250],[184,281,-244,249]])
    shape(gold,[[168,284,-252,252],[182,284,-252,252]])
    orb(ink,0,108,211,562,54,351,.118)
    box('crystal',gold,0,230,301,111,118,53)
    box('crystal',red,0,230,328,43,49,28)
    stroke(black,[[275,-6,18,9],[265,-37,146,8],[161,-77,224,8],[84,-83,257,8]],6)
    orb(ink,77,-83,257,70,45,36)
  }else if(kind==='npc'){
    if(index%3===0){
      shape(0xffa817,[[176,315,-293,289],[251,313,-288,265],[333,239,-225,213],[386,84,-91,87]])
      box('band',gold,0,175,20,700,53,725)
      stroke(gold,[[0,176,283,24],[0,316,223,22],[0,394,35,22],[0,338,-202,21],[0,193,-305,18]],7)
    }else{
      stroke(navy,[[-306,35,-14,24],[-274,185,-8,24],[-155,294,0,22],[0,333,0,21],
        [155,294,0,22],[274,185,-8,24],[306,35,-14,24]],8)
      for(const s of sides){
        box('band',ink,s*348,22,18,152,19,159,0,0,PI/2)
        box('band',cyan,s*359,22,18,79,9,80,0,0,PI/2)
      }
      for(const s of sides)box('band',navy,s*293,22,18,194,113,196,0,0,PI/2)
      stroke(ink,[[286,12,21,14],[270,-27,151,9],[156,-72,216,8]],6)
      orb(ink,156,-72,216,65,42,53)
    }
  }
  return actor
}

export function poseHead(face,t,{action}={}){
  const panic=action==='seized'||action==='flail'
  const blink=action==='portrait'?1:Math.min(1,Math.abs(((t+1.81+face.style*.71)%3.75)-1.1)*13)
  for(const eye of face.eyes)eye.scale.y=panic?1.19:Math.max(.075,blink)
  for(const [i,brow] of face.brows.entries()){
    const relaxed=face.style===1||face.style===5||face.staff
    brow.position.y=panic?.114+.004*sin(t*16):.095+(i===0&&face.style%2===0?.006:0)+.003*sin(t*2.3)
    brow.rotation.z=(i===0?1:-1)*(panic?.39:relaxed?.14:.045)
  }
  if(face.mouth){
    face.lips.scale.setScalar(panic?.0001:1)
    const open=action==='flail'?1:.72
    if(panic)face.mouth.scale.set(1,open+.15*sin(t*15.22),1)
    else face.mouth.scale.setScalar(.0001)
  }
}
