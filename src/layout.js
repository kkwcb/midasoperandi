// Geometry and navigation share metres, with north along -Z. The bridges
// connect the deck centres. The pool has a dry landing on its western side.
export const pitch=14.5, edge=6, bridge=3
export const floors=[
  ['hr','HR',-2,-1],['finance','Finance',-1,-1],['trading','Trading',0,-1],['office','CEO office',1,-1],
  ['it','IT room',-2,0],['conference','Conference',-1,0],['lair','Command',0,0],['work','Workroom',1,0],
  ['break','Break room',-1,1],['security','Security',0,1],['sharks','Shark tank',1,1]
].map(([id,label,x,z])=>[id,label,x*pitch,z*pitch])
export const centers=Object.fromEntries(floors.map(([id,,x,z])=>[id,{x,z}]))
// The first pairs face one another near the head of the table. The aisle
// behind each chair remains on the same walk mesh as the rest of the base.
export const chairs=[-.75,.75,-2.25,2.25].flatMap(x=>[-1,1].map(side=>({
  x,z:side*1.52,side,yaw:side===1?Math.PI:0
})))
export const pool={x:pitch+1.35,z:pitch,y:.15}
export const landing={x:pitch-2.95,z:pitch}
const spans=[]
for(const [id,,x,z] of floors){
  for(const [to,,u,v] of floors){
    if(id==='work' && to==='sharks')continue
    if(u===x+pitch && z===v || v===z+pitch && x===u)
      spans.push({from:id,to,x:(x+u)/2,z:(z+v)/2,horizontal:z===v})
  }
}
export const links=spans
export function roomAt(x,z){
  return floors.find(([key,,u,v])=>Math.abs(x-u)<=edge && Math.abs(z-v)<=(key==='sharks'?7.25:edge))?.[0]
}
// Furniture footprints. Keep an unobstructed perimeter aisle in every room.
const props={
  // Keep both Command entrances between the terminals and the sofas.
  lair:[[-1.55,-1.55,2.64],[-4.85,-2.62,1.08,2.44],[-2.62,-4.85,2.44,1.08],
    [-4.52,2.9,1.11,2.93],[2.9,-4.52,2.93,1.11],[-3.37,1.98,.41],[1.98,-3.37,.41],
    [-4.65,-4.65,1.32],[-4.83,4.88,.44],[4.88,-4.83,.44]],
  conference:[[0,0,6.3,4.35]],
  office:[[0,-1.38,4.55,3.7],[-3.58,1.12,1.42,3.02],[1.52,1.1,1.1,1.05]],
  hr:[[0,0,2.08]],
  break:[[-.34,.1,3.2,1.8],[-3.82,0,1.23,3.1],[.3,-3.86,2.93,1.11],[3.78,-2,1.4,3.22],[-.24,2.4,3.56,.86]],
  security:[[-2.62,-2.6,2.73,1.52],[2.62,-2.6,2.73,1.52],[-3.81,2.42,1.18,3.3]],
  it:[[0,-3,7.7,1.38],[-1.4,.55,5.08,1.38],[2.88,1.77,2.64,1.59]],
  finance:[[0,-4.1,12,3.55],[-1.45,-1.5,2.52,1.73],[1.45,-1.5,2.52,1.73],[3.52,2.35,1.15],[3.52,.5,1.15]],
  trading:[[0,-4.1,12,3.55],[-2,-.82,2.62,1.25],[2,-.82,2.62,1.25],[-2.35,2.63,2.6,1.33],[2.35,2.63,2.6,1.33]],
  work:[-2.45,2.45].flatMap(x=>[-2.45,2.45].map(z=>[x,z,2.67,1.34])),
  sharks:[]
}
function walkable(x,z) {
  for(const [id,,u,v] of floors){
    const a=x-u,b=z-v
    if(Math.abs(a)>5.42||Math.abs(b)>5.42)continue
    if(id==='sharks') return a< -2.55 && Math.abs(b)<4.8
    return !props[id].some(([p,q,w,d])=>d?Math.abs(a-p)<w/2+.31&&Math.abs(b-q)<d/2+.31:
      Math.hypot(a-p,b-q)<w+.24)
  }
  return spans.some(({x:u,z:v,horizontal})=>Math.abs(x-u)<(horizontal?2.25:1.05)&&Math.abs(z-v)<(horizontal?1.05:2.25))
}

// Cached quarter-metre grid. A breadth-first search only runs on new orders.
// Smooth the result by checking every shortcut against the same walk mesh.
const width=240, height=184
const grid=new Uint8Array(width*height),visited=new Int32Array(grid.length),queue=new Int32Array(grid.length)
const cell=(x,z)=>Math.round((x+36)*4)+width*Math.round((z+23)*4)
const point=i=>({x:i%width/4-36,z:Math.floor(i/width)/4-23})
for(let i=0;i<grid.length;i++){
  const p=point(i)
  grid[i]=walkable(p.x,p.z)?1:0
}
function nearest({x,z}){
  x=Math.max(-34,Math.min(20,x))
  z=Math.max(-20,Math.min(20,z))
  const at=cell(x,z)
  if(grid[at])return at
  let d=Infinity,result
  for(let i=0;i<grid.length;i++){
    if(!grid[i])continue
    const p=point(i),e=(p.x-x)**2+(p.z-z)**2
    if(e<d){d=e;result=i}
  }
  return result
}
const pickupRadius=.67
export function clear(a,b,avoid){
  // A guard approaching the far wrist must go around the waiting agent.
  if(avoid){
    const dx=b.x-a.x,dz=b.z-a.z
    const u=Math.min(1,Math.max(0,((avoid.x-a.x)*dx+(avoid.z-a.z)*dz)/(dx*dx+dz*dz||1)))
    if((a.x+u*dx-avoid.x)**2+(a.z+u*dz-avoid.z)**2<(avoid.radius??pickupRadius)**2)return false
  }
  const n=Math.ceil(Math.hypot(a.x-b.x,a.z-b.z)*9)
  for(let i=1;i<=n;i++)if(!grid[cell(a.x+(b.x-a.x)*i/n,a.z+(b.z-a.z)*i/n)])return false
  return true
}
export function route(a,b,avoid){
  const start=nearest(a),end=nearest(b)
  if(avoid&&(!clear(a,a,avoid)||!clear(point(end),point(end),avoid)))avoid=null
  if(clear(a,point(end),avoid))return [point(end)]
  visited.fill(-1)
  queue[0]=start
  visited[start]=start
  let last=1
  for(let i=0;i<last&&visited[end]<0;i++){
    const index=queue[i]
    for(const n of [index-1,index+1,index-width,index+width]){
      if(!grid[n]||visited[n]!==-1)continue
      if(avoid){
        const p=point(n)
        if((p.x-avoid.x)**2+(p.z-avoid.z)**2<(avoid.radius??pickupRadius)**2)continue
      }
      visited[n]=index
      queue[last++]=n
    }
  }
  if(visited[end]<0)return avoid?route(a,b):[]
  const stack=[]
  for(let i=end;i!==start;i=visited[i])stack.push(point(i))
  const path=[]
  let p=a
  while(stack.length){
    let i=0
    while(i<stack.length-1&&!clear(p,stack[i],avoid))i++
    p=stack[i]
    path.push(p)
    stack.length=i
  }
  return path
}
export function spot(id,dx=0,dz=0){
  const {x,z}=centers[id]
  return point(nearest({x:x+dx,z:z+dz}))
}

// A three-person escort needs clearance on both sides of the route. Compute
// a cost-to-go map from the tank once. The centre of each bridge stays cheap,
// and narrow cells are still reachable for a pickup behind a desk.
const clearance=new Uint8Array(grid)
for(let radius=1;radius<=4;radius++){
  for(let i=0;i<grid.length;i++){
    if(clearance[i]===radius&&[i+1,i-1,i-width,i+width].every(j=>clearance[j]>=radius))
      clearance[i]++
  }
}
const costs=[Infinity,58,24,7,2,1]
const nextCell=new Int32Array(grid.length),dist=new Float64Array(grid.length)
function buildEscortRoutes(){
  const end=nearest(landing)
  const buckets=[[end]]
  dist.fill(Infinity)
  dist[end]=0
  for(let score=0;score<buckets.length;score++){
    if(!buckets[score])continue
    for(const current of buckets[score]){
      if(score!==dist[current])continue
      for(const n of [current-1,current+1,current-width,current+width]){
        const alt=score+costs[clearance[n]]
        if(alt<dist[n]){
          dist[n]=alt
          nextCell[n]=current
          ;(buckets[alt]??=[]).push(n)
        }
      }
    }
  }
}
buildEscortRoutes()

export function escortRoute(from){
  let at=nearest(from)
  const waypoints=[]
  if(!Number.isFinite(dist[at]))return route(from,landing)
  // Relax bends where possible, without shaving the margins off doorways.
  while(dist[at]>0){
    let last=nextCell[at]
    const start=point(at)
    for(let k=last;dist[k]>0;k=nextCell[k]){
      const candidate=nextCell[k],end=point(candidate)
      const d=Math.hypot(end.x-start.x,end.z-start.z)
      const n=Math.ceil(d*10)
      let cost=0
      for(let i=1;i<=n;i++){
        const idx=cell(start.x+(end.x-start.x)*i/n,start.z+(end.z-start.z)*i/n)
        cost+=costs[clearance[idx]]
      }
      // A shortcut needs the same clearance budget as the original path.
      // Scale the sample costs back to quarter-metre grid steps.
      if(cost*d*4/n<=dist[at]-dist[candidate]+.65)last=candidate
      else if(n>32)break
    }
    waypoints.push(point(last))
    at=last
  }
  return waypoints
}
