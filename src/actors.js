import * as T from 'three'
import {createHead,poseHead,disposeHeads} from './heads.js'
import {wardrobe,disposeClothes} from './tailoring.js'

const {sin,cos,PI}=Math
const {lerp,smoothstep,clamp}=T.MathUtils
const black=0x111325, navy=0x334064, ivory=0xfff2d6, red=0xec283d
const mint=0x46ffd7, ink=0x08081b, blood=0xbd0021
const skinTones=[0xf29a64,0xcb7743,0x8c4427,0x914727,0xf8b877,0xf9ac7a,0xe88e61,black]

// The mesh is built in its bind pose. Each rigid piece references one joint,
// so even a fully articulated operative with hair, glasses and cuffs costs
// one opaque draw call. Source primitives are shared by all of the rigs.
function builder(shapes,material) {
  const bones=[],origin=[],vertices=[],normals=[],colors=[],joints=[],weights=[],indices=[]
  const matrix=new T.Matrix4(),normal=new T.Matrix3(),v=new T.Vector3(),rot=new T.Euler(),q=new T.Quaternion(),scale=new T.Vector3()
  const group=new T.Group()
  function joint(parent,x=0,y=0,z=0){
    const bone=new T.Bone()
    bone.position.set(x,y,z)
    if(parent)parent.add(bone)
    bone.index=bones.length
    bones.push(bone)
    origin.push(bone.position.clone().add(parent?origin[parent.index]:v.set(0,0,0)))
    return bone
  }
  function part(bone,type,color,x,y,z,w,h,d,rx=0,ry=0,rz=0) {
    const source=type.isBufferGeometry?type:shapes[type],{position,normal:n}=source.attributes,base=vertices.length/3
    const c=new T.Color(color)
    matrix.compose(v.set(x,y,z).add(origin[bone.index]),q.setFromEuler(rot.set(rx,ry,rz,'YXZ')),scale.set(w,h,d))
    normal.getNormalMatrix(matrix)
    for(let i=0;i<position.count;i++){
      v.fromBufferAttribute(position,i).applyMatrix4(matrix)
      vertices.push(v.x,v.y,v.z)
      v.fromBufferAttribute(n,i).applyNormalMatrix(normal)
      normals.push(v.x,v.y,v.z)
      colors.push(c.r,c.g,c.b)
      joints.push(bone.index,0,0,0)
      weights.push(1,0,0,0)
    }
    const idx=source.index
    for(let i=0;i<(idx?.count??position.count);i++)indices.push(base+(idx?idx.getX(i):i))
  }
  function finish(radius,center=0) {
    const geo=new T.BufferGeometry()
    geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
    geo.setAttribute('normal',new T.Float32BufferAttribute(normals,3))
    geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    geo.setAttribute('skinIndex',new T.Uint16BufferAttribute(joints,4))
    geo.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4))
    geo.setIndex(indices)
    const mesh=new T.SkinnedMesh(geo,material)
    for(const bone of bones) if(!bone.parent)mesh.add(bone)
    mesh.bind(new T.Skeleton(bones))
    // Include outstretched limbs and animated markers at the limit of their travel.
    mesh.boundingSphere=new T.Sphere(new T.Vector3(0,center,0),radius)
    mesh.castShadow=true
    group.add(mesh)
    return mesh
  }
  return {group,joint,part,finish}
}

function operative(make,agent,kind,index,shadow,halo){
  const {group,joint,part,finish}=make()
  const spy=kind==='agent', chief=kind==='boss', guard=kind==='guard'
  const style=chief?5:guard?3:spy&&/^[0-7]$/.test(agent?.avatar)?+agent.avatar:(index*5+1)%8
  const robot=style===7, heavy=style===3
  const skin=skinTones[style]
  const pelvis=joint(null,0,.665,0),torso=joint(pelvis),head=joint(torso,0,.731,0)
  const limbs=wardrobe({part,joint,pelvis,torso,kind,index,style,agent,skin})
  const face=createHead({head,part,joint,style,skin,spy,chief,guard,index,kind,robot,heavy})
  const marker=spy?joint(null,0,2.13,0):null
  let alarm,signal,voice
  if(guard){
    head.name='guardHead'
    signal=joint(null,0,2.13,0)
    signal.name='radioSignal'
    const glow=new T.Color(0xffbc30).multiplyScalar(2.8)
    part(signal,'orb',glow,0,0,0,.172,.172,.172)
    for(const angle of [0,PI])for(const radius of [.198,.344])
      part(signal,'wave',glow,0,0,0,radius,radius,.24,0,0,angle)
  }
  if(marker){
    part(marker,'crystal',new T.Color(mint).multiplyScalar(1.8),0,0,0,.411,.532,.411)
    part(marker,'crystal',new T.Color(0xa1ffed).multiplyScalar(1.6),0,.093,0,.303,.319,.303,0,.37)
    voice=joint(null,0,2.13,0)
    part(voice,'crystal',new T.Color(0xffb72e).multiplyScalar(1.8),0,0,0,.55,.68,.55)
    part(voice,'crystal',new T.Color(0xfff5a5).multiplyScalar(1.9),0,.112,0,.434,.45,.434,0,.37)
    alarm=joint(null,0,2.13,0)
    part(alarm,'crystal',new T.Color(red).multiplyScalar(1.8),0,0,0,.519,.61,.519)
    part(alarm,'crystal',new T.Color(0xffaa75).multiplyScalar(1.7),0,.103,0,.347,.375,.347,0,.37)
  }
  const mesh=finish(1.61,1.07)
  const shade=new T.Mesh(shadow.geometry,shadow.material)
  shade.position.y=.019
  group.add(shade)
  let focus,aura
  if(spy){
    focus=new T.Mesh(halo.geometry,halo.selected)
    focus.position.y=.029
    group.add(focus)
    aura=new T.Mesh(halo.aura,halo.mint)
    group.add(aura)
  }
  return {group,mesh,style,kind,pelvis,torso,head,face,limbs,marker,voice,alarm,signal,shade,focus,aura,innerSide:guard?(index?-1:1):0,phase:index*1.831}
}

// Two-link arm solution in the torso frame. Both actors can aim for a
// common grip on a moving route without scaling a limb or stretching a wrist.
const down=new T.Vector3(0,-1,0),earpiece=new T.Vector3()
const goal=new T.Vector3(),pole=new T.Vector3(),wrist=new T.Vector3(),elbowAxis=new T.Vector3()
const upper=new T.Quaternion(),lower=new T.Quaternion(),inverse=new T.Quaternion()
function reach(unit,limb,x,y,z,bendX,bendY,bendZ,weight=1){
  const {pelvis,torso}=unit
  const {arm,elbow,hand}=limb
  inverse.multiplyQuaternions(pelvis.quaternion,torso.quaternion).invert()
  goal.set(x,y,z).sub(pelvis.position).applyQuaternion(inverse).sub(arm.position)
  const a=-elbow.position.y,b=-hand.position.y
  const d=clamp(goal.length(),.055,a+b-.0002)
  goal.normalize()
  const along=(d*d+a*a-b*b)/(2*d)
  pole.set(bendX,bendY,bendZ).applyQuaternion(inverse)
  pole.addScaledVector(goal,-pole.dot(goal)).normalize()
  elbowAxis.copy(goal).multiplyScalar(along).addScaledVector(pole,Math.sqrt(Math.max(0,a*a-along*along)))
  wrist.copy(goal).multiplyScalar(d).sub(elbowAxis).normalize()
  upper.setFromUnitVectors(down,elbowAxis.normalize())
  wrist.applyQuaternion(inverse.copy(upper).invert())
  lower.setFromUnitVectors(down,wrist)
  arm.quaternion.slerp(upper,weight)
  elbow.quaternion.slerp(lower,weight)
}

function animate(unit,t,state,halo) {
  const {action='idle',speed=0,selected=false,marked=false,phase=0,grip=1}=state
  const {pelvis,torso,head,face,limbs,marker,alarm,signal,shade,focus,aura,innerSide,style,kind}=unit
  const radio=signal&&action==='radio'
  const answer=radio?smoothstep(phase,0,.28)*(1-smoothstep(phase,.73,1)):0
  const work=action==='work', seized=action==='seized', guard=action==='escort'
  const thrown=action==='throw', flail=action==='flail', moving=action==='walk'||(speed>.01&&!work&&!flail&&!thrown&&!seized)
  const walk=moving?clamp((speed||2.2)/2.2,.4,1.31):0
  const stride=t*(speed>3?13.6:9.8)+unit.phase
  const idle=t*2.74+unit.phase, panic=t*16+unit.phase
  const wind=sin(smoothstep(phase,0,.54)*PI),lift=sin(smoothstep(phase,.25,1)*PI)
  const rest=(action==='idle'||action==='portrait'||radio)&&!moving
  const seated=state.seated||0
  const speaking=state.speaking?seated:0
  const breath=sin(idle)*.008
  const drop=seized?grip:0
  pelvis.position.y=(walk?.61-.042*sin(stride)**2:.622+breath)-
    (thrown?.077*wind:drop*.187)
  pelvis.rotation.set(0,walk*.097*sin(stride),drop*.014)
  torso.rotation.x=work?.25+sin(idle)*.026:flail?-.27+.28*sin(panic):thrown?-.34*wind+.39*lift:
    seized?drop*(.4+.052*cos(panic)):.035+walk*.11
  torso.rotation.y=flail?.39*sin(panic):seized?.133*cos(panic):-.154*walk*sin(stride)
  torso.rotation.z=flail?.26*cos(panic):seized?.06*cos(idle*4):.025*cos(idle)
  poseHead(face,t+unit.phase,state)
  head.rotation.x=work?.09:flail?-.34:seized?-.69+.12*sin(panic):-.099+breath*1.8
  head.rotation.y=seized?.53*sin(idle*2.2):.24*sin(idle*.65)*(moving?.35:1)
  head.rotation.z=flail?.22*cos(panic):seized?.13*cos(idle*2):.035*sin(idle*.55)
  if(seated){
    pelvis.position.y+=.039*seated
    torso.rotation.x+=seated*.072+speaking*.046*sin(idle*2)
    head.rotation.y+=seated*clamp(state.look||0,-.83,.83)
    head.rotation.x+=speaking*.105*cos(idle*2.1)
  }
  if(signal){
    signal.scale.setScalar(radio?.83+.17*sin(phase*PI*6):.0001)
    signal.position.y=2.09+.04*sin(phase*PI*4)
    // The headset follows the guard's head as they nod. Solve the wrist
    // target in rig coordinates so it stays on the moving earpiece.
    if(radio){
      // Face the small signal toward the player at any map rotation.
      const {angle=.58,tilt=.63}=state.view||{}
      signal.rotation.set(-tilt,angle-unit.group.rotation.y,0,'YXZ')
      head.rotation.x+=answer*(.27+.108*sin(phase*PI*6))
      head.rotation.z-=answer*.12
      head.rotation.y*=1-answer
      earpiece.set(.37,0,.033).applyQuaternion(head.quaternion).add(head.position)
        .applyQuaternion(torso.quaternion).applyQuaternion(pelvis.quaternion).add(pelvis.position)
    }
  }
  for(const limb of limbs){
    const {side:s,arm,elbow,leg,knee,shoe}=limb
    const swing=sin(stride)*s*walk, kick=cos(stride)*s*walk, wave=sin(panic+s)
    leg.rotation.z=s*(flail?.47:work?.19:seized?.1+.13*drop:.118)
    shoe.rotation.y=s*.115
    if(seized||moving){
      // Solve the thigh and shin in the direction of travel. Keep the sole
      // on the deck during support, or the toe during a trailing drag.
      const a=-knee.position.y,b=-shoe.position.y
      const hip=pelvis.position.y+leg.position.y+.04
      const pitch=seized?drop*(.17+.024*s):.23*Math.max(0,kick)
      const raised=seized?0:.099*Math.max(0,kick)
      const y=hip-(seized?.133:.128)*cos(pitch)-.23*sin(pitch)-raised
      const z=.169*swing
      const bend=seized?.12+drop*(.31+.055*s):
        Math.acos(clamp((y*y+z*z-a*a-b*b)/(2*a*b),-1,1))
      const length=Math.hypot(a+b*cos(bend),b*sin(bend))
      const angle=seized?Math.acos(clamp(y/length,-1,1)):-Math.atan2(z,y)
      leg.rotation.x=angle-Math.atan2(b*sin(bend),a+b*cos(bend))
      knee.rotation.x=bend
      shoe.rotation.x=pitch-leg.rotation.x-bend
    }else{
      leg.rotation.x=flail?.978*wave:thrown?-.56*wind:-.07
      knee.rotation.x=flail?.8+.55*wave:thrown?1.15*wind:.12
      if(seated){
        leg.rotation.x=lerp(leg.rotation.x,-1.49,seated)
        knee.rotation.x=lerp(knee.rotation.x,1.64+.074*cos(idle+s),seated)
      }
      shoe.rotation.x=-leg.rotation.x-knee.rotation.x
    }
    arm.rotation.set(work?-1.23+.08*sin(17*t+s):thrown?.82*wind-2.11*lift:flail?wave:.045+.55*swing,
      0,s*(work?.096:flail?2.25+.637*sin(panic+s*PI):.18))
    elbow.rotation.set(work?-.65+.08*cos(17*t+s):flail?-.64+.49*wave:-.351-.76*Math.max(walk-1,0),0,-s*(work?.34:.112))
    if(seized){
      const hold=state.holds?.[s>0?1:0]
      reach(unit,limb,s*.544+(hold?.x||0),.912,.423+(hold?.z||0),s*.94,-.8,-.2,grip)
    }else if((guard||thrown)&&s===innerSide){
      const handY=thrown?.895+.37*lift-.15*wind:.934
      reach(unit,limb,s*.273-(state.hold?.x||0),handY,thrown?-.175+.52*lift:-.192-(state.hold?.z||0),-s,-.68,-.3,
        thrown?1-smoothstep(phase,.49,.66):grip)
    }else if(radio&&s===1){
      reach(unit,limb,earpiece.x,earpiece.y,earpiece.z,.6,-.6,1,answer)
    }else if(seated){
      const lift=s===1?speaking*(.18+.084*sin(idle*2.3)):0
      reach(unit,limb,s*(.21+lift*.5),1.12+lift,.42-lift*.38,s,-.87,-.25,seated)
    }else if(rest){
      if(kind==='boss')reach(unit,limb,s*.072,.816,-.215,s,-.7,-.31)
      else if(kind==='guard'||style===3)reach(unit,limb,s*.198,.799,.185,s,-.83,-.2)
      else if(kind==='agent'&&([0,2,6].includes(style)&&s===-1||style===4&&s===1)){
        reach(unit,limb,s*.208,.793,.097,s,-.43,-.36)
      }else if(style===1&&s===1)reach(unit,limb,-.067,.893,.232,s,-.832,.2)
    }
  }
  shade.visible=!flail
  if(marker){
    focus.visible=(selected||marked)&&!flail
    focus.material=marked?halo.danger:halo.selected
    focus.rotation.y=t*1.54
    focus.scale.setScalar(1+.035*sin(t*6))
    marker.scale.setScalar(marked||flail||speaking?.0001:selected?1.1:1)
    marker.rotation.y=t*2
    marker.position.y=2.16+.055*sin(idle*1.3)
    unit.voice.position.y=marker.position.y
    unit.voice.rotation.y=marker.rotation.y
    unit.voice.scale.setScalar(speaking?1:.0001)
    alarm.scale.setScalar(marked&&!flail?1+.084*sin(t*12):.0001)
    alarm.rotation.y=t
    alarm.position.y=marker.position.y-.2*drop
    aura.visible=!flail
    aura.material=marked?halo.red:speaking?halo.gold:halo.mint
    aura.position.y=marked?alarm.position.y:marker.position.y
    aura.scale.setScalar(speaking?1.54:selected||marked?1.125:1)
  }
}

function predator(make,index) {
  const {group,joint,part,finish}=make()
  const back=index?0x286e90:0x3f809e,belly=0xc3ecf4,fin=0x247393
  const body=joint(null),jaw=joint(body,0,-.103,.656),tail=joint(body,0,0,-.86)
  part(body,'orb',back,0,.076,-.058,1.15,.979,3.143)
  part(body,'orb',belly,0,-.123,-.19,1.058,.718,2.573)
  part(body,'orb',back,0,.087,1.005,1.022,.563,1.463,.104)
  part(body,'orb',0x570518,0,-.11,1.17,.866,.168,1.081)
  part(body,'orb',red,0,-.161,1.187,.755,.061,.989)
  part(jaw,'orb',belly,0,-.127,.423,.929,.319,1.175)
  part(jaw,'orb',0x5c0616,0,.005,.46,.862,.126,1.034)
  part(jaw,'orb',red,0,.048,.468,.755,.063,.946)
  for(let i=0;i<17;i++){
    const a=PI*i/16, x=.395*cos(a),z=.877+.721*sin(a)
    part(body,'tooth',ivory,x,-.197,z,.129,i%3===0?.258:.188,.138,PI)
    part(jaw,'tooth',ivory,x*.95,.105,z-.649,.119,i%3?.185:.259,.13)
  }
  for(const s of [-1,1]){
    part(body,'orb',ink,s*.381,.142,1.315,.153,.165,.211)
    part(body,'orb',0xff4c18,s*.415,.158,1.353,.108,.089,.143)
    part(body,'orb',ink,s*.231,.092,1.653,.066,.049,.058)
    part(body,'blade',fin,s*.823,-.096,.028,.959,.107,1.615,0,-s*1.132,-s*.11)
    for(let i=0;i<3;i++)part(body,'orb',navy,s*(.527-i*.022),.024,.471+.119*i,.047,.45,.055,.305)
  }
  part(body,'blade',fin,0,.56,-.266,.169,1.622,1.073,-.333)
  part(tail,'orb',back,0,.017,-.477,.636,.657,1.691)
  part(tail,'blade',fin,0,.123,-1.309,.193,1.818,.75,-.483)
  part(tail,'blade',fin,0,-.165,-1.308,.171,1.077,.551,.341)
  const mesh=finish(3.4)
  group.scale.setScalar(index?.79:1)
  return {group,body,jaw,tail,mesh}
}

function hunt(shark,t,i,center,attack) {
  const {group,body,jaw,tail}=shark,dir=i?-1:1
  const a=t*.52+PI*i
  const x=center.x+1.508*sin(a),z=center.z+4.487*cos(a),y=center.y-.694+.133*cos(t*2+i)
  const heading=phase=>Math.atan2(1.508*cos(phase),-4.487*sin(phase))
  const dt=attack?attack.elapsed-i*1.22:-5
  const aim=smoothstep(dt,-1,-.05)*(1-smoothstep(dt,1.72,2.86))
  const breach=smoothstep(dt,-.225,.488)*(1-smoothstep(dt,.535,1.189))
  const targetYaw=i?PI-.178:.251
  // Lock the start and end headings while turning to avoid reversing the
  // rotation as a cruising shark passes the opposite side of the tank.
  const course=heading(aim===0?a:a+.52*((dt<0?-1:2.86)-dt))
  const yaw=course+aim*Math.atan2(sin(targetYaw-course),cos(targetYaw-course))
  const open=smoothstep(dt,-.255,.244)*(1-smoothstep(dt,.473,.661))
  const thrash=smoothstep(dt,.441,.578)*(1-smoothstep(dt,.855,1.125))
  if(aim>0){
    const forward=-1.721+smoothstep(dt,-.469,.598)*1.109+smoothstep(dt,.637,1.683)*2.388
    group.position.set(
      lerp(x,attack.x+sin(targetYaw)*forward+.225*sin(dt*23)*thrash,aim),
      lerp(y,center.y-1.142+breach*1.564,aim),
      lerp(z,attack.z+cos(targetYaw)*forward,aim)
    )
  }else group.position.set(x,y,z)
  group.rotation.set(-.984*breach+.47*thrash,yaw+.082*sin(t*5)+thrash*.29*sin(dt*24),-dir*.42*breach,'YXZ')
  body.rotation.z=.084*sin(t*3.1)+.363*thrash*cos(dt*28)
  jaw.rotation.x=.094+.049*sin(t*3.4)+1.125*open+.29*thrash*Math.abs(sin(dt*17))
  tail.rotation.y=(.465+thrash*.693)*cos(t*5.6+i)
}

// A single extra draw for the torn boot and bone fragments. The bone
// transforms also drive the trajectories, with small impacts trailing them.
function wreckage(make,scene) {
  const {joint,part,finish,group}=make()
  const boot=joint(null),splinters=[joint(null),joint(null)]
  part(boot,'band',black,0,0,0,.185,.26,.201)
  part(boot,'orb',ink,0,-.147,.053,.215,.161,.341)
  part(boot,'band',blood,0,.131,0,.161,.052,.174)
  part(boot,'band',ivory,0,.178,0,.061,.129,.054)
  for(const bone of splinters){
    part(bone,'band',ivory,0,0,0,.059,.282,.059)
    part(bone,'band',blood,0,-.102,0,.088,.059,.086)
    for(const s of [-1,1])part(bone,'orb',ivory,s*.035,.141,0,.084,.097,.097)
  }
  const mesh=finish(6)
  scene.add(group)
  const pieces=[boot,...splinters]
  return {group,mesh,update(center,attack){
    group.visible=!!attack&&attack.elapsed>.557&&attack.elapsed<4.341
    if(!group.visible)return
    group.position.set(attack.x,center.y+.046,attack.z)
    for(let i=0;i<pieces.length;i++){
      const joint=pieces[i],dt=Math.max(0,attack.elapsed-[.557,.646,1.841][i])
      const end=.878+i*.139,u=Math.min(dt,end),yaw=.874+i*PI*.745
      const settle=smoothstep(dt,end,end+.259)
      const radius=u*2.253+Math.max(0,dt-end)*.104
      joint.position.set(sin(yaw)*radius,(end-u)*u*8.5+.052*sin(dt*8),cos(yaw)*radius)
      joint.rotation.set(lerp(14.19*u,PI*.5,settle),yaw+dt*.651,cos(dt*5)*.68)
      joint.scale.setScalar(.0001+smoothstep(dt,0,.084)*(1-smoothstep(attack.elapsed,3.472,4.341)))
    }
  }}
}

function wake(scene) {
  // A partial ripple follows each dorsal fin whenever it breaks the surface.
  const geometry=new T.RingGeometry(.949,1,23,1,.32*PI,1.36*PI).rotateX(-PI/2)
  const material=new T.MeshBasicMaterial({color:0xbdfcff,transparent:true,opacity:.512,depthWrite:false})
  const mesh=new T.InstancedMesh(geometry,material,6)
  mesh.renderOrder=2
  mesh.frustumCulled=false
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  scene.add(mesh)
  const pose=new T.Object3D()
  return {update(t,center,sharks){
    let count=0
    for(const {group} of sharks){
      const size=group.scale.x,yaw=group.rotation.y
      if(group.position.y+size<center.y||group.position.y>center.y-.287)continue
      for(let k=0;k<3;k++){
        const wave=(t*1.469+k/3)%1,offset=(.54+wave*.771)*size
        pose.position.set(group.position.x-offset*sin(yaw),center.y+.024,group.position.z-offset*cos(yaw))
        pose.scale.set(.097+.327*wave,1,.244+.498*wave)
        pose.rotation.y=yaw+PI/2
        pose.updateMatrix()
        mesh.setMatrixAt(count++,pose.matrix)
      }
    }
    mesh.count=count
    mesh.instanceMatrix.needsUpdate=true
  },dispose(){
    mesh.removeFromParent()
    mesh.dispose()
    geometry.dispose()
    material.dispose()
  }}
}

// A pool uses just three particle batches. A fixed seed and analytical
// trajectories keep the spray identical across frame rates and on a seek.
function effects(shapes,makeMesh) {
  let seed=1327
  const rand=()=>((seed=seed*16807%2147483647)/2147483647)
  const particles=[],slicks=[],waves=[]
  for(const at of [0,.564,1.107,1.738,2.216]){
    const wet=at===0||at===1.107||at===2.216
    for(let i=0;i<(wet?65:104);i++){
      const a=2*PI*rand(),radius=.42+rand()*2.865
      const side=at>1.2?-1:1
      particles.push({
        at:at+rand()*.245,dx:sin(a)*radius,dz:cos(a)*radius+side*.39,
        vy:2.14+rand()*(wet?4.821:6.541),size:.034+rand()*.095,
        color:wet&&rand()>.32?(i%2?0xe7fffc:0x39dcff):[blood,0xff0c27,0x910011,0xed0023][i%4]
      })
    }
    for(let i=0;i<3;i++)waves.push({at:at+i*.151,dx:0,dz:at>1.2?-.34:.29})
  }
  for(let i=0;i<48;i++){
    const a=rand()*2*PI
    slicks.push({dx:cos(a)*rand()*1.478,dz:sin(a)*rand()*2.614,
      at:.41+rand()*1.126,size:.459+rand()*.83,color:[0xb40019,0x78000a,0xf6202a,0x930023][i%4]})
  }
  const spray=makeMesh(shapes.blade,new T.MeshBasicMaterial(),particles.length)
  const clouds=makeMesh(shapes.stain,new T.MeshBasicMaterial({
    vertexColors:true,transparent:true,depthWrite:false,
  }),slicks.length)
  const ripples=makeMesh(shapes.ripple,new T.MeshBasicMaterial({
    color:0xbdf8ff,transparent:true,opacity:.71,depthWrite:false,
  }),waves.length)
  clouds.renderOrder=3
  ripples.renderOrder=4
  const pose=new T.Object3D(),color=new T.Color()
  function set(mesh,index,x,y,z,w,h,d,rx=0,rz=0,c){
    pose.position.set(x,y,z)
    pose.rotation.set(rx,0,rz)
    pose.scale.set(w,h,d)
    pose.updateMatrix()
    mesh.setMatrixAt(index,pose.matrix)
    if(c!==undefined)mesh.setColorAt(index,color.set(c))
  }
  function sync(batch,n){
    batch.count=n
    batch.visible=n>0
    if(!n)return
    batch.instanceMatrix.needsUpdate=true
    if(batch.instanceColor)batch.instanceColor.needsUpdate=true
  }
  function update(center,attack){
    if(!attack||attack.elapsed<0||attack.elapsed>5){
      for(const mesh of [spray,clouds,ripples])mesh.visible=false
      return
    }
    const {elapsed,x,z}=attack, edge=3.361-Math.abs(center.x-x)
    let n=0
    for(const p of particles){
      const u=elapsed-p.at, y=(p.vy-5.947*u)*u
      if(u<0||y<0)continue
      const d=p.size*(1-u*.366),vx=p.dx,vy=p.vy-11.894*u
      set(spray,n++,x+vx*u,center.y+y,z+p.dz*u,d,d*(1.431+Math.abs(vy)*.61),d,
        Math.atan2(p.dz,vy),-Math.atan2(vx,Math.hypot(vy,p.dz)),p.color)
    }
    sync(spray,n)
    n=0
    const fade=1-smoothstep(elapsed,3.121,5)
    for(const p of slicks){
      const u=elapsed-p.at
      if(u<=0)continue
      const s=smoothstep(u,0,.537),d=p.size*s*fade*(1+u*.121)
      const dx=p.dx*s
      set(clouds,n++,x+dx,center.y+.031,z+p.dz*s+.127*sin(4*u),Math.min(d,Math.max(.012,edge-Math.abs(dx))),1,d*1.217,0,0,p.color)
    }
    sync(clouds,n)
    n=0
    for(const p of waves){
      const u=elapsed-p.at
      if(u<=0||u>1.015)continue
      const r=.251+2.366*u
      set(ripples,n++,x+p.dx,center.y+.052,z+p.dz,Math.min(r,edge),1,r*1.153)
    }
    sync(ripples,n)
  }
  return {update,dispose(){
    for(const mesh of [spray,clouds,ripples]){
      mesh.removeFromParent()
      mesh.material.dispose()
      mesh.dispose()
    }
  }}
}

function radial(radius,opacity) {
  const geo=new T.CircleGeometry(radius,24).rotateX(-PI/2)
  const colors=[]
  for(let i=0;i<geo.attributes.position.count;i++)colors.push(1,1,1,i===0?opacity:0)
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,4))
  return geo
}

export function createActors(scene) {
  const shapes={
    orb:new T.SphereGeometry(.5,10,7),box:new T.BoxGeometry(),
    band:new T.CylinderGeometry(.5,.5,1,12),flare:new T.CylinderGeometry(.5,.364,1,12),
    hoop:new T.TorusGeometry(.453,.078,4,12),
    wave:new T.TorusGeometry(1,.124,6,14,1.8).rotateZ(-.9),
    point:new T.ConeGeometry(.5,1,7),tooth:new T.ConeGeometry(.5,1,4),
    crystal:new T.OctahedronGeometry(.5),blade:new T.OctahedronGeometry(.5),
    ripple:new T.RingGeometry(.977,1,48).rotateX(-PI/2),stain:radial(1,.97)
  }
  const material=new T.MeshPhongMaterial({vertexColors:true,specular:0x252139,shininess:26})
  const shadow={geometry:radial(.511,.925),material:new T.MeshBasicMaterial({
    color:0x040316,vertexColors:true,transparent:true,depthWrite:false
  })}
  const glow=color=>new T.MeshBasicMaterial({
    color,vertexColors:true,transparent:true,depthWrite:false,blending:T.AdditiveBlending
  })
  const halo={
    aura:radial(.534,.475),red:glow(0xff431b),mint:glow(mint),gold:glow(0xffaf26),
    geometry:new T.RingGeometry(.54,.594,32,1,0,PI*1.827).rotateX(-PI/2),
    selected:new T.MeshBasicMaterial({color:0xffdf65}),
    danger:new T.MeshBasicMaterial({color:0xff122a})
  }
  const make=()=>builder(shapes,material),actors=new Map()
  function create(agent=null,kind='agent',index=0) {
    const actor=operative(make,agent,kind,index,shadow,halo)
    scene.add(actor.group)
    actors.set(actor.group,actor)
    animate(actor,0,{},halo)
    return actor.group
  }
  function pose(unit,t,state={}) {
    const actor=actors.get(unit)
    if(actor)animate(actor,t,state,halo)
  }
  function release(actor){
    actor.group.removeFromParent()
    actor.mesh.skeleton.dispose()
    actor.mesh.geometry.dispose()
  }
  function remove(unit) {
    const actor=actors.get(unit)
    if(!actor)return
    release(actor)
    actors.delete(unit)
  }
  const center=new T.Vector3(),sharks=[]
  let splatter,debris,foam
  function pool(x,y,z){
    center.set(x,y,z)
    if(!sharks.length){
      for(let i=0;i<2;i++){
        const shark=predator(make,i)
        sharks.push(shark)
        scene.add(shark.group)
      }
      debris=wreckage(make,scene)
      foam=wake(scene)
      splatter=effects(shapes,(geometry,mat,count)=>{
        const mesh=new T.InstancedMesh(geometry,mat,count)
        mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
        mesh.frustumCulled=false
        scene.add(mesh)
        return mesh
      })
    }
    swim(0)
  }
  function swim(t,attack=null){
    for(let i=0;i<sharks.length;i++)hunt(sharks[i],t,i,center,attack)
    splatter?.update(center,attack)
    foam?.update(t,center,sharks)
    debris?.update(center,attack)
  }
  function dispose(){
    for(const unit of actors.keys())remove(unit)
    for(const shark of sharks)release(shark)
    sharks.length=0
    splatter?.dispose()
    foam?.dispose()
    if(debris)release(debris)
    splatter=foam=debris=null
    disposeHeads()
    disposeClothes()
    for(const geo of Object.values(shapes))geo.dispose()
    for(const resource of [material,shadow.geometry,shadow.material,...Object.values(halo)])resource.dispose()
  }
  return {create,remove,pose,pool,swim,dispose}
}
