#!/usr/bin/env node
// A local stand-in for Codex CLI. Never calls a real model.
import { readFileSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

const args = process.argv.slice(2)
const mode = process.env.SUBROSA_FIXTURE_MODE
const emit = (type, data) => console.log(JSON.stringify({ type, ...data }))
if (args.join(' ') === 'login status') {
  console.error('Fixture account (private)')
  process.exit(mode === 'logged-out' ? 1 : 0)
}
const prompt = readFileSync(0, 'utf8')
const worker = mode === 'worker' && spawn(process.execPath, ['-e', 'setTimeout(()=>{}, 10000)'], {stdio:'ignore'})
if (process.env.SUBROSA_FIXTURE_RECORD) {
  const file = args[args.indexOf('--output-schema') + 1]
  writeFileSync(process.env.SUBROSA_FIXTURE_RECORD, JSON.stringify({
    unrelatedSecrets:['GITHUB_TOKEN','POLYMARKET_SECRET_KEY','X_BEARER_TOKEN'].some(key=>Object.hasOwn(process.env,key)),
    args, prompt, cwd: process.cwd(), file, schema: JSON.parse(readFileSync(file)), pid: process.pid, worker: worker?.pid
  }))
}
if (mode === 'denied') {
  console.error('Error: failed to initialize in-process app-server client: Operation not permitted (os error 1) private')
  process.exit(1)
}
emit('turn.started')
if (mode === 'hang' || worker) await delay(60_000)
const editing = prompt.includes('"mission":{"title":"Create mock-report.txt"')
if (editing) await delay(850)
if (mode === 'old-cli') {
  console.error('unexpected argument --flag with private details')
  process.exit(2)
}
emit('item.started', { item: { type: 'reasoning', text: 'private' } })
emit('item.started', { item: { type: 'command_execution', command: 'private' } })
emit('item.completed', { item: { type: 'command_execution', aggregated_output: 'private' } })
emit('item.completed', { item: { type: 'agent_message', text: 'private' } })
// Consistent speakers for the offline conference room UI test.
let feedback
if(prompt.startsWith('You are in a planning meeting')){
  const {name,earlier}=JSON.parse(prompt.split('\n').at(-1))
  const responses={
    Vega:['Start with one group of five. We can compare how long it takes them to reach the exit before we invite everyone.','Trial lead'],
    Cipher:['The doors are the bottleneck. I can build a small model to test how a second exit changes the queue.','Simulation engineer'],
    Nova:['Ask first-time visitors to find the exit without a map. I can track where they hesitate.','Observer'],
    Atlas:['Measure the slowest group as well as the average. One fast run could hide a serious delay.','Data analyst'],
    Sterling:['A budget review can wait until the trial shows whether a new door would help. Count me out for now.',''],
    Rook:['I can walk the route first. Make sure we have an observer on each blind corner.','Route scout']
  }
  feedback=earlier.length?['Start the timer at the signal. Stop when the last person crosses the line.','Timekeeper']:responses[name]
  await delay(350+Object.keys(responses).indexOf(name)*170)
}
const text = process.env.SUBROSA_FIXTURE_RESULT ?? JSON.stringify({
  reply: feedback?.[0]??(prompt.startsWith('Midas Operandi connection check.') ? 'SUBROSA_READY' : 'Fixture reply'),
  memory: 'Fixture memory', handoffTo: '', handoffNote: feedback?.[1]||'',
  permissionRequest: editing && args.includes('read-only') ? 'Create mock-report.txt in the workspace.' : ''
})
emit('item.completed', { item: { type: 'agent_message', text } })
if (mode === 'failed') emit('turn.failed', { error: { message: 'usage limit - private' } })
else if (mode !== 'partial') emit('turn.completed')
