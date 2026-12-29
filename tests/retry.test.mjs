import test from 'node:test'
import assert from 'node:assert/strict'
import { buildPrompt, delegates } from '../server/prompt.mjs'
import { recruit } from '../server/store.mjs'
import { act, block, complete } from '../server/team.mjs'

const online = { available: true }
const answer = (handoffTo, handoffNote = '') => ({ reply: 'Draft', memory: '', handoffTo, handoffNote })

function setup() {
  const agents = ['Vega', 'Nova', 'Atlas', 'Cipher'].map(name => recruit({ name }))
  const data = { agents, jobs: [], tasks: [], standup: [], write: false }
  const taskId = act(data, online, 'assign', { agentId: agents[0].id, title: 'Write a brief', autoDelegate: true })
  return { data, taskId }
}

test('interrupted handoffs retain the assignment, previous owners and transfer limit on retry', () => {
  const { data, taskId } = setup()
  const note = 'Check the figures.\nFlag unsupported claims.'
  complete(data, online, data.jobs.shift(), answer('Nova', note))
  // Older saves only had the assignment and owner chain in the pending job.
  const restored = JSON.parse(JSON.stringify(data))
  delete restored.tasks[0].step
  block(restored, restored.jobs.shift(), 'Interrupted')
  act(restored, online, 'retry', { taskId })
  const job = restored.jobs[0]
  const context = JSON.parse(buildPrompt(restored, job, false).split('\n').at(-1))
  assert.equal(context.assignment, note)
  assert.equal(context.mission.previousResult, 'Draft')
  assert.deepEqual(delegates(restored, job).map(a => a.name), ['Atlas', 'Cipher'])
  complete(restored, online, restored.jobs.shift(), answer('Atlas', 'Finalize'))
  block(restored, restored.jobs.shift(), 'Disconnected')
  act(restored, online, 'retry', { taskId })
  assert.equal(restored.jobs[0].text, 'Finalize')
  assert.deepEqual(delegates(restored, restored.jobs[0]), [])
})

test('a manual handoff cannot bounce back, even after cancellation and offline retry', () => {
  const { data, taskId } = setup()
  const agentId = data.agents[1].id
  act(data, online, 'handoff', { taskId, agentId, note: 'Check the draft' })
  assert(!delegates(data, data.jobs[0]).includes(data.agents[0]))
  act(data, online, 'cancel', { taskId })
  act(data, { available: false, detail: 'Offline' }, 'retry', { taskId })
  assert.equal(data.tasks[0].status, 'Blocked')
  act(data, online, 'retry', { taskId })
  assert.equal(data.jobs[0].text, 'Check the draft')
  complete(data, online, data.jobs.shift(), answer('Vega'))
  assert.equal(data.tasks[0].agentId, agentId)
  assert.equal(data.jobs.length, 0)
})

test('Run again starts a fresh owner chain with the current owner', () => {
  const { data, taskId } = setup()
  complete(data, online, data.jobs.shift(), answer('Nova'))
  complete(data, online, data.jobs.shift(), answer('Atlas'))
  complete(data, online, data.jobs.shift(), answer(''))
  assert.equal(data.tasks[0].status, 'Done')
  act(data, online, 'retry', { taskId })
  assert.equal(data.jobs[0].agentId, data.agents[2].id)
  assert.deepEqual(delegates(data, data.jobs[0]).map(a => a.name), ['Vega', 'Nova', 'Cipher'])
})
