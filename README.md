# 🍉 Fruit Ninja – Multiplayer Edition

A stunning real-time multiplayer fruit ninja game with modern UI design, room-based gameplay, and immersive visual effects. Built with NestJS backend and Pixi.js frontend, featuring floating fruit animations and glassmorphism design elements.

![Game Preview](https://img.shields.io/badge/Status-Active-green)
![Backend](https://img.shields.io/badge/Backend-NestJS-red)
![Frontend](https://img.shields.io/badge/Frontend-Pixi.js-blue)
![WebSocket](https://img.shields.io/badge/WebSocket-Socket.io-yellow)
![UI](https://img.shields.io/badge/Design-Modern_Glassmorphism-purple)

## Features

### Multiplayer Gameplay
- **Room System**: Create or join game rooms with unique 6-character codes
- **Real-time Leaderboard**: Live score tracking for all players with animated updates
- **Room Owner Controls**: Room creator can start/restart games and manage sessions
- **Player Management**: Dynamic player list with owner status and crown indicators
- **2-Minute Game Sessions**: Timed matches with countdown and automatic game end
- **Share Room Feature**: Easy sharing with Web Share API or clipboard integration

### Core Gameplay
- **Real-time Matrix**: 100×100 grid updated at 60 FPS with smooth animations
- **Advanced Slicing**: Mouse/touch slicing with visual trails and particle effects
- **Dynamic Physics**: Gravity simulation with realistic fruit movement
- **Score System**: Points based on fruit rarity and player skill
- **Visual Effects**: Slice trails, particle explosions, and smooth transitions

### 🍎 Fruit Types & Scoring
- **Apple** 🍎: Common fruit (speed: 2.0, score: 5, radius: 6)
- **Orange** 🍊: Medium rare (speed: 1.8, score: 8, radius: 10)
- **Banana** 🍌: Rare fruit (speed: 1.5, score: 10, radius: 3)
- **Cherry** 🍒: Very rare (speed: 2.2, score: 15, radius: 8)
- **Watermelon** 🍉: Super rare (speed: 1.2, score: 20, radius: 10)


### Technical Excellence
- **Performance Optimized**: Efficient rendering with 60 FPS game loop
- **Real-time WebSocket**: Socket.IO with automatic reconnection and graceful handling
- **Health Monitoring**: Comprehensive server dashboard with live metrics
- **PWA Ready**: Mobile-optimized with app-like experience
- **Cross-Platform**: Works seamlessly on desktop, tablet, and mobile
- **Modern JavaScript**: ES6 modules with clean, maintainable code architecture

## Supported browsers: Chrome on Linux and Chrome on Android

This game supports Google Chrome on Linux and Google Chrome on an Android phone, and nothing else for now
(Avi, 2026-12-26). Firefox and Safari are not tested and not supported. iPhones and iPads are left out for now,
in every browser. The browser test runs in Chrome on Linux only; nothing tests Chrome on Android yet.

## Quick Start

### Prerequisites
- Node.js 16+ 
- npm or yarn

### 1. Backend Setup
\`\`\`bash
cd backend
npm install
npm run start:dev
\`\`\`
**Backend runs on:** http://localhost:3000

### 2. Frontend Setup
\`\`\`bash
cd frontend
npm install
npm start
\`\`\`
**Frontend runs on:** http://localhost:3050

### 3. Open Game
Navigate to http://localhost:3050 in your browser

## Project Structure

```
fruit-ninja/
├── backend/                     # NestJS Backend
│   └── src/
│       ├── game/                # Game logic
│       │   ├── fruit.entity.ts  # Fruit class
│       │   ├── fruit.types.ts   # Type definitions
│       │   ├── matrix/          # Matrix service
│       │   ├── room/            # Room management
│       │   ├── events/          # Event bus service
│       │   └── fruit-worker/    # Game loop service
│       ├── gateway/             # WebSocket gateway
│       └── app.controller.ts    # REST API & Health
│
├── frontend/                    # Frontend
│   ├── src/                     # Source files
│   │   ├── game.js              # Game page logic
│   │   ├── landing.js           # Landing page logic
│   │   ├── renderer.js          # Pixi.js rendering
│   │   ├── socket.js            # Socket management
│   │   └── style.css            # Shared styles
│   ├── assets/                  # Images and icons
│   ├── landing.html             # Landing page
│   ├── game.html                # Game room page
│   ├── health.html              # Health dashboard
│   └── index.html               # Entry point
│
└── README.md                    # Documentation
```

## 🎯 Game Flow

1. ** Landing Page** (`/landing.html`)
   - Modern glassmorphism interface with floating fruit background
   - Radio button selection: Create New Game or Join Existing
   - Smart form validation with real-time feedback
   - Auto-fill room codes from shared URLs
   - "How to Play" modal with step-by-step instructions

2. ** Waiting Room**
   - Display room code with one-click sharing functionality
   - Live player list with owner indicators (crown emoji)
   - Start game button (owner only)
   - Real-time player join/leave notifications

3. ** Game Session**
   - Immersive full-screen game experience with floating fruit background
   - 2-minute timed matches with live countdown
   - Real-time score updates with animated effects
   - Dynamic leaderboard with position changes
   - Advanced slice mechanics with particle effects
   - Responsive touch/mouse controls

4. ** Game End**
   - Stunning podium display with 1st, 2nd, 3rd place winners
   - Crown animations and visual effects
   - Complete final leaderboard with all players
   - Restart option for room owners
   - Back to landing page functionality

##  Health Dashboard

The comprehensive health dashboard (`/health.html`) provides real-time monitoring:
- **System Metrics**: CPU usage, memory consumption, uptime tracking
- **Game Statistics**: Active rooms, player counts, game sessions
- **Room Details**: Live room-by-room breakdown with player lists
- **Performance Monitoring**: Server response times and connection status
- **Auto-refresh**: Updates every 5 seconds for real-time insights

## Contributing

1. Fork the repository
2. Create feature branch (\`git checkout -b feature/amazing-feature\`)
3. Commit changes (\`git commit -m 'Add amazing feature'\`)
4. Push to branch (\`git push origin feature/amazing-feature\`)
5. Open Pull Request

### Planned Features
- [ ] **Audio System**: Sound effects, background music, and audio feedback
- [ ] **Difficulty Modes**: Easy, Normal, Hard with different fruit spawn rates
- [ ] **Combo System**: Multi-fruit slicing bonuses and streak multipliers
- [ ] **Power-ups**: Time freeze, score multiplier, fruit magnet effects
- [ ] **Tournaments**: Bracket-style competitions with multiple rounds
- [ ] **Player Profiles**: Stats tracking, achievements, and customization
- [ ] **Spectator Mode**: Watch ongoing games without participating

## Technology Stack

### Backend
- **Framework**: NestJS with TypeScript
- **WebSocket**: Socket.IO for real-time communication
- **Architecture**: Modular design with services and gateways
- **Features**: Dependency injection, decorators, and middleware

### Frontend  
- **Rendering**: Pixi.js for high-performance 2D graphics
- **UI Framework**: Vanilla JavaScript with ES6 modules
- **Styling**: Modern CSS with custom properties and animations
- **Design**: Glassmorphism, radial gradients, and particle effects


## Support & Contributing

- ** Issues**: [Open a GitHub issue](https://github.com/mberrishdev/fruit-ninja/issues)
- ** Documentation**: Check inline code comments and JSDoc
- ** Health**: Visit `/health.html` for server monitoring
- ** Contributing**: Fork, create feature branch, and submit PR

---

**🎮 Built with ❤️ using NestJS, Pixi.js, Socket.IO, and modern web technologies**  
*Experience the future of multiplayer gaming with stunning visuals and smooth gameplay*
## Rooms, leaving and rejoining

- **Stepping away mid-game** keeps your seat until the round ends. Come back from the landing page's
  "Your rooms" list, or type the room code into the join form; the same browser takes its seat back.
  A refresh or a short network drop reconnects on its own.
- **Leave** (in the lobby, during a game, or on the game-over screen) gives up your seat at once.
  Leaving mid-game is final for that round.
- **Close room** (owner only, in the lobby or on the game-over screen) sends everyone to the lobby.
- **Rooms close by themselves** 5 seconds after the last player is gone (at the end of the round if
  it was running), or after 30 minutes in the lobby without a game, even with tabs still open.
- Newcomers can join only between rounds. Opening the same room in a second tab moves your seat
  there; the first tab says so and offers "Play here instead".

## Running and testing locally

Install with pnpm (`--ignore-scripts` is enough; nothing needs an install script):

```sh
cd backend  && pnpm install --ignore-scripts && pnpm run build && node dist/main   # 127.0.0.1:3000
cd frontend && pnpm install --ignore-scripts && node server.js                     # 127.0.0.1:3050
```

`./check.sh` runs every check below except the slow ones; add `--browser` for the browser test and
`--rgnv` for a quick RGNV pass.

| Command | Where | What it checks |
|---|---|---|
| `pnpm run typecheck` | backend | strict TypeScript, including the shared socket contract `src/shared/protocol.ts` |
| `pnpm run lint` / `eslint` | both | ESLint |
| `pnpm test` | backend | unit tests: validation, fruit physics, fruit loop, rooms and seats, gateway, /health |
| `pnpm run test:e2e` | backend | the real server on a random port with real socket.io clients |
| `pnpm run typecheck` | frontend | the plain JS, type-checked through JSDoc against the same contract |
| `pnpm test` | frontend | unit tests of `src/lib`: the landing page (`lobby.js`), the game page (`game-state.js`), seats, views, geometry |
| `pnpm run test:e2e` | frontend | one two-player game in headless Chromium; build the backend first. Uses Playwright's `chrome-headless-shell` (or `HEADLESS_SHELL=/path`) |
| `pnpm run mutate` | both | Stryker: changes the code thousands of ways and lists changes no test notices (report in `reports/mutation/`) |
| `node rgnv/run.mjs` | root | RGNV: each patch in `rgnv/breaks/` makes one claimed fact false and names, in advance, the tests that must fail; the run checks they fail exactly so, then restores the code. Needs a committed tree; the browser suite takes ~25 min |

### Fruit drawings

Every fruit is drawn from an image file shipped with the game, in `frontend/assets/fruit`, so every device shows
the same fruit. The drawings are from Noto Emoji, under the Apache License 2.0; that folder's `README.md` says
where each file came from, and holds the notice and the license text. Only if a fruit type has no file, or its
file cannot be loaded, does the game fall back to the device's own emoji font, and it says so in the browser's
console.

## Measuring swipe misses in the browser test

`cd frontend && pnpm run swipe-misses` (after `cd backend && pnpm run build`) plays the two-player browser test
many times and writes down what happened to every swipe: the frames drawn per second, how long the swipe took to
make, whether the page showed a cut, and whether the score rose. It prints a summary and writes
`frontend/tools/out/swipe-misses.json`. The options are listed at the top of `frontend/tools/swipe-misses.mjs`.
`--aim-off` checks the script itself: every swipe is made outside the playfield and must be reported as a miss.

## Requirements and their tests

Each decision about how the game should behave has one test named `REQ issue N: ...`, where N is the GitHub
issue that holds the decision. They live in three files:

| File | Level |
|---|---|
| `backend/src/requirements.spec.ts` | backend unit: fruit sizes and types |
| `backend/test/requirements.e2e-spec.ts` | the real server with real sockets: halves, scores, joining, rooms, and the two ways to play (online, and locally offline) |
| `frontend/test/unit/requirements.test.js` | the browser's own logic: how a sliced fruit splits |

`node requirements/report.mjs` (or `./check.sh --requirements`) runs them and prints one row per requirement:

- **MET**: the test passes.
- **GAP**: the test states wanted behavior that does not hold yet. It is marked as expected to fail (`[GAP]` in its
  name), so the suite stays green. When the behavior is built, Jest reports the test as unexpectedly passing and
  the marker is removed.
- **UNDEFINED**: the requirement is named but not defined well enough to test; its name says what is missing.

The command fails if a met requirement breaks, or if a gap closes while still marked as a gap.

### A picture of every fruit with its sizes

`cd frontend && pnpm run fruit-sizes` (after `cd backend && pnpm run build`) draws one fruit of every type with
the game's own renderer, standing still on a 1280 × 720 playfield, and writes `frontend/tools/out/fruit-sizes.png`
and `fruit-sizes.json`. Beside each fruit: its radius in field units and pixels, the width of the circle a swipe
must touch, and the measured width and height of what the drawing covers. Run it again after changing a size to
see the change. The fruit are drawn from the image files in `frontend/assets/fruit`, so the picture is the same
on every device.

`node tools/fruit-sizes.mjs --proposal tools/hitbox-proposal.json` draws other hit shapes in green over the same
picture, to look at before building them: an oval around a fruit's drawing, or today's circle moved onto the
fruit's body. Each shape can also be moved, resized and turned; the options are listed in the script. It writes
`fruit-sizes-proposal.png`. Nothing in the game reads the proposal file.

### How the frontend is laid out

The pages (`landing.js`, `game.js`, `renderer.js`) only read and write the DOM. Every decision lives in
`src/lib` as plain functions: `lobby.js` (create, join, rejoin, forget), `game-state.js` (the game page's
phases, what each shows, and the side effects of each change), `session.js` (seats per tab and per
browser). Refusals from the server carry a `code` (`protocol.ts` `RefusalCode`); clients decide on the
code, never on the message text.

## Where this copy is published

This copy is a fork: `origin` is https://github.com/avidrucker/fruit-ninja (public) and `upstream` is the
original, https://github.com/mberrishdev/fruit-ninja. Only `main` and `local-play` are published; agents'
side branches stay on this machine. Publish `local-play` after merging finished work into it:

```sh
git push origin local-play
```

Commits use the personal GitHub private address (set in this repo's git config), never a work email.
Pushes sign in as the personal `avidrucker` account through a helper in this repo's git config, so
the machine's active `gh` account is left alone. To take upstream changes:
`git fetch upstream && git merge upstream/main`.
