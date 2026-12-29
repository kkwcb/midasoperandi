# What’s new in Midas Operandi 3.2

You can run the Three.js lair as a desktop game on Apple silicon, Windows x64 and Linux x64. Extract the entire folder and follow **START-HERE.txt**. No browser tab, Unity editor or developer account is required to play.

## Take a break

Visit **Rooms → Break room** to watch two off-duty agents take a seat and chat. The speech bubble follows whoever has the floor. Pick **Next topic** for a new exchange or call a meeting to bring people back to work. The [break room](break-room.png) uses local dialogue and makes no model requests.

## Lead a meeting

Open **Crew** to [follow the team](crew.png) around the lair. Call up to eight operatives into the [conference room](meeting.png). Give them a problem, hear their recommendations and ask individual follow-ups. The gold marker shows who has the floor. Save your plan before deciding whether to send assignments. Project roles leave the agents’ usual profiles intact.

You can follow a handoff, open related assignments, or ask a lead to combine the completed reports. Completed missions earn crew and individual XP. [Meeting controls](guide.md#call-a-meeting) show how to use feedback and assignments separately.

## A first mission without accounts

Choose **Open training lair**. In [Operation Velvet Moon](training.png), Vega requests approval for an edit and hands the mission to Nova. Try the weather alert, inspect the sample ledger and dispatch Security. All four exercises use a separate, disposable team. Ending training closes that session.

## Work that continues while you’re away

- **15 watch types.** Assign weather, stocks, Bluesky, X, GitHub, npm releases, Hacker News, service status, crypto, exchange rates, workspace changes, team pulse, CEO briefings, reminders or Codex reports. Thirteen work without an account. Training has samples for every type except X.
- **Schedules and handoffs.** Set an interval, a daily local time where available or a check limit. Assign one-time or repeating reminders. Hand a reminder to another operative without moving the deadline. Pause one watch or the whole desk.
- **Reports and alerts.** See up to 48 readings for each watch, including the agent on duty. Review the [triggering reading](watch-alert.png), follow its owner, draft a mission or see the recap when a limited watch ends.
- **Background mode.** Hide the window from Settings. The 3D scene, music and trading refreshes pause. Assigned work continues while the machine is awake. Return from the menu bar or tray and click the crown for [While you were away](while-away.png).

Quitting stops the scheduler. An overdue assignment catches up once on reopening. Desktop alerts are optional. The operating system can restrict them.

## Running the lair

- **Big Boss.** The [CEO office](briefing.png) shows the past day’s completions, open requests and staffing. The Workroom board opens the next mission needing attention. The IT display links directly to a watch.
- **Missions.** Check elapsed time, search the queue and move a waiting mission up. The final report opens separately from the handoff log. Contributors earn [Debut, Teamwork and Veteran medals](service-record.png).
- **Security.** Two guards [receive a radio call](security-radio.png), walk to the operative and drag them to the tank. You keep control of the camera. The escort has no footstep track. Confirmed termination ends the agent’s process and pauses their watches. Use training for a reversible demonstration.
- **Controls.** Command+K or Ctrl+K finds rooms, agents, watches and actions. Low power mode caps the scene at 30 FPS and reduces resolution on large screens.

## Accounts and upgrades

Open **Settings → Manage integrations** for [per-player setup](setup.md). The desktop app can store your own Polymarket US, X and GitHub credentials through the operating system’s secure storage. Polymarket is read-only. Sign in to Codex separately for AI missions, or ask a local Ollama model a one-off question. X and Codex usage can cost money.

Upgrading from Subrosa? Quit the old app first. Midas Operandi uses the same [team folder and environment variables](setup.md#where-data-lives). Review linked accounts and watch permissions. **Private team backup** creates an unencrypted local copy without saved credentials, queued work or active grants. Keep it outside the source repository.

The [build instructions](../README.md#start-playing) include a lockfile and a GitHub Actions workflow for all three targets. These are development builds. The Mac build is ad-hoc signed without notarization. Windows has no publisher signature. See the [verification record](verification.md) for platform coverage.
