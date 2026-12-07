// Site-wide light/dark theme. "auto" follows the system preference
// (prefers-color-scheme in base.css); "light" and "dark" override it via
// data-theme on <html>. theme-init.js applies the saved choice before first
// paint.

export const THEME_KEY = "abstract-games:theme";
export const THEMES = [
  { value: "auto", label: "Auto" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

export function loadTheme() {
  try {
    const t = localStorage.getItem(THEME_KEY);
    return t === "light" || t === "dark" ? t : "auto";
  } catch {
    return "auto";
  }
}

const DARK_QUERY = "(prefers-color-scheme: dark)";
const CHANGE_EVENT = "abstract-games:theme-change";

// Whether the page is in the dark theme: chosen, or "auto" on a dark system.
export function isDark() {
  const theme = document.documentElement.dataset.theme;
  if (theme === "dark" || theme === "light") return theme === "dark";
  return window.matchMedia(DARK_QUERY).matches;
}

// Call fn whenever the theme in effect may have changed: a new Theme
// setting, or the system's preference changing under "auto".
export function onThemeChange(fn) {
  window.matchMedia(DARK_QUERY).addEventListener("change", fn);
  window.addEventListener(CHANGE_EVENT, fn);
}

// A game's colour scheme as the page shows it: with its `dark` overrides
// (e.g. another cellFill) merged in while the theme is dark.
export function themedScheme(scheme) {
  return scheme && scheme.dark && isDark() ? { ...scheme, ...scheme.dark } : scheme;
}

export function setTheme(theme) {
  const root = document.documentElement;
  if (theme === "light" || theme === "dark") root.dataset.theme = theme;
  else delete root.dataset.theme;
  try {
    if (theme === "light" || theme === "dark") localStorage.setItem(THEME_KEY, theme);
    else localStorage.removeItem(THEME_KEY);
  } catch {
    // Storage disabled: the choice lasts for this page only.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}
