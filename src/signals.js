import * as T from 'three'
import {centers} from './layout.js'

const hub=new T.Vector3(-1.55,3.1,-1.55)
const table=new T.Vector3(centers.conference.x,1.18,0)
const {clamp}=T.MathUtils
const mint=0x60ffd0,gold=0xffca57,blue=0x7cbaff,cyan=0x5ef5ff
function destination(a){
  if(a.order==='trade'||a.order?.startsWith('work-')||a.order?.startsWith('watch-')||a.order?.startsWith('meeting-'))
    return a.path.at(-1)
}

// Fit the projected bounds, including the globe, rather than all eleven
// rooms. Keep a fixed heading once the player has chosen an overview.
export function networkFrame(team,w,h,angle){
  const tilt=.72,ct=Math.cos(tilt),st=Math.sin(tilt)
  const left=Math.min(w*.18,74),top=Math.min(h*.24,112),bottom=Math.min(h*.25,w<=760?123:102)
  const width=Math.max(1,w-left*2),height=Math.max(1,h-top-bottom)
  let best
  for(const heading of angle==null?[.61,.28,1.02,-.5,1.35]:[angle]){
    const c=Math.cos(heading),s=Math.sin(heading)
    let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity
    function include(p,low,high,margin){
      const x=p.x*c-p.z*s,y=(p.x*s+p.z*c)*st
      l=Math.min(l,x-margin);r=Math.max(r,x+margin)
      t=Math.min(t,y-high*ct-margin);b=Math.max(b,y-low*ct+margin)
    }
    include(hub,hub.y,hub.y,2.35)
    for(const a of team.values()){
      include(a.unit.position,0,2.5,.88)
      const desk=destination(a)
      if(desk)include(desk,0,2,.75)
    }
    const fit=Math.min(w,h/.62)
    const span=Math.max(14.5,fit*Math.max((r-l)/width,(b-t)/height))
    if(best&&best.span<=span*1.04)continue
    const u=(l+r)*.5,v=((t+b+(bottom-top)*span/fit)*.5+ct)/st
    best={x:c*u+s*v,y:1,z:c*v-s*u,span,angle:heading,tilt}
  }
  return best
}

// All projected light paths share a single draw. A second batch draws
// grounded circles, table lights and short-lived mission-completion sparks.
// Only positions, colours and timing enter these buffers.
function batch(scene,segments,attributes,vertexShader,fragmentShader){
  const geometry=new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(2,2,segments,1))
  const capacity=128
  for(const key of attributes){
    const attribute=new T.InstancedBufferAttribute(new Float32Array(capacity*4),4)
    attribute.setUsage(T.DynamicDrawUsage)
    geometry.setAttribute(key,attribute)
  }
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,depthTest:segments===1,side:T.DoubleSide,
    vertexShader,fragmentShader,uniforms:{pixel:{value:.02}}
  })
  material.forceSinglePass=true
  const mesh=new T.Mesh(geometry,material)
  mesh.frustumCulled=false
  mesh.visible=false
  mesh.renderOrder=segments===1?11:10
  scene.add(mesh)
  return {
    data:geometry.attributes,
    begin(scale){geometry.instanceCount=0;material.uniforms.pixel.value=1/scale},
    index(){return geometry.instanceCount<capacity?geometry.instanceCount++:-1},
    flush(){
      mesh.visible=geometry.instanceCount>0
      if(mesh.visible)for(const key of attributes)geometry.attributes[key].needsUpdate=true
    },
    dispose(){mesh.removeFromParent();material.dispose();geometry.dispose()}
  }
}

function paths(scene){
  return batch(scene,48,['origin','target','tint'],`
    uniform float pixel;
    attribute vec4 origin, target, tint;
    varying vec2 pos;
    varying vec4 shade;
    varying float distancePx,packet;
    void main(){
      float t=uv.x;
      vec3 a=(modelViewMatrix*vec4(origin.xyz,1.)).xyz;
      vec3 b=(modelViewMatrix*vec4(target.xyz,1.)).xyz;
      vec3 lift=(modelViewMatrix*vec4(0.,origin.w,0.,0.)).xyz;
      vec3 center=mix(a,b,t)+4.*t*(1.-t)*lift;
      vec2 tangent=(b-a+4.*(1.-2.*t)*lift).xy;
      vec2 normal=vec2(-tangent.y,tangent.x)/max(.001,length(tangent));
      center.xy+=normal*position.y*12.*pixel;
      gl_Position=projectionMatrix*vec4(center,1.);
      pos=vec2(t,position.y);
      packet=target.w;
      distancePx=max(32.,length(b.xy-a.xy)/pixel);
      shade=tint;
    }`,`
    varying vec2 pos;
    varying vec4 shade;
    varying float distancePx,packet;
    void main(){
      float d=abs(pos.y);
      float along=(pos.x-packet)*distancePx;
      float head=packet<0.?0.:exp(-along*along*.055-21.*d*d);
      float tail=packet<0.?0.:smoothstep(-78.,0.,along)*(1.-smoothstep(0.,6.,along));
      float width=.035+.048*abs(shade.w)+tail*.044;
      float line=1.-smoothstep(width-.035,width+.035,d);
      float glow=pow(max(0.,1.-d),3.);
      float a=abs(shade.w)*(.86*line+.3*glow)+head+tail*(.8*glow+.2*line);
      if(shade.w<0.)a*=1.-smoothstep(.45,.56,fract(pos.x*distancePx/13.));
      vec3 rgb=mix(shade.rgb,vec3(1.),min(1.,1.45*head+.52*tail*line));
      gl_FragColor=vec4(rgb,min(1.,a));
      #include <colorspace_fragment>
    }`)
}
function beacons(scene){
  return batch(scene,1,['center','tint','style'],`
    attribute vec4 center, tint, style;
    varying vec2 p,mode;
    varying vec4 shade;
    void main(){
      p=position.xy;
      mode=style.xy;
      shade=tint;
      vec4 v=modelViewMatrix*vec4(center.xyz,1.);
      if(mode.x<2.)v+=modelViewMatrix*vec4(p.x*center.w,0.,p.y*center.w,0.);
      else v.xy+=p*center.w;
      gl_Position=projectionMatrix*v;
    }`,`
    varying vec2 p,mode;
    varying vec4 shade;
    void main(){
      float r=length(p),t=mode.y;
      float a;
      if(mode.x<.5){
        float edge=abs(r-.78);
        a=.22*exp(-edge*13.)+.88*(1.-smoothstep(.016,.052,edge));
        a+=.92*(1.-smoothstep(.017,.044,abs(r-.92)))*step(.48,cos(atan(p.y,p.x)*4.));
      }else if(mode.x<1.5){
        a=.75*(1.-smoothstep(.18,.39,r))+.77*exp(-abs(r-.68)*15.);
      }else{
        float theta=atan(p.y,p.x);
        float ray=pow(abs(cos(theta*7.)),24.);
        float front=abs(r-(.13+.78*t));
        a=(1.-t)*(.64*exp(-front*25.)+1.6*ray*exp(-front*11.));
      }
      gl_FragColor=vec4(shade.rgb,clamp(a*shade.a,0.,1.));
      #include <colorspace_fragment>
    }`)
}

function activity(who){
  if(who.chair&&who.returnTo)return 0xb9a1ff
  if(who.completed)return mint
  if(who.pulse||who.reading)return cyan
  switch(who.agent.status){
    case 'Working':return blue
    case 'Watching':return cyan
    case 'Blocked':return 0xff7368
    case 'Permission':case 'Queued':return gold
    default:return 0x96d7ff
  }
}

export function createSignals(scene){
  const lines=paths(scene),lights=beacons(scene)
  // Shade the scene under the network, leaving the HUD, gem links and
  // signal packets at full contrast. Avoid a render target or bloom pass.
  const shade=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    transparent:true,depthTest:false,depthWrite:false,
    vertexShader:'varying vec2 p;void main(){p=position.xy;gl_Position=vec4(p,0.,1.);}',
    fragmentShader:'varying vec2 p;void main(){gl_FragColor=vec4(.014,.031,.11,.18+.14*dot(p,p));}'
  }))
  shade.frustumCulled=false
  shade.visible=false
  shade.renderOrder=9
  scene.add(shade)
  const a=new T.Vector3(),b=new T.Vector3(),color=new T.Color()
  function line(from,to,tint,strength,packet=-1){
    const i=lines.index()
    if(i<0)return
    const lift=clamp(from.distanceTo(to)*.18,.67,4.9)
    color.setHex(tint)
    lines.data.origin.setXYZW(i,from.x,from.y,from.z,lift)
    lines.data.target.setXYZW(i,to.x,to.y,to.z,packet)
    lines.data.tint.setXYZW(i,color.r,color.g,color.b,strength)
  }
  function light(x,y,z,r,tint,strength,type=0,phase=0){
    const i=lights.index()
    if(i<0)return
    color.setHex(tint)
    lights.data.center.setXYZW(i,x,y,z,r)
    lights.data.tint.setXYZW(i,color.r,color.g,color.b,strength)
    lights.data.style.setXYZW(i,type,phase,0,0)
  }
  function gem(point,who){
    point.copy(who.unit.position)
    point.y+=2.16
    return point
  }
  function draw(props,team,scale,time,reduced){
    lines.begin(scale);lights.begin(scale)
    const {network,meeting}=props
    shade.visible=!!network&&!props.dismissed
    // No dispatch effects or status previews over the Security sequence.
    if(!props.dismissed)for(const who of team.values()){
      if(!who.unit.visible||who.agent.id===props.pendingTarget)continue
      const {status,id}=who.agent
      const p=who.unit.position
      gem(a,who)
      const talking=who.seated&&meeting?.speaking===id
      if(talking&&!network)light(p.x,.102,p.z,1.07,gold,1)
      if(who.chair&&who.returnTo){
        const {x,side}=who.chair
        const radial=talking&&!reduced?.042*Math.sin(time*6):0
        light(centers.conference.x+x,1.16,side*.68,.21+radial,talking?gold:who.seated?mint:gold,who.seated?1:.6,1)
      }
      const tint=talking?gold:activity(who)
      if(network){
        const attending=who.chair&&who.returnTo
        const active=who.reading||status==='Working'||talking
        const idle=status==='Standby'&&!who.pulse&&!who.completed&&!active&&!attending
        const pulse=who.completed||who.pulse
        const amount=who.completed?2.6-who.completed:1.9-who.pulse
        const strength=idle?(team.size>12?.26:.54):active||pulse?.99:.75
        if(pulse)line(a,hub,tint,strength,reduced?-1:amount*.72)
        else if(attending)line(a,table,tint,strength,!reduced&&talking?(time*.69)%1.14:-1)
        else line(hub,a,tint,strength,!reduced&&active?(time*.45+who.i*.37)%1.12:-1)
        light(p.x,p.y+.058,p.z,Math.max(.81,10/scale),tint,idle?.64:1)
        const desk=destination(who)
        if(desk&&!attending&&Math.hypot(desk.x-p.x,desk.z-p.z)>2){
          b.set(desk.x,.14,desk.z)
          line(a,b,tint,-.6)
          light(b.x,b.y,b.z,.78,tint,.84,1)
        }
      }
      const handoff=who.handoff
      const from=handoff&&team.get(handoff.from)
      if(from&&from.agent.id!==props.pendingTarget){
        const progress=(3.5-handoff.remaining)/2.38
        line(gem(b,from),a,mint,Math.min(1,handoff.remaining*1.45),reduced?-1:progress)
      }
      if(who.completed&&!reduced){
        const phase=(2.6-who.completed)/1.54
        if(phase<1)light(a.x,a.y,a.z,clamp(57/scale,.59,1.8),gold,1,2,phase)
      }
    }
    if(network&&!props.dismissed){
      const paired=new Set()
      for(const task of props.tasks||[]){
        if(!task.nextAgentId||!['Queued','Working','Permission'].includes(task.status))continue
        const from=team.get(task.agentId),to=team.get(task.nextAgentId)
        if(!from||!to||from===to||paired.has(from)||props.pendingTarget===task.agentId||props.pendingTarget===task.nextAgentId)continue
        paired.add(from)
        // A scheduled handoff has no moving packet until ownership changes.
        line(gem(a,from),gem(b,to),mint,-.84)
      }
    }
    lines.flush();lights.flush()
  }
  return {draw,dispose(){
    lines.dispose();lights.dispose()
    shade.removeFromParent();shade.geometry.dispose();shade.material.dispose()
  }}
}
