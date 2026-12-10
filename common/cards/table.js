// Card tables for the tableau solitaires (Klondike, FreeCell, Shenzhen,
// Spider): dragging cards to a pile, and sliding cards from where they were
// drawn to where they are now. Each page keeps its own rules, layout and
// rendering. Class names take the page's prefix, e.g. "kl": the dragged
// group is .kl-drag, the cards it lifts .kl-lifted, the pile it would drop
// on .kl-over.
//
// Card elements carry data-id (the card's id); a drag is begun by a press on
// one, and becomes a drag once it moves DRAG_PX.

import { h } from "../ui/dom.js";
import { DRAG_PX, reducedMotion } from "../ui/page.js";

// Where every card element under `roots` is drawn now: card id -> DOMRect,
// later roots overriding earlier ones (e.g. a dragged group over the table).
export function cardRects(...roots) {
  const rects = new Map();
  for (const root of roots) {
    if (root) for (const el of root.querySelectorAll("[data-id]")) rects.set(el.dataset.id, el.getBoundingClientRect());
  }
  return rects;
}

// Slide the card element `el` from `from` (a DOMRect) to where it is drawn
// now, `delay` ms from now, raised to `z` while it moves. Returns whether it
// moved.
export function slide(el, from, { duration, delay = 0, z = "60" }) {
  const to = el.getBoundingClientRect();
  const dx = from.left - to.left;
  const dy = from.top - to.top;
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return false;
  el.style.zIndex = z;
  const a = el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
    { duration, delay, easing: "cubic-bezier(.2,.7,.3,1)", fill: "backwards" });
  a.onfinish = () => { el.style.zIndex = ""; };
  return true;
}

// Slide every card element under `root` from where `rects` (cardRects())
// saw it; timing(id) gives each card's { delay, z } (by default all at once).
export function slideCards(root, rects, { duration, timing = () => ({}) }) {
  if (reducedMotion()) return;
  for (const el of root.querySelectorAll("[data-id]")) {
    const from = rects.get(el.dataset.id);
    if (from) slide(el, from, { duration, ...timing(el.dataset.id) });
  }
}

// Shake the elements `els` (those `keep` accepts): a move with nowhere to go.
export function shake(els, keep = () => true) {
  if (reducedMotion()) return;
  for (const el of els) {
    if (!keep(el)) continue;
    el.animate([
      { transform: "translateX(0)" }, { transform: "translateX(-4px)" }, { transform: "translateX(4px)" },
      { transform: "translateX(-3px)" }, { transform: "translateX(0)" },
    ], { duration: 260 });
  }
}

// Dragging cards. The page wires pointerDown to its table's pointerdown and
// supplies:
//   start(e)            the place a press picks up (any value the page uses),
//                       or null when it cannot start a drag
//   cards(from)         the card elements lifted from it, top card first
//   piles()             the elements a drag may drop on
//   size()              [w, h]: a card's size in px
//   target(from, el)    the place for a drop on the pile element `el`, or
//                       null when the cards may not go there
//   pileOf(to)          the pile element to highlight for `to` (default: the
//                       nearest pile)
//   reach               how far the lifted top card's middle may be from a
//                       pile, in card widths
//   axis                "xy" (distance to the pile in both directions) or "x"
//   onBegin()           the press became a drag
//   onDrop(from, to)    the cards were let go (to: null for no place); the
//                       dragged group is still shown, for a snapshot
//   onCancel()          the pointer was cancelled
// Returns { pointerDown(e), cancel(), active, group, clickSuppressed() }:
// group is the dragged cards' element once moving; a click right after a
// drop is suppressed (clickSuppressed() is then true).
export function cardDrag({
  layer, prefix, start, cards, piles, size, target, pileOf = null, reach = 0.75, axis = "xy",
  onBegin = () => {}, onDrop, onCancel = () => {},
}) {
  let drag = null;
  let suppressClickUntil = 0;

  function pointerDown(e) {
    if (drag || (e.pointerType === "mouse" && e.button !== 0)) return;
    const from = start(e);
    if (from === null || from === undefined) return;
    drag = { from, x: e.clientX, y: e.clientY, pointerId: e.pointerId, moving: false };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
  }

  function begin() {
    const els = cards(drag.from);
    const first = els[0].getBoundingClientRect();
    drag.moving = true;
    drag.group = h("div", { class: `${prefix}-drag` });
    for (const el of els) {
      const r = el.getBoundingClientRect();
      const clone = el.cloneNode(true);
      clone.style.left = `${r.left - first.left}px`;
      clone.style.top = `${r.top - first.top}px`;
      drag.group.append(clone);
      el.classList.add(`${prefix}-lifted`);
    }
    drag.group.style.left = `${first.left}px`;
    drag.group.style.top = `${first.top}px`;
    drag.offsetX = drag.x - first.left;
    drag.offsetY = drag.y - first.top;
    drag.piles = piles().map((el) => ({ el, rect: el.getBoundingClientRect() }));
    layer.append(drag.group);
    onBegin();
  }

  // Where the dragged cards would go: the pile nearest the middle of their
  // top card, if it is within reach, as target() places it.
  function dropTarget(clientX, clientY) {
    const [w, ht] = size();
    const mx = clientX - drag.offsetX + w / 2;
    const my = clientY - drag.offsetY + ht / 2;
    let best = null;
    let dist = Infinity;
    for (const p of drag.piles) {
      const { rect: r } = p;
      const dx = mx < r.left ? r.left - mx : mx > r.right ? mx - r.right : 0;
      const dy = axis === "x" ? 0 : my < r.top ? r.top - my : my > r.bottom ? my - r.bottom : 0;
      const d = Math.hypot(dx, dy);
      if (d < dist) { dist = d; best = p; }
    }
    if (!best || dist > w * reach) return { to: null, el: null };
    const to = target(drag.from, best.el);
    if (to === null || to === undefined) return { to: null, el: null };
    return { to, el: pileOf ? pileOf(to) : best.el };
  }

  function onPointerMove(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (!drag.moving) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < DRAG_PX) return;
      begin();
    }
    e.preventDefault();
    drag.group.style.transform = `translate(${e.clientX - drag.x}px, ${e.clientY - drag.y}px)`;
    const { el: over } = dropTarget(e.clientX, e.clientY);
    for (const { el } of drag.piles) el.classList.toggle(`${prefix}-over`, el === over);
  }

  function onPointerUp(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (!drag.moving) {
      stopListening();
      drag = null;
      return;   // a tap: the click that follows handles it
    }
    suppressClickUntil = performance.now() + 400;
    onDrop(drag.from, dropTarget(e.clientX, e.clientY).to);
    cancel();
  }

  function onPointerCancel(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    cancel();
    onCancel();
  }

  function stopListening() {
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerCancel);
  }

  function cancel() {
    stopListening();
    drag?.group?.remove();
    drag = null;
  }

  return {
    pointerDown,
    cancel,
    get active() { return drag !== null; },
    get group() { return drag?.group ?? null; },
    clickSuppressed: () => performance.now() < suppressClickUntil,
  };
}
