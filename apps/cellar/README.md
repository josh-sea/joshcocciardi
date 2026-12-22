# Cellar

A personal wine inventory. Photograph a bottle, check the details it filled in,
give it a thumbs up or down, add what you paid. The **My taste** screen turns
the thumbs into the grapes, regions, styles and prices you like. **Drink** lists
what to open next and what to hold, and shelf labels can be scanned to see both.

Served at https://www.joshcocciardi.com/projects/cellar (short link `/cellar`).
Static app, no build step.

## App Check

The AI is Gemini through **Firebase AI Logic**, which Google only serves to
requests carrying an App Check token. `config.js` holds the public reCAPTCHA
Enterprise site key; it is registered in Firebase App Check against the web app
"electronic mail" (`1:21223323384:web:2df2e363a8a4a52adaed0d`), the one most apps
here share. Leave AI Logic set to **Enforced**: with it off, Google deactivates
the service for the project. The key's domain list must include any new domain
the app is served from.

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

## When to drink

`js/window.js`. Each wine has a "drink from" and "drink by" year, estimated by
the AI when it is added (or in bulk from the Drink screen) and editable. From
those: Hold, Ready, Drink soon (the last two years), Past its best, Likely too
old. Status is worked out on the day, so it is never printed on a label.

## Shelf labels

`js/label.js`. A label names a **spot** (A12), not a wine, so it stays put when
the bottle changes. Its QR code is
`https://www.joshcocciardi.com/cellar#/spot/A12/<first 8 of the account id>`.
**These are printed and stuck to shelves, so the `/cellar` redirect and the
`#/spot` and `#/wine` routes must keep working.** Opening the last bottle in a
spot frees it. Sheets are laid out for Avery 5160.

On an iPhone the camera app opens Safari, which signs in separately from the
home screen app. The Scan tab avoids that.

## How taste is worked out

`js/taste.js`. Every grape, region, style and so on is scored by its share of
thumbs up, pulled toward your overall share as if three average wines had been
added, so 5 of 6 outranks 1 of 1. Nothing is concluded before 5 rated wines, and
the summary never names a group with only one. A newly scanned wine gets a
"your kind of wine" call only when its grape, region or style has a history.

## Files

- `js/wine.js` the record, stock, prices, spotting duplicates, search
- `js/taste.js` the taste maths
- `js/window.js` when to drink it
- `js/label.js` shelf spots and QR addresses
- `js/ai.js` label reading, drinking windows, menus
- `js/store.js` Firebase sign-in, documents, photos
- `js/app.js` the screens
- `vendor/` jsQR (Apache-2.0) and qrcode-generator (MIT)

Tests: `node apps/portfolio/test/cellar.test.mjs`
