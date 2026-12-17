// Pockets: a shared supply of stones of two colors, drawn as the left and
// right halves of one light grey rounded rectangle below a board (Odd,
// Twin Flames, Manalath). Each pocket is a cell of its own, joined to no
// other cell, so a move may start by tapping it: [pocket, cell].

export const POCKET_FILL = "#d9d9d9";
const POCKET = 1.7;        // each pocket's width and height, in cell units
const POCKET_GAP = 0.35;   // between the board's bottom row and the pockets
const POCKET_ROUND = 0.2;  // the radius of the grey area's corners

// A quarter circle of `steps` points from angle a0 to a1 (degrees) round
// (cx, cy).
const arc = (cx, cy, a0, a1, steps = 5) => Array.from({ length: steps + 1 }, (_, i) => {
  const a = (Math.PI / 180) * (a0 + ((a1 - a0) * i) / steps);
  return [cx + POCKET_ROUND * Math.cos(a), cy + POCKET_ROUND * Math.sin(a)];
});

// Cell specs (for makeBoard) of two pockets below the cells `specs`,
// centred under them: `pockets` is [left, right], each { color, name }.
// A pocket is tagged { name, pocket: color, seamless: true }, its coord
// { q: 100, r: 100 + color }. Give them no neighbours.
export function pocketSpecs(specs, pockets) {
  const xs = specs.flatMap((c) => c.poly.map(([px]) => px));
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const top = Math.max(...specs.flatMap((c) => c.poly.map(([, py]) => py))) + POCKET_GAP;
  const bottom = top + POCKET, y = top + POCKET / 2, R = POCKET_ROUND;
  return pockets.map(({ color, name }, i) => {
    const side = i === 0 ? -1 : 1;   // the half's outer edge
    const outer = cx + side * POCKET;
    const corners = side < 0
      ? [...arc(outer + R, top + R, 270, 180), ...arc(outer + R, bottom - R, 180, 90)]
      : [...arc(outer - R, bottom - R, 90, 0), ...arc(outer - R, top + R, 0, -90)];
    const poly = side < 0 ? [[cx, top], ...corners, [cx, bottom]] : [[cx, bottom], ...corners, [cx, top]];
    return {
      x: cx + (side * POCKET) / 2, y, poly, coord: { q: 100, r: 100 + color },
      tags: { name, pocket: color, seamless: true },
    };
  });
}
