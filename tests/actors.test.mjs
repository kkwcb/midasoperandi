import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {createActors} from '../src/actors.js'

test('all operative rigs animate without moving their world anchors or the rest of the team',()=>{
  const scene=new T.Scene(),actors=createActors(scene)
  const kinds=[...Array(8).fill('agent'),'guard','npc','boss']
  const units=kinds.map((kind,i)=>actors.create({avatar:String(i),color:'#60f4c3'},kind,i))
  for(const [i,unit] of units.entries()){
    const mesh=unit.children.find(obj=>obj.isSkinnedMesh)
    assert.ok(mesh)
    unit.position.set(-2,.04,i)
    unit.rotation.y=.71
    unit.updateMatrixWorld()
    const before=mesh.skeleton.bones.map(bone=>bone.matrixWorld.clone())
    for(const action of ['work','walk','escort','seized','throw','flail','idle']){
      actors.pose(unit,.338,{action,phase:.6,speed:action==='walk'?2.8:0,selected:true,marked:action==='seized'})
      unit.updateMatrixWorld()
      for(const bone of mesh.skeleton.bones)assert.ok(bone.matrixWorld.elements.every(Number.isFinite))
      assert.deepEqual(unit.position.toArray(),[-2,.04,i])
      assert.equal(unit.rotation.y,.71)
    }
    assert.ok(mesh.skeleton.bones.some((bone,j)=>!bone.matrixWorld.equals(before[j])))
  }
  actors.remove(units[0])
  assert.deepEqual(scene.children,units.slice(1))
  actors.dispose()
  assert.equal(scene.children.length,0)
})

test('both sharks breach in sequence, the spray is repeatable and skipping clears it',()=>{
  const scene=new T.Scene(),actors=createActors(scene)
  actors.pool(12,.15,15)
  const swimmers=scene.children.filter(o=>o.isGroup&&o.visible)
  assert.equal(swimmers.length,2)
  const strike=elapsed=>{
    actors.swim(11+elapsed,{x:11.38,z:15,elapsed})
    const instances=scene.children.filter(o=>o.isInstancedMesh&&o.visible)
    assert.ok(instances.every(o=>o.instanceMatrix.array.every(Number.isFinite)))
    return instances.map(o=>o.count)
  }
  const quiet=strike(-1.4)
  strike(.45)
  assert.ok(swimmers[0].position.y>.15&&swimmers[1].position.y<.15)
  const spray=strike(.86)
  assert.ok(spray.length>quiet.length)
  strike(1.72)
  assert.ok(swimmers[1].position.y>.15&&swimmers[0].position.y<.15)
  assert.deepEqual(strike(.86),spray)
  actors.swim(11)
  assert.equal(scene.children.filter(o=>o.isInstancedMesh&&o.visible).length,quiet.length)
  actors.dispose()
  assert.equal(scene.children.length,0)
})

test('each guard keeps hold of a wrist while the agent struggles',()=>{
  const scene=new T.Scene(),actors=createActors(scene)
  const target=actors.create({avatar:'6',color:'#60f4c3'},'agent',0)
  const guards=[-1,1].map((s,i)=>{
    const guard=actors.create(null,'guard',i)
    guard.position.set(s*.817,0,.56)
    return guard
  })
  const hands=unit=>unit.children.find(o=>o.isSkinnedMesh).skeleton.bones
    .filter(bone=>bone.name.endsWith('Wrist')).map(bone=>bone.getWorldPosition(new T.Vector3()))
  for(let i=0;i<60;i++){
    actors.pose(target,i/30,{action:'seized',grip:1})
    const wrists=hands(target)
    for(const [side,guard] of guards.entries()){
      actors.pose(guard,i/30+side*.51,{action:'escort',grip:1,speed:3.6})
      assert.ok(hands(guard)[1-side].distanceTo(wrists[side])<.12)
    }
  }
  actors.dispose()
})

test('guard soles and trailing boots stay near the deck during the drag',()=>{
  const scene=new T.Scene(),actors=createActors(scene)
  for(const action of ['seized','escort']){
    const unit=action==='escort'?actors.create(null,'guard',0):actors.create({avatar:'6',color:'#60f4c3'})
    unit.position.y=.04
    const boots=unit.children.find(o=>o.isSkinnedMesh).skeleton.bones.filter(b=>b.name.endsWith('Boot'))
    assert.equal(boots.length,2)
    let separation
    for(let i=0;i<120;i++){
      actors.pose(unit,i/60,{action,grip:1,speed:3.6})
      const soles=boots.flatMap(b=>[-.108,.23].map(z=>b.localToWorld(new T.Vector3(0,-.128,z)).y))
      const contact=Math.min(...soles)
      assert.ok(contact>-.01 && contact<(action==='escort'?.01:.04))
      if(action==='seized'){
        const [left,right]=boots.map(b=>b.getWorldPosition(new T.Vector3()))
        separation??=left.z-right.z
        assert.ok(Math.abs((left.z-right.z)-separation)<.005,'the boots must trail without taking steps')
      }
    }
  }
  actors.dispose()
})

test('guards touch their earpiece and flash a visible radio signal before departing',()=>{
  const scene=new T.Scene(),actors=createActors(scene)
  for(let i=0;i<2;i++){
    const unit=actors.create(null,'guard',i)
    const signal=unit.getObjectByName('radioSignal')
    const head=unit.getObjectByName('guardHead')
    const wrist=unit.getObjectByName('rightWrist')
    assert.ok(signal.scale.x<.001)
    unit.rotation.y=i?-.55:.55
    for(const phase of [.3,.5,.7]){
      actors.pose(unit,i+.73,{action:'radio',phase,view:{angle:.58,tilt:.72}})
      assert.ok(signal.scale.x>.6)
      const earpiece=head.localToWorld(new T.Vector3(.31,0,.01))
      assert.ok(wrist.getWorldPosition(new T.Vector3()).distanceTo(earpiece)<.1)
    }
    actors.pose(unit,2,{action:'walk',speed:4.4})
    assert.ok(signal.scale.x<.001)
  }
  actors.dispose()
})
