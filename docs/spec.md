# Small chops
## Gameplay design and production sequence · v0.3 · 24 November 2026

**Production call.** Start with gameplay design, then have Claude build the first playable kitchen. Gemini develops a small set of visual references alongside that build. Antigravity gets the playable browser build for integration and verification after the first playtest. The kitchen layout starts immediately. Finished environment art starts when the route, scale and camera survive playtesting.

**Creative direction.** A mission-based stealth adventure seen from the floor of plague-era London. The player is a rat whose errands carry consequences for other rats. The player should learn a human’s habits, feel safe under furniture, then voluntarily leave cover for something worth bringing home. Proposed primary jam track: Action & Adventure.

**Release scope.** One complete evening is the minimum jam game. Aim for three connected evenings only if the first already works as a standalone release. Third-person camera and a family nest are working decisions for the opening. The protagonist’s age and parenthood remain open. Use third person throughout the jam build so the player can see the trailing heel. Revisit the broader camera preference after the jam. You retain approval of story, visual direction and release scope.

### Mission 1 · The Heel of the Loaf

**Opening objective:** Bring food home. **First-run target:** 2–4 minutes. **End condition:** Return either portion to the nest. Keep control with the player through the trip. Let the family gather around the food, show the portion delivered, then offer replay. Both endings count.

| Beat | What the player does | What the room communicates |
| --- | --- | --- |
| 1. Leave the nest | Step through a damaged skirting board. | Another rat waits at the opening. A pale heel of bread is visible beyond the cupboard. |
| 2. Learn the room | Cross behind a table leg or take the low cupboard gap. Observe a kitchen worker moving between the worktop and hearth. | Solid furniture blocks sight. Footfalls, the worker’s turn and a moving shadow telegraph the exposed crossing. |
| 3. Take the bread | Duck just outside Bread Pocket to grab the heel, then drag it into cover, where the checkpoint commits once both rat and heel are fully inside. | The heel trails behind the rat. The player can put it down and retreat at any time. |
| 4. Choose a return | Take the whole heel around the cupboard or tear off a piece that fits through the gap. | The rat fits where the heel visibly jams against the wood. A brief crumb effect and contextual tear prompt explain the snag. Keep the floor route visible from this safe decision point. |
| 5. Deliver | Carry the chosen portion through the wider nest opening. | A whole heel feeds the gathered rats together. With a piece, the waiting rat breaks it up and shares it. The difference is visible without a score or moral label. |

**Layout for the first build.** Place the nest and bread at opposite ends of one cupboard. Its low gap links two covered pockets. A second path wraps around its front through a strip of floor the worker can see. Make the nest opening wide enough for the whole heel. Keep the worker’s turning point visible from the bread-side pocket. Start with a gap about 1.3 rat body widths, a small piece within the rat’s profile and a heel roughly twice its width. Tune by sight in the browser. Test both routes in both directions before decorating.

**Movement and camera.** WASD moves relative to the camera. Mouse looks. Show `[E] Pick up` within reach of loose food, `[E] Drop` while holding food, and `[Hold R] Tear` only while stationary with the intact heel snagged at the cupboard throat. Start carry speeds at 100% empty, 90% with a piece and 65% with the heel. These are playtest values. Check the third-person camera against walls and the cupboard underside, lowering it beneath the lip on approach and keeping it below the wood until it clears the exit. At the cupboard lip, frame the bread contact and the worker’s boots from the bread-side pocket. Check this framing at the smallest supported window. Keep movement grounded for Evening 1.

**Snag and tear.** Use a fixed simulation step with separate swept floor-plane colliders for the rat and food. Limit their separation while dragging. At the cupboard throat, stop the whole heel at the lip and limit the rat’s forward travel once the drag link is taut. Reversing or dropping must work on the next input. The piece clears the same opening. Once stationary with the heel, hold R for 0.5 seconds to tear. Show progress and crumbs, cancel on release, movement, drop or pause. On completion the rat holds one piece. The remainder stays visible where it tore as scenery. The whole-heel ending is available again on replay. This gives the food choice a consequence players can see.

**Stealth.** Give the worker a repeatable worktop-to-hearth routine. A boot plants and pivots before the worker faces the crossing. A moving pool of light shows the facing direction on the floor. When suspicion begins, a directional indicator points toward the worker and fills as exposure rises. Furniture blocks actual sight. Drive cues from the worker’s patrol and detection state so they agree around corners. Begin with one second of visible exposure before detection. Breaking sight drains suspicion. From the covered decision point, a player who waits for the turn must have time to cross with the whole heel at its slower drag speed. Test with audio muted and the worker’s head outside the frame.

**Recovery.** Define two covered volumes, Nest Pocket and Bread Pocket. Start with the rat in Nest Pocket and the intact heel at the bread source just outside Bread Pocket. Save rat and food state on safe entry and after a pickup, drop or completed tear in cover. Only commit a later snapshot when the rat and its mission food are safe. Walking back into cover alone while the food lies exposed must preserve the previous safe snapshot. On detection restore that snapshot, including portion, attachment and remainder, clear suspicion and reset the patrol to its known start phase. The food must appear exactly once. A delivery ends the mission before another checkpoint can fire.

**Browser interaction.** Click the canvas to capture the pointer and begin. Esc or loss of capture pauses patrol, suspicion and player input, and clears held keys and tear progress. Offer click-to-resume. If capture is unavailable, offer click-drag camera look. Release the pointer at the ending so Replay is immediately clickable. Replay starts a fresh run with an intact heel. Resizing during movement or pause must preserve game state.

### Following evenings · proposed scope

| Evening | New stake and action | What changes in the environment |
| --- | --- | --- |
| 2 · The Wrong Side of the Wall | A companion is stranded. Drag a strip of cloth into place so the other rat can cross, then lead it to cover. | A board blocks the familiar cupboard shortcut. The player sees the companion through the gap before finding the detour. |
| 3 · One Street Over | Relocate the family. Scout one sheltered crossing, then signal the family to follow during a safe window. | The nest entrance is disturbed. Reuse the kitchen exit as the threshold to one short exterior passage. |

Keep the consequence of the bread choice local to the first ending for the jam minimum. If later evenings enter production, carry one visible detail forward, such as the remaining heel in the nest. Avoid multiplying mission branches. Start companion work with one follower and one authored crossing.

### Production order and owners

Dates below are proposed production targets in Lagos time. If a test fails, fix that build and cut later scope before shortening the submission buffer.

| Dates | Owner | Deliverable and decision |
| --- | --- | --- |
| Nov 24–26 | Claude implements from this brief. I own layout and interaction decisions. | Playable untextured kitchen with both endings and retry. In parallel Gemini supplies one rat-height kitchen view, one rat-and-bread scale sheet and one lighting study. Keep references out of the build for now. |
| Nov 27–28 | You play first. I review observations and revise the spec. Claude fixes gameplay. | Test with three fresh players if available. Freeze the room proportions only when players understand the snag, can read the worker and finish unaided. |
| Nov 29–Dec 4 | Gemini supplies palette, textures and lighting references. Claude builds and integrates stylized low-poly geometry. Antigravity verifies the integrated build. | Replace one area at a time. Verify both routes after each pass. Deliver one complete evening with opening, feedback, ending and replay. You review the visual direction in motion. |
| Dec 5–10 | I scope the next evening. Claude owns gameplay changes. | Add the rescue only if Evening 1 is complete and meets browser targets. Add relocation only if the rescue is stable and independently playable by Dec 8. Otherwise finish with the completed evenings. |
| Dec 11–14 | Antigravity owns browser QA and packaging. Claude handles assigned fixes. | Freeze features. Test clean launch, muted play, keyboard/mouse, resize, retries and both endings. Measure loading, memory and frame rate. Verify asset rights and credits. |
| Dec 15–17 | Antigravity prepares the release. You approve submission. | Deploy a candidate with the OpenGame CLI, play it from the hosted page, then submit the approved release. Target Dec 17 for completed submission. |

**Handoff rule.** One canonical spec and one gameplay implementation. Claude supplies a runnable build and revision identifier. Antigravity tests that revision and reports the reproduction steps, expected result and observed result. Assign each fix to one owner. Gemini receives approved camera screenshots for texture and lighting work. Claude uses simple Three.js geometry or lightweight Blender GLBs and procedural rat and worker animation. Keep gameplay colliders independent of decorative meshes.

### First handoff to Claude

> Build Evening 1, “The Heel of the Loaf,” from this document. Use the existing project stack if there is one. For a fresh project, use TypeScript, Vite and Three.js with local assets and a static web export. Deliver a playable greybox with a rat, a nest, two connected routes, one worker, a draggable heel, a tearable portion, detection, retry, delivery and replay. Use simple meshes. Use the collision, checkpoint, tear and pointer behavior specified above. Put clearances, carry speeds, patrol timings, suspicion grace and camera offsets in src/config.ts (or its existing-stack equivalent). Add an opt-in ?debug=1 view of colliders, worker sight, safe volumes and patrol state. Keep it off for blind playtests. Use lightweight floor-plane collision and local assets. Deliver the launch command, static production build, revision identifier and results of the checks below. Hand off before visual polish.

**Claude’s build checks**

- Jam the heel against the gap at an angle. Back away, drop it, and pick it up again. Drag the whole heel home via the open floor.
- Start a tear, release early, then complete it. Deliver the piece through the gap. Verify one delivery per run.
- Drop food in the exposed strip and trigger detection. Repeat after tearing in cover. Check the rat, food and remainder against the last safe snapshot.
- With sound muted and debug off, cross after the boot pivot. Verify solid cover blocks detection. In debug, compare the sight overlay to observed detection at both cupboard corners.
- Pause mid-tear and mid-crossing, resume, resize at the five listed sizes, finish and click Replay. Repeat the start with pointer capture unavailable.

### First playtest

Tell the player only **“Bring food home.”** Watch their first route, where they look before crossing, and what they try when the heel catches. Record the time to first pickup and delivery, each detection and the reason for any restart. After the run ask, “What made you choose that way back?” Then ask them to try the other outcome. A useful first pass is at least two of three fresh players delivering unaided and identifying the trade-off. Independently verify both outcomes, meaningful sight blocking, recovery without a lost heel, and completion with sound muted. Repeated pushing into the gap is a cue-design problem. Detection through the cupboard is a gameplay bug.

### OpenGame release constraints

Ship a complete, free desktop browser game controlled by keyboard and mouse. Serve static files with index.html at the build root. Players can start without an account or installation. The game must render within 30 seconds and draw its first frame even if external services fail. Target less than 50 MB before the first playable frame, less than 10 seconds to playable, peak memory below 1.2 GB and median frame rate of at least 45 FPS at 1080p. Check live resizing at 1024×640, 1366×768, 1920×1080, 2560×1440 and 3440×1440.

Create game-specific work during the jam. Keep revision history and credits for licensed or AI-assisted assets. Individual entrants may submit up to two games. The official upload cutoff is 18 December 2026 at 11:59 p.m. Pacific, equivalent to **19 December at 8:59 a.m. in Lagos**. The upload must finish before the cutoff. [Official OpenGame rules](https://opengame.io/rules)
