# What the desktop tests cover

[Build instructions](../README.md#build-a-desktop-app) · [Test commands](guide.md#development) · [Current CI runs](https://github.com/kkwcb/midasoperandi/actions/workflows/desktop.yml)

## Midas Operandi 3.2.0

A clean export of the source passed 342 Node tests on Node 24.24.0 on Apple silicon. The desktop tests use temporary team folders, simulated CLI responses and test providers. They do not require player keys or a funded account.

| Check | What the test verifies |
| --- | --- |
| [Relocated app](../tests/packaged.mjs) | A packaged copy starts in a path containing spaces, brackets and a percent sign. The renderer is isolated, the crew appears and a local watch reaches disk. On macOS a fresh team uses the Midas Operandi application name. |
| [Keychain](../tests/credentials-ui.mjs) | The Mac app saves a disposable credential, restarts, replaces the value and removes it using a mock Keychain. [Vault tests](../tests/vault.test.mjs) cover older profiles and failed reads. The mock does not test a person’s Keychain authorization prompt. |
| [Interrupted work](../tests/team.test.mjs) | An active mission and a queued mission both become blocked after quitting. The partial workspace file survives and only the explicitly retried step runs. |
| [Conference](../tests/meeting-ui.mjs) | Six agents arrive, a speaker answers a follow-up and the player selects two assignments. The plan survives restart. Assignments, a combined report, meeting history and offline notes remain separate from permanent profiles. |
| [Break room](../tests/break-ui.mjs) | Speakers alternate, bubbles stay visible at 1400 × 900 and 800 × 600, and a meeting brings everyone to the table. |
| [Training](../tests/training-ui.mjs) | The disposable team can approve an edit, complete a handoff, cross a watch threshold and inspect a sample ledger. |
| [Background](../tests/background-ui.mjs) | A hidden desktop continues local work and restores the previous audio state when the player returns. |

The local Mac build uses an ad-hoc signature. The packager also produced and checked the contents of the Windows x64 and Linux x64 archives on the Mac. See the linked workflow for tests on each target runner. A runner without WebGL 2 can check desktop controls but cannot verify the 3D scene. The Mac desktop test requires WebGL 2 locally.

## Earlier endurance tests

The following trials used disposable teams on earlier builds. The watch trials deliberately injected provider failures. The tray run used scripted replies.

| Scenario | Elapsed seconds | Result |
| --- | ---: | --- |
| Workspace and team pulse | 20,071 | 1,699 readings across 37 restarts |
| 24 watches | 18,059 | 2,559 checks, 49 restarts, 74 handoffs |
| 24 watches across midnight in Kathmandu | 13,545 | 1,925 checks, 37 restarts, 56 handoffs |
| Packaged navigation | 13,123 | 107 rounds, 54 tasks and 1,115 local readings |
| Hidden tray | 6,360 | 535 checks, one completed mission, one approval and seven replies |
