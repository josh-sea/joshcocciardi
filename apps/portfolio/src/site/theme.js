import { useSyncExternalStore } from "react";

/* --------------------------------------------------------------------------
   The site theme: "system" (follow the device), "dusk" or "dark".

   The resolved look is written to <html data-site-theme="dusk|dark">, which
   site.css reads. It's set at import time, before React renders, so there is
   no flash of the wrong theme. A choice other than "system" is remembered on
   this device.

   Changing it by hand plays a window shade: going dark, a shade printed with
   the dark theme is drawn down over the page; going back to dusk, the dark
   shade rolls up and away. That uses the View Transitions API where the
   browser has it; elsewhere, or with reduced motion, the theme just changes.
   -------------------------------------------------------------------------- */

const KEY = "site-theme";
const CHOICES = ["system", "dusk", "dark"];
const META = { dusk: "#0A1633", dark: "#0E0E0F" };

const media = typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: dark)") : null;
const listeners = new Set();

const read = () => {
  try {
    const v = localStorage.getItem(KEY);
    return CHOICES.includes(v) ? v : "system";
  } catch {
    return "system";
  }
};

let choice = read();
const resolve = (c) => (c === "system" ? (media && media.matches ? "dark" : "dusk") : c);

const apply = () => {
  if (typeof document === "undefined") return;
  const look = resolve(choice);
  document.documentElement.setAttribute("data-site-theme", look);
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", META[look]));
};

const emit = () => listeners.forEach((fn) => fn());

apply();
if (media) {
  media.addEventListener("change", () => {
    if (choice === "system") {
      apply();
      emit();
    }
  });
}

export const getThemeChoice = () => choice;
export const getTheme = () => resolve(choice);

export const subscribeTheme = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

// The window shade's bottom rail and pull ring. It only exists for the
// length of a transition.
const makeRail = () => {
  const rail = document.createElement("div");
  rail.className = "shade-rail";
  rail.setAttribute("aria-hidden", "true");
  rail.innerHTML = '<span class="shade-bar"></span><span class="shade-cord"></span><span class="shade-ring"></span>';
  return rail;
};

let busy = false;

export const setThemeChoice = (next) => {
  if (!CHOICES.includes(next) || busy) return;
  const before = resolve(choice);
  const after = resolve(next);
  const commit = () => {
    choice = next;
    try {
      if (next === "system") localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, next);
    } catch {
      /* private mode: the choice lasts for this visit */
    }
    apply();
    emit();
  };

  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (before === after || reduce || !document.startViewTransition) {
    commit();
    return;
  }

  // Down when going dark, up when going back to dusk.
  const down = after === "dark";
  const root = document.documentElement;
  root.classList.add(down ? "shade-down" : "shade-up");
  let rail = null;
  if (!down) {
    rail = makeRail();
    document.body.appendChild(rail); // in the old picture only, so it rolls up with it
  }
  busy = true;
  const t = document.startViewTransition(() => {
    if (down) {
      rail = makeRail();
      document.body.appendChild(rail); // in the new picture only, so it comes down with it
    } else if (rail) {
      rail.remove();
      rail = null;
    }
    commit();
  });
  t.finished.finally(() => {
    root.classList.remove("shade-down", "shade-up");
    if (rail) rail.remove();
    busy = false;
  });
};

const NEXT = { system: "dusk", dusk: "dark", dark: "system" };
export const cycleTheme = () => setThemeChoice(NEXT[choice]);

/* React: the current choice and look. */
export const useTheme = () => {
  const c = useSyncExternalStore(subscribeTheme, getThemeChoice, getThemeChoice);
  return { choice: c, theme: resolve(c) };
};
