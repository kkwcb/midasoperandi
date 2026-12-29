# Field manual for Big Boss

[Home](../README.md) · [Build and run](../README.md#start-playing) · [Accounts and storage](setup.md) · [Controls](#play-in-3d) · [Missions](#try-a-first-mission) · [Tests](#development)

![First launch with the starter team and no accounts connected](welcome.png)

## First day in the lair

### Try it without accounts

1. Click **Start team pulse** in the welcome panel. Vega checks the mission queue every 15 seconds. Reopen the introduction from **Settings → Quick start**.
2. Open **Watches**. Select **Team pulse → Hand off**, pick another agent and confirm. **Pause** and **Resume** control the schedule. Visit **Rooms → IT room** to see the watch on the wall.
3. Click a mint diamond or portrait to follow an agent. Try a **Status report** or use **Standup → Roll call**. These run locally. For a security drill, see [Termination](#termination).
4. Press **Command+K** or **Ctrl+K** and choose **Set a reminder**. Assign one to an agent for 15 minutes from now or [set up a repeating reminder](setup.md#assign-a-reminder). Keep the game open for on-time alerts.

### Try the full game offline

Choose **Open training lair** from Quick start or Settings. From source, `npm run training` launches straight into training without opening your normal team. Players can approve a simulated file edit, see a real handoff between scripted agents, trigger a temperature alert, inspect a fictional trading account or call Security on a disposable operative. **Training guide** reopens the exercises. **End training** closes the separate window. Your normal team keeps working if it is open.

The guide tracks four exercises during that session. The mission is replayable. A new training window starts over. If the app cannot find Codex on first launch, the guide is the first option in Welcome.

![Training lair showing the Velvet Moon mission, trading exercise and security drill](training.png)

### Add live services

Open **Settings → Manage integrations**. The [setup guide](setup.md) covers each provider, API key storage, moved teams and troubleshooting. All integrations are optional. No developer account is shared with players.

- **Watches → Add watch** assigns recurring checks to an agent. Try [sources that need no key](no-key.png) such as Chicago weather, stocks, public Bluesky posts, a GitHub repository, npm releases, Hacker News, service outages, crypto quotes or exchange rates. Local watches can track workspace changes, monitor the queue and prepare a daily CEO briefing.
- **X / Twitter** requires a bearer token. **Polymarket US** needs its own Key ID and Secret Key for a read-only trading dashboard. **GitHub** accepts an optional personal access token.
- **Ask via Ollama** offers a separate text-only question to an installed local model in the Electron edition. Use the brain button beside **Status report**. Model discovery and sending are separate actions. [Set up a local model](setup.md#ask-a-local-model).
- **Codex CLI** powers AI chat, missions, typed team briefings and recurring read-only reports. Follow the [Codex CLI setup](https://developers.openai.com/codex/cli/), run `codex login` in a terminal and select **Settings → Check sign-in**. **Test reply** spends one request in an empty temporary folder. Only authorize recurring reports and paid X reads if you accept the provider usage.

Checks run while the desktop app is open. Once it reopens, an overdue watch catches up once. A daily schedule can follow a specific local time. Give a watch an attempt limit to stop it automatically. Each watch retains its latest 48 checks including the agent responsible. Open a report to see the history or **Watches → Alerts** to review recent changes. Select an agent’s **Duties** tab for their assignments. Numeric alerts trigger on entering the chosen range. Change alerts establish a baseline with the first successful reading. A failed paid check pauses the watch.

Choose **Settings → Run in background** to hide and mute the game for this session. Missions and watches can continue, including any paid checks you approved. Click the Midas Operandi menu bar or tray icon to bring the lair back or quit. Normal window close still quits. [Background alerts](setup.md#alerts-when-you-step-away) are a separate option.

When you return, a mint dot on the crown means there’s a [summary in the CEO office](while-away.png). Select **Big Boss → While you were away** to see completed missions, approval requests, replies and watch activity for that session. Choose a row to investigate.

Choose **Draft follow-up** below a reading to prepare an editable mission for its owner. Only predefined wording, recognized numbers and timestamps go into the draft. Review it before selecting **Assign task**. **Pause all watches** stops recurring checks and queued reports while regular missions continue.

Use **Follow** on the report to see the assigned agent at work. Return through **Comms**. A limited watch ends with a recap of the checks and alerts still in history. When notifications are enabled, the last successful run can notify you even when no threshold was crossed.

## Call a meeting

1. Open **Crew → Call meeting** or **Rooms → Conference**. Pick up to eight available people and select **Gather team**. Watch them take their seats. You can type while they walk.
2. Describe your idea in your own words. Choose everyone available or select one person at the table. **Present idea** requests one read-only Codex response per chosen speaker. Check the count before sending. **Notes only** saves your idea without requesting feedback. When Codex is offline you can still take notes and plan.
3. Click a speaker’s gold marker or portrait to find their reply and target a follow-up. **Ask again** sends it. With a supported local voice, **Listen** reads one answer and **Hear everyone** plays the latest round in order. **End meeting** releases the room without assigning anything.
4. Choose **Assign roles**. Edit the shared objective to capture decisions, include only the people you need, and set a project role and optional deliverable for each. **Save plan and adjourn** sends everyone back to their duties. No tasks have started.
5. Open **Crew → Team plan** when you want to proceed. **Review launch → Send assignments** queues one mission per person. Follow progress in **Crew** or open **Missions** to see related jobs, approve a change or make a handoff. After everyone delivers, you can pick a lead and use **Combine reports → Request report** for one more Codex request.

![Six agents at the conference table responding to Big Boss in an isolated desktop test with scripted replies](meeting.png)

**Profiles persist.** Nova can lead a project and keep her usual job as a researcher. Select her portrait and open **Profile → Edit profile** or visit HR to edit her name, usual role, temperament, portrait and color. Use **Memory** for her saved notes. The same identity keeps its chat, mission history and rank across edits and restarts. Each player’s team stays on their computer. Training uses a separate temporary team.

**What the room hears.** Each speaker gets their usual role and temperament, the idea, the current question and up to three recent rounds. Those rounds can include notes and questions you addressed to one person. **Notes only** makes no request when you save it. [Later feedback](setup.md#meetings-and-usage) can include that note. Feedback leaves personal memories unchanged.

**Projects can overlap.** Use **Call meeting** again while assignments are running. To return to an earlier plan, open **Meeting records** in the invitation panel or **Records** in a plan, expand the entry and choose **Open plan**. This restores your view without starting any work.

The **Crew** view connects the command globe to your agents. Click a name to follow them. The roster shows their current duties, queue positions, level and experience. A completed mission earns 100 XP and a shared completion adds 50. Repeating the same completion does not award it again.

![Crew activity with one synthetic assignment in progress and a second in the queue](crew.png)

## Play in 3D

You are **Big Boss**, the white-suited figure wearing a gold crown. Operatives have a floating gem and a portrait along the bottom. The other characters are background staff. Everyone moves through the same connected world. Select a portrait or click an operative to follow them, open private comms and assign work. Close the side panel with **Escape** or **×**.

| Control | Effect |
| --- | --- |
| Drag, WASD or arrow keys | Pan and release the follow camera |
| Scroll or + / − | Zoom |
| Shift-drag or right-drag | Orbit and adjust the angle |
| Q / E | Rotate |
| F | Show [all 11 rooms](game-full.png) |
| Command+K or Ctrl+K | Search for rooms, teammates, watches or actions. Search for Keyboard shortcuts for more controls. |
| 0 | Return the camera to Command |
| Space | Resume following the selected agent |
| Right-click or Control-click the floor | Walk the selected agent there, or move Big Boss if no agent is selected |

Choose **Rooms** or click a room to travel there. The camera moves within a single scene. A running mission takes priority over a manual movement order. With Reduce Motion enabled the camera and actors snap to destinations and the termination animation is skipped.

For laptops and large displays, **Settings → Game display → Low power mode** caps the 3D view at 30 frames per second and limits the drawing resolution. Screen text and work schedules keep their normal settings.

- **Command** has the standup globe and a **Spawn agent** button.
- **Workroom** has four terminals and a live mission board. Click it to review a pending approval or the current mission. The agent walks to a terminal before starting a mission. Chats skip the walk. **Missions** shows the time of the current step and the position of waiting tasks. Use **Run next** to put a queued mission immediately after the current job. With five or more missions you can filter by status and search by title or agent.
- **Conference** lets you choose a guest list or use **Quick standup with everyone**. The **Standup** tab offers an instant local **Roll call** and a shared briefing for all agents.
- **[CEO office](briefing.png)** opens from the crown. See what got done in 24 hours, check staffing and approvals, summon an operative or schedule a local briefing.
- **HR** lets you edit profiles and recruit agents. The archive distinguishes permanent terminations from v2 dismissals. Only agents dismissed before v3 can be rehired.
- **IT room** has a rotating monitor for the latest watch results. Click the monitor to open the report. The gear opens settings.
- **[Break room](break-room.png)** brings idle agents to the sofas. Watch them take turns speaking, or press **Next topic** to switch conversations. If only one person is free, a staff member joins them. Work and meetings take priority. The banter uses local scripted lines and never reads your messages or costs a model request.
- **[Finance](game-finance.png)** and **[Trading](game-trading.png)** have live wall screens. Click either display or the top progress bar for a detailed report. Documentation images use example data.

## Characters and security

The [character lineup](characters.png) includes eight operative styles, Big Boss and Security. Select an idle agent to see them turn toward you. Scroll to inspect the uniform and face. Uploaded photos stay in the portrait strip and profile. The corresponding 3D character wears your chosen accent colour.

### Termination

Open **[Security](game-security.png)**. Find the **Test operative** named **Rook** and click **Mark**. Check the name, then choose **Confirm termination**. You can also use an agent’s **Profile** or **Terminate trader**.

Confirmation permanently retires the selected identity. The game ends that agent’s running Codex process, cancels its queued work and withdraws pending access requests. Their watches pause and can be reassigned to a new owner. Two guards [answer a radio call](security-radio.png), walk to the agent and drag them by the wrists to the tank. Keep playing or click the radio indicator to follow Security. The camera stays under your control. HR retains the historical record. To resume unfinished work, hand it off in Missions and check any partial changes. If the last agent leaves, a new reserve operative takes the empty slot.

Midas Operandi adds one test operative when a team starts or upgrades, provided a slot is free. Rook never respawns. If that name was already in use, look for a numbered variant.

The music note mutes and restores music. **Settings → Audio → Sound effects** controls the security radio, grab, scream and splash as well as the chat, permission and completion sounds. You can preview each notification there.

## Read-only trading desk

Connect your own Polymarket US credentials in Integrations or explicitly link an existing bot file. The local reporting service handles the credentials. It sends signed GET requests to [Account Balances](https://docs.polymarket.us/api-reference/account/get-account-balances) and [Portfolio Activities](https://docs.polymarket.us/api-reference/portfolio/get-activities). Neither credentials nor market snapshots are written into agent memory or model requests. The reports refresh every minute while the app is visible. The Trading wall shows USD wallet balance, verified 24-hour P/L and five rows at a time, advancing every eight seconds. Open the report to see the full rolling day or the last five trades overall. Click either board for details and manual refresh.

The funding goal measures USD buying power, which can include deposits. The 24-hour number groups in-window executions by order, after commissions. A split order includes only executions inside the window. An exit that cannot be reliably allocated is flagged for review. For a matched entry and exit, the entry carries its fee and the exit carries the price change less its own fee. Unsettled or ambiguous trades are labeled and excluded. Separate rebates are excluded. Unavailable values display a dash.

Sterling initially staffs the desk. Terminating the trader vacates the in-game role. Appoint another operative in Trading. Midas Operandi never submits orders, moves funds or controls the external bot.

## Try a first mission

1. Select Vega in the portrait strip. Choose **Memory** and add “Use short release notes.” Open **Comms** and ask her for an outline. Press Return to send or Shift-Return for a new line.
2. Use **Spawn agent** to choose a name, role, temperament, character and color. The upload button opens a system file picker and saves a cropped 256 × 256 portrait. The pencil changes an existing profile. The lair supports 32 active agents. Scroll the portrait strip for larger teams.
3. Click the globe or **Standup**. **Roll call** immediately reports the current work of every agent. A typed briefing sends a read-only request to each agent, and everyone sees the replies. Use the checkbox beside an agent for an executable task.
4. Choose **Assign task**. Try “Draft three release notes for a timer app. Have a reviewer flag unsupported claims.” Choose Vega and set **Hand off after completion** to Nova. Open **Missions** for progress, results, follow-up instructions and the ownership history.
5. For a manual switch, choose **Hand off**, select the next owner and write a note. Transferring an active task stops its current step. The new owner gets the mission log, previous result, note and shared workspace. Partial file changes can remain after any interruption.
6. For agent-directed work choose **Let the agent choose**. Each agent can decide whether a teammate is needed. Automatic delegation stops after three distinct owners and cannot return to a previous owner. With **Only if instructed**, start a sentence with “Hand off to Nova” to schedule the transfer. The form shows who will take over. Use “delegate freely” to let agents decide, or choose **No handoff** to keep the task with its owner. Retries preserve the current step’s instructions and previous owners.

Workspace jobs run one at a time to keep writes and handoffs ordered. [Meeting feedback](setup.md#meetings-and-usage) runs separately, with up to three read-only speakers at a time. A **Status report** shows the current step immediately, even mid-run. **Stop response**, **Stop replies** and **Cancel** stop the corresponding work. Closing the window quits. [Review interrupted work](../README.md#closing-and-reopening) before retrying a mission. A mission step times out after 20 minutes.

**Final report** shows the delivered text at the top of a finished mission. **Select text** highlights just the report for copying. Expand **Mission log** for earlier replies and handoffs.

Open **Profile** or click the medal on an agent’s portrait to see their [service record](service-record.png). Agents earn medals for their first completion, a shared mission and five different missions. Every contributor who finished a step receives credit when the mission succeeds. Reruns count once per mission for each agent. Older saves can identify only the final owner. Medals are cosmetic and do not affect permissions or spending.

## Files and privacy

- The state file is `team.json` in the [local team folder](setup.md#where-data-lives). It contains profiles, chat, agent memory, meeting notes, plans, mission history and standups in local plaintext. On Unix-like systems the app creates this file with owner-only permissions. Do not store credentials here.
- **Settings → Private team backup** creates an unencrypted team copy and restore instructions. Keep the copy private. The restored team starts with watches paused and edits disabled. [Back up workspace files separately](setup.md#back-up-or-move-your-team).
- Use **Settings → Open workspace** to add files to the shared `workspace/` folder. All agents work from that folder. By default Codex runs read-only. **Allow missions to edit files** enables the workspace-write sandbox for new mission runs. Turning it off stops an active writable job. Chat and briefings stay read-only. Write restrictions do not guarantee read isolation.
- [Codex non-interactive mode](https://developers.openai.com/codex/noninteractive/) runs with the local CLI sign-in. Chat and mission requests include the agent’s role, temperament, recent memories, conversation context, recent shared discussion and applicable mission details. Files read by Codex may enter the model context. Agents can share relevant information in replies and handoffs. Portraits stay local.
- Meeting feedback and scheduled reports omit personal memory and chat history. A scheduled Codex report receives the agent’s name, usual role and assignment and can read workspace files. Forgetting a memory leaves earlier conversation text intact.
- Local profiles, memory edits, task records and status reports still work offline. Failed missions need a manual retry. Resend chats or briefings when the connection returns.

## Development

- `node tests/break-ui.mjs --packaged` checks both speakers, topic changes and a recall to the conference table with a temporary team.
- Before sharing on GitHub, stage only the intended project files. Run `npm run check:source`, review the actual Git changes and inspect any media. The source check covers common private paths and recognizable key patterns in tracked text, including staged edits. It cannot detect every secret or inspect screenshots, untracked files or commit history.
- `npm test` covers storage, agent execution, watches, providers, alerting, 3D movement, credentials and recovery using synthetic inputs. Platform-specific assertions run only where supported.
- `npm run desktop:test` exercises a real Electron game window with a disposable team and an offline CLI fixture. `node tests/packaged.mjs` relocates a temporary copy of the standalone package after `npm run package` and checks startup and watch persistence in a path containing brackets and a percent sign.
- `node tests/meeting-ui.mjs` checks a six-person discussion, follow-up, saved plan, selected assignments, combined report and offline notes. Use `--packaged` to check the built desktop. `node tests/read-aloud.mjs` uses silent speech fixtures. `node tests/meeting-endurance.mjs 60` runs a one-hour meeting trial.
- `npm run endurance -- 5` runs a real-time test in minutes. The check uses an isolated home, local providers and simulated agent work. For all 24 slots try `node tests/full-desk.mjs 5`. For a packaged desktop run use `npm run desktop:endurance -- 5`.
- `node tests/setup-ui.mjs` and `node tests/training-ui.mjs` exercise account-free setup, assignments and training after `npm run build`. Pass `--packaged` after packaging to test the distributable. On macOS, `node tests/credentials-ui.mjs --packaged` checks the form with a mock keychain and disposable token.
- `node tests/training-guide-ui.mjs` checks progress and replay. `node tests/training-shift.mjs 5` exercises all training sources over five minutes on the packaged app. `node tests/local-chat-ui.mjs` uses the desktop process and simulated local model responses. It never contacts an Ollama server.
- `node tests/burst-ui.mjs` checks simultaneous alerts, portrait reuse and window reload. `node tests/backup-ui.mjs` uses a simulated directory picker to exercise the backup flow. `node tests/background-ui.mjs --packaged` creates a temporary tray icon and verifies that the local clock continues in the background.
- `node tests/service-ui.mjs` checks medals and text selection in a final report. `node tests/watch-ui.mjs` exercises keyboard controls, draft protection and the watch recap. `node tests/reminder-ui.mjs` verifies a real one-minute reminder with a disposable team.
- The optional Swift and WebKit edition requires macOS, Xcode command line tools and an installed Node runtime. Build with `npm run mac`. Run `npm run ui` for the native WebKit test driver. Both desktop editions share the default Mac team. Quit one before opening the other.
- Test screenshots and scratch files go in `.qa/`. Read the [design notes](design.md) and [verification record](verification.md). Keep personal profiles and keys outside this checkout.
