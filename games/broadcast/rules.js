// Broadcast's checker rules, on a state's stacks, tops, turn and dice: what a
// roll allows, sowing paths, and placing and sowing. The turn structure is in
// game.js. Pure: no DOM.

export const BLACK = 1, WHITE = 2;
export const DIE = 6;
export const UNSOWABLE = DIE;   // the largest difference is DIE - 1

// ---- what the roll allows --------------------------------------------------

export const difference = (s) => Math.abs(s.dice[0] - s.dice[1]);
export const caps = (s, id, player = s.turn) => s.stacks[id].length > 0 && s.tops[id] === player;

// The mover's options for the roll: { kind: "place" | "sow" | "cap", ids }:
// vacant cells to place on, stacks to sow, or stacks to cap. No ids: no move.
export function turnOptions(s) {
  const k = difference(s);
  const vacant = [], mine = [], sowable = [];
  for (let id = 0; id < s.stacks.length; id++) {
    if (!s.stacks[id].length) vacant.push(id);
    else if (caps(s, id)) {
      mine.push(id);
      if (s.stacks[id].length === k) sowable.push(id);
    }
  }
  if (k && sowable.length) return { kind: "sow", ids: sowable };
  if (k && mine.length) return { kind: "cap", ids: mine };
  return { kind: "place", ids: vacant };
}

// Every sowing path of `h` steps from `origin`: [origin, c1, ..., ch].
export function sowPaths(board, origin, h) {
  const out = [];
  const path = [origin];
  const walk = (prev) => {
    if (path.length > h) { out.push(path.slice()); return; }
    const cur = path[path.length - 1];
    for (const n of board.neighbours[cur]) {
      if (n === prev) continue;
      path.push(n);
      walk(cur);
      path.pop();
    }
  };
  walk(-1);
  return out;
}

// Stacks the mover could sow with a free sow: those they cap, one to five tall.
export function freeSowable(s) {
  const ids = [];
  for (let id = 0; id < s.stacks.length; id++) {
    const h = s.stacks[id].length;
    if (h && h < UNSOWABLE && s.tops[id] === s.turn) ids.push(id);
  }
  return ids;
}

export const cornersOf = (s, player) => s.board.corners.filter((id) => caps(s, id, player)).length;

// How a finished game went: { winner, times }, times 2 for a sweep (all three
// corners) in a match. The board is full, so one player caps more corners.
export function gameResult(s) {
  const black = cornersOf(s, BLACK), white = cornersOf(s, WHITE);
  return { winner: black > white ? BLACK : WHITE, times: Math.max(black, white) === s.board.corners.length ? 2 : 1 };
}

// A new checker for the mover: placed on a vacant cell or capping a stack.
export function put(s, id) {
  s.stacks[id].push(s.turn);
  s.tops[id] = s.turn;
}

// Lift the stack, leave a new checker on its cell, then drop the lifted ones.
export function sow(s, path) {
  const { stacks, tops } = s;
  const lifted = stacks[path[0]];
  stacks[path[0]] = [s.turn];
  tops[path[0]] = s.turn;
  for (let i = 0; i < lifted.length; i++) {
    const id = path[i + 1];
    stacks[id].push(lifted[i]);
    tops[id] = lifted[i];
  }
}
