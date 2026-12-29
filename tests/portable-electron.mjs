// Both Playwright suites use disposable teams. Keep API keys, CI tokens,
// NODE_OPTIONS and unrelated Subrosa overrides out of the child process.
import { join } from 'node:path'
import { rm } from 'node:fs/promises'

export function offlineOptions(directory,cli=join(directory,'missing-cli.exe')) {
  const env = {SUBROSA_HOME:directory, SUBROSA_CODEX:cli}
  for (const key of [
    'HOME','USER','LANG','LC_ALL','TMPDIR','TEMP','TMP','PATH',
    'DISPLAY','XAUTHORITY','XDG_RUNTIME_DIR','WAYLAND_DISPLAY','DBUS_SESSION_BUS_ADDRESS',
    'SystemRoot','SystemDrive','ComSpec','PATHEXT','USERPROFILE','APPDATA','LOCALAPPDATA','ProgramFiles',
  ]) if (process.env[key] !== undefined) env[key] = process.env[key]
  return {
    args:['--disable-background-networking','--mute-audio','--use-mock-keychain'],
    // Playwright adds --no-sandbox on Linux unless this is explicit.
    chromiumSandbox:true, offline:true, acceptDownloads:false, env, timeout:60_000,
  }
}

export async function closeFixture(app,directory) {
  try { await app?.close() }
  finally {
    // Windows can retain handles to Chromium profile files briefly after exit.
    await rm(directory,{recursive:true,force:true,maxRetries:8,retryDelay:150})
  }
}
