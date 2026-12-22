# Cellar

A personal wine inventory. Photograph a bottle, check the details it filled in,
give it a thumbs up or down, add what you paid. The **My taste** screen turns
the thumbs into the grapes, regions, styles and prices you like.

Served at https://www.joshcocciardi.com/projects/cellar (short link `/cellar`).
Static app, no build step.

## Turning on label reading

The label reader is Gemini through **Firebase AI Logic**. The `josh-cocciardi`
project enforces **App Check** on AI Logic, so requests without an App Check
token are refused (`401 Firebase App Check token is invalid`). Until one of
these is done, photos are still saved and the form is filled in by hand.

**Option A, keeps the protection:**

1. Google Cloud console, reCAPTCHA: create a website key for
   `joshcocciardi.com`.
2. Firebase console, App Check, Apps: register the web app with that key
   (reCAPTCHA Enterprise).
3. Paste the site key into `config.js` as `APP_CHECK_SITE_KEY`. It is public.

**Option B, quicker:** Firebase console, App Check, APIs, Firebase AI Logic:
turn enforcement off. Anyone who copies the public web config could then use
the project's Gemini quota.

Recipe Box, Collector and Workbook call the same service and send no App Check
token either, so option A alone does not fix them.

`js/ai.js` tries the models in `MODELS` in order and moves on when one is
retired or out of free quota.

## Data

| What | Where | Access |
|---|---|---|
| Wines | Firestore `users/{uid}/cellar_wines/{id}` | owner only |
| Photos | Storage `users/{uid}/cellar/{id}/` | owner only |

Each wine holds a list of purchases (price, bottles, store, date) and a count
of bottles opened; stock is one less the other. A small copy of the photo lives
in the wine document so the list works offline. Wines saved offline sync later,
but a full size photo needs a connection.

## How taste is worked out

`js/taste.js`. Every grape, region, style and so on is scored by its share of
thumbs up, pulled toward your overall share as if three average wines had been
added, so 5 of 6 outranks 1 of 1. Nothing is concluded before 5 rated wines, and
the summary never names a group with only one. A newly scanned wine gets a
"your kind of wine" call only when its grape, region or style has a history.

## Files

- `js/wine.js` the record, stock, prices, spotting duplicates, search
- `js/taste.js` the taste maths
- `js/ai.js` the label reader
- `js/store.js` Firebase sign-in, documents, photos
- `js/app.js` the screens

Tests: `node apps/portfolio/test/cellar.test.mjs`
