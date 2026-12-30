<div align="center">

# Midas Operandi

**Orchestrate AI agents from a 3D volcano lair.**

[![Desktop builds](https://github.com/kkwcb/midasoperandi/actions/workflows/desktop.yml/badge.svg?branch=main)](https://github.com/kkwcb/midasoperandi/actions/workflows/desktop.yml)
<br>
[Play](#start-playing) · [Call a meeting](#call-a-meeting) · [Tour the lair](#tour-the-lair) · [Shark tank](#the-shark-tank) · [Keys and tokens](#keys-and-tokens) · [Build](#build-a-desktop-app)

![Big Boss and the crew gather around the globe on the command deck](docs/gallery/hero.jpg)

</div>

You’re **Big Boss**. Call your agents to the conference table, pitch an idea and listen to the objections. Pick the people you need and assign each one a deliverable. Watch them leave the room, walk to their terminals and get to work. If an agent needs permission to change a file, the decision lands on your desk.

**Midas Operandi** is a desktop platform for AI agent orchestration with a gamified 3D interface. Connect the Codex CLI to delegate tasks in a shared workspace, follow handoffs and review edits. You can also [schedule recurring checks and reports](docs/setup.md#assign-a-watch), from GitHub release alerts to a daily team briefing.

Built with Three.js and Electron for macOS, Windows and Linux. Try the training lair offline with a temporary team, scripted replies and sample data.

## Start playing

Install [Node.js 24](https://nodejs.org/en/download) with npm and a current version of [Git](https://git-scm.com/downloads). Use a computer with WebGL 2 and an internet connection for the initial install and Electron download.

```sh
git clone https://github.com/kkwcb/midasoperandi.git
cd midasoperandi
npm ci
npm start
```

**Without Git** · [Download the source ZIP](https://github.com/kkwcb/midasoperandi/archive/refs/heads/main.zip), extract it and open a terminal in the folder containing `package.json`. Run `npm ci` and then `npm start`. This also works if an older Git client has trouble cloning a SHA-256 repository.

Choose **Explore the lair** for a persistent team. Click a mint diamond to follow an agent, press **F** to see all 11 rooms, or use **⌘K / Ctrl+K** to find an action.

**Want a guided tour without a login?** Open **Settings → Open training lair**, or run `npm run training` from the checkout. Approve Vega’s simulated file edit, follow the handoff to Nova, trip a weather alert and send Security after a test operative. Training uses a temporary team, scripted replies and sample data. Closing it resets the exercise.

[First-time guide](docs/guide.md#first-day-in-the-lair) · [Connect Codex](docs/setup.md#connect-codex) · [Build a standalone app](#build-a-desktop-app)

## Call a meeting

> **Big Boss** · How do we reveal the globe at midnight if fog rolls in?

![Six agents take their seats. Rook volunteers to check the trapdoor.](docs/gallery/meeting.jpg)

1. **Gather the team.** Choose **Crew → Call meeting**, invite up to eight people and watch them take their seats. Save an idea with **Notes only** or ask for feedback from the whole table or a single speaker.
2. **Decide who’s needed.** Ask a follow-up, listen to replies and choose **Assign roles**. Give each person a deliverable. Save the plan and adjourn. The crew waits for your go-ahead.
3. **Send assignments.** Choose **Team plan → Review launch → Send assignments**. Follow a handoff, review a requested edit, then pick a lead to combine the completed reports.

| Four people get assignments | The workroom comes to life |
| --- | --- |
| ![Vega, Cipher, Nova and Atlas with project-specific roles](docs/gallery/plan.jpg) | ![An operative at a terminal beside the live mission board](docs/gallery/work.jpg) |
| **Crew** shows who’s up next | **Missions** shows who delivered |
| ![Crew members with their current assignments and queue positions](docs/gallery/crew.jpg) | ![Vega hands the backup signal test to Cipher, who delivers the report](docs/gallery/mission.jpg) |

**How the agents work.** Each selected speaker gets a separate read-only Codex request, with up to three replies in flight. Missions share one workspace and run one step at a time. A handoff carries the instructions, log, previous result and files to the next owner. You can name the next person or let agents delegate across up to three owners.

*These screenshots come from the running game. The midnight reveal is an example captured with scripted replies. All financial figures and watch readings shown here are samples.*

[Meeting controls and usage](docs/setup.md#meetings-and-usage) · [Try a first mission](docs/guide.md#try-a-first-mission)

## Tour the lair

![Overhead view of the interconnected rooms and bridges of the volcano base](docs/gallery/lair.jpg)

| **HR** · Build a permanent crew | **Break room** · Listen in |
| --- | --- |
| ![Operative profile with medals and service history](docs/gallery/profile.jpg) | ![Two off-duty agents exchanging speech bubbles on the sofas](docs/gallery/lounge.jpg) |
| Hire up to 32 agents. Edit portraits, roles and memories. Shared missions earn credit for everyone who delivered a step. | Idle agents sit down for a chat. Change the subject with **Next topic**. An assignment or a meeting pulls them back to work. |
| **IT** · Schedule checks and reports | **Trading** · Follow the money |
| ![An agent’s watch reports a threshold crossing](docs/gallery/watch.jpg) | ![Trading room with sample wallet balance and recent trades](docs/gallery/trading.jpg) |
| Open **Watches** to have an agent check the weather, track a stock, monitor releases or prepare a report on a schedule. Turn an alert into a follow-up task. | Track the $1 million goal, wallet, last 24 hours of activity and recent trade P/L. The Polymarket US dashboard only reads data. |

<details>
<summary><strong>More rooms and controls</strong> · CEO office, Finance, training and notifications</summary>

| Daily briefing | Funding goal |
| --- | --- |
| ![Big Boss reviews staffing and decisions](docs/briefing.png) | ![Finance wall showing progress with sample funds](docs/game-finance.png) |
| **Training guide** | **While you were away** |
| ![Four offline exercises](docs/training.png) | ![Work completed while the game was hidden](docs/while-away.png) |

Drag to pan, scroll to zoom and right-drag to orbit. Right-click the floor to move the selected operative. **Space** follows them again. **0** returns to Command. **Settings → Audio** lets you preview the distinct chat, approval and completion sounds. Enable optional desktop alerts under **Game display**.

</details>

## The shark tank

Security answers the radio, finds the operative and drags them to the tank. You keep control of the camera. In training, try **Security → Rook → Mark → Confirm termination**.

<details>
<summary><strong>View the five-frame sequence</strong> · 18+ · stylized violence and blood</summary>

![Two guards escort Rook, throw the operative over the edge and watch a shark strike. A boot flies out of the splash.](docs/gallery/shark-tank.jpg)

*Five frames from three in-game training runs, stitched together. Open the image for the full strip. Turn off Reduce Motion to see the escort in the game.*

</details>

**In your regular team, termination is permanent.** It stops the operative’s process, cancels queued work, withdraws requests and pauses their watches. HR keeps the record. Hand off unfinished work and review any partial edits. Terminating the trader leaves the external bot alone.

## Keys and tokens

No keys are needed to build, train or try a local team pulse. Each player connects their own services. Open **Settings → Manage integrations** for the account forms.

| Feature | How to connect |
| --- | --- |
| Codex missions, meetings and chat | [Install Codex](docs/setup.md#connect-codex), run `codex login` in your terminal and select **Settings → Check sign-in**. |
| Weather, quotes, Bluesky, service status and more | Pick a [watch source](docs/setup.md#assign-a-watch) and an owner. Thirteen of the fifteen watch types work without an account. |
| GitHub releases and repository activity | Public access works without a token. For higher limits use an expiring token with read-only public access. |
| X / Twitter | Save the app bearer token without the word `Bearer`. Check costs before approving recurring reads. |
| Polymarket US | Save your **Key ID** and **Secret key**, or explicitly [link an existing bot file](docs/setup.md#using-a-local-file). The game never places trades. |
| Ollama | Start your local model server, choose **Find models** and ask an agent a [one-off question](docs/setup.md#ask-a-local-model). |

[Open the setup walkthrough with screenshots](docs/setup.md#where-to-enter-api-keys) · [See the integrations screen](docs/gallery/integrations.jpg)

Keep keys out of Git, agent chat, prompts and the shared workspace. The Electron app encrypts saved provider credentials with OS-backed storage. Team notes and chats are local plaintext. Codex can read files and send context to the model even when workspace edits are off. Review the [privacy and backup guide](docs/setup.md#where-data-lives) before adding sensitive work.

## Closing and reopening

| What you do | What happens |
| --- | --- |
| **Settings → Run in background** | The window hides and audio stops. Missions and watches continue while your computer is awake. Approved requests can still use credits. Click the tray or menu bar icon to return. |
| **Close the main window or quit** | Running Codex processes stop. Active and queued missions become **Blocked**. Profiles, memories, conversations, plans, mission history and workspace files remain on this computer. |
| **Reopen the game** | Review partial edits under **Settings → Open workspace**, then choose **Missions → Retry** or **Hand off**. A retry starts a fresh run of that step. Pending approvals still need a decision. An overdue active watch catches up once. |

## Build a desktop app

From the checkout after `npm ci`, run these commands on the target system. Node 22.12 is the minimum. CI uses Node 24. Choose a path without `#` or `?` so Vite can resolve the project files.

```sh
npm test
node node_modules/electron/install.js
npm run package
node scripts/verify-package.mjs
```

The install command prepares the original Electron runtime for comparison. Keep the complete output folder together.

| Platform | Launch from `release/` |
| --- | --- |
| Apple silicon | Open `MidasOperandi-darwin-arm64/Midas Operandi.app` |
| Windows x64 | Open `MidasOperandi-win32-x64/Midas Operandi.exe` |
| Linux x64 | Run `./MidasOperandi-linux-x64/"Midas Operandi"` |

The [desktop workflow](https://github.com/kkwcb/midasoperandi/actions/workflows/desktop.yml) builds, verifies and smoke-tests platform archives. To download a build, sign in to GitHub, open a successful run and select your platform under **Artifacts**. Extract the whole archive. Artifacts expire after seven days. These are development builds. The Mac app is ad-hoc signed without notarization and the Windows app has no publisher signature.

**Upgrading from Subrosa?** Quit the older app and leave the [team folder and existing Keychain items](docs/setup.md#where-data-lives) in place. Midas Operandi opens that team directly.

[Field manual](docs/guide.md) · [Development and tests](docs/guide.md#development) · [3D design](docs/design.md) · [Verification](docs/verification.md) · [Release notes](docs/release-notes.md)
