# Battle Map

Paint a tabletop battle map square by square on your phone, add houses,
towers and castle walls with labels, and export a grid image for your game.

Served at `/projects/battle-map` (short link `/battlemap`). Static, no build
step, no backend. Maps save themselves in the browser.

## What it does (v1)

- **Grid:** any size from 4 × 4 to 100 × 100 squares (5 ft each), with
  presets for a room, a field and bigger areas.
- **Terrain:** grass, forest, dirt, mud, hill, mountain, swamp, sand, shallow
  water, deep water, snow, lava, stone floor and wood floor. Each has its own
  generated texture (trees, peaks, reeds, waves, planks...). Where two meet,
  the stronger one spills over the border in soft lumps so edges look
  natural, while floors keep crisp edges.
- **Terrain tools:** Paint (brush 1, 2, 3 or 5 squares), Fill (bucket) and
  Area (drag a rectangle).
- **Shapes:** House (wood, stone, thatch or tent roofs), Tower (stone or
  wood) and Wall (snaps to grid corners; "Towers at ends" caps each end and
  lets you chain walls from tower to tower), plus free text Labels.
- **Select:** rename, restyle, move, resize (corner and end handles) or
  delete any shape. Shapes stay on the map.
- **Undo and redo**, autosave on the device, map files (`.battlemap.json`)
  to keep a copy or move to another device.
- **Export:** PNG at 50, 70, 100, 140 or 200 pixels per square, with or
  without the grid. On phones it opens the share sheet.

Touch: one finger paints, two fingers pan and pinch to zoom (a second finger
cancels the stroke the first one started). The Move tool pans with one
finger. Desktop: scroll to zoom, space-drag or right-drag to pan, Ctrl+Z,
Ctrl+Shift+Z, Delete, Esc, and single-letter tool keys (B F R H T W L V M,
G for grid, 0 to fit).

## AI render

The sparkle button opens **AI render**. The map is drawn flat (no grid, no
labels) and sent to a Gemini image model ("Nano Banana") through Firebase
AI Logic, the same way Recipe Box reaches Gemini, so no API key ships in
the page. A prompt is written from the map itself: what each colour and
symbol means, how much of each terrain there is and where, every named
building, tower and wall, plus the chosen look.

- **View:** Battle map (straight down, same layout, grid can be laid back on
  top so squares line up) or Aerial view (a three-quarter bird's-eye
  illustration).
- **Light** (day, dusk, night), **Season** (summer, autumn, winter),
  **Quality** (Fast: `gemini-3.1-flash-image`; Best: `gemini-nano-banana-3`)
  and free text extra details.
- **Prompt and layout** shows exactly what is sent, with buttons to copy the
  prompt and save the layout image for use in the Gemini app by hand.

Needs the Firebase project on the Blaze plan with AI Logic's Gemini
Developer API enabled. Model names live in `js/ai.js`.

## Files

- `js/terrain.js` the terrain types (append only: the index is saved).
- `js/map.js` the pure map model: painting, fills, shapes, snapping, hit
  testing, save format (run-length encoded squares) and undo history.
- `js/render.js` drawing: seeded per-square textures into an offscreen
  canvas, redrawn only where squares change; shapes, labels and grid drawn
  as vectors each frame; full-size export.
- `js/prompt.js` the render prompt, written from the map (pure, tested).
- `js/ai.js` the Gemini call through Firebase AI Logic, loaded on demand.
- `js/app.js` the page: tools, gestures, dialogs, autosave, export, render.

## Tests

```bash
node apps/portfolio/test/battle-map.test.mjs
```

## Next ideas

- Paths and rivers as smooth lines, elevation as its own layer.
- Doors and windows on buildings and walls; more prefabs.
- Export walls and doors to Universal VTT (`.dd2vtt`) for dynamic lighting.
