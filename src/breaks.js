import {centers,spot} from './layout.js'

// Ambient dialogue is local scenery. It never reads a conversation, a
// workspace or a task, and it never writes to the team's history.
const exchanges=[
  ['Who put a tiny crown on the coffee machine?', 'It made employee of the month.', 'Again?', 'It shows up at six.'],
  ['The sharks have a group chat.', 'How do they type?', 'One fin at a time.'],
  ['I asked for a raise.', 'How did it go?', 'My desk is on a platform now.'],
  ['Do you ever miss daylight?', 'I have a window.', 'That’s a screen.', 'Please let me have this.'],
  ['Last biscuit. Split it?', 'Sixty-forty.', 'Which half do I get?', 'The bigger one. I had three.'],
  ['I beat the oracle at pool.', 'Did she see it coming?', 'She brought her own tissues.'],
  ['The volcano is rumbling again.', 'That’s the espresso machine.', 'Make mine a double.'],
  ['What would you do with a million dollars?', 'Buy a second sofa.', 'We have two.', 'Then we’re halfway there.'],
  ['Who booked the conference room all day?', 'The committee on shorter meetings.', 'Of course.'],
  ['Do you think Big Boss plays pool?', 'I think Big Boss owns the pool.', 'Wrong pool.'],
  ['How’s your Greek?', 'Good enough to order lunch.', 'Can you order for twelve?', 'I only know the word for olives.'],
  ['Midas couldn’t eat his lunch.', 'Everything turned to gold?', 'No. Somebody took it from the fridge.'],
  ['The new guard called me “sir.”', 'He calls the vending machine “sir.”', 'It has his change.'],
  ['Why is there a ladder in the server room?', 'Someone said we need to scale up.'],
  ['Tea or coffee?', 'Tea. The last coffee made me see tomorrow.', 'Anything good?', 'We get bagels.'],
  ['You chalked my cue.', 'You looked busy.', 'Thanks. Rack them up?']
]
// Two inward-facing sofas. Routes end on the clear floor at their feet.
const room=centers.break
const places=[
  {aisle:spot('break',-2.5,.58),x:room.x-3.39,z:room.z+.59,yaw:2.03},
  {aisle:spot('break',.89,-2.5),x:room.x+.89,z:room.z-3.43,yaw:-.46}
]
const idle=a=>!a.pendingPickup&&!a.desk&&!a.trader&&!a.returnTo&&!a.chair&&
  (!a.agent||a.agent.status==='Standby'&&!a.agent.currentJobId&&!a.agent.watchKind)

export function coffeeBreaks(team,staff,order){
  let pair,previous=[],line,turn=0,remaining=0,delay=10,visiting=false
  let deck=[],prior
  function next(){
    if(!deck.length)deck=exchanges.slice()
    let i=Math.floor(Math.random()*deck.length)
    if(deck[i]===prior&&deck.length>1)i=(i+1)%deck.length
    prior=deck.splice(i,1)[0]
    return prior
  }
  function end(){
    for(const a of pair){
      if(a.order==='coffee'){
        order(a,'',null)
        a.wait=.3+Math.random()*.8
      }
    }
    previous=pair
    pair=line=null
    delay=visiting?2.5:14+Math.random()*22
  }
  function sync(room=visiting?'break':'base'){
    if(room==='break'&&!visiting)delay=0
    visiting=room==='break'
    if(pair&&pair.some(a=>a.order!=='coffee'||!idle(a)||a.agent&&team.get(a.agent.id)!==a))end()
  }
  function tick(dt,selected,pickup){
    if(!pair){
      if((delay-=dt)>0)return
      delay=2
      if(pickup?.sofa&&pickup.sit||[...team.values()].some(a=>a.pendingPickup&&a.sofa))return
      const free=[...team.values()].filter(a=>!a.order&&!a.sofa&&a!==selected&&idle(a))
      if(!free.length)return
      const pick=()=>{
        const fresh=free.filter(a=>!previous.includes(a))
        const choices=fresh.length?fresh:free
        const a=choices[Math.floor(Math.random()*choices.length)]
        free.splice(free.indexOf(a),1)
        return a
      }
      const first=pick()
      pair=[first,free.length?pick():staff]
      pair.forEach((a,i)=>{
        const place=places[i]
        a.sofa=place
        a.sit=0
        order(a,'coffee',place.aisle,place.yaw)
      })
      turn=0
      remaining=.25
      return
    }
    if(pair.some(a=>a.sit!==1))return
    remaining-=dt
    if(remaining>0)return
    if(line){
      line=null
      if(turn===prior.length){end();return}
      remaining=.38
    }else{
      const text=(turn?prior:next())[turn]
      line={speaker:pair[turn%2],text}
      remaining=2.15+text.length*.049
      turn++
    }
  }
  function changeTopic(){
    if(!pair?.every(a=>a.sit===1))return
    turn=0
    line=null
    remaining=.18
  }
  return {sync,tick,changeTopic,get line(){return line},
    get stage(){return !pair?'Between breaks':pair.every(a=>a.sit===1)?'Next topic':'On their way'}}
}
