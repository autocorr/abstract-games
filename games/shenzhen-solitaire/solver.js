// Shenzhen Solitaire: a solver, so that the page deals only games that can
// be won. It plays the rules of rules.js on a compact copy of a game, for
// speed: each card is a number (the numbered cards 0-26, nine to a suit in
// the order Dots, Bamboo, Characters; the Dragons 27-29; the Flower 30),
// a free cell is -1 when empty or COLLECTED + its Dragon's color once four
// Dragons are collected there, and each suit's foundation is its height.
//
// The search is greedy best-first (see score()), skipping positions seen
// before in any order of the columns and the free cells.

const SUITS = ["D", "B", "C"];
const DRAGON = 27;
const FLOWER = 30;
const COLLECTED = 100;
const EMPTY = -1;

const code = (c) => (c.suit === "F" ? FLOWER : c.suit === "R" ? DRAGON + c.n - 1 : SUITS.indexOf(c.suit) * 9 + c.n - 1);
const suitOf = (k) => Math.floor(k / 9);
const fitsOn = (u, l) => u < DRAGON && l < DRAGON && suitOf(u) !== suitOf(l) && u % 9 === (l % 9) - 1;
const top = (col) => col[col.length - 1];

function runStart(col) {
  let i = col.length - 1;
  while (i > 0 && fitsOn(col[i], col[i - 1])) i--;
  return Math.max(0, i);
}

const fitsHome = (p, k) => k < DRAGON && p.home[suitOf(k)] === k % 9;

// rules.js safeHome.
function safe(p, k) {
  if (k === FLOWER) return true;
  if (!fitsHome(p, k)) return false;
  const n = (k % 9) + 1;
  return n <= 2 || p.home.every((h, s) => s === suitOf(k) || h >= n - 2);
}

// rules.js autoplay.
function autoplay(p) {
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < p.cells.length; i++) {
      const k = p.cells[i];
      if (k >= 0 && k < COLLECTED && safe(p, k)) {
        p.cells[i] = EMPTY;
        if (k !== FLOWER) p.home[suitOf(k)]++;
        again = true;
      }
    }
    for (const col of p.cols) {
      if (col.length && safe(p, top(col))) {
        const k = col.pop();
        if (k !== FLOWER) p.home[suitOf(k)]++;
        again = true;
      }
    }
  }
}

const won = (p) => p.cols.every((c) => !c.length);
const clone = (p) => ({ cols: p.cols.map((c) => c.slice()), cells: p.cells.slice(), home: p.home.slice() });
const key = (p) => `${p.cols.map((c) => String.fromCharCode(...c.map((k) => k + 48))).sort().join(",")}/${p.cells.slice().sort((a, b) => a - b).join(",")}/${p.home.join("")}`;

// rules.js collectCell, or -1 if the Dragons of color `d` (0-2) are not all free.
function collectCell(p, d) {
  const k = DRAGON + d;
  let free = 0;
  for (const col of p.cols) if (col.length && top(col) === k) free++;
  for (const c of p.cells) if (c === k) free++;
  if (free !== 4) return -1;
  const own = p.cells.indexOf(k);
  return own >= 0 ? own : p.cells.indexOf(EMPTY);
}

// Each move from `p` as [move, apply], best first. A move is in rules.js
// terms: { collect: n } or { from, to }, a move home with no foundation
// index (it is whichever takes the card).
function moves(p) {
  const out = [];
  const firstEmptyCell = p.cells.indexOf(EMPTY);
  const firstEmptyCol = p.cols.findIndex((c) => !c.length);
  for (let d = 0; d < 3; d++) {
    const cell = collectCell(p, d);
    if (cell < 0) continue;
    out.push([{ collect: d + 1 }, (q) => {
      const k = DRAGON + d;
      for (const col of q.cols) if (col.length && top(col) === k) col.pop();
      for (let i = 0; i < q.cells.length; i++) if (q.cells[i] === k) q.cells[i] = EMPTY;
      q.cells[cell] = COLLECTED + d;
    }]);
  }
  p.cells.forEach((k, i) => {
    if (k >= 0 && k < COLLECTED && fitsHome(p, k)) {
      out.push([{ from: { pile: "cell", i }, to: { pile: "home" } }, (q) => { q.cells[i] = EMPTY; q.home[suitOf(k)]++; }]);
    }
  });
  p.cols.forEach((col, i) => {
    if (col.length && fitsHome(p, top(col))) {
      out.push([{ from: { pile: "col", i, index: col.length - 1 }, to: { pile: "home" } }, (q) => { q.home[suitOf(q.cols[i].pop())]++; }]);
    }
  });
  const onto = [];
  p.cols.forEach((col, i) => {
    for (let index = runStart(col); index < col.length; index++) {
      p.cols.forEach((dest, j) => {
        if (j === i || !dest.length || !fitsOn(col[index], top(dest))) return;
        // Whole runs first: they may uncover a card.
        onto[index === runStart(col) ? "unshift" : "push"]([{ from: { pile: "col", i, index }, to: { pile: "col", i: j } },
          (q) => { q.cols[j].push(...q.cols[i].splice(index)); }]);
      });
    }
  });
  out.push(...onto);
  p.cells.forEach((k, i) => {
    if (k < 0 || k >= COLLECTED) return;
    p.cols.forEach((dest, j) => {
      if (dest.length && fitsOn(k, top(dest))) {
        out.push([{ from: { pile: "cell", i }, to: { pile: "col", i: j } }, (q) => { q.cols[j].push(k); q.cells[i] = EMPTY; }]);
      }
    });
  });
  if (firstEmptyCell >= 0) {
    p.cols.forEach((col, i) => {
      if (!col.length) return;
      out.push([{ from: { pile: "col", i, index: col.length - 1 }, to: { pile: "cell", i: firstEmptyCell } },
        (q) => { q.cells[firstEmptyCell] = q.cols[i].pop(); }]);
    });
  }
  if (firstEmptyCol >= 0) {
    p.cells.forEach((k, i) => {
      if (k < 0 || k >= COLLECTED) return;
      out.push([{ from: { pile: "cell", i }, to: { pile: "col", i: firstEmptyCol } },
        (q) => { q.cols[firstEmptyCol].push(k); q.cells[i] = EMPTY; }]);
    });
    p.cols.forEach((col, i) => {
      for (let index = Math.max(1, runStart(col)); index < col.length; index++) {
        out.push([{ from: { pile: "col", i, index }, to: { pile: "col", i: firstEmptyCol } },
          (q) => { q.cols[firstEmptyCol].push(...q.cols[i].splice(index)); }]);
      }
    });
  }
  return out;
}

// How promising a position is, higher better: cards home, Dragons
// collected, empty free cells and empty columns, less every card that lies
// on one it does not fit on.
function score(p) {
  let v = 0;
  for (const h of p.home) v += h * 6;
  for (const c of p.cells) v += c === EMPTY ? 3 : c >= COLLECTED ? 10 : 0;
  for (const col of p.cols) {
    if (!col.length) { v += 6; continue; }
    for (let i = 1; i < col.length; i++) if (!fitsOn(col[i], col[i - 1])) v -= 4;
  }
  return v;
}

// A binary max-heap on .score.
function pushHeap(heap, node) {
  heap.push(node);
  for (let i = heap.length - 1; i > 0;) {
    const up = (i - 1) >> 1;
    if (heap[up].score >= heap[i].score) break;
    [heap[up], heap[i]] = [heap[i], heap[up]];
    i = up;
  }
}
function popHeap(heap) {
  const best = heap[0];
  const end = heap.pop();
  if (heap.length) {
    heap[0] = end;
    for (let i = 0; ;) {
      const l = 2 * i + 1;
      const r = l + 1;
      let m = i;
      if (l < heap.length && heap[l].score > heap[m].score) m = l;
      if (r < heap.length && heap[r].score > heap[m].score) m = r;
      if (m === i) break;
      [heap[m], heap[i]] = [heap[i], heap[m]];
      i = m;
    }
  }
  return best;
}

// Solve game `s` (a rules.js game): the moves that win it, false if it
// cannot be won, or null if the search sees more than `limit` positions
// first. A greedy best-first search by score(). Leaves `s` unchanged.
export function solve(s, { limit = 30000 } = {}) {
  const start = {
    cols: s.columns.map((col) => col.map(code)),
    cells: s.cells.map((c) => (c.length > 1 ? COLLECTED + c[0].n - 1 : c.length ? code(c[0]) : EMPTY)),
    home: SUITS.map((suit) => s.homes.find((h) => h[0]?.suit === suit)?.length ?? 0),
  };
  autoplay(start);
  const seen = new Set([key(start)]);
  const heap = [{ p: start, parent: null, move: null, score: 0 }];
  let order = 0;
  while (heap.length) {
    const node = popHeap(heap);
    if (won(node.p)) {
      const path = [];
      for (let n = node; n.parent; n = n.parent) path.push(n.move);
      return path.reverse();
    }
    for (const [move, apply] of moves(node.p)) {
      const q = clone(node.p);
      apply(q);
      autoplay(q);
      const k = key(q);
      if (seen.has(k)) continue;
      seen.add(k);
      if (seen.size > limit) return null;
      // Ties go to the newest position, depth first.
      pushHeap(heap, { p: q, parent: node, move, score: score(q) + ++order * 1e-7 });
    }
  }
  return false;
}
