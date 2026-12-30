# Set up a team

[Return to the game guide](../README.md)

Launch Midas Operandi and choose **Explore the lair**. Each player has their own local team. Playing, moving operatives, running a roll call, monitoring the team queue and watching the workspace need no accounts. An offline mission can be saved for manual retry.

## Connect Codex

For live missions, chat and meeting feedback, install the [Codex CLI](https://github.com/openai/codex#quickstart) on the same computer as the game. If you already use Codex, check your existing sign-in first. For a new npm install, run

```sh
npm install -g @openai/codex
codex login
codex login status
```

Choose your own account in the CLI sign-in flow. Then open the normal lair with `npm start` or the packaged app and choose **Settings → Check sign-in**. **Test reply** sends a single model request from an empty temporary directory. You can skip that request. Codex manages its own sign-in. The game has no OpenAI key field.

Choose **Settings → Open workspace** to see the shared folder. Start with a disposable copy of the files needed for the task. The game launches Codex there, even when you started Midas Operandi from a different repository. Leave workspace edits off to review individual edit requests. Grant only the change you intended. Review the resulting files before using them.

## Meetings and usage

Start with **Crew → Call meeting**. Gathering people, saving notes, editing a plan and leaving the table use no model requests. Use the [meeting guide](guide.md#call-a-meeting) for the controls.

| Action | What leaves the app when connected to Codex |
| --- | --- |
| Present idea or Ask again | One request per selected speaker. Each includes their name, role and temperament, the original idea, your question and up to three recent rounds of questions and shortened feedback. This can include notes you previously saved without requesting feedback. |
| Send assignments | One queued mission per assigned agent. Each gets the approved shared objective, their own assignment and normal mission context, which can include recent private memories, messages and shared briefings. |
| Request report | A new mission for the selected lead with the shared objective and up to 5,000 characters from each completed report, plus normal mission context. |

Meeting feedback runs in separate, empty temporary folders, with up to three requests in progress and a three-minute timeout per speaker. The app asks Codex for discussion only and does not attach workspace files, private memories or chat history to feedback. Read-only mode limits writes and does not guarantee read isolation. **Stop feedback** cancels outstanding replies. Already started requests can count toward your usage. A restart leaves interrupted replies stopped.

One meeting can have up to 12 rounds. The current record and 12 previous meetings with notes are retained locally. Starting a new meeting moves the last plan into **Meeting records**. Existing missions continue. Expand a record and choose **Open plan** to review assignments or combine completed reports. Reopening a plan does not spend requests or call the team back. Mission records retain their project objective and links to related work even after older meeting notes expire.

## Where to enter API keys

Open **Settings → Manage integrations**, select a provider, enter the requested fields and click **Save securely**. The form clears the fields after submission. **Replace** and **Remove** manage the saved copy. To revoke a compromised key, also revoke it with the provider.

| Service | What you need | What the app does |
| --- | --- | --- |
| [Polymarket US](https://docs.polymarket.us/api-reference/authentication) | Developer portal Key ID and Secret Key for your own account. Save both when the portal shows the secret. | Signs balance and portfolio history reads locally. Refreshes the in-game boards when connected. The reporter has no trading action. |
| [X / Twitter](https://docs.x.com/x-api/getting-started/pricing) | App bearer token from the developer console, without the word Bearer. Review your account's credits and spending limit. | Checks the newest public post of a selected account. Recurring reads require explicit confirmation and can cost money. Changing the saved token pauses active X watches. |
| [GitHub](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) | No token for basic public access. If needed, add an expiring personal access token with read-only public access. | Checks a [public repository](https://docs.github.com/en/rest/repos/repos#get-a-repository) and its latest [published release](https://docs.github.com/en/rest/releases/releases#get-the-latest-release). Two requests per successful check. Private projects are excluded. |
| [Codex CLI](https://developers.openai.com/codex/cli/) | Install the CLI and run `codex login` in a terminal. Use the CLI's own sign-in. | Uses your plan for chat, typed briefings, missions and recurring workspace reports. A roll call and a local status report use no model requests. |

Never paste a key into agent instructions, a chat, memory, the shared workspace or this repository. The desktop app uses [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) to encrypt credentials in the current user's profile. Its protection depends on the operating system. Windows uses DPAPI and another app running as the same user may be able to decrypt stored credentials. macOS may ask for Keychain access again after an ad-hoc rebuild. Linux requires an unlocked supported keyring such as GNOME libsecret or KWallet. If the keyring is unavailable, the app refuses to save a new key. The rest of the game still works.

Saving validates the field format locally. The next provider request checks access. Polymarket can refresh immediately. The app sends X and GitHub credentials only for their corresponding watches. An X watch asks for authorization again before a manual paid check or a restart after a pause.

Midas Operandi blocks recognizable credential pastes in ordinary text fields and rejects matching messages, mission instructions and watch queries. It omits likely keys in older records from outgoing prompts and discards replies containing recognizable keys. This check cannot recognize every secret. Avoid putting confidential material in team records or in files an agent can inspect.

### Connect one service at a time

Each player sets this up on their own desktop. Skip services you do not need. You can run the full training guide without connecting anything.

![Integration settings with an empty Polymarket US form in a disposable team](gallery/account.jpg)

**Polymarket US** · Open the [developer portal](https://polymarket.us/developer) with your own account and use its [API key instructions](https://docs.polymarket.us/api-reference/authentication). Copy both fields while the secret is available. In **Manage integrations → Polymarket US**, enter **Key ID** and **Secret key** and choose **Save securely**. Open **Trading** and check the refresh time. The app only reads balances and activity. Protect the secret as an account credential. To connect a bot you already run, see [Using a local file](#using-a-local-file).

**X** · Find your app’s [bearer token](https://docs.x.com/fundamentals/authentication/oauth-2-0/bearer-tokens) in the developer console under **Keys and tokens**. Save the raw token under **X / Twitter**. Use **Watches → Add watch** to choose X, an agent and a public handle. Set an attempt limit and review the cost prompt before authorizing reads. A single attempt can involve multiple API calls.

**GitHub** · Try a public repository watch first. If you need authenticated reads, create an [expiring fine-grained token](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens) with public read access only. Save it under **GitHub** and check a public repository such as `kkwcb/midasoperandi`. Leave write permissions disabled.

**Changing or removing access** · Pause associated watches first. Use **Replace** to change the local key, or **Remove** to forget it. Revoke the old key in the provider’s console when you have finished using it. File connections have a separate disconnect control.

**Upgrading on Mac** · Fresh installs and teams using only a linked bot file use **Midas Operandi Safe Storage**. If your team already has an encrypted Subrosa vault, the app keeps using its original Keychain service to unlock those entries. Leave the old item intact. If you have the credentials available to reconnect, you can pause affected watches, remove all saved integrations in the app, quit, reopen and save them again under the new name. Renaming encrypted files by hand can make them unreadable.

### Ask a local model

In the Electron edition, **Settings → Manage integrations → Ollama** opens a separate way to ask a single question. Use a trusted [Ollama installation](https://ollama.com/download) with an installed text model. The app does not install Ollama, start a daemon or download models. Its only address for this feature is `127.0.0.1:11434`. For host-level local-only operation, [disable Ollama's cloud features](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features) and restart Ollama.

1. Select an agent and press the brain button beside **Status report**, or search for **Ollama** in the command menu.
2. Press **Find models**, select one and enter a question of up to 2,000 characters. Each question stands alone. Include any context you want the model to use in that question.
3. Choose **Ask via Ollama**. Follow the job in the agent panel or stop the response. The two messages are labeled Ollama and stored with the local team. Regular chat still uses Codex.

Midas Operandi checks the selected model again and uses [Ollama's local source suffix](https://github.com/ollama/ollama/blob/main/internal/modelref/modelref.go) and [chat endpoint](https://docs.ollama.com/api/chat). Older servers or incompatible models can fail this check. Update Ollama or choose another installed text model. The local service receives a fixed text-only instruction and your question. The app includes no agent history, tools, workspace contents or API keys. It keeps the exchange out of later Codex prompts and never retries a failed question on Codex. The player controls what the local server logs and how it handles requests.

### Alerts when you step away

**Settings → Run in background** hides and mutes the main Electron window until you return. The 3D scene, music and new trading board refreshes pause. Choose **Show lair** from the menu bar or tray icon, click a desktop alert or open Midas Operandi again to restore the window. On Linux, the desktop environment may hide the tray icon. Reopening the app also works in this case.

Ongoing work can still use your plan or API credits. Use **Pause all watches** before hiding the window if you want recurring work stopped. **Quit Midas Operandi** in the tray menu exits the app. Closing the main window normally also quits. Background mode never enables login startup or keeps the computer awake.

After a background session with new activity, click the crown to review **While you were away**. It counts watch checks, watches that triggered alerts, replies, completed or blocked missions and new approval requests. A row can open the related report, the first matching mission or the most recent conversation. The summary stays in this window until dismissed, replaced on the next return, reloaded or closed. Dismissing it leaves the underlying records and unread alerts alone.

**Settings → Game display** controls the in-game notices and separate desktop alerts. Desktop alerts are off until enabled in the Electron app. While another window has focus, the operating system can show a short notice. It omits names, messages, amounts and watch results. Clicking the banner brings the lair forward. You still review every permission inside the game. Repeated notices of the same type are limited. Sound effects have their own volume control.

Desktop delivery depends on system settings and [Electron notification support](https://www.electronjs.org/docs/latest/tutorial/notifications). A development build may need a signed application on macOS, a matching Start menu shortcut on Windows or a notification service on Linux. You can always open Missions and Watches to review activity.

### Using a local file

A player who already has a Polymarket US file at `~/polymarket-bot/.env` can choose **Use polymarket-bot/.env** in Integrations. A custom team home cannot link that external file. A file deliberately placed in the team folder as `polymarket.env` is also supported and becomes the source if there is no prior file preference. The recognized fields are `POLYMARKET_KEY_ID` and `POLYMARKET_SECRET_KEY`. Choose **Disconnect file** to stop using it.

The optional Swift edition uses file-based access. It accepts a single bearer token in `x-bearer.txt` in the team folder. Electron can also read that file if no X token is stored in the vault. These files contain plaintext secrets. Keep permissions private and keep them outside the workspace. Removing a saved credential leaves existing files intact. Disconnecting Polymarket prevents automatic fallback to a different account.

## Assign a watch

A **watch** is a scheduled task that an agent owns. For example, ask an agent to check for new GitHub releases every hour or prepare a daily report on your workspace. Checks run while the app is open, including in [background mode](#alerts-when-you-step-away).

Open **Watches** and select a source. If the team already has watches, use **Add watch**. Choose the agent, interval and alert rule. Click **Start watch**. Check the report's source and timestamp before relying on a reading. The IT room display rotates compact results. Full post text, report contents, file names and errors stay off that wall.

| Source | Try | What to expect |
| --- | --- | --- |
| Team pulse | Let Vega check every 15 seconds | Active and queued work, pending permissions and completed missions. |
| Reminder | Ask Cipher to remind you to review the mission log in 15 minutes | One local notification by default. Keep the game open to receive it on time. |
| CEO briefing | Schedule a daily check at 09:00 | Completions in the last 24 hours, staffing, open decisions and the next action. Uses local team counts. |
| Workspace | Let Cipher check once a minute | Count, total size and latest modification of visible top-level files. Subdirectories, names and file contents are excluded from the report. |
| [Weather](https://open-meteo.com/en/docs) | Chicago, IL | Temperature in °F, wind and rain. The city and coordinates go to Open-Meteo. Location data from [GeoNames](https://www.geonames.org/). The free endpoint is for [non-commercial use](https://open-meteo.com/en/terms). |
| Stocks | AAPL | Latest available quote and recent daily closes from an unofficial Yahoo Finance endpoint. [Quotes may be delayed](https://help.yahoo.com/kb/SLN2310.html). |
| [Bluesky](https://docs.bsky.app/docs/api/app-bsky-feed-get-author-feed) | @bsky.app | Up to three recent public original posts and alerts on a new post. No account needed. |
| X / Twitter | @NASA | Check the most recent public post once an hour or less often. Requires the paid integration above. |
| GitHub | nodejs/node | Published release or star count, last push date and open issue and pull request count. |
| [npm releases](https://docs.npmjs.com/cli/v11/commands/npm-dist-tag/) | react | Stable version under the public latest tag. The timestamp describes the registry reply. The watch never installs the package. |
| [Hacker News](https://hn.algolia.com/api) | robotics | Up to three recent headlines. Only use public search terms. The search goes to Algolia. |
| Service status | GitHub, Cloudflare, Claude, Discord, npm, Reddit or Vercel | Affected components and open incidents from the provider's public status page. |
| [Crypto](https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-ticker) | BTC | USD last trade and 24-hour volume from Coinbase Exchange. |
| [Exchange rates](https://frankfurter.dev/) | EUR/USD | Daily [ECB reference rates](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html) for the last month. The date is the published reference day. |
| Codex report | Summarize progress in the workspace and flag three blockers. | A read-only recurring job through the local CLI. The report can contain private workspace data. |

### Assign a reminder

Press **Command+K** or **Ctrl+K**, type **Set a reminder** and press Return. Choose an agent and enter the reminder in **Remind me to**. The default is once after 15 minutes. Choose a different interval or choose 24 hours and enter a daily time. **Stop after** sets the number of reminders. Clear it to keep repeating.

Click **Start watch**. The first reminder waits for its due time. **Remind now** counts as one delivery. A handoff keeps the upcoming deadline. Resuming a paused timer starts a fresh interval or waits for the next daily time. If the app is closed at the deadline, it catches up once on reopening.

The reminder text stays in your local team file, the assignment and the agent’s duties. The IT display and desktop notices omit the text. A local timer does not invoke a model or carry out an instruction. For background banners, enable desktop alerts in Settings.

### Schedule and review

- **Check every** sets the interval. For a 24-hour watch, choose a local clock time to schedule the first and subsequent reports. When no time is set, the first check starts immediately and the next interval starts at completion.
- **Stop after** accepts 1 to 1,000 attempts. Paid watches default to six. Clear the field for no limit. Manual checks, errors and canceled attempts count. A limit controls attempts, not the provider's dollar charges. Use the provider's spending controls as well. When the watch finishes, set a new limit with **Edit watch** and then choose **Resume**.
- **Edit watch** preserves prior readings while changing schedule, notification rule or remaining attempts. An active paid watch requires confirmation for the new settings. **Alerts** lists recent triggers, including price or temperature changes when available. Select an alert to review its watch.
- **Duties** on an agent's panel lists their assignments. **Assign a watch** preselects that agent. The watch list can also filter by owner.
- **Follow** on a report moves the camera to its agent. **Comms** provides a way back to that watch while they still own it.
- **Watch recap** at the end of a limited assignment counts successful readings, failed checks and alerts in the retained history. Canceled attempts can use up the limit without adding a reading. A successful last check can send a completion notice. A threshold crossing takes priority, and choosing **Off** for alerts silences both. Nearby readings can share a notification. Open **Alerts** for each trigger.
- **Draft follow-up** opens a mission for that owner. The draft can include a numeric reading, threshold and timestamp. Watch queries, social posts, headlines and report text stay out of the draft. Review the wording and button settings before submitting.
- **Pause all watches** cancels active checks and queued reports. Resume each watch separately when ready. In-flight provider requests may already count toward your plan.

![Training sample showing the crossing of a 70°F threshold](watch-alert.png)

**Check now** requests an immediate run. **Hand off** cancels stale work and transfers future checks to another agent. Paused watches stay paused. Terminating the owner pauses the watch until a replacement accepts it and you resume it. **Remove watch** deletes its saved check history. Keep the app open for recurring work. If the machine sleeps, an overdue watch runs once when it can continue.

The default limit is 24 watches per team. Up to three feed reads can overlap. Recurring model jobs share the team's single execution queue. Provider limits and availability vary. The app does not buy additional credits, submit orders, post to social accounts or send feed text into agent prompts.

## Where data lives

Midas Operandi keeps the original `Subrosa` folder names, `SUBROSA_HOME` and `SUBROSA_CODEX` environment variables and internal app identifiers for compatibility. Quit the older app before opening the same team. You can leave the folder in place without renaming or importing it.

| System | Default team directory |
| --- | --- |
| macOS | `~/Library/Application Support/Subrosa/` |
| Windows | `%APPDATA%\Subrosa\` |
| Linux | `$XDG_DATA_HOME/Subrosa/`, normally `~/.local/share/Subrosa/` |

The optional `SUBROSA_HOME` environment variable selects a different team directory for development. Use a dedicated private folder outside the repository. A directory can be used by one running copy at a time.

- `team.json` holds profiles, conversations, memories, meeting notes, assignments, missions, watch results and settings in plaintext. These records can contain private information.
- An upgrade from an older team format preserves a private `team.v1-…json` or `team.v2-…json` copy. If the main file is missing and exactly one complete save is pending, the app can recover the team with watches paused, workspace edits off and financial displays hidden. The interrupted copy stays in the team folder. If the main file is damaged or the choice is ambiguous, preserve the folder and restore from a known backup.
- `workspace/` is shared by all agents. **Settings → Open workspace** opens it. The default Codex sandbox is read-only. Files visible to the CLI can enter model context even in read-only mode. Only grant edits for tasks you trust.
- The encrypted desktop credentials live in `vault/integrations-midas.bin` on new Mac installs and `vault/integrations.bin` on older Mac installs, Windows and Linux. `watch-permissions.json` records active local watch grants. `market-source.txt` records the selected credential source. `desktop-data/` contains local runtime preferences and cache.

## Back up or move your team

1. Open **Settings → Private team backup → Choose backup location** in the main desktop app. Pick a private folder outside the team folder and any repository. Each save makes a new dated folder with `team.json` and `RESTORE.txt`. The live team keeps working.
2. Keep this backup private. The JSON is unencrypted and includes portraits, messages, memories, meeting records, mission history, standups and supported watch records. Anything typed into those fields may be present. Account files, saved integration keys, job queue, active approvals and watch permissions stay behind. If Settings warns about unsupported watches, retain the original folder for recovery.
3. To move work files too, finish active work, quit and copy `workspace/` separately. In the optional Swift edition, quit before manually copying the original team file and workspace.
4. Quit Midas Operandi on the destination. Preserve any existing team directory separately. Put the trusted backup’s `team.json` into an empty team directory at the path above. Place any work files in its `workspace/` directory. Leave preferences and credential files behind.
5. Open Midas Operandi and reconnect your accounts. The private backup starts with financial displays hidden, edits disabled, watches paused and unfinished missions blocked for review. Review each schedule and check for partial work before resuming. A manual copy can retain more settings, so check them before issuing orders.

## Troubleshooting

- **Linux closes before a window appears**. Launch the executable from a terminal to see the error. If Electron reports a sandbox or namespace error, check whether the system restricts user namespaces. [Ubuntu's AppArmor guide](https://documentation.ubuntu.com/security/security-features/privilege-restriction/apparmor/) describes application profiles. Ask your administrator to review a profile for the specific trusted installation. Keep Chromium sandboxing and system security controls enabled. CI uses a temporary profile for its test copy only.

- If a source build reports **Failed to resolve /src/main.jsx**, check the full checkout path for a `#` or `?`. Move the checkout to a simple path like `Projects/MidasOperandi` and retry `npm start`. Extracted desktop applications run without Vite.

- **Codex offline**. Check `codex login status` in a terminal. If a GUI launch cannot locate the CLI, launch with `SUBROSA_CODEX` set to an absolute path to your Codex executable or JS entry point. On Windows, the app also looks for the npm installation under the current user's AppData folder. Reopen and use **Settings → Check sign-in**.
- **Stale data**. Look at the timestamp and the latest check history. A failed refresh leaves the most recent successful reading visible with a warning. A failed X or Codex check pauses the schedule to limit repeat usage.
- **Team will not open**. Quit any other copies first. Check permissions and free space. Preserve the existing files before restoring a known-good backup. Never post your team directory in a public issue.
