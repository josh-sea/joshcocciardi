# Weather

The forecast, plus a short plain-language summary written by Claude in the voice you pick (Snarky, Marvin, Gandalf, Wise Guy and more). It's an Expo / React Native app shipped as a web build. It was moved here from [josh-sea/weather](https://github.com/josh-sea/weather) at `9592f42`. That repo, its Android builds and the EAS setup stay as they were. This copy is the web version going forward.

This one codebase ships as **two web apps**, each its own Hosting site in the `josh-cocciardi` project:

| App | What it is | Site | Build |
|---|---|---|---|
| **Weather** | the plain forecast with the AI voices | https://josh-cocciardi-weather.web.app | `npm run build:web` → `dist/` |
| **notlight sky** | a one-page forecast in the classic Dark Sky layout, with our own radar nowcast and an interactive weather map | https://josh-cocciardi-notlightsky.web.app | `npm run build:notlightsky` → `dist-notlightsky/` |

notlight sky is the same app built with `EXPO_PUBLIC_FLAVOR=notlightsky` (`utils/flavor.js`), which shows only the one-page view. `scripts/build-notlightsky.mjs` exports it and swaps in its own title, manifest and icons from `public-notlightsky/`. Both sites send `/api/**` to the same `weather-api` function. Weather links to notlight sky from its header, and notlight sky links back from its footer. Each site keeps its own saved places and voice, since browsers store them per address.

Once the custom domains are connected (`weather.joshcocciardi.com`, `notlightsky.joshcocciardi.com`; see `apps/portfolio/SUBDOMAINS.md`), update the two URLs in `utils/flavor.js`.

## Layout

```
apps/weather/
  App.js, components/        # the app (React Native + react-native-web)
  utils/api.js               # calls /api/forecast and /api/summary
  utils/flavor.js            # which app this build is (Weather or notlight sky)
  utils/geocode.js           # place search + "where am I" (browser-safe services)
  utils/alert.js             # Alert.alert that also works on the web
  utils/radar.js             # radar nowcast: decode, clean, motion, extrapolate
  utils/radarSource.js       # fetches radar tiles in the browser, runs the nowcast
  utils/mapLayers.js         # map tiles, recoloured radar, projected frames, gridded layers
  components/WeatherMap.js   # the interactive map (toolbar, canvas, timeline, legend)
  test/                      # node --test for utils/radar.js
  public/                    # index.html template, manifest.json, icons/
  public-notlightsky/        # notlight sky's manifest and icons (laid over its build)
  scripts/build-notlightsky.mjs
  functions/                 # Cloud Functions codebase "weather" (Node 22)
    index.js                 # weather-api: forecast proxy + Claude summaries
    prompts.js               # forecast → prompt for each timeframe
    personalities.js         # the voices
    test/                    # node --test
```

## How it works

- **Forecast:** the browser asks `GET /api/forecast?lat=&lon=`. The `weather-api` function calls [Pirate Weather](https://pirateweather.net) with the server-held key and caches the answer for 10 minutes per ~1 km square.
- **AI summary:** the browser asks `POST /api/summary` with the place, timeframe (`now`, `today`, `tomorrow`, `week`, `weekend`) and personality. The function builds the prompt from its own copy of the forecast and calls **Claude Haiku 5.5** (`claude-haiku-5-5`, low effort). The client can't send prompt text, so the endpoint can't be used as a general Claude proxy. Summaries are cached for 30 minutes. If Claude is unavailable or declines, the function returns a plain line built from the numbers instead.
- **Limits:** per visitor, 60 forecasts and 40 summaries per 10 minutes per function instance, and at most 3 instances.
- **Place search:** [Open-Meteo geocoding](https://open-meteo.com/en/docs/geocoding-api) straight from the browser (no key). "Beacon", "Beacon, NY" and "12508" all work. `expo-location`'s geocoder doesn't run on the web.
- **Current location:** the browser's geolocation, named with OpenStreetMap's [Nominatim](https://nominatim.org/release-docs/latest/api/Reverse/) (one call per tap, no key). On first load the app tries quietly; if the browser says no, you get the welcome screen instead of an error.
- **notlight sky:** a one-page forecast in the classic layout the app set out to rebuild: current stats, a headline, a next-hour rain graph (only when rain is due), a 24-hour conditions strip with switchable values (temp, feels-like, precip, wind, humidity, UV), the week's summary, and 8 days of temperature range bars that expand for details. It reads Pirate Weather's own `minutely`/`hourly`/`daily` summaries, shows times in the location's time zone, and adds the AI line in your chosen voice (hidden for Default). It lives in `components/DarkView.js`, with original line icons in `components/ConditionIcon.js`.
- **Radar and the next-hour nowcast (notlight sky, US only):** Pirate Weather has no radar, so the app builds its own the way Dark Sky described in [How Dark Sky Works](https://jackadam.github.io/2011/how-dark-sky-works/). In the browser it loads NOAA's NEXRAD base-reflectivity composite (N0Q) as map tiles from the [Iowa Environmental Mesonet](https://mesonet.agron.iastate.edu/ogc/) for now and every 10 minutes back to 50 minutes ago (a 3x3 block of zoom-7 tiles, about 700 km across). Each pixel's colour decodes exactly to dBZ. Then, in `utils/radar.js`:
  1. **Clean:** drop returns under 15 dBZ (clear air, bugs, birds, clutter) and isolated specks. Dark Sky used a trained classifier for this step; this is the simple version.
  2. **Motion:** a coarse whole-picture shift, then block matching on 60 km blocks between the last three frames, refined to sub-pixel, outliers dropped. That gives a motion field, drawn as arrows on the map.
  3. **Extrapolate:** trace each spot backwards along the field to see what is coming. This yields projected frames for +10 to +60 minutes, and a minute-by-minute forecast for your location: the chance is the wet share of a disc that widens with lead time, and the intensity comes from Marshall-Palmer (Z = 200R^1.6).
  4. **Check itself:** like Dark Sky, it projects the frame from 20 minutes ago forward to now and scores the overlap with what actually arrived, next to the score for "nothing moved". The page shows both.

  **The map** (`components/WeatherMap.js`) runs the full width of the page, like the original. Its toolbar has a layer menu (Precipitation Radar, Temperature, Feels Like, Wind Speed, Cloud Cover), a time menu, back / Now / forward and play buttons, and a Light / Dark map switch (remembered). The map pans by dragging and zooms with +/−, the scroll wheel or a double-click (zooms 4 to 10), and ◎ recentres it. The "i" button opens a legend. On radar, the timeline runs from 2 hours ago (IEM's timestamped archive frames) through now to +60 minutes projected. The projected frames are computed for whatever is on screen, at any zoom, and an arrow on each storm cell moves with it. The other layers are Open-Meteo's hourly model values from 3 hours ago to a day ahead, fetched in one request for a grid of points across the view and blended into a colour field with values (and wind arrows) on top. They work anywhere in the world; radar is US only.

  The radar line drives the "Next hour" text and the filled graph. Pirate Weather's own minute forecast is drawn dashed beside it. The basemap is OpenStreetMap's standard tiles, toned light or dark in the canvas. Like Dark Sky's, this is image extrapolation with no physics, so storms that build or collapse within the hour will catch it out. Nothing map-related goes through the function; tiles and grid values come straight from IEM, OSM and Open-Meteo, with no keys.
- **Saved places and personality** stay in the browser (AsyncStorage, which is localStorage on the web).

## Keys (one-time setup)

Both keys live in Firestore at **`weather_secrets/keys`**, which the rules lock away from every client:

| field | value |
|---|---|
| `pirateWeatherKey` | your Pirate Weather API key |
| `anthropicKey` | an Anthropic API key |

Firebase console → Firestore → start collection `weather_secrets` → document id `keys` → add the two string fields. The function rereads them every 5 minutes, so a new key takes effect without a deploy. Until `anthropicKey` is set, the app shows the plain fallback summaries.

## Local development

```sh
cd apps/weather && npm ci
npm run web          # dev server on localhost:8081
npm run build:web    # static export to dist/
npm run build:notlightsky   # notlight sky's export to dist-notlightsky/
EXPO_PUBLIC_FLAVOR=notlightsky npm run web   # dev server for notlight sky
```

On `localhost` the app calls the deployed `/api` on `josh-cocciardi-weather.web.app`. To use the functions emulator instead, set `EXPO_PUBLIC_API_BASE` (for example `http://127.0.0.1:5001/josh-cocciardi/us-central1/weather-api`) and give the emulator `PIRATE_WEATHER_KEY` and `ANTHROPIC_API_KEY` env vars, which the function uses when Firestore has no keys.

```sh
cd apps/weather && npm test             # radar nowcast tests
cd apps/weather/functions && npm ci && npm test
```

## Deploy

On merge to `master`, CI runs the tests, exports both web builds, and deploys `hosting:weather`, `hosting:notlightsky` and `functions:weather` in their own step (creating the notlight sky site the first time). The `weather_secrets` rule goes out with the shared Firestore rules. To deploy by hand: `./deploy.sh weather`.
