// A sandbox's position and its placing modes. Pure: no DOM.
//
// A sandbox (sandbox: true in the registry; see "Sandboxes" in
// ARCHITECTURE.md) is a board to try out play on, with no rules to enforce.
// Its position is the cells' colors (0 empty, 1 black, 2 white) and a
// history of actions ({ kind: "place" | "remove" | "clear", changes: [{ id,
// from, to }] }), so Undo reverts the last one.
//
// The alternating modes read whose turn it is from the stones placed since
// the last Clear, whatever mode placed them: Alternate switches color after
// every stone, Black first; 1-2-2 gives Black one stone, then each player
// two in turn.

export const BLACK = 1, WHITE = 2;

export const MODES = [
  { value: "alternate", label: "Alternate" },
  { value: "black", label: "Black" },
  { value: "white", label: "White" },
  { value: "one-two", label: "1-2-2" },
  { value: "remove", label: "Remove" },
];

export function newPosition(size) {
  return { cells: new Array(size).fill(0), history: [] };
}

// The colors of the stones placed since the last Clear, in order.
function placed(pos) {
  const out = [];
  for (let i = pos.history.length - 1; i >= 0 && pos.history[i].kind !== "clear"; i--) {
    if (pos.history[i].kind === "place") out.push(pos.history[i].changes[0].to);
  }
  return out.reverse();
}

// The next stone's color in a mode (0 in Remove mode), and for 1-2-2 which
// stone of the turn it is ({ color, of, count }).
export function nextStone(pos, mode) {
  if (mode === "remove") return { color: 0 };
  if (mode === "black") return { color: BLACK };
  if (mode === "white") return { color: WHITE };
  const seq = placed(pos);
  if (!seq.length) return { color: BLACK };
  const last = seq[seq.length - 1];
  if (mode === "alternate") return { color: 3 - last };
  // 1-2-2: the runs of one color; the first run is one stone, the rest two.
  let runs = 0, run = 0;
  for (let i = 0; i < seq.length; i++) {
    if (i && seq[i] === seq[i - 1]) run++;
    else { runs++; run = 1; }
  }
  const target = runs === 1 ? 1 : 2;
  return run < target ? { color: last, of: run + 1, count: 2 } : { color: 3 - last, of: 1, count: 2 };
}

// Whether a cell can take the mode's next action: an empty cell for a
// stone, a filled one for a removal.
export const canAct = (pos, mode, id) => (mode === "remove" ? pos.cells[id] !== 0 : pos.cells[id] === 0);

// Play the mode's next action at a cell (if it can), recorded for Undo.
export function act(pos, mode, id) {
  if (!canAct(pos, mode, id)) return false;
  const to = nextStone(pos, mode).color;
  pos.history.push({ kind: to ? "place" : "remove", changes: [{ id, from: pos.cells[id], to }] });
  pos.cells[id] = to;
  return true;
}

// Empty every cell, as one action.
export function clear(pos) {
  const changes = [];
  pos.cells.forEach((v, id) => { if (v) changes.push({ id, from: v, to: 0 }); });
  if (!changes.length) return false;
  for (const { id } of changes) pos.cells[id] = 0;
  pos.history.push({ kind: "clear", changes });
  return true;
}

export function undo(pos) {
  const entry = pos.history.pop();
  if (!entry) return false;
  for (const { id, from } of entry.changes) pos.cells[id] = from;
  return true;
}

// The cell of the last placement or removal, or -1.
export function lastCell(pos) {
  const entry = pos.history[pos.history.length - 1];
  return entry && entry.kind !== "clear" ? entry.changes[0].id : -1;
}

export const count = (pos, color) => pos.cells.reduce((a, v) => a + (v === color), 0);
