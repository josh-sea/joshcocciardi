// Cloud Functions for CanITwo.
//
// The client is no longer trusted to write rating aggregates (the security
// rules restrict place updates to base fields) — this function is the single
// writer for the denormalized counters on canitwo_places docs.

const { onDocumentWritten } = require('firebase-functions/v2/firestore');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

initializeApp();
const db = getFirestore();

// Gatekeeper: parental web-filter backend (device HTTP API + push trigger).
// Required after initializeApp() so its lazy getFirestore()/getMessaging()
// calls resolve the initialized app.
const gatekeeper = require('./gatekeeper');
exports.gatekeeperApi = gatekeeper.gatekeeperApi;
exports.gatekeeperOnRequest = gatekeeper.gatekeeperOnRequest;

// Workbook Reader: single-word text-to-speech (callable). Isolated in its own
// module so its lazy TTS client only initializes when the function runs.
const workbook = require('./workbook');
exports.synthesizeWord = workbook.synthesizeWord;

// Draft Night / Sunday Desk: ESPN Fantasy read proxy. A browser cannot attach
// ESPN's cookies to a cross-site request, so private-league reads go through
// here. Isolated in its own module and gated on Firebase Auth.
const espn = require('./espn');
exports.espnFantasy = espn.espnFantasy;

// Daybook: Skylight calendar read proxy. Skylight blocks cross-site reads
// and its token must stay server-side. Gated on Firebase Auth.
const skylight = require('./skylight');
exports.daybookSkylight = skylight.daybookSkylight;

// My Reading Buddy: serves a book's photos and recordings to members of its
// shelf, same-origin through a Hosting rewrite, for the video export.
const readingbuddy = require('./readingbuddy');
exports.readingBuddyFile = readingbuddy.readingBuddyFile;

// Seasonal Box HQ: agent runtime, approval executors, and the season stage
// machine for the private /tools/seasonal-box admin app.
const sbox = require('./seasonalbox');
exports.sboxRunStep = sbox.sboxRunStep;
exports.sboxProposal = sbox.sboxProposal;
exports.sboxSeason = sbox.sboxSeason;
exports.sboxHeartbeat = sbox.sboxHeartbeat;
exports.sboxCheckKey = sbox.sboxCheckKey;

// Narrative Lab: the content-analysis pipeline behind the private
// /tools/narrative-lab tool. One stage per write to nl_items/{id}.
const narrative = require('./narrative');
exports.nlItemWritten = narrative.nlItemWritten;
exports.nlStatus = narrative.nlStatus;
exports.nlCheckKey = narrative.nlCheckKey;
exports.nlRescore = narrative.nlRescore;
exports.nlDeleteItem = narrative.nlDeleteItem;
exports.nlPublic = narrative.nlPublic;

// Lorekeeper: the AI Dungeon Master. A rules engine owns dice, stats and the
// hash-chained event log; the model narrates and keeps the wiki through tools.
const lorekeeper = require('./lorekeeper');
exports.lkCreateCampaign = lorekeeper.lkCreateCampaign;
exports.lkUniverse = lorekeeper.lkUniverse;
exports.lkJoin = lorekeeper.lkJoin;
exports.lkCreateCharacter = lorekeeper.lkCreateCharacter;
exports.lkBegin = lorekeeper.lkBegin;
exports.lkTurn = lorekeeper.lkTurn;
exports.lkMap = lorekeeper.lkMap;
exports.lkMove = lorekeeper.lkMove;
exports.lkNovella = lorekeeper.lkNovella;
exports.lkVerify = lorekeeper.lkVerify;
exports.lkSettings = lorekeeper.lkSettings;
exports.lkSetKey = lorekeeper.lkSetKey;
exports.lkKeyStatus = lorekeeper.lkKeyStatus;

// Park Planner: the Disney World wait-time collector. An HTTPS endpoint a
// GitHub Actions cron calls every five minutes, rather than onSchedule, for
// the same reason seasonalbox has no cron: Cloud Scheduler is not enabled on
// this project and a scheduled export would fail the whole site's deploy.
const parks = require('./parks');
exports.parkCollect = parks.parkCollect;

const parkHistory = require('./parkhistory');
exports.parkArchive = parkHistory.parkArchive;
exports.parkArchiveHours = parkHistory.parkArchiveHours;

// Recompute a place's aggregates from all of its reviews whenever any
// review is created or updated. Full recount (not incremental): reviews per
// place are small, and a recount self-heals any historical drift.
exports.canitwoAggregates = onDocumentWritten(
  'canitwo_places/{placeId}/reviews/{reviewerUid}',
  async (event) => {
    const { placeId } = event.params;
    const placeRef = db.collection('canitwo_places').doc(placeId);
    const reviews = await placeRef.collection('reviews').get();

    let yes = 0, no = 0, sum = 0, count = 0;
    const tagCounts = {};
    // Per-facility rating splits (women's vs men's rooms can differ).
    const fac = { womens: { sum: 0, count: 0 }, mens: { sum: 0, count: 0 } };
    reviews.forEach((d) => {
      const r = d.data();
      if (r.hasBathroom) yes++; else no++;
      if (typeof r.rating === 'number') {
        sum += r.rating; count++;
        if (fac[r.facility]) { fac[r.facility].sum += r.rating; fac[r.facility].count++; }
      }
      for (const t of r.tags || []) tagCounts[t] = (tagCounts[t] || 0) + 1;
    });
    const avg = (s, c) => (c ? Math.round((s / c) * 10) / 10 : null);

    await placeRef.set({
      yesCount: yes,
      noCount: no,
      reviewCount: reviews.size,
      ratingCount: count,
      ratingSum: sum,
      avgRating: avg(sum, count),
      avgRatingWomens: avg(fac.womens.sum, fac.womens.count),
      ratingCountWomens: fac.womens.count,
      avgRatingMens: avg(fac.mens.sum, fac.mens.count),
      ratingCountMens: fac.mens.count,
      tagCounts,
      aggregatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
  }
);

// Tally community flags onto the flagged review (clients create flag docs,
// this function is the only writer of flagCount).
exports.canitwoFlags = onDocumentWritten(
  'canitwo_flags/{flagId}',
  async (event) => {
    const snap = event.data.after.exists ? event.data.after : event.data.before;
    const flag = snap.data();
    if (!flag || !flag.placeId || !flag.reviewUid) return;

    const flags = await db.collection('canitwo_flags')
      .where('placeId', '==', flag.placeId)
      .where('reviewUid', '==', flag.reviewUid)
      .get();

    await db.collection('canitwo_places').doc(flag.placeId)
      .collection('reviews').doc(flag.reviewUid)
      .set({ flagCount: flags.size }, { merge: true });
  }
);
