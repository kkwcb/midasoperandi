import * as T from 'three'

import {floors,links,pool,pitch,edge,bridge,chairs} from './layout'
import earth from './planet.png'

const ink=0x191c2b, slate=0x33394c, red=0xec3442, gold=0xe19b42, trim=0xffda76, black=0x0c1426
const cyan=0x48faff, teal=0x0f6e86, mint=0x42ffc1, white=0xffefc6, wine=0x882444, wood=0x753a31
const pi=Math.PI, half=pi/2

export function buildBase(scene) {
  let seed=713
  const random=()=>((seed=seed*16807%2147483647)/2147483647)
  const groups=new Map(), walls=[], animators=[]
  const solid=new T.MeshPhongMaterial({shininess:22,specular:0x222135,flatShading:true})
  const glow=new T.MeshBasicMaterial()
  const shapes={
    cube:new T.BoxGeometry(), drum:new T.CylinderGeometry(.5,.5,1,20),
    ball:new T.SphereGeometry(.5,14,9), rock:new T.DodecahedronGeometry(.5),
    spike:new T.ConeGeometry(.5,1,8), gem:new T.OctahedronGeometry(.5),
    hoop:new T.TorusGeometry(.5,.023,6,32),
  }
  const world=new T.Group()
  scene.add(world)
  const add=(parent,x=0,y=0,z=0,angle=0)=>{
    const group=new T.Group()
    group.position.set(x,y,z)
    group.rotation.y=angle
    parent.add(group)
    return group
  }

  const glows=new Map()
  function bloom(x,y,z,w,h,color,flat=false) {
    const point=new T.Vector3(x,y,z).applyMatrix4(offset)
    if(!glows.has(parent))glows.set(parent,[])
    glows.get(parent).push({point,w,h,color,flat})
  }
  function lightPools() {
    // One additive draw per batch. Flat pools skim the deck, other glows
    // face the camera and are depth-tested against fixtures and figures.
    const material=new T.ShaderMaterial({
      transparent:true,depthWrite:false,blending:T.AdditiveBlending,
      vertexShader:`
        varying vec2 p;
        varying vec3 tint;
        void main(){
          p=position.xy*2.;
          tint=instanceColor;
          vec2 d=position.xy*vec2(instanceMatrix[0].x,instanceMatrix[1].y);
          vec4 v=modelViewMatrix*instanceMatrix[3];
          if(instanceMatrix[2].z>0.5) v+=modelViewMatrix*vec4(d.x,0.,d.y,0.);
          else v.xyz+=vec3(d,.12);
          gl_Position=projectionMatrix*v;
        }`,
      fragmentShader:`
        varying vec2 p;
        varying vec3 tint;
        void main(){
          float s=max(0.,1.-length(p));
          gl_FragColor=vec4(tint,s*s*.8);
        }`,
    })
    const quad=new T.PlaneGeometry()
    for(const [group,lights] of glows){
      const mesh=new T.InstancedMesh(quad,material,lights.length)
      lights.forEach(({point,w,h,color,flat},i)=>{
        mesh.setMatrixAt(i,new T.Matrix4().makeScale(w,h,flat?1:0).setPosition(point))
        mesh.setColorAt(i,new T.Color(color))
      })
      group.add(mesh)
    }
    glows.clear()
  }
  const matrix=new T.Object3D()
  // Batch thousands of decorations into a handful of instanced draw calls per wall.
  // Wall batches can be cut away independently when the camera passes behind them.
  function item(shape,x,y,z,w,h,d,color,ry=0,rx=0,rz=0,lit=false) {
    matrix.position.set(x,y,z)
    matrix.rotation.set(rx,ry,rz,'YXZ')
    matrix.scale.set(w,h,d)
    matrix.updateMatrix()
    const key=shape+(lit?'+':'')
    let batches=groups.get(parent)
    if(!batches) groups.set(parent,batches=new Map())
    if(!batches.has(key)) batches.set(key,{shape,lit,instances:[]})
    const pose=matrix.matrix.clone().premultiply(offset)
    batches.get(key).instances.push([pose,new T.Color(color)])
  }
  let parent=world,offset=new T.Matrix4()
  function local(x,y,z,angle,draw) {
    const previous=offset
    offset=new T.Matrix4().makeRotationY(angle).setPosition(x,y,z).premultiply(previous)
    draw()
    offset=previous
  }
  const box=(...a)=>item('cube',...a)
  const drum=(...a)=>item('drum',...a)
  const ball=(...a)=>item('ball',...a)
  const light=(x,y,z,w,h,d,c)=>box(x,y,z,w,h,d,c,0,0,0,true)
  const ring=(x,y,z,w,c)=>item('hoop',x,y,z,w,w,w,c,0,half,0,true)
  function pack() {
    for(const [group,batches] of groups) for(const {shape,lit,instances} of batches.values()) {
      const mesh=new T.InstancedMesh(shapes[shape],lit?glow:solid,instances.length)
      instances.forEach(([pose,c],i)=>{mesh.setMatrixAt(i,pose);mesh.setColorAt(i,c)})
      mesh.castShadow=!lit
      mesh.receiveShadow=!lit
      group.add(mesh)
    }
    groups.clear()
  }

  function chair(x,z,angle=0,c=red) {
    local(x,0,z,angle,()=>{
      drum(0,.075,0,.52,.09,.52,black)
      drum(0,.28,0,.13,.46,.13,gold)
      box(0,.49,0,.68,.18,.62,c)
      for(const k of [-1,1]){
        box(.37*k,.64,.08,.07,.3,.05,gold)
        box(.37*k,.8,0,.12,.074,.55,c)
      }
      box(0,.83,-.25,.7,.71,.16,c,0,-.12)
      box(0,.98,-.34,.67,.04,.055,gold)
    })
  }
  function plant(x,z) {
    drum(x,.35,z,.62,.65,.62,gold)
    drum(x,.68,z,.7,.085,.7,trim)
    for(let i=0;i<8;i++){
      const t=i*pi/4,r=i%2?.42:.22
      item('gem',x+Math.sin(t)*r,1.32+random()*.48,z+Math.cos(t)*r,.46,1.77,.24,
        [0x40aa61,0x83c944,0x157c67][i%3],t,.28+r*1.6)
    }
  }
  function display(x,y,z,w,h,mode='wave') {
    bloom(x,y,z+.16,w*1.7,h*2.62,0x065575)
    box(x,y,z,w+.14,h+.14,.15,black)
    light(x,y,z+.088,w,h,.024,0x063450)
    const n=Math.round(w*6)
    for(let i=0;i<n;i++){
      const u=x+(i+.5)*w/n-w/2
      if(mode==='chart'){
        const level=.23*Math.sin(i*.34)+.12*Math.cos(i*1.3)
        const c=random()>.45?mint:0xff4545,bar=.09+random()*.18
        light(u,y+h*level,z+.12,w/n*.68,h*bar,.02,c)
        light(u,y+h*level,z+.12,.024,h*(bar+.16),.02,c)
      }else if(mode==='bars'){
        light(u,y-h*.38+h*(i/n)*.36,z+.12,w/n*.65,h*(.1+.72*i/n),.03,mint)
      }else{
        light(u,y+h*(.19*Math.cos(i*.76)+.08*Math.sin(i*.37)),z+.12,w/n*.72,h*(.09+random()*.24),.028,cyan)
      }
    }
    light(x,y-h*.44,z+.111,w*.91,.024,.02,teal)
  }
  function terminal(x,z,angle=0,monitor=cyan,stool=true) {
    local(x,0,z,angle,()=>{
      for(const k of [-1,1]) box(k*.92,.41,0,.3,.82,.94,slate)
      box(0,.84,0,2.4,.17,1.05,gold)
      box(0,.95,0,2.44,.08,1.08,ink)
      light(0,.83,.54,1.84,.039,.025,trim)
      for(let j=0;j<6;j++) light(-.65+j*.25,1.007,.18,.14,.022,.22,j%3?monitor:white)
      for(const k of [-1,1]){
        box(k*.53,1.25,-.23,.08,.52,.1,black)
        box(k*.53,1.52,-.24,1.04,.72,.13,black)
        light(k*.53,1.52,-.155,.91,.59,.03,teal)
        for(let j=0;j<3;j++) light(k*.53,1.67-j*.13,-.13,.36+random()*.43,.045,.022,monitor)
      }
      box(0,1.01,.26,.92,.08,.35,0xa7bad1)
      bloom(0,1.46,.1,3.82,1.88,0x0e7492)
      if(stool) chair(0,1.1,pi,slate)
    })
  }
  function sofa(x,z,angle=0) {
    local(x,0,z,angle,()=>{
      box(0,.27,0,2.8,.45,1,wine)
      box(0,.76,-.42,2.82,1,.27,red)
      for(const i of [-1,1]){
        box(i*.59,.52,.1,1.14,.26,.87,red)
        box(i*1.32,.6,0,.29,.74,1.04,red)
        box(i*1.32,.97,0,.29,.037,1.04,gold)
        for(let j=0;j<4;j++)box(i*(.16+j*.31),.99,-.29,.29,.72,.16,red,0,-.11)
      }
    })
  }
  function shelves(x,z,angle=0) {
    local(x,0,z,angle,()=>{
      box(0,1.23,0,1.7,2.46,.45,wood)
      for(let row=0;row<4;row++){
        for(let i=0;i<8;i++) box(.18*i-.64,.36+row*.57,.25,.16,.35+random()*.14,.29,[red,gold,teal,white,wine][Math.floor(random()*5)])
        box(0,.1+row*.57,.21,1.65,.08,.41,gold)
      }
    })
  }
  function banner(x) {
    box(x,1.81,-3.36,1.28,2.6,.06,red)
    for(let i=0;i<5;i++)box(x+i*.24-.48,1.9,-3.32,.219,2.34,.016,i%2?0xc41a26:0xed243a)
    box(x,3.14,-3.34,1.46,.06,.087,gold)
    ball(x,1.98,-3.29,1.04,.54,.065,black)
    ball(x,1.98,-3.24,.36,.36,.05,red)
    box(x,.51,-3.36,.89,.89,.055,red,0,0,pi/4)
  }
  function vault(x,z) {
    drum(x,.21,z,1.85,.4,1.85,ink)
    ring(x,.41,z,1.78,gold)
    for(let r=0;r<4;r++) for(let i=0;i<4-r;i++){
      box(x+(.37*i-(3-r)*.185),.52+.22*r,z,.34,.21,.88,gold)
      light(x+(.37*i-(3-r)*.185),.63+.22*r,z,.25,.018,.75,trim)
    }
  }
  function furnish(key) {
    switch(key) {
      case 'work':
        for(const k of [-1,1]) {
          terminal(k*2.45,-2.45,0,cyan,false)
          terminal(k*2.45,2.45,pi,cyan,false)
        }
        plant(-4.93,-4.91)
        break
      case 'office':
        box(0,.033,0,5.97,.05,5.8,gold)
        box(0,.068,0,5.77,.04,5.58,wine)
        box(0,.094,0,5.45,.03,5.26,red)
        chair(0,-1.85)
        box(0,1.15,-2.07,1.12,1.8,.25,wine)
        box(0,2.08,-2.07,1.16,.13,.27,gold)
        for(const k of [-1,1]){
          shelves(k*3.29,-5.18)
          plant(k*4.44,-4.13)
        }
        box(0,.62,-.46,3.3,1.16,1.18,wood)
        box(0,1.16,-.46,3.71,.14,1.4,gold)
        box(0,1.26,-.46,3.81,.1,1.43,wood)
        for(const x of [-1.39,1.39]) box(x,.62,.15,.1,1.04,.08,gold)
        box(0,1.32,-.46,1.14,.07,.63,white)
        drum(-1.21,1.6,-.48,.1,.6,.1,gold)
        drum(-1.21,1.91,-.48,.59,.42,.59,white)
        sofa(-3.58,1.12,half)
        chair(1.52,1.1,pi)
        break
      case 'conference':
        for(const side of [-1,1]){
          drum(side*1.85,.5,0,.82,.95,.82,black)
          drum(side*1.85,.16,0,.95,.09,.95,gold)
          plant(side*4.92,-4.86)
        }
        for(const [y,h,w,d,c] of [[.93,.18,6.12,2.35,gold],[1.05,.08,6,2.22,wood]]){
          box(0,y,0,4.66,h,d,c)
          for(const side of [-1,1])drum(side*2.33,y,0,w-4.66,h,d,c)
        }
        box(0,1.1,0,5.52,.034,.23,black)
        light(0,1.122,0,5.37,.015,.038,cyan)
        for(const {x,z,side,yaw} of chairs){
          chair(x,z,yaw)
          box(x,1.11,side*.68,.73,.035,.46,black)
          box(x,1.135,side*.68,.61,.017,.386,white)
          box(x-.252,1.15,side*.68,.05,.018,.39,red)
          box(x+.385,1.141,side*.55,.046,.045,.31,gold)
        }
        break
      case 'hr':
        shelves(-3.35,-5.13);shelves(3.35,-5.13)
        plant(-4.75,4.62)
        drum(.1,.51,-.21,.48,1,.48,black)
        drum(.1,1,-.21,2.5,.17,2.5,gold)
        drum(.1,1.12,-.21,2.31,.09,2.31,wood)
        for(let a=0;a<4;a++) chair(.1+Math.sin(a*half)*1.64,-.21+Math.cos(a*half)*1.64,a*half+pi)
        break
      case 'finance':
        terminal(-1.45,-1.5,0,mint,false)
        terminal(1.45,-1.5,0,mint,false)
        vault(3.52,2.35);vault(3.52,.5)
        break
      case 'trading':
        for(const x of [-2,2]){
          terminal(x,-.82,0,mint,false)
          terminal(1.175*x,2.63,pi,mint,false)
        }
        break
      case 'security':
        for(const k of [-1,1])terminal(k*2.62,-2.6,0,cyan,false)
        for(let i=0;i<4;i++){
          box(-3.81,1.02,1.03+i*.94,.86,2.04,.89,slate)
          for(let j=0;j<3;j++) box(-3.36,1.74-j*.13,1.03+i*.94,.05,.065,.51,black)
          light(-3.33,.96,1.03+i*.94,.04,.28,.08,trim)
        }
        for(const k of [-1,1]){
          drum(k*2.66,.7,4.71,.41,1.4,.41,ink)
          drum(k*2.66,1.44,4.71,.34,.25,.34,red)
        }
        break
      case 'it':
        for(const row of [-3,.55]) for(let i=0;i<(row>0?3:5);i++){
          const x=-2.41+i*1.21
          box(x,1.32,row,1.07,2.64,1.03,ink)
          for(let j=0;j<8;j++){
            box(x,.25+.3*j,row+.53,.96,.24,.08,slate)
            light(x+.29,.25+.3*j,row+.58,.18,.065,.03,j%3?cyan:gold)
            light(x-.18,.25+.3*j,row+.58,.31,.044,.03,teal)
          }
          light(x,2.65,row,.77,.04,.52,teal)
        }
        terminal(2.88,1.77,pi,cyan,false)
        break
      case 'break':
        sofa(-3.82,0,half);sofa(.3,-3.86)
        box(-.34,.46,.1,2.87,.91,1.53,wood)
        box(-.34,.92,.1,2.92,.13,1.6,gold)
        box(-.34,1,.1,2.62,.08,1.32,0x2d975a)
        for(const x of [-1.63,-.34,.95])for(const z of [-.53,.73])
          drum(x,1.044,z,.19,.028,.19,black)
        box(-.34,1.06,.83,2.45,.045,.045,white)
        box(-1.36,1.06,.83,.43,.052,.052,ink)
        for(let i=0;i<8;i++) ball(-.3+random()*2-.96,1.13,random()*.75-.33,.17,.17,.17,[red,white,black,gold][i%4])
        for(let i=0;i<2;i++){
          const z=-2.68+i*1.36
          box(3.78,1.25,z,1.13,2.5,1.31,i?teal:red)
          light(3.2,1.47,z,.08,1.47,1.04,white)
          for(let j=0;j<4;j++) box(3.14,1+j*.31,z,.12,.16,.87,i?gold:red)
          // The cutaway view also sees the illuminated side displays.
          box(4.35,1.3,z,.055,2.28,1.16,ink)
          light(4.39,2.26,z,.045,.14,1.02,i?cyan:trim)
          for(let row=0;row<3;row++){
            const y=.97+row*.41
            box(4.39,y,z,.08,.055,.95,slate)
            for(let col=0;col<4;col++){
              const pos=z-.35+col*.23
              drum(4.39,y+.18,pos,.16,.3,.16,[red,gold,teal,wine][(row+col+i)%4])
              light(4.47,y+.18,pos,.012,.07,.114,white)
            }
          }
          box(4.39,.48,z,.08,.23,.82,black)
          light(4.44,.61,z,.02,.04,.84,mint)
          box(3.78,2.52,z,1.16,.09,1.32,ink)
          if(i){
            box(3.78,1.4,z+.66,1,1.75,.04,ink)
            for(let k=0;k<3;k++)light(3.58+k*.2,1.59,z+.69,.14,.26+k*.24,.03,cyan)
            light(3.78,.82,z+.69,.7,.08,.04,trim)
          }
        }
        for(const x of [-1,0,1]) drum(x,.36,2.3,.61,.71,.61,red)
        break
      case 'lair':
        for(const dir of [0,1])local(0,0,0,dir*half,()=>{
          const sign=dir?-1:1
          const x=-sign*2.62
          terminal(x,-4.85,0,cyan,false)
          local(x,0,-4.85,0,()=>{
            for(const k of [-1,1]){
              box(k*.52,1.81,-.24,.99,.045,.157,gold)
              box(k*.52,.44,.58,.8,.77,.13,wood)
            }
          })
          bloom(sign*2.35,.1,-3.29,4.3,4.3,0xff952d,true)
          sofa(sign*2.9,-4.52)
          plant(sign*4.88,-4.83)
          local(sign*1.98,0,-3.37,0,()=>{
            drum(0,.37,0,.57,.71,.57,wood)
            drum(0,.75,0,.81,.08,.81,gold)
            drum(0,1,0,.1,.48,.1,gold)
            item('drum',0,1.34,0,.43,.36,.43,white,0,0,0,true)
            bloom(0,1.37,0,1.9,1.9,0xff9820)
          })
          for(let i=0;i<4;i++)light(sign*3.7,.03,-2.72+i*.32,1.83,.019,.036,gold)
        })
        for(const k of [-1,1])local(2.43,.031,2.43,pi/4+k*pi/4,()=>{
          box(k*.7,0,0,.078,.025,1.47,gold)
          box(0,0,k*.7,1.45,.025,.078,gold)
        })
        ball(2.43,.048,2.43,1.12,.03,.56,gold,pi/4)
        drum(2.43,.065,2.43,.39,.024,.39,ink)
        local(-1.55,0,-1.55,0,()=>{
          for(let j=0;j<4;j++){
            const d=5.5-j*.54,h=j*.19
            drum(0,h+.105,0,d,.21,d,j===3?teal:slate)
            ring(0,h+.12,0,d,gold)
            drum(0,h+.21,0,d-.1,.034,d-.1,j===3?ink:slate)
          }
          for(let i=0;i<8;i++)local(0,0,0,i*pi/4,()=>{
            box(0,.48,2.25,.27,.21,1.32,gold,0,.62)
            light(0,.24,2.67,.18,.1,.08,trim)
          })
          for(let i=0;i<3;i++)ring(0,.8+i*.14,0,2.86-i*.5,cyan)
          bloom(0,1.33,0,6,6,0x00cfff)
          bloom(0,.14,0,11,11,0x0199cd,true)
        })
        break
    }
  }
  function rail(x,z,w,angle) {
    local(x,0,z,angle,()=>{
      box(0,.57,0,w,.07,.079,gold)
      light(0,.61,0,w,.025,.061,trim)
      for(const p of [-.5,0,.5]) drum(w*p,.31,0,.112,.64,.112,gold)
    })
  }
  function wall(id,x,z,dir,door){
    const group=add(world)
    walls.push({group,x:x-(dir?edge:0),z:z-(dir?0:edge),axis:dir?'x':'z'})
    parent=group
    local(0,0,0,dir*half,()=>{
      const height=4.2,back=-5.85
      for(const k of [-1,1]){
        const end=door?bridge*.5:0
        const w=edge-end,u=k*(end+w/2)
        box(u,height/2,back,w,height,.31,ink)
        for(let j=0;j<6;j++){
          const v=k*(end+w*(j+.5)/6)
          box(v,2.01,-5.66,w/6-.03,3.96,.12,id==='office'?wine:slate)
          if(j===0||j===5)light(v,2.1,-5.57,.064,3.55,.063,trim)
        }
        box(u,4.15,back,w,.29,.48,black)
        box(u,4.21,-5.58,w,.13,.08,gold)
        light(u,3.88,-5.53,w-.35,.072,.082,trim)
        light(u,.36,-5.56,w-.35,.038,.09,gold)
        for(const p of [k*5.82,k*(end+.12)]){
          box(p,2.18,-5.69,.39,4.36,.52,ink)
          for(const y of [.21,3.89,4.3])box(p,y,-5.67,.47,.16,.61,gold)
          light(p,2.16,-5.4,.081,2.86,.091,trim)
          bloom(p,2.21,-5.34,1.4,5.3,0xfb780a)
          bloom(p,3.92,-5.41,3.86,2.61,0xff6f0b)
        }
        if(id==='it'&&dir){
          // Steel uprights and cantilever brackets behind the watch display.
          const x=k*4.47
          box(x,3.58,-5.55,.32,4.19,.32,black)
          box(x,2.78,-5.17,.26,.24,1.04,slate)
          box(x,4.62,-5.38,.26,.24,.32,slate)
          box(x,2.09,-5.32,.24,.96,.17,gold)
          light(x,2.09,-5.22,.09,.81,.03,cyan)
          bloom(x,2.1,-5.18,1.22,2.44,teal)
        }
        if(!dir && (id==='trading'||id==='finance'))continue
        if(id==='lair'||id==='hr'||id==='office'||id==='break'){
          local(u,.45,-2.06,0,()=>banner(0))
        }else if(id==='security'){
          for(const i of [-1,1]) for(const j of [-1,1]) display(u+i*.91,2.24+j*.64,-5.38,1.57,1)
        }else if(id!=='it')display(u,2.43,-5.38,w-.96,1.93,id==='trading'?'chart':id==='finance'?'bars':'wave')
      }
    })
    parent=world
  }
  function deck(id,x,z){
    const tank=id==='sharks'
    const depth=tank?14.54:12
    if(tank)box(0,-2.65,0,11.96,1.1,depth,ink)
    else box(0,-1.55,0,11.96,2.85,depth,ink)
    if(!tank)box(0,-1.52,0,12.05,.12,depth+.12,wood)
    if(!tank)box(0,-.32,0,12.14,.155,depth+.08,gold)
    if(!tank)box(0,-.145,0,12.03,.23,depth,0x202839)
    for(let a=0;a<12;a++)for(let b=0;b<(tank?14:12);b++){
      if(tank && a>=4 && a<11)continue
      const shades=id==='office'?[0x802042,0x8c2940,0x84213d]:id==='security'?[0x39384a,0x414152,0x3c3c50]:
        [0x394156,0x40485b,0x3c465d,0x3f495c]
      box(a-5.5,-.05,b-(tank?6.5:5.5),.987,.103,.987,shades[Math.floor(random()*shades.length)])
    }
    for(let i=0;i<4;i++){
      const sign=i<2?-1:1
      const passage=links.some(l=>l.horizontal===!!(i%2)&&(sign<0?l.to===id:l.from===id))
      if(!tank && i<2)wall(id,x,z,i,passage)
      local(0,0,0,i*half,()=>{
        const halfDepth=i%2?depth*.5:edge
        const d=i%2?edge:depth*.5
        for(const k of [-1,1]){
          const w=halfDepth-(passage?bridge/2:0),mid=k*(halfDepth-w/2)
          if(i>=2||tank)rail(mid,-d+.145,w-.15,0)
          box(mid,.018,-d+.18,w,.04,.13,gold)
          box(mid,.017,-d+.4,w,.032,.036,0xc09053)
          box(mid,-.77,-d,w,.82,.17,black)
          for(let j=0;j<3;j++)light(mid+j*.16-.16,-.66,-d-.101,.09,.32,.055,trim)
          bloom(mid,-.68,-d-.15,2.85,2.85,0xff7404)
        }
        if(passage){
          for(const k of [-1,1]){
            box(k*.19,.022,-5.35,.49,.033,.125,gold,k*.61)
            box(k*.19,.022,-5.09,.49,.033,.125,gold,k*.61)
          }
        }
        bloom(0,.12,-d+1,7,6,0x885e28,true)
        bloom(0,-2.94,-d,14,6,0xff4800)
      })
    }
    if(tank){
      const u=pool.x-x
      for(const k of [-1,1]){
        box(u,-.91,k*7.04,7.23,2.56,.2,ink)
        light(u,.385,k*7.04,7.11,.055,.12,cyan)
        for(const j of [-6,-3,0,3,6]){
          bloom(u+3.45*k,.51,j,3,4,0x00aecf)
          if(k===-1 && j===0)continue
          drum(u+3.59*k,.44,j,.28,.86,.28,gold)
          light(u+3.59*k,.91,j,.27,.11,.27,cyan)
        }
        box(u+k*3.55,.14,0,.2,.43,14,teal)
        light(u+k*3.55,.38,0,.1,.05,14,cyan)
        for(let j=0;j<12;j++)box(-2.64,.04,k*(.5+j*.46),.47,.06,.19,j%2?black:gold,.4)
      }
      box(u,-2.1,0,7.24,.15,14.24,0x004565)
      for(const d of [-1,1])box(u+d*3.56,-1,0,.15,2.13,14,teal)
      for(let i=0;i<63;i++)item('rock',u+random()*6-3,-1.99,random()*13-6.5,.45+random(),.18+random()*.5,.73,teal,random())
      for(let i=0;i<18;i++)light(u+random()*6-3,.18,random()*13-6.5,.17+random()*.35,.012,.022,0x72e4ec)

      // The transparent top sits at the waterline. The basin floor beneath
      // it is recessed so the cruising sharks stay visible.
      const water=new T.Mesh(shapes.cube,new T.MeshPhongMaterial({
        color:0x07c5ea,emissive:0x04879d,transparent:true,opacity:.44,depthWrite:false,shininess:90,
      }))
      water.scale.set(7,.035,14)
      water.position.set(pool.x,pool.y,pool.z)
      scene.add(water)
      return
    }
    bloom(0,.089,0,15,15,id==='office'?0xff7524:0x4a82a6,true)
    for(const k of [-1,1])for(const j of [-1,1]){
      local(k*5.12,0,j*5.12,0,()=>{
        box(0,.013,0,.89,.019,.89,ink)
        for(let i=-2;i<=2;i++)box(i*.15,.03,0,.067,.027,.76,slate)
        for(const t of [-1,1])box(t*.47,.025,0,.045,.023,.9,gold)
      })
    }
    furnish(id)
    if(id==='lair'){
      const map=new T.TextureLoader().load(earth)
      map.colorSpace=T.SRGBColorSpace
      const globe=new T.Mesh(new T.SphereGeometry(1.83,56,42),new T.MeshBasicMaterial({map,color:0x92ffff}))
      globe.position.set(-1.55,3.1,-1.55)
      scene.add(globe)
      const halo=new T.Mesh(new T.SphereGeometry(1.844,56,42),new T.ShaderMaterial({
        transparent:true,depthWrite:false,blending:T.AdditiveBlending,
        vertexShader:'varying vec3 n; void main(){n=normalMatrix*normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader:'varying vec3 n; void main(){float v=abs(normalize(n).z);gl_FragColor=vec4(.05,.88,1.,.1+.95*pow(1.-v,2.));}'
      }))
      halo.position.copy(globe.position)
      scene.add(halo)
      for(const k of [-1,1]){
        const orbit=new T.Mesh(new T.TorusGeometry(2.1,.014,6,96),new T.MeshBasicMaterial({color:0x75ffff}))
        orbit.position.copy(globe.position)
        orbit.rotation.x=half-.17*k
        scene.add(orbit)
        animators.push(t=>orbit.rotation.y=k*(.14+.1*Math.sin(t*.67)))
      }
      animators.push(t=>{globe.rotation.y=t*.13-1.09;globe.rotation.z=.17})
      bloom(-1,3.18,-1,7.45,7.45,0x05b2d2)
    }
  }
  for(const [id,,x,z] of floors)local(x,0,z,0,()=>deck(id,x,z))
  for(const {x,z,horizontal} of links)local(x,0,z,horizontal?half:0,()=>{
    const d=pitch-2*edge
    box(0,-.23,0,bridge,.37,d,black)
    for(let j=0;j<10;j++){
      box(0,-.06,(j-4.5)*d/10,bridge,.12,d/10-.016,slate)
      for(const k of [-1,1])light(k*1.12,.009,(j-4.5)*d/10,.19,.024,.15,j%2?gold:trim)
    }
    for(const k of [-1,1])rail(k*(bridge/2-.065),0,d,half)
    bloom(0,.07,0,4,4,0xb67435,true)
  })
  for(let i=0;i<1410;i++){
    const x=random()*85-49,z=random()*71-36,d=1.68+random()*4.3
    if(floors.some(([id,,u,v])=>Math.abs(x-u)<edge+d*.42&&Math.abs(z-v)<(id==='sharks'?7:edge)+d*.42))continue
    const r=Math.min(...floors.map(([,,u,v])=>Math.max(Math.abs(x-u),Math.abs(z-v))))
    const h=Math.min(18,3+(r-7)*1.02)*(.68+random()*.64)
    item('rock',x,-4.3,z,d,h,d*.9,[0x161126,0x302034,0x281e36,0x352c42][i%4],random()*pi,.23)
  }
  for(const [,,x,z] of floors)for(let i=0;i<24;i++){
    const a=i*pi/12
    const r=6.64/Math.max(Math.abs(Math.sin(a)),Math.abs(Math.cos(a)))
    item('rock',x+Math.sin(a)*r,-3.53,z+Math.cos(a)*r,1.48,1.3+random()*3,1.13,
      [0x3e2f3c,0x191529,0x442631][i%3],a,.25)
  }
  const magma=new T.Mesh(new T.PlaneGeometry(145,145),new T.ShaderMaterial({
    uniforms:{time:{value:0}},
    vertexShader:'varying vec2 at; void main(){ at=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader:`
      uniform float time;
      varying vec2 at;
      float hash(vec2 p){return fract(sin(dot(p,vec2(17.73,81.62)))*11245.57);}
      float noise(vec2 p){
        vec2 i=floor(p),f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
      }
      void main(){
        vec2 p=at*.42;
        float a=noise(p+vec2(0.,time*.035))+.32*noise(p*3.+time*.044)+.15*noise(p*8.);
        float heat=1.-smoothstep(.03,.34,abs(a-.71));
        vec3 c=mix(vec3(.093,.055,.123),vec3(.98,.185,.031),heat);
        c=mix(c,vec3(1.,.64,.094),pow(heat,8.));
        gl_FragColor=vec4(mix(c,vec3(.096,.047,.114),smoothstep(35.,46.,length(at))),1.);
      }`,
  }))
  magma.rotation.x=-half
  magma.position.y=-3.65
  scene.add(magma)
  // Convection above the fissures. Each spark rises on a different
  // cycle. Depth testing keeps them behind the command deck railing.
  const sparks=[]
  for(const [,,x,z] of floors)for(let i=0;i<46;i++){
    const a=pi*.5*(i%4),r=random()*12-6
    sparks.push([x+Math.cos(a)*7+Math.sin(a)*r,z+Math.sin(a)*7-Math.cos(a)*r,random()*6,random()*.31+.31])
  }
  const motes=new T.InstancedMesh(shapes.gem,glow,sparks.length)
  motes.frustumCulled=false
  motes.instanceMatrix.setUsage(T.DynamicDrawUsage)
  sparks.forEach((s,i)=>motes.setColorAt(i,new T.Color(i%3?0xff9532:0xffda67)))
  scene.add(motes)
  animators.push(t=>{
    sparks.forEach(([x,z,start,speed],i)=>{
      const u=(start+t*speed*.49)%1
      const size=.061*Math.sin(u*pi)
      matrix.position.set(x+.23*Math.sin(start+t),-3.65+u*5.27,z+.12*Math.sin(t*2+i))
      matrix.scale.set(size,size*1.8,size)
      matrix.rotation.set(0,t,.34*Math.sin(t+i))
      matrix.updateMatrix()
      motes.setMatrixAt(i,matrix.matrix)
    })
    motes.instanceMatrix.needsUpdate=true
  })
  lightPools()
  animators.push(t=>magma.material.uniforms.time.value=t)
  pack()


  return {
    wallState:()=>walls.reduce((mask,w)=>mask*2+Number(w.group.visible),0),
    animate(t,camera,focus,following=false) {
      const dir=camera.position.clone().sub(focus)
      for(const {group,x,z,axis} of walls){
        const depth=axis==='x'?x-focus.x:z-focus.z
        group.visible=dir[axis]>0 && depth<(following?-.7:4.5)
      }
      animators.forEach(fn=>fn(t))
    },
    dispose() {
      const materials=new Set(),geometries=new Set()
      scene.traverse(o=>{
        if(o.isInstancedMesh)o.dispose()
        if(o.geometry)geometries.add(o.geometry)
        if(o.material)materials.add(o.material)
      })
      materials.forEach(m=>{m.map?.dispose();m.dispose()})
      geometries.forEach(g=>g.dispose())
    },
  }
}
