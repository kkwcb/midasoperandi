import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createAlerts } from '../desktop/alerts.mjs'

const kinds = ['permission', 'complete', 'chat', 'watch', 'watchDone', 'reminder', 'standup', 'meeting']

function setup() {
  const notices = [], failures = [], calls = []
  const state = { now:0, visible:true, focused:false, destroyed:false, minimized:false }
  const win = {
    isDestroyed:() => state.destroyed,
    isVisible:() => state.visible,
    isFocused:() => state.focused,
    isMinimized:() => state.minimized,
    restore:() => calls.push('restore'),
    show:() => calls.push('show'),
    focus:() => calls.push('focus'),
  }
  class Notification extends EventEmitter {
    static isSupported() { return true }
    constructor(options) {
      super()
      if (state.fail === 'constructor') throw Error('Private native message')
      this.options = options
      this.shown = this.closed = 0
      notices.push(this)
    }
    show() {
      ++this.shown
      if (state.fail === 'show') throw Error('Private native message')
      if (state.fail === 'sync') this.emit('failed', {}, 'Private native message')
    }
    close() {
      ++this.closed
      if (state.fail === 'close') throw Error('Already gone')
      this.emit('close', { reason:'applicationHidden' })
    }
  }
  const tracker = createAlerts({
    Notification, window:() => state.missing ? null : win, clock:() => state.now,
    onFailure:(...args) => failures.push(args),
  })
  return { ...tracker, Notification, state, win, notices, failures, calls }
}

test('creation and support checks never show a notification, unsupported runtimes stay quiet', () => {
  const d = setup()
  assert.equal(d.supported(), true)
  assert.deepEqual(d.notices, [])
  for (const probe of [undefined, () => false, () => { throw Error('Unsupported') }]) {
    d.Notification.isSupported = probe
    assert.equal(d.supported(), false)
    assert.equal(d.deliver('chat'), false)
  }
  const absent = createAlerts({ window:() => d.win })
  assert.equal(absent.supported(), false)
  assert.equal(absent.deliver('permission'), false)
  assert.deepEqual(d.notices, [])
  assert.deepEqual(d.failures, [])
})

test('only the fixed, short, silent notices can reach the OS', () => {
  const d = setup()
  const payload = { kind:'permission', title:'Private', id:'Synthetic', text:'Secret',
    toString() { throw Error('Do not coerce input') } }
  for (const invalid of [payload, null, undefined, 1, ['chat'], 'watch ', 'toString', '__proto__', 'constructor']) {
    assert.equal(d.deliver(invalid), false)
  }
  for (const kind of kinds) assert.equal(d.deliver(kind, payload), true)
  assert.equal(d.notices.length, kinds.length)
  assert.equal(new Set(d.notices.map(n => n.options.title)).size, kinds.length)
  for (const n of d.notices) {
    const { title, body } = n.options
    assert.equal(n.shown, 1)
    assert.deepEqual(n.options, { title, body, silent:true })
    assert.ok(title && body && Buffer.byteLength(title + body) < 256)
    assert.match(body, /Midas Operandi/)
    assert.doesNotMatch(title + body, /Private|Synthetic|Secret/)
  }
  assert.deepEqual(d.calls, [])
})

test('focused and visible windows suppress delivery without spending the cooldown', () => {
  const d = setup()
  d.state.focused = true
  assert.equal(d.deliver('complete'), false)
  d.state.visible = false
  assert.equal(d.deliver('complete'), true)
  d.state.visible = true
  d.state.focused = false
  assert.equal(d.deliver('chat'), true)
  d.state.destroyed = true
  assert.equal(d.deliver('watch'), false)
  d.state.missing = true
  assert.equal(d.deliver('permission'), false)
  d.state.missing = d.state.destroyed = false
  d.win.isFocused = () => { throw Error('Window closing') }
  assert.equal(d.deliver('watch'), false)
  assert.equal(d.notices.length, 2)
  assert.deepEqual(d.failures, [])
})

test('a watch burst coalesces independently of permissions and only the newest alert stays live', () => {
  const d = setup()
  for (let i = 0; i < 100; i++) d.deliver('watch')
  const [old] = d.notices
  assert.equal(d.deliver('permission'), true)
  assert.equal(d.deliver('permission'), false)
  assert.equal(d.notices.length, 2)
  d.state.now = 29999
  assert.equal(d.deliver('watch'), false)
  d.state.now++
  assert.equal(d.deliver('watch'), true)
  assert.equal(old.closed, 1)
  assert.deepEqual(old.eventNames(), [])
  old.emit('click')
  assert.deepEqual(d.calls, [])
  d.notices.at(-1).emit('click')
  assert.deepEqual(d.calls, ['show', 'focus'])
})

test('a click only restores the current live window once and never approves a request', () => {
  const d = setup()
  d.state.minimized = true
  d.deliver('permission')
  const [notice] = d.notices
  notice.emit('reply', { reply:'approve' })
  notice.emit('action', { actionIndex:0 })
  assert.deepEqual(d.calls, [])
  notice.emit('click', { action:'approve' })
  notice.emit('click')
  assert.deepEqual(d.calls, ['restore', 'show', 'focus'])
  assert.deepEqual(notice.eventNames(), [])
  d.deliver('chat')
  d.state.destroyed = true
  d.notices.at(-1).emit('click')
  assert.equal(d.calls.length, 3)
})

test('dismissal releases listeners and a timed-out Windows banner can still be clicked', () => {
  const d = setup()
  d.deliver('chat')
  d.deliver('standup')
  const [chat, standup] = d.notices
  chat.emit('close', { reason:'userCanceled' })
  chat.emit('click')
  assert.deepEqual(chat.eventNames(), [])
  assert.equal(d.deliver('chat'), false)
  assert.deepEqual(d.calls, [])
  standup.emit('close', { reason:'timedOut' })
  standup.emit('click')
  assert.deepEqual(d.calls, ['show', 'focus'])
})

test('clear invalidates delayed events even after enabling alerts again and tolerates native close errors', () => {
  const d = setup()
  for (const kind of kinds) d.deliver(kind)
  const [old] = d.notices
  const click = old.listeners('click')[0]
  const fail = old.listeners('failed')[0]
  d.state.fail = 'close'
  d.clear()
  d.clear()
  for (const n of d.notices) {
    assert.equal(n.closed, 1)
    assert.deepEqual(n.eventNames(), [])
  }
  assert.equal(d.deliver('permission'), true)
  click()
  fail({}, 'Private native message')
  assert.deepEqual(d.calls, [])
  assert.deepEqual(d.failures, [])
  d.notices.at(-1).emit('click')
  assert.deepEqual(d.calls, ['show', 'focus'])
})

test('native errors are contained and reported once without passing any native text', () => {
  for (const stage of ['constructor', 'show', 'sync', 'async']) {
    const d = setup()
    d.state.fail = stage
    assert.equal(d.deliver('chat'), stage === 'async')
    const [n] = d.notices
    n?.emit('failed', {}, 'Private native message')
    n?.emit('failed', {}, 'Duplicate')
    n?.emit('click')
    assert.deepEqual(d.failures, [[]])
    assert.deepEqual(d.calls, [])
    assert.deepEqual(n?.eventNames() ?? [], [])
    assert.equal(d.deliver('chat'), false)
  }
})
