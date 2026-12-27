/* WOD Clock: what this device remembers. Nothing leaves it. */
const KEY = 'wod-clock:';
export function load(name, fallback) {
  try { return JSON.parse(localStorage.getItem(KEY + name)) ?? fallback; } catch { return fallback; }
}
export function save(name, value) {
  try { localStorage.setItem(KEY + name, JSON.stringify(value)); return true; } catch { return false; }
}
