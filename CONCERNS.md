# Concerns

Things noticed in this repository that could be a bug, a problem or a point of confusion, and are worth investigating. A concern is not a confirmed bug and not a decision to do anything.

## How this ledger is kept

- Each entry has an ID (`C-001`, `C-002`, ...), in the order entries were added.
- An entry is not edited after it is added. New information goes in a new entry that names the entry it follows.
- "How it is known" is one of:
  - **Observed**: seen by running the code. The entry says what was run.
  - **Measured**: a number from a run. The entry says what was run.
  - **Read**: taken from reading the code only. Not run. It may be wrong.
  - **Computed**: worked out from other numbers. Not seen in play.
- When an issue already holds the content, the entry gives the issue's number and headline and does not copy it.
- Commit hashes say which code the entry is about.

## Entries

### C-001: The front end connects to another person's server
- **What:** `frontend/src/socket.js` connects to `https://socket.fruitninja.mberrishdev.me`, the server of the author of the repository this one was forked from. The line for `http://localhost:3000` is commented out.
- **Why it matters:** opening this repository's front end as it is does not show this repository's backend. Backend changes made here (PR 12's side launch, for example) are not what a player sees, and players' games run on a server this project does not control.
- **How it is known:** Observed, 2026-12-26, commit `7c32ec8`. To play against a local backend, the address had to be rewritten in the test browser.
- **What would settle it:** make the address configurable, defaulting to this project's own backend.
- **Related:** issue 13, "Tests that observe and measure score display, tracking and sync across players", lists this as needed before its browser tests can run.

### C-002: Clicking Start Game within about 2 seconds fails
- **What:** in the waiting room, clicking Start Game about 1.5 seconds after arriving showed "Only room owner can start the game". After waiting 4 seconds it worked.
- **How it is known:** Observed once, 2026-12-26, commit `7c32ec8`, one player, headless Chrome.
- **Likely cause (Read):** the room is created on the landing page with one socket; the game page opens a new socket, which joins as a non-owner. Ownership passes to it only when the old socket is removed after a 2-second grace period (`handleDisconnect` in `backend/src/gateway/game/game.gateway.ts`).
- **What would settle it:** a test that creates a room, changes page, and starts immediately.

### C-003: All rooms share one playfield matrix
- **What:** `MatrixService` is a single object used for every room. The matrix sent to one room contains the fruit of other rooms.
- **How it is known:** Observed, 2026-12-26, commit `7c32ec8`, in a throwaway Jest check: two rooms, a fruit spawned only in room B; the matrix sent to room A contained that fruit's id while room A's own fruit list was empty, and both rooms were sent the same matrix object.
- **Not known:** what a player in room A sees on screen. The client draws from the matrix (`renderMatrix` in `frontend/src/renderer.js`), so room B's fruit may be drawn in room A. Not observed in a browser.
- **What would settle it:** a browser test with two rooms running at once.

### C-004: In fall mode, fruit never move sideways
- **What:** the sideways drift is at most 0.3 cells per tick and the position is rounded to a whole cell every tick, so the drift is always rounded away.
- **How it is known:** Measured, 2026-12-25, commit `10cdf86`: 0 cells of sideways travel over 189 seeded flights.
- **Why it matters:** only if fall mode is kept as a real mode. Launch mode (PR 12) does not have this.

### C-005: In fall mode, some fruit are removed on their first tick
- **What:** fall mode can drop a fruit outside columns 10 to 89, which `MatrixService.isInBounds` rejects, so the fruit is removed immediately.
- **How it is known:** Measured, 2026-12-25, commit `10cdf86`: 11 of 200 seeded fruit.
- **Why it matters:** about 5% of fall-mode spawns never appear, so the real spawn rate is lower than the code's 5% per tick suggests.

### C-006: Fruit pop in at the sides and vanish above the bottom edge
- **What:** a fruit is drawn only while its centre is in columns 10 to 89 and rows 0 to 89. In launch mode it appears with its centre already on column 10 or 89, and it disappears at row 90, ten rows above the bottom.
- **How it is known:** Read (`MatrixService.isInBounds`, and `LAUNCH.leftEdgeX` / `rightEdgeX` in the fruit worker), commit `7c32ec8`. Consistent with the recordings of 2026-12-26, but not checked frame by frame.
- **What would settle it:** let fruit exist outside the drawn area so they enter and leave past the edges.

### C-007: Two backend spec files and one type check fail
- **What:** `pnpm test` in `backend` fails `src/app.controller.spec.ts` and `src/gateway/game/game.gateway.spec.ts`, for missing test providers. `tsc --noEmit` reports an error in `test/app.e2e-spec.ts`.
- **How it is known:** Observed, 2026-12-25, on commit `10cdf86` and again on `7c32ec8`.
- **Why it matters:** a red suite hides new failures, and the gateway spec is where score tests would go (issue 13).

### C-008: More fruit are in the air since PR 12
- **What:** the spawn chance is unchanged (5% per tick) and launch-mode flights last about 133 ticks against 89 in fall mode, so on average about 6.7 fruit are in the air, up from about 4.2.
- **How it is known:** Computed from the measured flight lengths. Not counted in play.
- **Related:** issue 8, "Spawn fruit in waves with rest beats and a ramp".

### C-009: Joining a game that has started is refused
- **What:** `joinRoom` in `backend/src/game/room/room.service.ts` returns "Game already started" when the room's game is running. A player who drops and reconnects mid-game arrives on a new socket and sends `join_room`, so may be refused the same way.
- **How it is known:** Read, commit `7c32ec8`. Not run.
- **Open question for Avi:** should players be able to join a game that has already started? Asked 2026-12-26, not yet answered.
- **Related:** issue 13, "Tests that observe and measure score display, tracking and sync across players". Its Story 1 (a late joiner sees the score so far) cannot pass while this holds.

### C-010: The big score number is counted up in each browser
- **Related:** issue 2, "Suspected: on-screen score increases when any player in the room slices", which holds the content and Avi's decisions of 2026-12-26 (every screen shows one room total plus each player's score; the server maintains the total).
- **How it is known:** Read, commit `7c32ec8`. Issue 13 is to observe it.

### C-011: A hit fruit may send repeated slice events
- **Related:** issue 3, "Suspected: a hit fruit triggers repeated slice emits and particle bursts until the next server update", which holds the content.
- **How it is known:** Read. Not run.

### C-012: The recordings of 2026-12-26 are a poor guide to speed and smoothness
- **What:** the gameplay videos were made in headless Chrome with software rendering and hold about 8 distinct frames per second (126 distinct frames in 15 seconds).
- **Why it matters:** motion in them looks jerkier than in a real browser. Avi's feedback that fruit move "a little too fast" came from these recordings.
- **How it is known:** Measured, 2026-12-26, with ffmpeg's duplicate-frame filter.
- **Related:** issue 15, "Slow the fruit a little and make fruit sizes nearly equal, bananas no smaller than the rest".

### C-013: The backend's allowed-origins list does not include the front end's own port
- **What:** `backend/src/main.ts` allows the origins `https://fruitninja.mberrishdev.me`, `http://localhost:3000` and `http://localhost:5500`. `frontend/server.js` serves on port 3050 by default.
- **How it is known:** Read, commit `7c32ec8`. In the 2026-12-26 session a page served from port 3050 did connect and play, over the websocket transport, so this list did not block it there.
- **Not known:** whether anything else (an HTTP request from the page, a different transport) is blocked.

### C-014: The repository has no automated checks
- **What:** there is no `.github` folder and no workflow. PR 12's commit had 0 check runs.
- **How it is known:** Observed, 2026-12-26.
- **Related:** issue 11, "Add the label checker (labels.json, check-labels.mjs, workflow) from ceonline-study", would add the first workflow. Nothing yet runs the tests on a pull request.

### C-015: The launch numbers are a first guess
- **What:** gravity, launch speeds and start rows in `LAUNCH` (`backend/src/game/fruit-worker/fruit-worker.service.ts`) were chosen by arithmetic so the arc stays on the playfield. They were not tuned by playing.
- **How it is known:** stated by Claude, who chose them, in PR 12.
- **Related:** issue 15, "Slow the fruit a little and make fruit sizes nearly equal, bananas no smaller than the rest".

### C-016: Follows C-009. Avi has answered: late joining is wanted
- **What:** the open question in `C-009` is answered. Avi (voice, 2026-12-26) wants a player to be able to join a game that has already started.
- **What is still a concern:** the refusal described in `C-009` is still only read from the code, not run, and it now stands in the way of a wanted feature.
- **Related:** issue 17, "Let a player join a game that has already started", holds the story, the outline and the tests.

### C-017: Follows C-012 and C-015. Issue 15 has a new headline
- **What:** `C-012` and `C-015` name issue 15 by its first headline. After Avi disagreed with how the size rules were worded (voice, 2026-12-26), issue 15 was rewritten and is now "Slow the fruit a little; one fixed size per fruit type, similar across types, bananas a little bigger".
- **Why it matters:** only so a reader of `C-012` or `C-015` finds the right issue.

### C-018: Follows C-010. A watching player's big score number rose with another player's slices
- **What:** in a two-player session, only Player A sliced. Player B's "Score" number showed the same value as Player A's (16, then 56, then 64 in three captured frames; 165 for both at the end), while the leaderboard on both screens showed Player B with 0.
- **How it is known:** Observed, 2026-12-26, on the `issue-20-sliced-halves` branch (based on `61c80f2`; the score code is unchanged from `61c80f2`), two headless Chrome pages against a local backend.
- **Why it matters:** it confirms by observation what `C-010` and issue 2 had only read from the code: the big number counts every player's points.
- **Related:** issue 2, "Suspected: on-screen score increases when any player in the room slices", which holds Avi's decisions on what the display should be.

### C-019: The halves' speeds are a first guess
- **What:** how fast halves move apart, their small hop, and their gravity (`HALVES` in `backend/src/game/fruit-worker/fruit-worker.service.ts`) were chosen without playing. In the 2026-12-26 recordings the two halves are already well apart a few frames after the cut.
- **How it is known:** stated by Claude, who chose them; the recordings were made in software rendering at a low frame rate (see `C-012`).
- **What would settle it:** Avi judging it in a real browser.

### C-020: No automated test checks that every player's browser receives the same halves
- **What:** the Jest specs check the single update the server sends to a room. That each connected browser actually receives it is shown only by one recorded session: Player A and Player B each received 1477 updates containing halves, and all 1477 were identical between them.
- **How it is known:** Observed once, 2026-12-26, by reading both pages' websocket frames in a scripted two-player session.
- **Why it matters:** a recording is not a standing check; a later change could break it unnoticed.
- **What would settle it:** a real-socket test, which needs `socket.io-client` as a backend development dependency.
- **Related:** issue 13, "Tests that observe and measure score display, tracking and sync across players", which sets up real-socket tests.

### C-021: The slicing player waits for the server before seeing halves
- **What:** halves are created by the server, so the slicing player sees them only after the slice message reaches the server and the next update comes back.
- **How it is known:** Read (it follows from the design in issue 20). The delay has not been measured; the 2026-12-26 session ran on one machine with no network delay.
- **Related:** issue 23, "Research: making slicing look immediate for the slicer and for watching players (prediction, interpolation, lag compensation)".

### C-022: Follows C-007. The backend suite is green on the `issue-25-green-suite-and-ci` branch
- **What:** the two failing spec files named in `C-007` pass once each is given the services its class needs, and `test/app.e2e-spec.ts` compiles and passes once its `supertest` import is a default import.
- **How it is known:** Observed, 2026-12-26: `pnpm test` 28 passed, `pnpm test:e2e` 1 passed, `tsc --noEmit` no errors.
- **What is still a concern:** both fixed unit specs only check that the object "is defined" (and one that a greeting is returned). They would not notice broken behavior.
- **Related:** issue 25, "Green test suite, tests on every push and pull request, and regression tests for launch and halves".

### C-023: `RoomService` keeps a hidden single copy of itself
- **What:** the constructor of `RoomService` (`backend/src/game/room/room.service.ts`) stores the first object made in a static field, `RoomService.instance`, and logs to the console each time it is constructed.
- **How it is known:** Read, commit `c964568`; the console lines appear in every test run that builds it.
- **Why it matters:** if later objects share the first one's rooms, tests that each build their own `RoomService` can affect one another, which would make real-socket tests (issue 25, step 3) unreliable. Whether they do share has not been checked.
- **What would settle it:** a test that builds two `RoomService` objects and checks whether a room made in one is visible in the other.

### C-024: Follows C-002. The refused early start is reproduced over real sockets
- **What:** a socket creates a room and disconnects; a second socket joins the room and sends `start_game` at once. The server answers `{ success: false, error: "Only room owner can start the game" }`.
- **How it is known:** Observed, 2026-12-26, commit `74988e2`, in `backend/test/game.sockets.e2e-spec.ts`. The test states the wanted behavior and is marked as expected to fail, so it reports an error on the day the problem is fixed.

### C-025: Follows C-003. Fruit from another room reach a room's players over real sockets
- **What:** with two rooms running and five fruit spawned only in the second, the matrix sent to the first room's player over 300 ms held 164 cell entries naming fruit that were not in that room's own fruit list.
- **How it is known:** Observed, 2026-12-26, commit `74988e2`, in `backend/test/game.sockets.e2e-spec.ts`, as a test marked as expected to fail.
- **Still not known:** what the browser draws for those cells.

### C-026: Follows C-023. Every `RoomService` object shares the first one's rooms
- **What:** when a `RoomService` already exists, the constructor sets `this.rooms = RoomService.instance.rooms`. So all objects built in one process share one set of rooms.
- **How it is known:** Read, commit `74988e2` (`backend/src/game/room/room.service.ts`, the constructor). Not run as a test.
- **Why it matters:** test files that each build an app in the same process would share rooms. The socket tests avoid this by giving every test its own new room and ending its game afterwards.

### C-027: Follows C-020. A standing test now checks that every player receives the same halves
- **What:** `backend/test/game.sockets.e2e-spec.ts` connects three real sockets to one room and checks that the first 20 updates containing halves are identical for all three, with a control that a player in another room receives none.
- **How it is known:** Observed, 2026-12-26: the test passes on commit `74988e2` and fails when halves are left out of what is sent, and its control fails when updates are sent to every room.

### C-028: On this branch the game code is `local-play`'s, and C-001 to C-027 were written about `main`'s
- **What:** this branch (`trial-b-local-play-plus-main-extras`) starts from `local-play` (`f110738`), a different design of the same game. Entries `C-001` to `C-027` describe `main`'s code (`6d5dce3` and earlier). Read against this branch's code, not run unless said:
  - **No longer apply as written:** `C-001` (the page talks to `http://localhost:3000` or `window.FRUIT_NINJA_BACKEND`), `C-003` and `C-025` (there is no matrix), `C-004` and `C-005` (the fall mode is gone), `C-006`, `C-008`, `C-015` and `C-019` to `C-021` (the launch numbers and server-moved halves they describe are not here), `C-007`, `C-022`, `C-023` and `C-026` (different spec files and room service).
  - **Changed, to be re-checked by running:** `C-002` and `C-024` (a room's owner is a player id here, not a socket), `C-010` and `C-018` (`score:update` here names the player and carries `gained`, `total` and `combo`), `C-013` (one list of allowed origins, the local front end only).
  - **Still true here:** `C-009` (joining a started game is refused, with the code `game-in-progress`).
  - **Answered here:** `C-014` (this branch adds a `tests` workflow).
- **How it is known:** Read, 2026-12-26. This branch's own checks were run and pass: 186 backend unit tests, 4 backend real-socket tests, 151 front-end unit tests, 1 two-player browser test.
- **Related:** issue 28, "main and local-play have diverged: decide which is the base".

### C-029: The browser test only finds its browser by itself on a Mac
- **What:** `frontend/test/e2e/multiplayer.test.js` looks for Playwright's headless shell under `~/Library/Caches/ms-playwright`, a macOS folder. Elsewhere it stops with "No chrome-headless-shell found" unless `HEADLESS_SHELL` is set.
- **How it is known:** Observed, 2026-12-26, on Linux: it failed that way, then passed with `HEADLESS_SHELL=/usr/bin/google-chrome`.
- **Why it matters:** Avi's profile says a Linux Mint machine; on Linux `./check.sh --browser` needs that variable.

### C-030: Online play is not possible on this branch as written
- **What:** the backend and the front-end server both listen on `127.0.0.1` only (`backend/src/main.ts`, `frontend/server.js`), and the backend accepts pages only from the local front end (`backend/src/config.ts`).
- **How it is known:** Read, commit `f110738`.
- **Why it matters:** Avi wants two modes, online play (the default) and local-only play (voice, 2026-12-26). Neither `main` nor this branch has both.

### C-031: Fruit sizes still vary by 5%
- **What:** `SIZE_JITTER = 0.05` in `backend/src/game/fruit-physics.ts`: each fruit's radius is its type's radius changed by up to 5% either way.
- **How it is known:** Read, commit `f110738`.
- **Why it matters:** Avi decided there should be no random size change at all (issue 15, "Slow the fruit a little; one fixed size per fruit type, similar across types, bananas a little bigger").

### C-032: The two-player browser test failed on GitHub's runner and passed here
- **What:** in the `tests` workflow's `browser` job, `frontend/test/e2e/multiplayer.test.js` failed at the step "bob cuts a fruit with a real swipe" (expected true, received false) after 13.6 seconds.
- **How it is known:** Observed, 2026-12-26: failed in 1 of 1 runs on GitHub's `ubuntu-latest` runner (commit `1b8c5cb`); passed in 3 of 3 runs in Claude's workspace, each time with the installed Google Chrome given as `HEADLESS_SHELL`.
- **Not known:** whether it fails every time there, and why. A guess, not checked: the test was written for Playwright's headless shell, and the runner's full Chrome without a graphics card may draw too slowly for the swipe to land.
- **Why it matters:** a check that fails for reasons other than a broken game trains people to ignore it.

### C-033: Follows C-032. The browser test passed on the next run, so the failure is intermittent
- **What:** the `browser` job passed on the very next push (commit `afc3972`), which changed only this file. So on GitHub's runner the test has failed once and passed once.
- **How it is known:** Observed, 2026-12-26.
- **What would settle it:** running it there many times and reading the failing step's timing.

### C-034: Two requirement tests use numbers Avi has not agreed
- **What:** in `backend/src/requirements.spec.ts`, "similar in size" is tested as "banana aside, the largest type is at most 1.25 times the smallest", and "a little bigger" as "a banana is bigger than every other type, by at most a quarter". Avi said "similar" and "a little bigger"; the 1.25 is Claude's placeholder.
- **How it is known:** stated by Claude, who wrote the tests, 2026-12-26.
- **Why it matters:** these tests decide when issue 15 counts as done.
- **What would settle it:** Avi confirming or changing the two numbers.

### C-035: Follows C-034. The two placeholder size tests are removed; the sizes to match are not known
- **What:** Avi rejected testing "similar" and "a little bigger" (voice, 2026-12-26). He wants one specific size for every fruit type, matching Fruit Ninja's fruit sizes relative to its screen. The two tests with Claude's 1.25 limits are deleted, and one requirement replaces them, listed as undefined.
- **What is still a concern:** no source found so far gives Fruit Ninja's fruit sizes as numbers. One fan wiki (NamuWiki, read 2026-12-26) gives only comparisons in words: the watermelon is large; mango and pineapple are slightly smaller than a watermelon; strawberry and kiwi are about the size of an apple.
- **What would settle it:** measuring each fruit's width and height in screenshots of the real game, as a share of the screen's height.
- **Related:** issue 15, "Slow the fruit a little; one fixed size per fruit type, similar across types, bananas a little bigger".

### C-036: A fruit is drawn larger than the circle a swipe must touch, and its emoji is stretched to a square
- **What:** on a 1280 × 720 playfield the apple's hit circle is 128 px across, and the drawn apple measures 124 × 148 px. Every fruit type is taller than its hit circle (the pineapple: circle 152 px, drawn 96 × 175 px). The renderer sets each fruit's picture to the same width and height (`sprite.width = sprite.height` in `addFruit`, `frontend/src/renderer.js`), whatever the emoji's own shape.
- **How it is known:** Measured, 2026-12-26, commit `0010e64` plus the `fruit-sizes` script: `cd frontend && pnpm run fruit-sizes`, in Google Chrome on Linux (Noto Color Emoji). Other devices draw other emoji shapes, so their numbers will differ.
- **Why it matters:** a swipe through the visible top or bottom of a fruit can miss; and "the size of a fruit" has two answers, the hit circle and the picture. Avi is about to choose a size for every fruit (issue 15), and needs to say which of the two he is choosing.
- **What would settle it:** Avi deciding whether a size means the hit circle or the drawn picture, and whether the two should match.

### C-037: Follows C-036. Fruit are now drawn from image files, unstretched, so every drawn size changed
- **What:** with issue 33's change, each fruit is drawn from its Noto image file in its true proportions. Before, the device's emoji was stretched to a square. Measured on the same 1280 × 720 playfield, every fruit is now 5% to 6% wider and 4% to 8% shorter than before: the apple was 124 × 148 px and is 131 × 140 px; the watermelon was 165 × 159 px and is 174 × 146 px. The hit circles are unchanged.
- **How it is known:** Measured, 2026-12-26, `cd frontend && pnpm run fruit-sizes` before the change (commit `6fd3deb`) and after it, Google Chrome on Linux.
- **Why it matters:** Avi reviewed ten proposed hit shapes on pictures of the old, stretched drawings. Shapes fitted to a drawing follow the new drawings by themselves; the changes Avi gave in pixels (banana, grapes, strawberry, cherry) were judged against the old ones and need a second look.
- **What would settle it:** Avi looking at the regenerated proposal picture.
- **Related:** issue 32, "Hit shapes that fit the drawn fruit: ovals, and circles centred on the fruit's body".

### C-038: The image drawing is tested in one browser only
- **What:** the browser test that proves every fruit type is drawn from its image file runs in Google Chrome. Firefox and Safari (every iPhone browser) are not tested. The drawings state no size of their own, and the code gives them one because some browsers are reported not to draw such an image into a canvas; that the code's remedy works there is not shown.
- **How it is known:** stated by Claude, who wrote it, 2026-12-26. The claim about other browsers is from memory, not from a test.
- **Why it matters:** if a browser cannot draw the image, the game falls back to that device's emoji font and logs an error, which brings back the differing drawings issue 33 removes, on exactly the devices where they differ most.
- **What would settle it:** opening the game on an iPhone and in Firefox, and reading the browser's console for the fallback message.


### C-039: Follows C-033. The browser test's swipe step has now failed 5 of 8 runs on GitHub
- **What:** the `browser` job fails at the same step as C-032, "bob cuts a fruit with a real swipe" (expected true, received false). Counted on GitHub's runner so far: before issue 33's change, 2 failures in 4 runs (runs 51960187773 and 51960664926 failed; 51960423548 and 51961975914 passed). On issue 33's branch at commit `42fa0b1`, 3 failures in 4 runs (51978725971 failed twice; 51978690550 failed, then passed when run again). C-033's "failed once and passed once" is out of date.
- **How it is known:** Observed, 2026-12-26. In Claude's workspace the same test passed 5 of 5 runs on that commit.
- **Not known:** whether issue 33's change makes the step fail more often. It fails at a step that comes before the new image check and failed there before the change, but 3 of 4 against 2 of 4 is too few runs to tell either way.
- **Why it matters:** the pull request for issue 33 shows a red check that says nothing certain about the change.
- **What would settle it:** running the job many times on both commits and comparing; or finding why the swipe misses on that runner (the guess in C-032 is still unchecked).

### C-040: Follows C-039. Larger fruit pictures went with more browser test failures on GitHub; pictures are kept at 128 px
- **What:** the `browser` job's results on GitHub's runner, by the size of the square each fruit picture is drawn into: before issue 33 (emoji text, about 128 px), 2 failures in 8 runs on `integration`; issue 33 at 256 px (commits `42fa0b1`, `811ce95`), 5 failures in 6 runs, at the steps "bob cuts a fruit with a real swipe" and "alice sees the fruit split"; issue 33 at 128 px (commit `cd4ee6a`), 1 failure in 4 runs. C-039's count of 5 in 8 mixed the first two groups.
- **How it is known:** Observed, 2026-12-26, from the runs listed for those commits. In Claude's workspace the test passed every time at both sizes, including 4 of 4 runs held to one CPU core, so the failure is not reproduced here.
- **Not known:** why. A guess, not checked: GitHub's runner has no graphics card, larger pictures cost more to draw there, frames come late and the test's swipe misses. The run counts are small; they fit the guess and do not prove it.
- **What was done:** pictures are kept at 128 px, which is about what the old emoji pictures were, so sharpness is no worse than before issue 33. This is Claude's judgement, for Avi to confirm.
- **Why it matters:** on a large or high-density screen, a 128 px picture drawn at 150 px or more looks slightly soft; 256 px would be sharper. And the browser test still fails about one run in four for a reason nobody has found.
- **What would settle it:** finding why the swipe misses on that runner; then choosing the picture size on how it looks, not on what the test tolerates.

### C-041: Follows C-040. Why the browser test's swipe misses: two causes found in the test itself, on a slow-drawing machine
- **What was measured:** in Claude's workspace, which has no graphics card, the game page draws 10 to 15 frames a second during the test, and one swipe (a move, a press, four steps across, a release) takes about 1 second to make (median 982 ms over 16 swipes). The test aimed at where the fruit was before the swipe began. With gravity at 130 field units per second squared, a fruit can fall most of the 90-unit field in that second.
- **Cause 1, Bob's swipe:** aimed that way, 8 of 16 swipes cut and 8 were not shown as cuts by the page. Aimed at where the fruit will be and made in one step, 10 of 11 cut.
- **Cause 2, Alice's check:** the step "alice sees the fruit split" looked for halves on Alice's page. Halves fall out of view within about a second. When more time passed between Bob's cut and that step, it failed with the game working: 3 of 5 plays. Issue 33's change added a step before it, which is one way PR 34 made the test fail more often. The step now compares a count of cuts Alice's page has shown: 0 of 15 plays failed there.
- **How it is known:** Measured, 2026-12-26, `cd frontend && pnpm run swipe-misses`, branch `issue-35-swipe-misses`. The script's own check (`--aim-off`, 2 plays): all 6 swipes reported as "the page did not show a cut".
- **Not known:** whether GitHub's runner behaves like this workspace; whether Avi's Linux machine, which has a graphics card, shows any misses at all; and whether a real player on a slow device has the same trouble as the test's mouse (the test's mouse calls each wait on the page; a finger does not).
- **What C-040 got wrong:** it guessed that larger pictures make frames late. Picture size was not shown to matter here; 128 px and 256 px gave the same frame rates in this workspace.
- **What would settle the rest:** the same script's results from GitHub's runner and from Avi's machine.
- **Related:** issue 35, "Swipe misses: the browser test's swipe sometimes does not cut a fruit; measure it on Avi's Linux machine".

### C-042: Follows C-041. GitHub's runner measured: the same cause shows there; the better swipe helps, and the test still fails about 2 runs in 9
- **What was measured on GitHub's runner** (job "swipe misses (measuring)", run 52006707738; 4 CPU cores, no graphics card, Google Chrome 159): the page drew about 10 frames a second. Swiping as the test first did, one swipe took 1.1 to 2.0 seconds to make, and 4 of 12 swipes cut. Aimed ahead and made in one step, a swipe took 0.6 to 1.0 seconds, and 8 of 11 cut.
- **What is still wrong:** with the better swipe, the test as a whole failed 2 of 9 plays on GitHub (the `browser` job: passed, passed, failed, passed on commit `4a004c8`, failed on the next commit; the measuring job: 4 of 4 passed). Every failure was at "bob cuts a fruit with a real swipe". On that runner the first swipe of a round starts 5 to 6 seconds into the test, and only 1 to 3 swipes fit before the step gives up, so one or two misses fail the round.
- **How it is known:** Observed, 2026-12-26, from those jobs' logs.
- **Not known:** whether the game would draw faster there in Playwright's headless shell, which the test was written for, than in the runner's full Chrome; and Avi's machine's numbers.
- **What would settle it:** trying the headless shell on the runner; or giving the step more swipes (a longer round in the test).
- **Related:** issue 35, "Swipe misses: the browser test's swipe sometimes does not cut a fruit; measure it on Avi's Linux machine".

### C-043: Follows C-038. Avi decided the game supports Chrome only; what that means for iPhones is not decided
- **Decision:** the game supports Google Chrome only. Firefox and Safari are not tested and not used (Avi, voice, 2026-12-26). It is stated in `README.md`, "Supported browser: Google Chrome only". This answers C-038's worry about untested browsers: they are out of scope.
- **What is still a concern:** on an iPhone or iPad, the app named Chrome draws pages with Safari's engine, not with the engine Chrome uses on a computer or on Android. This is from Claude's memory, not checked today. If it is so, "Chrome only" leaves iPhones untested either way, and earlier in this project Avi asked for the same fruit drawings on iPhone too.
- **What would settle it:** Avi saying whether iPhones are supported; if they are, opening the game in Chrome on an iPhone and reading the browser's console for the fallback message C-038 describes.

### C-044: Follows C-043. Avi decided: Chrome on Linux and Chrome on Android only; iPhones and iPads are left out for now
- **Decision:** the game supports Google Chrome on Linux and Google Chrome on an Android phone. iPhones and iPads are ignored for now (Avi, voice, 2026-12-26). It is stated in `README.md`, "Supported browsers: Chrome on Linux and Chrome on Android". This answers C-043's open question.
- **What is still a concern:** nothing tests Chrome on Android. The browser test runs in Chrome on Linux only, so "supported on Android" is a statement of intent, not a tested fact.
- **What would settle it:** someone playing a round in Chrome on an Android phone and reporting what they see; or a test that runs there.
