#!/bin/bash
# Unified deploy script for joshcocciardi monorepo
#
# Usage:
#   ./deploy.sh all          - Build all apps and deploy hosting + firestore
#   ./deploy.sh portfolio    - Build portfolio only, deploy hosting
#   ./deploy.sh email        - Build email app, copy to portfolio, deploy hosting
#   ./deploy.sh moments      - Build moment-capture, copy to portfolio, deploy hosting
#   ./deploy.sh collector    - Build collector shop, copy to portfolio, deploy hosting
#   ./deploy.sh workbook     - Build workbook reader, deploy hosting + rules + TTS function
#   ./deploy.sh playball     - Copy playball (no build), copy to portfolio, deploy hosting
#   ./deploy.sh canitwo      - Copy canitwo (no build), copy to portfolio, deploy hosting
#   ./deploy.sh recipebox    - Copy recipebox (no build), copy to portfolio, deploy hosting
#   ./deploy.sh psx          - Copy psx station (no build), deploy hosting + rules
#   ./deploy.sh solra        - Run the Solra tests, copy (no build), deploy hosting
#   ./deploy.sh disney       - Run the game tests, copy (no build), deploy hosting + rules
#   ./deploy.sh gatekeeper   - Deploy Gatekeeper parent app + functions + firestore (igatekeeper.web.app)
#   ./deploy.sh myreadingbuddy - Build portfolio, deploy hosting, firestore + storage rules, file function
#   ./deploy.sh mise         - Build portfolio, deploy hosting + firestore and storage rules
#   ./deploy.sh seasonal-box - Build portfolio, deploy rules + the sbox* agent functions + hosting
#   ./deploy.sh narrative-lab - Test, build portfolio, deploy rules + the nl* pipeline functions + hosting
#   ./deploy.sh firestore    - Deploy firestore rules + indexes only
#   ./deploy.sh storage      - Deploy storage rules only
#   ./deploy.sh ezpayze      - Test + build EzPayze, deploy its hosting site, functions, and rules
#   ./deploy.sh tophat       - Test Tophat & Spears, copy (no build), deploy hosting + Realtime Database rules
#   ./deploy.sh party        - Test Party Room, copy (no build), deploy hosting + Realtime Database rules
#   ./deploy.sh swarm        - Test Swarmbreak, copy (no build), deploy hosting + Realtime Database rules
#   ./deploy.sh casino       - Test Casino (blackjack, craps), copy (no build), deploy hosting + Realtime Database rules
#   ./deploy.sh lorekeeper   - Test Lorekeeper, copy (no build), deploy rules + the lk* functions + hosting
#   ./deploy.sh daybook      - Test Daybook (calendar), copy (no build), deploy hosting
#   ./deploy.sh whistle      - Test Whistle Rig, copy (no build), deploy hosting
#   ./deploy.sh cannon       - Test Crowd Cannon, copy (no build), deploy hosting
#   ./deploy.sh bubbles      - Test Face Bubbles, copy (no build), deploy hosting + Realtime Database rules
#   ./deploy.sh roy          - Export the Roy web build, deploy its hosting site, functions, and Realtime Database rules
#   ./deploy.sh subdomains   - Copy the static apps, build the portfolio, deploy every <app>.joshcocciardi.com site
#   ./deploy.sh weather      - Test + export Weather and notlight sky, deploy both hosting sites, functions, and Firestore rules
#   ./deploy.sh verdict      - Test + export the Verdict web build, deploy its hosting site, functions, and Firestore rules
#
# Apps live in:
#   apps/portfolio/   - Main React portfolio SPA (CRA)
#   apps/email/       - Gmail reader app (CRA) → served at /projects/electronic-mail
#   apps/moment-capture/ - Moment capture app (Vite) → served at /projects/moments
#   apps/collector/   - Collector Shop inventory app (Vite) → served at /projects/collector
#   apps/workbook/    - Workbook Reader accessibility app (Vite) → served at /projects/workbook
#   apps/playball/    - Playball walk-up music app (static) → served at /projects/playball
#   apps/canitwo/     - CanITwo bathroom finder (static) → served at /projects/canitwo
#   apps/recipebox/   - Gram & Pop's Recipe Box (static) → gramandpops.com,
#                       mirrored at /projects/recipebox
#   apps/psx/         - PSX Station browser emulator (static) → served at /projects/psx
#   apps/solra/       - Solra Trainer language practice tool (static) → served at /projects/solra
#   apps/disney-trivia/ - Ticket Book trivia + Where Am I photo decks (static)
#                       → served at /projects/disney-trivia
#   apps/tophat-spears/ - Tophat & Spears multiplayer RTS/FPS (static, Realtime Database)
#                       → served at /projects/tophat-spears
#   apps/party-room/    - Party Room: Forehead, Trivia, Quick Sketch, Chips & Dip, Word Race
#                       (static, Realtime Database) → served at /projects/party-room
#   apps/swarmbreak/    - Swarmbreak top-down co-op alien shooter (static, Realtime Database)
#                       → served at /projects/swarmbreak
#   apps/casino/        - Casino: blackjack and craps, practice and tables with friends (static, Realtime Database)
#                       → served at /projects/casino
#   apps/daybook/       - Daybook: horizontal-day calendar, to-do tray, habit trackers (static, local storage)
#                       → served at /projects/daybook
#   apps/whistle/       - Whistle Rig: whistle a melody, hear it on guitar and more (static, local storage)
#                       → served at /projects/whistle
#   apps/crowd-cannon/  - Crowd Cannon: 3D crowd shooter with multiplier gates (static, local storage)
#                       → served at /projects/crowd-cannon
#   apps/face-bubbles/  - Face Bubbles: pop bubbles with your face, alone or with friends (static, Realtime Database + WebRTC)
#                       → served at /projects/face-bubbles
#   apps/smash-run/     - Smash Run: turn green and smash down the road with your whole body (static, on-device pose)
#                       → served at /projects/smash-run
#   apps/caroling/      - Caroling Songbook: our 15-carol songbook for singing door to door (static)
#                       → served at /projects/caroling
#   apps/battle-map/    - Battle Map: paint a tabletop battle map on a grid, add houses, towers and walls (static)
#                       → served at /projects/battle-map
#   apps/cellar/        - Cellar: wine inventory from bottle photos, thumbs, prices and what they say about your taste (static, Firebase)
#                       → served at /projects/cellar
#   apps/wod-clock/     - WOD Clock: EMOM, AMRAP, for time, HIIT and custom interval clock (static, local storage)
#                       → served at /projects/wod-clock
#   apps/earshot/       - Earshot: ear training for notes, intervals, chords and tunes (static, local storage)
#                       → served at /projects/earshot
#
# Hosting is multi-site: the "portfolio" target deploys apps/portfolio/build/
# (all sub-apps are built into apps/portfolio/public/ before portfolio builds),
# and the "gramandpops" target deploys apps/recipebox/ directly at the root
# of gramandpops.com. `firebase deploy --only hosting` pushes both.

set -e

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PORTFOLIO_DIR="$ROOT_DIR/apps/portfolio"
EMAIL_DIR="$ROOT_DIR/apps/email"
MOMENTS_DIR="$ROOT_DIR/apps/moment-capture"
COLLECTOR_DIR="$ROOT_DIR/apps/collector"
PLAYBALL_DIR="$ROOT_DIR/apps/playball"
CANITWO_DIR="$ROOT_DIR/apps/canitwo"
RECIPEBOX_DIR="$ROOT_DIR/apps/recipebox"
PSX_DIR="$ROOT_DIR/apps/psx"
SOLRA_DIR="$ROOT_DIR/apps/solra"
DISNEY_DIR="$ROOT_DIR/apps/disney-trivia"
TOPHAT_DIR="$ROOT_DIR/apps/tophat-spears"
PARTY_DIR="$ROOT_DIR/apps/party-room"
SWARM_DIR="$ROOT_DIR/apps/swarmbreak"
CASINO_DIR="$ROOT_DIR/apps/casino"
LOREKEEPER_DIR="$ROOT_DIR/apps/lorekeeper"
DAYBOOK_DIR="$ROOT_DIR/apps/daybook"
WHISTLE_DIR="$ROOT_DIR/apps/whistle"
CANNON_DIR="$ROOT_DIR/apps/crowd-cannon"
BUBBLES_DIR="$ROOT_DIR/apps/face-bubbles"
SMASHRUN_DIR="$ROOT_DIR/apps/smash-run"
CAROLING_DIR="$ROOT_DIR/apps/caroling"
BATTLEMAP_DIR="$ROOT_DIR/apps/battle-map"
CELLAR_DIR="$ROOT_DIR/apps/cellar"
WODCLOCK_DIR="$ROOT_DIR/apps/wod-clock"
EARSHOT_DIR="$ROOT_DIR/apps/earshot"
WORKBOOK_DIR="$ROOT_DIR/apps/workbook"
GATEKEEPER_DIR="$ROOT_DIR/apps/gatekeeper/app"

log() { echo ""; echo "==> $1"; }
success() { echo "✅ $1"; }
warn() { echo "⚠️  $1"; }
fail() { echo "❌ $1"; exit 1; }

build_email() {
    log "Building email app..."
    cd "$EMAIL_DIR"
    npm run build || fail "Email app build failed"
    success "Email app built"

    log "Copying email app to portfolio/public/projects/electronic-mail..."
    mkdir -p "$PORTFOLIO_DIR/public/projects/electronic-mail"
    rm -rf "$PORTFOLIO_DIR/public/projects/electronic-mail"/*
    cp -r "$EMAIL_DIR/build"/* "$PORTFOLIO_DIR/public/projects/electronic-mail/"
    success "Email app copied"
}

build_moments() {
    log "Building moment-capture app..."
    cd "$MOMENTS_DIR"
    npm run build || fail "moment-capture build failed"
    success "moment-capture built"

    log "Copying moment-capture to portfolio/public/projects/moments..."
    mkdir -p "$PORTFOLIO_DIR/public/projects/moments"
    rm -rf "$PORTFOLIO_DIR/public/projects/moments"/*
    cp -r "$MOMENTS_DIR/dist"/* "$PORTFOLIO_DIR/public/projects/moments/"
    success "moment-capture copied"
}

build_collector() {
    log "Building collector shop app..."
    cd "$COLLECTOR_DIR"
    npm run build || fail "collector build failed"
    success "collector built"

    log "Copying collector to portfolio/public/projects/collector..."
    mkdir -p "$PORTFOLIO_DIR/public/projects/collector"
    rm -rf "$PORTFOLIO_DIR/public/projects/collector"/*
    cp -r "$COLLECTOR_DIR/dist"/* "$PORTFOLIO_DIR/public/projects/collector/"
    success "collector copied"
}

build_workbook() {
    log "Building workbook reader app..."
    cd "$WORKBOOK_DIR"
    npm run build || fail "workbook build failed"
    success "workbook built"

    log "Copying workbook to portfolio/public/projects/workbook..."
    mkdir -p "$PORTFOLIO_DIR/public/projects/workbook"
    rm -rf "$PORTFOLIO_DIR/public/projects/workbook"/*
    cp -r "$WORKBOOK_DIR/dist"/* "$PORTFOLIO_DIR/public/projects/workbook/"
    success "workbook copied"
}

build_playball() {
    log "Copying playball to portfolio/public/projects/playball (no build step)..."
    mkdir -p "$PORTFOLIO_DIR/public/projects/playball"
    rm -rf "$PORTFOLIO_DIR/public/projects/playball"/*
    cp -r "$PLAYBALL_DIR"/* "$PORTFOLIO_DIR/public/projects/playball/"
    rm -f "$PORTFOLIO_DIR/public/projects/playball/README.md"
    success "playball copied"
}

build_canitwo() {
    log "Copying canitwo to portfolio/public/projects/canitwo (no build step)..."
    mkdir -p "$PORTFOLIO_DIR/public/projects/canitwo"
    rm -rf "$PORTFOLIO_DIR/public/projects/canitwo"/*
    cp -r "$CANITWO_DIR"/* "$PORTFOLIO_DIR/public/projects/canitwo/"
    rm -f "$PORTFOLIO_DIR/public/projects/canitwo/README.md"
    success "canitwo copied"
}

build_recipebox() {
    log "Copying recipebox to portfolio/public/projects/recipebox (no build step)..."
    mkdir -p "$PORTFOLIO_DIR/public/projects/recipebox"
    rm -rf "$PORTFOLIO_DIR/public/projects/recipebox"/*
    cp -r "$RECIPEBOX_DIR"/* "$PORTFOLIO_DIR/public/projects/recipebox/"
    rm -f "$PORTFOLIO_DIR/public/projects/recipebox/README.md"
    success "recipebox copied"
}

build_psx() {
    log "Copying psx station to portfolio/public/projects/psx (no build step)..."
    mkdir -p "$PORTFOLIO_DIR/public/projects/psx"
    rm -rf "$PORTFOLIO_DIR/public/projects/psx"/*
    cp -r "$PSX_DIR"/* "$PORTFOLIO_DIR/public/projects/psx/"
    rm -f "$PORTFOLIO_DIR/public/projects/psx/README.md"
    success "psx station copied"
}

build_solra() {
    # No build step, but the language modules carry a dependency-free test
    # suite that renders and decodes every word. Cheap, so always run it.
    log "Testing Solra..."
    cd "$SOLRA_DIR"
    node test/roundtrip.mjs || fail "Solra round-trip tests failed"

    log "Copying solra to portfolio/public/projects/solra (no build step)..."
    mkdir -p "$PORTFOLIO_DIR/public/projects/solra"
    rm -rf "$PORTFOLIO_DIR/public/projects/solra"/*
    cp -r "$SOLRA_DIR"/* "$PORTFOLIO_DIR/public/projects/solra/"
    rm -rf "$PORTFOLIO_DIR/public/projects/solra/test"
    rm -f "$PORTFOLIO_DIR/public/projects/solra/README.md" \
          "$PORTFOLIO_DIR/public/projects/solra/package.json"
    success "solra copied"
}

build_disney() {
    # No build step, but the game rules carry a dependency-free suite that
    # proves the peephole can never open past its ceiling. Cheap, so always
    # run it. The security rules have their own emulator suite, run by hand:
    # see functions/test/README.md.
    log "Testing the Disney games..."
    cd "$ROOT_DIR"
    node apps/portfolio/test/whereami.test.mjs || fail "Where Am I tests failed"
    node apps/portfolio/test/park.test.mjs || fail "Park Planner tests failed"
    node apps/portfolio/test/curve.test.mjs || fail "Wait curve tests failed"
    node apps/portfolio/test/whatson.test.mjs || fail "What's-on tests failed"
    node apps/portfolio/test/parkdaily.test.mjs || fail "Wait archive tests failed"
    node apps/portfolio/test/hist.test.mjs || fail "History screen tests failed"
    node apps/portfolio/test/parkhours.test.mjs || fail "Hourly reducer tests failed"
    node apps/portfolio/test/scale.test.mjs || fail "1 to 10 tests failed"
    node apps/portfolio/test/room.test.mjs || fail "1 to 10 room tests failed"

    log "Copying disney-trivia to portfolio/public/projects/disney-trivia (no build step)..."
    mkdir -p "$PORTFOLIO_DIR/public/projects/disney-trivia"
    rm -rf "$PORTFOLIO_DIR/public/projects/disney-trivia"/*
    cp -r "$DISNEY_DIR"/* "$PORTFOLIO_DIR/public/projects/disney-trivia/"
    rm -f "$PORTFOLIO_DIR/public/projects/disney-trivia/README.md"
    success "disney-trivia copied"
}

build_tophat() {
    # No build step. The match rules and lobby seats are pure modules with a
    # dependency-free suite, so always run it.
    log "Testing Tophat & Spears..."
    cd "$ROOT_DIR"
    node apps/portfolio/test/tophat-spears.test.mjs || fail "Tophat & Spears tests failed"

    log "Copying tophat-spears to portfolio/public/projects/tophat-spears (no build step)..."
    mkdir -p "$PORTFOLIO_DIR/public/projects/tophat-spears"
    rm -rf "$PORTFOLIO_DIR/public/projects/tophat-spears"/*
    cp -r "$TOPHAT_DIR"/* "$PORTFOLIO_DIR/public/projects/tophat-spears/"
    rm -f "$PORTFOLIO_DIR/public/projects/tophat-spears/README.md" \
          "$PORTFOLIO_DIR/public/projects/tophat-spears/package.json" \
          "$PORTFOLIO_DIR/public/projects/tophat-spears/prototype.html"
    success "tophat-spears copied"
}

build_party() {
    # No build step. Every game is a pure state machine with a node suite.
    log "Testing Party Room..."
    cd "$ROOT_DIR"
    node apps/portfolio/test/party-room.test.mjs || fail "Party Room tests failed"

    log "Copying party-room to portfolio/public/projects/party-room (no build step)..."
    mkdir -p "$PORTFOLIO_DIR/public/projects/party-room"
    rm -rf "$PORTFOLIO_DIR/public/projects/party-room"/*
    cp -r "$PARTY_DIR"/* "$PORTFOLIO_DIR/public/projects/party-room/"
    rm -f "$PORTFOLIO_DIR/public/projects/party-room/README.md" \
          "$PORTFOLIO_DIR/public/projects/party-room/package.json"
    rm -rf "$PORTFOLIO_DIR/public/projects/party-room/scripts"
    success "party-room copied"
}

build_swarm() {
    # No build step. Level generation, match rules and lobby seats are pure
    # modules with a dependency-free suite.
    log "Testing Swarmbreak..."
    cd "$ROOT_DIR"
    node apps/portfolio/test/swarmbreak.test.mjs || fail "Swarmbreak tests failed"

    log "Copying swarmbreak to portfolio/public/projects/swarmbreak (no build step)..."
    mkdir -p "$PORTFOLIO_DIR/public/projects/swarmbreak"
    rm -rf "$PORTFOLIO_DIR/public/projects/swarmbreak"/*
    cp -r "$SWARM_DIR"/* "$PORTFOLIO_DIR/public/projects/swarmbreak/"
    rm -f "$PORTFOLIO_DIR/public/projects/swarmbreak/README.md" \
          "$PORTFOLIO_DIR/public/projects/swarmbreak/package.json"
    success "swarmbreak copied"
}

build_casino() {
    # No build step. Cards, strategy, odds and both game engines are pure
    # modules with a dependency-free suite.
    log "Testing Casino..."
    cd "$ROOT_DIR"
    node apps/portfolio/test/casino.test.mjs || fail "Casino tests failed"

    log "Copying casino to portfolio/public/projects/casino (no build step)..."
    mkdir -p "$PORTFOLIO_DIR/public/projects/casino"
    rm -rf "$PORTFOLIO_DIR/public/projects/casino"/*
    cp -r "$CASINO_DIR"/* "$PORTFOLIO_DIR/public/projects/casino/"
    rm -f "$PORTFOLIO_DIR/public/projects/casino/README.md" \
          "$PORTFOLIO_DIR/public/projects/casino/package.json"
    success "casino copied"
}

build_lorekeeper() {
    # No build step. The rules engine, log and wiki run in Cloud Functions
    # (functions/lorekeeper); the page only reads and calls them.
    log "Testing Lorekeeper..."
    cd "$ROOT_DIR"
    node functions/test/lorekeeper-pure.test.mjs || fail "Lorekeeper engine tests failed"
    node functions/test/lorekeeper-board.test.mjs || fail "Lorekeeper map tests failed"
    node functions/test/lorekeeper-novella.test.mjs || fail "Lorekeeper novella tests failed"
    if [ -d functions/node_modules ]; then
        node functions/test/lorekeeper-loop.test.mjs || fail "Lorekeeper DM loop tests failed"
    fi

    log "Copying lorekeeper to portfolio/public/projects/lorekeeper (no build step)..."
    mkdir -p "$PORTFOLIO_DIR/public/projects/lorekeeper"
    rm -rf "$PORTFOLIO_DIR/public/projects/lorekeeper"/*
    cp -r "$LOREKEEPER_DIR"/* "$PORTFOLIO_DIR/public/projects/lorekeeper/"
    rm -f "$PORTFOLIO_DIR/public/projects/lorekeeper/README.md" \
          "$PORTFOLIO_DIR/public/projects/lorekeeper/package.json"
    success "lorekeeper copied"
}

deploy_lorekeeper_functions() {
    log "Deploying Lorekeeper (lk* functions)..."
    cd "$ROOT_DIR"
    firebase deploy --only \
      functions:lkCreateCampaign,functions:lkUniverse,functions:lkJoin,functions:lkCreateCharacter,functions:lkBegin,functions:lkTurn,functions:lkMap,functions:lkMove,functions:lkNovella,functions:lkVerify,functions:lkSettings,functions:lkSetKey,functions:lkKeyStatus \
      || fail "Lorekeeper functions deploy failed"
    success "Lorekeeper functions deployed"
}

build_daybook() {
    # No build step. Layout, trackers, to-dos and the Skylight reader are
    # pure modules with a dependency-free suite.
    log "Testing Daybook..."
    cd "$ROOT_DIR"
    node apps/portfolio/test/daybook.test.mjs || fail "Daybook tests failed"

    log "Copying daybook to portfolio/public/projects/daybook (no build step)..."
    mkdir -p "$PORTFOLIO_DIR/public/projects/daybook"
    rm -rf "$PORTFOLIO_DIR/public/projects/daybook"/*
    cp -r "$DAYBOOK_DIR"/* "$PORTFOLIO_DIR/public/projects/daybook/"
    rm -f "$PORTFOLIO_DIR/public/projects/daybook/README.md" \
          "$PORTFOLIO_DIR/public/projects/daybook/package.json"
    success "daybook copied"
}

build_whistle() {
    # No build step. Pitch tracking, the instruments and MIDI export are
    # pure modules with a dependency-free suite.
    log "Testing Whistle Rig..."
    cd "$ROOT_DIR"
    node apps/portfolio/test/whistle.test.mjs || fail "Whistle Rig tests failed"

    log "Copying whistle to portfolio/public/projects/whistle (no build step)..."
    mkdir -p "$PORTFOLIO_DIR/public/projects/whistle"
    rm -rf "$PORTFOLIO_DIR/public/projects/whistle"/*
    cp -r "$WHISTLE_DIR"/* "$PORTFOLIO_DIR/public/projects/whistle/"
    rm -f "$PORTFOLIO_DIR/public/projects/whistle/README.md" \
          "$PORTFOLIO_DIR/public/projects/whistle/package.json"
    success "whistle copied"
}

build_cannon() {
    # No build step. The level, gate and upgrade rules are a pure module
    # with a dependency-free suite; three.js loads from the CDN.
    log "Testing Crowd Cannon..."
    cd "$ROOT_DIR"
    node apps/portfolio/test/crowd-cannon.test.mjs || fail "Crowd Cannon tests failed"

    log "Copying crowd-cannon to portfolio/public/projects/crowd-cannon (no build step)..."
    mkdir -p "$PORTFOLIO_DIR/public/projects/crowd-cannon"
    rm -rf "$PORTFOLIO_DIR/public/projects/crowd-cannon"/*
    cp -r "$CANNON_DIR"/* "$PORTFOLIO_DIR/public/projects/crowd-cannon/"
    rm -f "$PORTFOLIO_DIR/public/projects/crowd-cannon/README.md" \
          "$PORTFOLIO_DIR/public/projects/crowd-cannon/package.json"
    success "crowd-cannon copied"
}

build_bubbles() {
    # No build step. The round, rooms and rankings are pure modules with a
    # dependency-free suite. The rules have an emulator suite of their own
    # (functions/test/bubbles-rules.test.mjs).
    log "Testing Face Bubbles..."
    cd "$ROOT_DIR"
    node apps/portfolio/test/face-bubbles.test.mjs || fail "Face Bubbles tests failed"

    log "Copying face-bubbles to portfolio/public/projects/face-bubbles (no build step)..."
    mkdir -p "$PORTFOLIO_DIR/public/projects/face-bubbles"
    rm -rf "$PORTFOLIO_DIR/public/projects/face-bubbles"/*
    cp -r "$BUBBLES_DIR"/* "$PORTFOLIO_DIR/public/projects/face-bubbles/"
    rm -f "$PORTFOLIO_DIR/public/projects/face-bubbles/README.md" \
          "$PORTFOLIO_DIR/public/projects/face-bubbles/package.json"
    success "face-bubbles copied"
}

build_smashrun() {
    # No build step. The move reader and the run are pure modules with a
    # dependency-free suite.
    log "Testing Smash Run..."
    cd "$ROOT_DIR"
    node apps/portfolio/test/smash-run.test.mjs || fail "Smash Run tests failed"

    log "Copying smash-run to portfolio/public/projects/smash-run (no build step)..."
    mkdir -p "$PORTFOLIO_DIR/public/projects/smash-run"
    rm -rf "$PORTFOLIO_DIR/public/projects/smash-run"/*
    cp -r "$SMASHRUN_DIR"/* "$PORTFOLIO_DIR/public/projects/smash-run/"
    rm -f "$PORTFOLIO_DIR/public/projects/smash-run/README.md" \
          "$PORTFOLIO_DIR/public/projects/smash-run/package.json"
    success "smash-run copied"
}

build_caroling() {
    log "Copying caroling to portfolio/public/projects/caroling (no build step)..."
    mkdir -p "$PORTFOLIO_DIR/public/projects/caroling"
    rm -rf "$PORTFOLIO_DIR/public/projects/caroling"/*
    cp -r "$CAROLING_DIR"/* "$PORTFOLIO_DIR/public/projects/caroling/"
    success "caroling copied"
}

build_battlemap() {
    # No build step. The map model is a pure module with a dependency-free suite.
    log "Testing Battle Map..."
    cd "$ROOT_DIR"
    node apps/portfolio/test/battle-map.test.mjs || fail "Battle Map tests failed"

    log "Copying battle-map to portfolio/public/projects/battle-map (no build step)..."
    mkdir -p "$PORTFOLIO_DIR/public/projects/battle-map"
    rm -rf "$PORTFOLIO_DIR/public/projects/battle-map"/*
    cp -r "$BATTLEMAP_DIR"/* "$PORTFOLIO_DIR/public/projects/battle-map/"
    rm -f "$PORTFOLIO_DIR/public/projects/battle-map/README.md" \
          "$PORTFOLIO_DIR/public/projects/battle-map/package.json"
    success "battle-map copied"
}

build_cellar() {
    # No build step. The wine and taste modules have a dependency-free suite.
    log "Testing Cellar..."
    cd "$ROOT_DIR"
    node apps/portfolio/test/cellar.test.mjs || fail "Cellar tests failed"

    log "Copying cellar to portfolio/public/projects/cellar (no build step)..."
    mkdir -p "$PORTFOLIO_DIR/public/projects/cellar"
    rm -rf "$PORTFOLIO_DIR/public/projects/cellar"/*
    cp -r "$CELLAR_DIR"/* "$PORTFOLIO_DIR/public/projects/cellar/"
    rm -f "$PORTFOLIO_DIR/public/projects/cellar/README.md" \
          "$PORTFOLIO_DIR/public/projects/cellar/package.json"
    success "cellar copied"
}

build_wodclock() {
    # No build step. The timing engine has a dependency-free suite.
    log "Testing WOD Clock..."
    cd "$ROOT_DIR"
    node apps/portfolio/test/wod-clock.test.mjs || fail "WOD Clock tests failed"

    log "Copying wod-clock to portfolio/public/projects/wod-clock (no build step)..."
    mkdir -p "$PORTFOLIO_DIR/public/projects/wod-clock"
    rm -rf "$PORTFOLIO_DIR/public/projects/wod-clock"/*
    cp -r "$WODCLOCK_DIR"/* "$PORTFOLIO_DIR/public/projects/wod-clock/"
    rm -f "$PORTFOLIO_DIR/public/projects/wod-clock/README.md" \
          "$PORTFOLIO_DIR/public/projects/wod-clock/package.json"
    success "wod-clock copied"
}

build_earshot() {
    # No build step. The engine and synth have a dependency-free suite.
    log "Testing Earshot..."
    cd "$ROOT_DIR"
    node apps/portfolio/test/earshot.test.mjs || fail "Earshot tests failed"

    log "Copying earshot to portfolio/public/projects/earshot (no build step)..."
    mkdir -p "$PORTFOLIO_DIR/public/projects/earshot"
    rm -rf "$PORTFOLIO_DIR/public/projects/earshot"/*
    cp -r "$EARSHOT_DIR"/* "$PORTFOLIO_DIR/public/projects/earshot/"
    rm -f "$PORTFOLIO_DIR/public/projects/earshot/README.md" \
          "$PORTFOLIO_DIR/public/projects/earshot/package.json"
    success "earshot copied"
}

build_portfolio() {
    # Swing Coach ships as a single static page inside public/, with its swing
    # geometry inlined. The suite lifts that engine out of the page and runs
    # synthetic swings through it. Dependency-free, so always run it.
    log "Testing Swing Coach..."
    cd "$PORTFOLIO_DIR"
    node test/swing-coach.test.mjs || fail "Swing Coach tests failed"
    node test/caddy.test.mjs || fail "Golf Caddy tests failed"
    node test/sweat-boy.test.mjs || fail "Sweat Boy tests failed"
    node test/boulder.test.mjs || fail "Boulder Smash cartridge tests failed"
    node test/dark-hat.test.mjs || fail "Dark Hat cartridge tests failed"
    node test/conway-doom.test.mjs || fail "Conway's DOOM cartridge tests failed"
    node test/camboku.test.mjs || fail "Camboku tests failed"

    log "Testing Meal Planner helpers..."
    node test/meal-planner.test.mjs || fail "Meal Planner tests failed"

    log "Testing My Reading Buddy helpers..."
    node test/readingbuddy.test.mjs || fail "My Reading Buddy tests failed"

    log "Testing Seasonal Box helpers..."
    node test/seasonal-box.test.mjs || fail "Seasonal Box tests failed"

    log "Testing Narrative Lab helpers..."
    node test/narrative-lab.test.mjs || fail "Narrative Lab browser tests failed"
    node "$ROOT_DIR/functions/test/narrative-pure.test.mjs" || fail "Narrative Lab scoring tests failed"

    log "Building portfolio..."
    cd "$PORTFOLIO_DIR"
    npm run build || fail "Portfolio build failed"
    success "Portfolio built → apps/portfolio/build/"
}

deploy_hosting() {
    # Rules are compiled server-side during the deploy, so a syntax error
    # there fails hosting and functions with it. Catching it here costs a
    # few seconds and saves a broken deploy. Skipped without Java, since
    # the checker needs the emulator jar.
    if command -v java >/dev/null 2>&1; then
        log "Checking firestore.rules compiles..."
        node "$ROOT_DIR/scripts/check-rules.mjs" || fail "firestore.rules does not compile"
    else
        warn "Java not found; skipping the firestore.rules compile check"
    fi

    log "Deploying to Firebase Hosting..."
    cd "$ROOT_DIR"
    firebase deploy --only hosting:portfolio,hosting:gramandpops,hosting:igatekeeper || fail "Firebase hosting deploy failed"
    success "Hosting deployed"
    echo ""
    echo "Live URLs:"
    echo "  Portfolio:      https://www.joshcocciardi.com"
    echo "  Gram & Pop's:   https://gramandpops.com  (Recipe Box at the root)"
    echo "  Email:          https://www.joshcocciardi.com/projects/electronic-mail"
    echo "  Moments:        https://www.joshcocciardi.com/projects/moments"
    echo "  Collector Shop: https://www.joshcocciardi.com/projects/collector"
    echo "  Workbook:       https://www.joshcocciardi.com/projects/workbook"
    echo "  Playball:       https://www.joshcocciardi.com/projects/playball"
    echo "  CanITwo:        https://www.joshcocciardi.com/projects/canitwo"
    echo "  Recipe Box:     https://www.joshcocciardi.com/projects/recipebox"
    echo "  PSX Station:    https://www.joshcocciardi.com/projects/psx"
    echo "  Solra Trainer:  https://www.joshcocciardi.com/projects/solra"
    echo "  Disney games:   https://www.joshcocciardi.com/projects/disney-trivia"
    echo "  Dead Net:       https://www.joshcocciardi.com/projects/deadnet"
    echo "  Disney Trivia:  https://www.joshcocciardi.com/projects/disney-trivia"
    echo "  Swing Coach:    https://www.joshcocciardi.com/projects/swing-coach"
    echo "  Golf Caddy:     https://www.joshcocciardi.com/projects/swing-coach/golf/caddy"
    echo "  Boulder Smash:  https://www.joshcocciardi.com/projects/boulder-smash"
    echo "  Tophat&Spears:  https://www.joshcocciardi.com/projects/tophat-spears"
    echo "  Party Room:     https://www.joshcocciardi.com/projects/party-room  (short link: /party)"
    echo "  Swarmbreak:     https://www.joshcocciardi.com/projects/swarmbreak  (short link: /swarm)"
    echo "  Casino:         https://www.joshcocciardi.com/projects/casino  (short link: /casino)"
    echo "  Lorekeeper:     https://www.joshcocciardi.com/projects/lorekeeper  (short link: /lorekeeper)"
    echo "  Daybook:        https://www.joshcocciardi.com/projects/daybook  (short link: /daybook)"
    echo "  Whistle Rig:    https://www.joshcocciardi.com/projects/whistle  (short link: /whistle)"
    echo "  Crowd Cannon:   https://www.joshcocciardi.com/projects/crowd-cannon  (short link: /cannon)"
    echo "  Face Bubbles:   https://www.joshcocciardi.com/projects/face-bubbles  (short link: /bubbles)"
    echo "  Smash Run:      https://www.joshcocciardi.com/projects/smash-run  (short link: /smash)"
    echo "  Caroling:       https://www.joshcocciardi.com/projects/caroling  (short link: /caroling)"
    echo "  Battle Map:     https://www.joshcocciardi.com/projects/battle-map  (short link: /battlemap)"
    echo "  Cellar:         https://www.joshcocciardi.com/projects/cellar  (short link: /cellar)"
    echo "  WOD Clock:      https://www.joshcocciardi.com/projects/wod-clock  (short link: /wod)"
    echo "  Earshot:        https://www.joshcocciardi.com/projects/earshot  (short link: /ear)"
    echo "  Camboy:         https://www.joshcocciardi.com/projects/camboy  (Sweat Boy, Boulder Smash, Dark Hat, Conway's DOOM)"
    echo "  Camboku:        https://www.joshcocciardi.com/projects/camboku  (short link: /camboku)"
    echo "  Meal Planner:   https://www.joshcocciardi.com/tools/meal-planner"
    echo "  Reading Buddy:  https://www.joshcocciardi.com/tools/myreadingbuddy"
    echo "  Tools:          https://www.joshcocciardi.com/tools"
}

deploy_gatekeeper() {
    log "Deploying Gatekeeper (parent app hosting + functions + firestore)..."
    cd "$ROOT_DIR"
    # Static app served directly from apps/gatekeeper/app (no build step), plus
    # the extension-facing API, push trigger, and the rules/indexes it needs.
    firebase deploy --only \
      hosting:igatekeeper,functions:gatekeeperApi,functions:gatekeeperOnRequest,firestore:rules,firestore:indexes \
      || fail "Gatekeeper deploy failed"
    success "Gatekeeper deployed"
    echo ""
    echo "  Parent console:  https://igatekeeper.web.app"
    echo "  Extension API:   https://us-central1-josh-cocciardi.cloudfunctions.net/gatekeeperApi"
}

deploy_workbook_function() {
    log "Deploying Workbook TTS function (synthesizeWord)..."
    cd "$ROOT_DIR"
    # Needs the Cloud Text-to-Speech API enabled on the josh-cocciardi project.
    firebase deploy --only functions:synthesizeWord || warn "synthesizeWord deploy failed (is the Text-to-Speech API enabled?)"
    success "synthesizeWord deployed"
}

deploy_seasonal_box_functions() {
    log "Deploying Seasonal Box agent runtime (sbox* functions)..."
    cd "$ROOT_DIR"
    firebase deploy --only \
      functions:sboxRunStep,functions:sboxProposal,functions:sboxSeason,functions:sboxHeartbeat,functions:sboxCheckKey \
      || fail "Seasonal Box functions deploy failed"
    success "Seasonal Box functions deployed"
}

deploy_narrative_lab_functions() {
    log "Deploying Narrative Lab pipeline (nl* functions)..."
    cd "$ROOT_DIR"
    firebase deploy --only \
      functions:nlItemWritten,functions:nlStatus,functions:nlCheckKey,functions:nlRescore,functions:nlDeleteItem,functions:nlPublic \
      || fail "Narrative Lab functions deploy failed"
    success "Narrative Lab functions deployed"
}

deploy_ezpayze() {
    log "Testing and building EzPayze..."
    cd "$ROOT_DIR/apps/ezpayze/functions"
    npm test || fail "EzPayze function tests failed"
    cd "$ROOT_DIR/apps/ezpayze/web"
    npm run build || fail "EzPayze web build failed"
    cd "$ROOT_DIR"
    firebase hosting:sites:get ezpayze >/dev/null 2>&1 || firebase hosting:sites:create ezpayze
    firebase deploy --only hosting:ezpayze,functions:ezpayze,firestore:rules,storage || fail "EzPayze deploy failed"
    success "EzPayze deployed → https://ezpayze.web.app"
}

deploy_roy() {
    log "Building Roy for the web..."
    cd "$ROOT_DIR/apps/roy"
    npm ci || fail "Roy install failed"
    npx expo export -p web --clear || fail "Roy web export failed"
    cd "$ROOT_DIR/apps/roy/functions"
    npm ci || fail "Roy functions install failed"
    cd "$ROOT_DIR"
    firebase hosting:sites:get josh-cocciardi-roy >/dev/null 2>&1 || firebase hosting:sites:create josh-cocciardi-roy
    firebase deploy --only hosting:roy,functions:roy,database || fail "Roy deploy failed"
    success "Roy deployed → https://josh-cocciardi-roy.web.app"
}

deploy_verdict() {
    log "Testing Verdict functions..."
    cd "$ROOT_DIR/apps/verdict/functions"
    npm ci || fail "Verdict functions install failed"
    npm test || fail "Verdict function tests failed"
    log "Building Verdict for the web..."
    cd "$ROOT_DIR/apps/verdict"
    npm ci || fail "Verdict install failed"
    node --test test/lib.test.mjs || fail "Verdict tests failed"
    npx expo export -p web --clear || fail "Verdict web export failed"
    cd "$ROOT_DIR"
    firebase hosting:sites:get josh-cocciardi-verdict >/dev/null 2>&1 || firebase hosting:sites:create josh-cocciardi-verdict
    firebase deploy --only hosting:verdict,functions:verdict,firestore:rules || fail "Verdict deploy failed"
    success "Verdict deployed → https://josh-cocciardi-verdict.web.app"
}

deploy_weather() {
    log "Building Weather for the web..."
    cd "$ROOT_DIR/apps/weather/functions"
    npm ci || fail "Weather functions install failed"
    npm test || fail "Weather function tests failed"
    cd "$ROOT_DIR/apps/weather"
    npm ci || fail "Weather install failed"
    npx expo export -p web --clear || fail "Weather web export failed"
    npm run build:notlightsky || fail "notlight sky web export failed"
    cd "$ROOT_DIR"
    firebase hosting:sites:get josh-cocciardi-weather >/dev/null 2>&1 || firebase hosting:sites:create josh-cocciardi-weather
    firebase hosting:sites:get josh-cocciardi-notlightsky >/dev/null 2>&1 || firebase hosting:sites:create josh-cocciardi-notlightsky
    firebase deploy --only hosting:weather,hosting:notlightsky,functions:weather,firestore:rules || fail "Weather deploy failed"
    success "Weather deployed → https://josh-cocciardi-weather.web.app"
    success "notlight sky deployed → https://josh-cocciardi-notlightsky.web.app"
}

# Apps on their own subdomains. Each target in firebase.json is its own
# Hosting site (josh-cocciardi-<target>); the static ones serve their copy
# under apps/portfolio/build/projects/, the React tools serve the portfolio
# build itself. Needs a portfolio build with the static apps copied in.
SUBDOMAIN_TARGETS="partyroom canitwo parkday camboku camboy swingcoach tophat swarmbreak casino mise channelsurfer sundaydesk readingbuddy mealplanner"

deploy_subdomains() {
    log "Deploying subdomain sites..."
    cd "$ROOT_DIR"
    local only=""
    for t in $SUBDOMAIN_TARGETS; do
        firebase hosting:sites:get "josh-cocciardi-$t" >/dev/null 2>&1 || firebase hosting:sites:create "josh-cocciardi-$t"
        only="${only:+$only,}hosting:$t"
    done
    firebase deploy --only "$only" || fail "Subdomain sites deploy failed"
    success "Subdomain sites deployed (see apps/portfolio/SUBDOMAINS.md to connect the domains)"
}

deploy_firestore() {
    log "Deploying Firestore rules and indexes..."
    cd "$ROOT_DIR"
    firebase deploy --only firestore:rules,firestore:indexes || warn "Firestore deploy failed"
    success "Firestore deployed"
}

deploy_database() {
    log "Deploying Realtime Database rules..."
    cd "$ROOT_DIR"
    firebase deploy --only database || fail "Realtime Database rules deploy failed"
    success "Realtime Database rules deployed"
}

deploy_storage() {
    log "Deploying Storage rules..."
    cd "$ROOT_DIR"
    firebase deploy --only storage || warn "Storage deploy failed"
    success "Storage rules deployed"
}

case "${1:-all}" in
    all)
        echo "========================================"
        echo "  Deploying all apps"
        echo "========================================"
        build_email
        build_moments
        build_collector
        build_playball
        build_canitwo
        build_recipebox
        build_psx
        build_solra
        build_disney
        build_tophat
        build_party
        build_swarm
        build_casino
        build_lorekeeper
        build_daybook
        build_whistle
        build_cannon
        build_bubbles
        build_smashrun
        build_caroling
        build_battlemap
        build_cellar
        build_wodclock
        build_earshot
        build_workbook
        build_portfolio
        deploy_firestore
        deploy_database
        deploy_hosting
        deploy_subdomains
        ;;
    subdomains)
        echo "========================================"
        echo "  Deploying subdomain sites"
        echo "========================================"
        build_canitwo
        build_disney
        build_tophat
        build_party
        build_portfolio
        deploy_subdomains
        ;;
    ezpayze)
        echo "========================================"
        echo "  Deploying EzPayze"
        echo "========================================"
        deploy_ezpayze
        ;;
    portfolio)
        echo "========================================"
        echo "  Deploying portfolio only"
        echo "========================================"
        build_portfolio
        deploy_hosting
        ;;
    email)
        echo "========================================"
        echo "  Deploying email app"
        echo "========================================"
        build_email
        build_portfolio
        deploy_hosting
        ;;
    moments)
        echo "========================================"
        echo "  Deploying moment-capture"
        echo "========================================"
        build_moments
        build_portfolio
        deploy_hosting
        ;;
    collector)
        echo "========================================"
        echo "  Deploying collector shop"
        echo "========================================"
        build_collector
        build_portfolio
        deploy_firestore
        deploy_hosting
        ;;
    playball)
        echo "========================================"
        echo "  Deploying playball"
        echo "========================================"
        build_playball
        build_portfolio
        deploy_hosting
        ;;
    canitwo)
        echo "========================================"
        echo "  Deploying canitwo"
        echo "========================================"
        build_canitwo
        build_portfolio
        deploy_hosting
        ;;
    recipebox)
        echo "========================================"
        echo "  Deploying recipebox"
        echo "========================================"
        build_recipebox
        build_portfolio
        deploy_hosting
        ;;
    psx)
        echo "========================================"
        echo "  Deploying PSX Station"
        echo "========================================"
        build_psx
        build_portfolio
        deploy_firestore
        deploy_storage
        deploy_hosting
        ;;
    solra)
        echo "========================================"
        echo "  Deploying Solra Trainer"
        echo "========================================"
        build_solra
        build_portfolio
        deploy_hosting
        ;;
    whereami)
        echo "========================================"
        echo "  Deploying Where Am I"
        echo "========================================"
        build_disney
        build_portfolio
        deploy_firestore
        deploy_storage
        deploy_hosting
        ;;
    workbook)
        echo "========================================"
        echo "  Deploying workbook reader"
        echo "========================================"
        build_workbook
        build_portfolio
        deploy_firestore
        deploy_storage
        deploy_workbook_function
        deploy_hosting
        ;;
    gatekeeper)
        echo "========================================"
        echo "  Deploying Gatekeeper (igatekeeper.web.app)"
        echo "========================================"
        deploy_gatekeeper
        ;;
    mise)
        echo "========================================"
        echo "  Deploying Mise"
        echo "========================================"
        build_portfolio
        deploy_firestore
        deploy_storage
        deploy_hosting
        ;;
    myreadingbuddy)
        echo "========================================"
        echo "  Deploying My Reading Buddy"
        echo "========================================"
        build_portfolio
        deploy_firestore
        deploy_storage
        log "Deploying the readingBuddyFile function (video export downloads)..."
        cd "$ROOT_DIR"
        firebase deploy --only functions:readingBuddyFile || fail "readingBuddyFile deploy failed"
        deploy_hosting
        ;;
    seasonal-box)
        echo "========================================"
        echo "  Deploying Seasonal Box HQ"
        echo "========================================"
        build_portfolio
        deploy_firestore
        deploy_storage
        deploy_seasonal_box_functions
        deploy_hosting
        echo "  Seasonal Box:   https://www.joshcocciardi.com/tools/seasonal-box (private)"
        ;;
    narrative-lab)
        echo "========================================"
        echo "  Deploying Narrative Lab"
        echo "========================================"
        build_portfolio
        deploy_firestore
        deploy_narrative_lab_functions
        deploy_hosting
        echo "  Narrative Lab:  https://www.joshcocciardi.com/tools/narrative-lab (private)"
        ;;
    firestore)
        echo "========================================"
        echo "  Deploying Firestore only"
        echo "========================================"
        deploy_firestore
        ;;
    storage)
        echo "========================================"
        echo "  Deploying Storage rules only"
        echo "========================================"
        deploy_storage
        ;;
    roy)
        echo "========================================"
        echo "  Deploying Roy"
        echo "========================================"
        deploy_roy
        ;;
    weather)
        echo "========================================"
        echo "  Deploying Weather"
        echo "========================================"
        deploy_weather
        ;;
    verdict)
        echo "========================================"
        echo "  Deploying Verdict"
        echo "========================================"
        deploy_verdict
        ;;
    tophat)
        echo "========================================"
        echo "  Deploying Tophat & Spears"
        echo "========================================"
        build_tophat
        build_portfolio
        deploy_database
        deploy_hosting
        ;;
    party)
        echo "========================================"
        echo "  Deploying Party Room"
        echo "========================================"
        build_party
        build_portfolio
        deploy_database
        deploy_hosting
        ;;
    swarm)
        echo "========================================"
        echo "  Deploying Swarmbreak"
        echo "========================================"
        build_swarm
        build_portfolio
        deploy_database
        deploy_hosting
        ;;
    casino)
        echo "========================================"
        echo "  Deploying Casino"
        echo "========================================"
        build_casino
        build_portfolio
        deploy_database
        deploy_hosting
        ;;
    lorekeeper)
        echo "========================================"
        echo "  Deploying Lorekeeper"
        echo "========================================"
        build_lorekeeper
        build_battlemap  # the table draws maps with Battle Map's code
        build_portfolio
        deploy_firestore
        deploy_database
        deploy_lorekeeper_functions
        deploy_hosting
        echo "  Lorekeeper:     https://www.joshcocciardi.com/projects/lorekeeper  (short link: /lorekeeper)"
        ;;
    daybook)
        echo "========================================"
        echo "  Deploying Daybook"
        echo "========================================"
        build_daybook
        build_portfolio
        deploy_hosting
        ;;
    whistle)
        echo "========================================"
        echo "  Deploying Whistle Rig"
        echo "========================================"
        build_whistle
        build_portfolio
        deploy_hosting
        ;;
    cannon)
        echo "========================================"
        echo "  Deploying Crowd Cannon"
        echo "========================================"
        build_cannon
        build_portfolio
        deploy_hosting
        ;;
    bubbles)
        echo "========================================"
        echo "  Deploying Face Bubbles"
        echo "========================================"
        build_bubbles
        build_portfolio
        deploy_database
        deploy_hosting
        ;;
    smash)
        echo "========================================"
        echo "  Deploying Smash Run"
        echo "========================================"
        build_smashrun
        build_portfolio
        deploy_hosting
        ;;
    caroling)
        echo "========================================"
        echo "  Deploying Caroling Songbook"
        echo "========================================"
        build_caroling
        build_portfolio
        deploy_hosting
        ;;
    battlemap)
        echo "========================================"
        echo "  Deploying Battle Map"
        echo "========================================"
        build_battlemap
        build_portfolio
        deploy_hosting
        ;;
    cellar)
        echo "========================================"
        echo "  Deploying Cellar"
        echo "========================================"
        build_cellar
        build_portfolio
        deploy_hosting
        ;;
    wod)
        echo "========================================"
        echo "  Deploying WOD Clock"
        echo "========================================"
        build_wodclock
        build_portfolio
        deploy_hosting
        ;;
    earshot)
        echo "========================================"
        echo "  Deploying Earshot"
        echo "========================================"
        build_earshot
        build_portfolio
        deploy_hosting
        ;;
    *)
        echo "Unknown command: $1"
        echo "Usage: ./deploy.sh [all|portfolio|email|moments|collector|workbook|playball|canitwo|recipebox|psx|solra|myreadingbuddy|mise|seasonal-box|narrative-lab|gatekeeper|tophat|party|swarm|casino|lorekeeper|daybook|whistle|cannon|bubbles|smash|caroling|battlemap|cellar|wod|earshot|roy|weather|verdict|subdomains|ezpayze|firestore|storage]"
        exit 1
        ;;
esac

echo ""
echo "========================================"
echo "  Done!"
echo "========================================"
