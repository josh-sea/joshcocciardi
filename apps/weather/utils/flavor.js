// One codebase, two web apps:
//   Weather       (default build)          the plain forecast with AI voices
//   notlight sky  (EXPO_PUBLIC_FLAVOR=notlightsky)  the one-page forecast,
//                 radar nowcast and weather map, on its own site
// Expo inlines EXPO_PUBLIC_* at build time, so each build only ever has one.
export const NOTLIGHT = process.env.EXPO_PUBLIC_FLAVOR === 'notlightsky';

// Where each one lives. Switch these to the joshcocciardi.com subdomains once
// they're connected in the Firebase console (see README).
export const WEATHER_URL = 'https://josh-cocciardi-weather.web.app';
export const NOTLIGHT_URL = 'https://josh-cocciardi-notlightsky.web.app';
