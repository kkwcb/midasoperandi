# Midas Operandi 3D

[Command](game-start.png) is the starting point for the camera. The entire game is a real-time Three.js world inside the Electron desktop app and the optional Mac WebKit app. Preserve the ongoing simulation when entering rooms and selecting agents. No scene images are shipped as rooms. Keep the existing Codex runtime, memory store and audio system.

## Characters and movement

The [lineup](characters.png) uses original geometry. Each body, face, uniform and set of accessories shares one skinned mesh per character. The head rig animates eyes, brows and mouth. The camera follows a selected agent more closely. Only an idle agent with no destination turns to acknowledge selection.

During an [escort](escort.png), the guards approach the actual agent. Each guard grips a wrist while leading by half a metre. An arm solver maintains contact through turns while a separate leg solver controls boot contact. The route to the tank gives priority to wide aisles and the centre of bridges. Foreground walls and wall displays cut away in follow mode.

A guard acknowledges the radio call before the team moves. The player controls the camera throughout. The radio indicator provides an optional way to locate the escort. The grab, one of two voice cues at the throw, and the splash follow the simulation clock. Boots stay silent. Scene cleanup stops those effects independently of music and notifications.

## Running a team

[Crew](crew.png) frames the actual team and links the command globe to active agents. A manual camera move releases this framing. Crowded views keep high-priority names visible, with smaller markers for others. A player can use the complete roster in the side panel. XP comes from completion credits. Handoffs show only verified transfers. Retrying the same work does not create extra missions.

In [Conference](meeting.png), an invitation reserves a seat per agent until adjournment. The attendance count uses actual arrivals. An agent can step out for a private summons or other work and return. Selecting a person targets a question, but sending still requires a separate action. Speakers have a gold marker and chair ring. Their reply appears inside the meeting view. Speech is opt-in using a compatible local voice.

Agent identity belongs to the team. Each assignment stores the project role, approved objective and requested deliverable separately. Gathering, discussion, planning, dispatch and synthesis are distinct decisions. Feedback uses up to three parallel read-only requests in temporary directories. Workspace jobs use the single execution queue. Never start a model request by loading a meeting, restoring a backup, opening a saved plan or returning from the background.

## Long-running work

Keep the lair visible alongside the Watches drawer. The IT wall cycles through compact reports and opens the current assignment on click. Agent tags reflect pending work, approvals, watches and a brief handoff signal. Hide optional tags in a crowd or when they obscure a board. Give individual missions and meetings priority over routine watch duty.

Store schedules and compact history with the team. Keep permissions and credentials separate. Provider data is display-only. Only a player's own instructions, agent name and role go into a scheduled Codex report prompt. Scheduled reports have no write or delegation path.

The Workroom board sends a player to the next approval or active mission. It shows counts only. A mission can move to the front of the waiting queue without interrupting a running job. The elapsed timer belongs to a single step and starts over on handoff. The CEO briefing summarizes locally computed counts. Background notices use fixed phrases and omit names, results and message bodies.

An optional Ollama question uses the same job queue, cancellation and character indicators as a direct message. It never takes the Codex prompt path. Local exchanges and watch summaries are visible to the player and excluded from future model context.

## Presentation

- The landing view looks down at the illuminated rotating globe and the operatives on the command deck. The daylight key and blue rim distinguish gold trim, dark tiled flooring and red upholstery. Cut away walls facing the camera. Hide room names at normal play distance and show them in the [wide view](game-full.png).
- Use DM Sans with 500 for body text, 750–850 for controls and 900–1000 for the wordmark and goal. The header is near-black navy, with pale cream branding and a red active indicator. The primary red buttons have a fine bright rim and dark lower edge. The upper goal and lower portrait strip use gold. Preserve legible status dots for every operative.
- The directory and 3D controls sit on the left. The lower centre strip scrolls for larger rosters. The right drawer opens on demand for operations and communications. At narrow widths stack it below the game and move the funding bar below the directory. When that would cover the small Trading wall, the full Trading screen takes priority.
- The globe uses a generated equirectangular texture. The rest of the game uses original geometry, articulated rigs, animated particle batches and real-time lighting. The UI retains the existing eye and portraits. Uploaded portraits remain on the HUD and in the inspector. A custom avatar uses a stock 3D silhouette with the chosen uniform colour.
- Agent movement uses a walkable grid built from deck and furniture footprints. Guards recover the selected rig at its current location. Their escort, throw, breach and effects run in the existing world. The irreversible backend event precedes the animation.
- The [Finance](game-finance.png) and [Trading](game-trading.png) displays use data-driven canvas textures. Keep balances and trades out of saved profiles, prompts, logs and screenshots. Documentation uses simulated account data.
