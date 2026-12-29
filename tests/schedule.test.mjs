import test from 'node:test'
import assert from 'node:assert/strict'
import { validSchedule, nextCheck, reserve } from '../server/watch-schedule.mjs'

const spec={every:[300,86400]}
const daily={every:86400,dayTime:'09:15'}

test('schedules accept a supported interval, optional daily wall time and up to 1,000 future attempts',()=>{
  for(const dayTime of [undefined,null,'','00:00','09:15','23:59'])
    for(const remaining of [undefined,null,1,1000])
      assert.doesNotThrow(()=>validSchedule(spec,{every:86400,dayTime,remaining}))
  for(const dayTime of ['9:15','24:00','00:60','-1:15','09:15:00','09:15Z',' 09:15','09:15\n',false,[],915])
    assert.throws(()=>validSchedule(spec,{every:86400,dayTime}),/daily time/i)
  for(const remaining of [0,-1,1001,1.5,'1',false,NaN,Infinity,[],{}])
    assert.throws(()=>validSchedule(spec,{...daily,remaining}),/checks/i)
  assert.throws(()=>validSchedule(spec,{every:300,dayTime:'09:15'}),/daily time/i)
  assert.throws(()=>validSchedule(spec,{every:'86400'}),/interval/i)
})

// Only change the test worker's time zone. The CI host may use any zone.
function chicago(t){
  const prior=process.env.TZ
  process.env.TZ='America/Chicago'
  t.after(()=>{if(prior===undefined)delete process.env.TZ;else process.env.TZ=prior})
}

test('local daily checks stay at the selected minute over 23-hour and 25-hour days',t=>{
  chicago(t)
  for(const [before,after,hours] of [
    ['2025-03-08T15:15:00Z','2025-03-09T14:15:00Z',23],
    ['2025-11-01T14:15:00Z','2025-11-02T15:15:00Z',25],
  ]){
    const at=Date.parse(before),next=Date.parse(after)
    assert.equal(nextCheck(daily,at-1),at)
    assert.equal(nextCheck(daily,at),next)
    assert.equal(nextCheck(daily,at+1),next)
    assert.equal(next-at,hours*3600_000)
    assert.equal(nextCheck({every:86400},at),at+86400_000)
  }
})

test('a skipped clock time advances through the DST gap and the repeated hour runs only once',t=>{
  chicago(t)
  const spring={...daily,dayTime:'02:30'},fall={...daily,dayTime:'01:30'}
  const gap=Date.parse('2025-03-09T08:30:00Z') // 03:30 local
  assert.equal(nextCheck(spring,Date.parse('2025-03-08T08:30:00Z')),gap)
  assert.equal(nextCheck(spring,gap),Date.parse('2025-03-10T07:30:00Z'))
  const first=Date.parse('2025-11-02T06:30:00Z')
  const tomorrow=Date.parse('2025-11-03T07:30:00Z')
  assert.equal(nextCheck(fall,first-1),first)
  assert.equal(nextCheck(fall,first),tomorrow)
  assert.equal(nextCheck(fall,first+45*60_000),tomorrow)
})

test('reserving a final attempt consumes it once and an exhausted schedule stays unchanged',()=>{
  const limited={every:300,remaining:1}
  reserve(limited,1000)
  assert.deepEqual(limited,{every:300,remaining:0,nextAt:301000})
  assert.throws(()=>reserve(limited,301000),/limit/)
  assert.equal(limited.nextAt,301000)
  const unlimited={every:300,remaining:null}
  reserve(unlimited,1000)
  reserve(unlimited,301000)
  assert.deepEqual(unlimited,{every:300,remaining:null,nextAt:601000})
})
