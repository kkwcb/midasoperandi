import * as T from 'three'

// Lofted panels use true dimensions and follow the joint in local space.
// Rings list height, half-width, half-depth and an optional forward offset.
const cache=new Map()
const pow=(x,p)=>Math.sign(x)*Math.abs(x)**p
function pattern(rows,p=.86,n=14){
  const key=rows.join()+':'+p+':'+n
  if(cache.has(key))return cache.get(key)
  const vertices=[],indices=[]
  const geo=new T.BufferGeometry()
  for(const [j,[y,w,d,z=0]] of rows.entries()){
    for(let i=0;i<n;i++){
      const a=2*Math.PI*i/n,k=i+n*j,next=(i+1)%n+n*j
      vertices.push(pow(Math.sin(a),p)*w,y,pow(Math.cos(a),p)*d+z)
      if(j)indices.push(k-n,next-n,k, k,next-n,next)
    }
  }
  const last=(rows.length-1)*n
  for(let i=1;i<n-1;i++)indices.push(0,i+1,i,last,last+i,last+i+1)
  geo.setIndex(indices)
  geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  geo.computeVertexNormals()
  cache.set(key,geo)
  return geo
}

function flap(points){
  const key='lapel'+points.join()
  if(cache.has(key))return cache.get(key)
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(points.flat(),3))
  const [a,b,c]=points
  const forward=(b[0]-a[0])*(c[1]-a[1])>(c[0]-a[0])*(b[1]-a[1])
  const idx=[]
  for(let i=1;i<points.length-1;i++)idx.push(0,...(forward?[i,i+1]:[i+1,i]))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  cache.set(key,geo)
  return geo
}

export function disposeClothes(){
  for(const shape of cache.values())shape.dispose()
  cache.clear()
}

const midnight=0x151827,black=0x090d17,chrome=0xbed2e0,navy=0x233660
const amber=0xf6af3e,red=0xdf2435,white=0xfff2de,aqua=0x3cf3f6
const shade=(c,k)=>new T.Color(c).multiplyScalar(k)

export function wardrobe({part,joint,pelvis,torso,kind,index,style,agent,skin}){
  const spy=kind==='agent',chief=kind==='boss',guard=kind==='guard',robot=style===7
  const strong=style===3,doctor=spy&&style===1,svelte=[0,2,4,6].includes(style)
  const technician=kind==='npc'&&index%3===0
  const jacket=spy&&[1,4,5].includes(style)||chief
  const accent=guard?red:chief?amber:spy?agent.color:technician?0xff902e:[0x398391,0xc99439,0xad5948,0x26788b][index%4]
  const coat=robot?amber:chief||doctor||spy&&style===4?white:guard?navy:style===5&&spy?0x202038:
    strong?0x394058:spy&&style===6?0x593476:accent
  const trim=guard?chrome:robot?amber:spy&&style===6?accent:amber
  const pants=robot?midnight:doctor||guard||style===5?midnight:chief?white:spy?shade(coat,.64):0x222e40
  const width=strong?1.23:svelte?.94:1
  const shoulders=strong?.338:svelte?.247:.276
  const boots=spy&&!jacket||guard||robot||technician
  const piece=(b,c,rows,w=1,d=1,p=.86,n=14)=>part(b,pattern(rows,p,n),c,0,0,0,w,1,d)
  const panel=(b,c,points)=>part(b,flap(points),c,0,0,0,width,1,1)
  const ball=(...args)=>part(args[0],'orb',...args.slice(1))
  const box=(...args)=>part(args[0],'box',...args.slice(1))
  // Tapered tunic, shaped through the waist and shoulder blades.
  piece(pelvis,pants,[[-.096,.115,.11],[-.064,.191,.145],[-.007,.204,.149],[.069,.184,.137]],width)
  piece(torso,coat,[[-.006,.2,.149],[.039,.198,.149],[.122,.178,.128],
    [.211,svelte?.164:.189,.135],[.35,.227,.169,.009],[.418,.243,.169,.009],
    [.46,.244,.14],[.49,.209,.128],[.528,.108,.099]],width,1,.79,18)
  part(torso,'band',skin,0,.551,0,.172,.185,.169)
  part(torso,'band',robot?midnight:guard||chief?red:midnight,0,.525,0,.228,.099,.224)
  part(torso,'band',trim,0,.566,0,.234,.018,.23)
  if(robot){
    piece(torso,midnight,[[.115,.198,.151],[.17,.188,.151],[.235,.203,.156]],width)
    for(let i=0;i<2;i++)part(torso,'band',chrome,0,.159+i*.047,0,.392,.013,.305)
    for(const [c,z,w] of [[black,.173,.2],[trim,.189,.154],[aqua,.202,.112]])ball(torso,c,0,.363,z,w,w,.06)
  }else if(jacket){
    const under=chief?red:style===5?0xc42737:midnight
    panel(torso,under,[[0,.18,.149],[-.144,.476,.14],[0,.537,.123],[.144,.476,.14]])
    panel(torso,under,[[0,.174,.158],[-.091,.449,.19],[.091,.449,.19]])
    for(const i of [-1,1]){
      const lapel=chief?0xffcd74:style===5?0x404864:shade(accent,.65)
      panel(torso,lapel,[[i*.009,.182,.164],[i*.081,.481,.168],[i*.112,.522,.108],[i*.183,.452,.142]])
      panel(torso,coat,[[i*.014,.205,.172],[i*.08,.482,.183],[i*.175,.419,.173]])
      panel(torso,coat,[[i*.006,.194,.17],[i*.105,.421,.187],[i*.17,.36,.163]])
      if(chief||style===5){
        for(let j=0;j<2;j++)ball(torso,trim,i*.067,.135+j*.066,.145,.028,.028,.027)
      }
      if(doctor)box(torso,accent,i*.134,.22,.128,.076,.018,.02,0,i*.38)
    }
    box(torso,trim,-.131,.36,.176,.061,.026,.018,0,-.14)
    if(chief)ball(torso,red,-.153,.376,.164,.074,.071,.053)
  }else{
    if(strong){
      piece(torso,midnight,[[.173,.201,.148],[.272,.237,.185],[.442,.237,.189],[.471,.19,.154]],width,1,.58)
      for(let j=0;j<3;j++)box(torso,navy,0,.254+j*.074,.192,.432,.042,.028)
      for(const i of [-1,1]){
        box(torso,0x364668,i*.189,.379,.186,.075,.243,.04,0,.19*i,-.21*i)
        box(torso,accent,i*.182,.401,.212,.069,.043,.027)
        box(torso,black,i*.199,.367,-.157,.065,.274,.06,0,0,-.19*i)
      }
      box(torso,0x293553,0,.293,-.177,.33,.247,.094)
      box(torso,accent,0,.326,-.229,.251,.05,.016)
      box(torso,trim,.089,.34,.212,.069,.045,.018)
      if(guard){
        // Vest radio with a push-to-talk switch, speaker grille and aerial.
        box(torso,black,-.17,.351,.233,.136,.204,.075)
        box(torso,0x3c4a63,-.17,.351,.274,.113,.176,.022)
        for(let j=0;j<3;j++)box(torso,black,-.17,.315+.022*j,.288,.081,.013,.009)
        box(torso,amber,-.17,.405,.289,.084,.028,.012)
        box(torso,red,-.237,.36,.236,.019,.057,.049)
        part(torso,'band',black,-.213,.511,.234,.021,.161,.021)
        ball(torso,red,-.213,.592,.234,.033,.041,.033)
      }
    }else{
      box(torso,midnight,0,.347,.179,.024,.26,.02)
      box(torso,trim,0,.419,.195,.032,.043,.021)
      for(const i of [-1,1]){
        panel(torso,shade(coat,.58),[[i*.025,.26,.164],[i*.078,.45,.181],[i*.205,.451,.102],[i*.175,.38,.142]])
        box(torso,trim,i*.2,.484,0,.132,.03,.213,0,0,-i*.255)
        if(technician){
          box(torso,white,i*.13,.348,.156,.043,.195,.02,0,i*.32,-i*.28)
          box(torso,white,i*.13,.349,-.139,.045,.19,.023,0,-i*.32,-i*.28)
        }
      }
      if(spy&&(style===2||style===6)){
        box(torso,midnight,-.025,.337,-.154,.07,.43,.036,0,0,-.82)
        box(torso,0x252536,-.169,.282,-.133,.111,.204,.092,0,-.4,.16)
        for(const x of [-.19,-.15])box(torso,trim,x,.308,-.184,.024,.101,.021)
      }
    }
  }
  piece(torso,midnight,[[.035,.206,.155],[.048,.208,.156],[.117,.199,.15],[.123,.193,.147]],width,1,.72)
  box(torso,trim,0,.079,.163,.112,.076,.035)
  box(torso,black,0,.079,.186,.063,.04,.016)
  if(boots)for(const i of [-1,1]){
    box(torso,0x20273b,width*i*.182,.065,.096,.088,.123,.096,0,i*.54)
    box(torso,trim,width*i*.187,.081,.146,.037,.017,.016,0,i*.54)
  }
  const limbs=[]
  for(const side of [-1,1]){
    const arm=joint(torso,side*shoulders,.445,0),elbow=joint(arm,0,-.256,0)
    const leg=joint(pelvis,side*(strong?.135:.108),-.007,0),knee=joint(leg,0,-.287,0)
    const ax=strong?1.28:svelte?.9:1
    const sleeve=guard?navy:coat
    const glove=spy&&!doctor||guard||technician||robot?midnight:skin
    piece(arm,sleeve,[[-.269,.067,.071],[-.216,.082,.09],[-.158,.091,.096],
      [-.084,.096,.101],[-.007,.098,.111],[.051,.074,.088],[.071,.034,.049]],ax,ax,.92,12)
    if(strong||robot){
      piece(arm,robot?amber:0x243456,[[-.108,.102,.116],[-.08,.113,.123],[.014,.109,.127],
        [.063,.085,.094],[.082,.051,.052]],ax,ax,.76,12)
      box(arm,accent,side*.11*ax,-.035,0,.019,.104,.129,0,0,-side*.034)
      box(arm,trim,side*.121*ax,-.031,0,.01,.038,.052,0,0,Math.PI*.25)
    }
    ball(elbow,sleeve,0,0,0,.143*ax,.142,.158*ax)
    piece(elbow,robot?amber:sleeve,[[-.221,.064,.071],[-.18,.074,.08],[-.078,.091,.094],[-.015,.08,.083],[.034,.052,.053]],ax,ax,.87,12)
    if(boots)part(elbow,'band',midnight,0,-.171,0,.161*ax,.115,.174*ax)
    part(elbow,'band',guard?red:trim,0,-.183,0,.168*ax,.028,.177*ax)
    if(side===-1&&spy){
      box(elbow,black,-.086*ax,-.156,0,.025,.086,.1)
      box(elbow,aqua,-.101*ax,-.157,0,.015,.052,.07)
    }
    // A separate grip pivot lets a glove meet the dragged agent's sleeve.
    const hand=joint(elbow,0,-.257,0)
    hand.name=side<0?'leftWrist':'rightWrist'
    ball(hand,glove,0,-.004,0,.14*ax,.153,.158*ax)
    for(let j=0;j<3;j++)ball(hand,glove,-side*.017,-.052,.052-j*.05,.107*ax,.08,.053)
    ball(hand,glove,-side*.044,-.004,.062,.07,.095,.069,.18,.23*side)
    const lx=strong?1.19:svelte?.92:1
    piece(leg,pants,[[-.293,.078,.079],[-.24,.088,.093],[-.146,.102,.115],
      [-.037,.116,.122],[.035,.089,.108]],lx,1,.92,12)
    if(doctor){
      piece(leg,white,[[-.218,.132,.15],[-.20,.132,.15],[-.02,.116,.147],[.02,.113,.13]],1,1,.64)
      box(leg,shade(white,.72),side*.125,-.135,-.023,.027,.103,.11)
    }
    if(strong||spy&&style===6){
      box(leg,midnight,side*.115*lx,-.134,.011,.084,.154,.154)
      box(leg,trim,side*.159*lx,-.092,.01,.012,.018,.12)
    }
    ball(knee,pants,0,0,0,.161*lx,.151,.169)
    piece(knee,boots?midnight:pants,[[-.274,.083,.094],[-.216,.075,.08],[-.139,.078,.088],
      [-.089,.093,.096],[-.016,.084,.085],[.018,.061,.068]],lx,1,.86,12)
    if(boots){
      part(knee,'band',robot?amber:shade(coat,.8),0,-.06,0,.205*lx,.045,.218)
      if(guard)box(knee,0x3c4a63,0,-.021,.094,.144,.121,.034)
    }
    const shoe=joint(knee,0,-.24,0)
    shoe.name=side<0?'leftBoot':'rightBoot'
    piece(shoe,robot?amber:black,[[-.108,.107,.168,.06],[-.072,.108,.168,.06],[-.034,.099,.145,.049],[.01,.086,.086,0],[.035,.073,.079,0]],lx,1,.62,12)
    piece(shoe,0x262937,[[-.128,.106,.169,.061],[-.113,.111,.176,.061],[-.091,.109,.172,.06]],lx,1,.62,12)
    limbs.push({side,arm,elbow,hand,leg,knee,shoe})
  }
  return limbs
}
