// Small DOM helpers shared by the page modules and the renderer.

export function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") node.className = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? "" : v);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

// An SVG element with attributes set as given (no event handlers).
export function svgEl(name, attrs = {}) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

export const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// ---- saved settings ------------------------------------------------------
// localStorage may be disabled or full (private browsing): reads then give
// an empty object and writes do nothing, so settings just don't persist.

// The object saved under `key`, or {}.
export function readStored(key) {
  try {
    return JSON.parse(localStorage.getItem(key)) || {};
  } catch {
    return {};
  }
}

export function writeStored(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage disabled or full: the value just won't persist.
  }
}

// ---- collapsible sections ------------------------------------------------
// Which sections are open is saved for the whole site, not per game, so a
// player who closes Rules once keeps it closed everywhere.

const SECTIONS_KEY = "abstract-games:sections";

// Open `details` as last saved for `key` (else as it is), and save it on toggle.
export function rememberOpen(details, key) {
  const saved = readStored(SECTIONS_KEY)[key];
  if (saved !== undefined) details.open = saved;
  details.addEventListener("toggle", () => writeStored(SECTIONS_KEY, { ...readStored(SECTIONS_KEY), [key]: details.open }));
  return details;
}

// A <details> card. `open` is the default when nothing is saved for `key`.
export function section(key, title, content, { open = false } = {}) {
  return rememberOpen(h("details", { class: `card section section-${key}`, open },
    h("summary", {}, h("h2", {}, title)),
    h("div", { class: "section-body" }, content)), key);
}
