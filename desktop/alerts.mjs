// Only the main process decides when the player has opted in. Never include
// a profile, mission, message, watch payload or identifier in a system alert.
const alerts = new Map([
  ['permission', ['Permission requested', 'Review a workspace access request in Midas Operandi.', 3000]],
  ['complete', ['Mission complete', 'Your mission report is ready in Midas Operandi.', 5000]],
  ['chat', ['New message', 'An agent has replied in Midas Operandi.', 5000]],
  ['watch', ['Watch alert', 'Open Watches in Midas Operandi to review the alert.', 30000]],
  ['watchDone', ['Watch complete', 'A scheduled watch has finished. Open its recap in Midas Operandi.', 30000]],
  ['reminder', ['Reminder due', 'An agent has a reminder for you in Midas Operandi.', 5000]],
  ['standup', ['Standup update', 'A team response is ready in Midas Operandi.', 15000]],
  ['meeting', ['Meeting feedback', 'A meeting reply is ready in Midas Operandi.', 15000]],
])

export function createAlerts({ Notification, window:getWindow, onFailure, clock = () => performance.now() }) {
  const next = new Map()
  const active = new Map()

  // Electron can report support even when OS policy prevents delivery.
  // Unsigned macOS builds can emit 'failed' after show() has returned.
  function supported() {
    try { return typeof Notification === 'function' && Notification.isSupported() === true }
    catch { return false }
  }

  function background() {
    try {
      const win = getWindow()
      return !!win && !win.isDestroyed() && !(win.isFocused() && win.isVisible())
    } catch { return false }
  }

  function focus() {
    try {
      const win = getWindow()
      if (!win || win.isDestroyed()) return
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
    } catch { /* The window may have closed during the click. */ }
  }

  function deliver(kind) {
    const spec = alerts.get(kind)
    if (!spec || !background() || !supported()) return false
    const [title, body, interval] = spec
    const now = clock()
    if (now < (next.get(kind) ?? 0)) return false
    next.set(kind, now + interval)

    // Electron does not guarantee a close event. Keep at most one live
    // notification per kind and invalidate its callbacks before replacement.
    active.get(kind)?.()
    let notice, failed = false
    function release(close = false) {
      if (active.get(kind) !== dismiss) return false
      active.delete(kind)
      notice?.off?.('click', clicked)
      notice?.off?.('close', closed)
      notice?.off?.('failed', failure)
      if (close) {
        try { notice?.close() } catch { /* Already dismissed by the OS. */ }
      }
      return true
    }
    function dismiss() { release(true) }
    function clicked() { if (release(true)) focus() }
    function closed(event) {
      // A Windows banner can time out while still clickable in Action Center.
      if (event?.reason !== 'timedOut') release()
    }
    function failure() {
      if (!release(true)) return
      failed = true
      try { onFailure?.() } catch { /* Reporting an alert must not stop work. */ }
    }

    active.set(kind, dismiss)
    try {
      notice = new Notification({ title, body, silent:true })
      notice.on('click', clicked)
      notice.on('close', closed)
      notice.on('failed', failure)
      notice.show()
    } catch { failure() }
    return !failed
  }

  function clear() {
    next.clear()
    for (const dismiss of active.values()) dismiss()
  }
  return { supported, deliver, clear }
}
