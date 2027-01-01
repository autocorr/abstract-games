// SVG board renderer. Draws any Board (see common/board/graph.js) as four
// layers: cells, selection highlights, pieces and markers. All sizes scale
// with board.unit so tilings of any geometry look alike.
//
// Boards with style "points" (Go-style, see square.js) are drawn as a
// continuous surface with grid lines (board.lines) and star points
// (board.dots); the cells stay as invisible-edged click targets.
//
// setBoard() can turn the whole drawing by a display rotation (e.g. 90
// degrees to fit a wide board on a portrait screen, or any angle a game
// asks for). Rules never see it; piece shadows and labels stay upright.
//
// Boards with look "lichess" (see square.js) are drawn as Lichess draws a
// chessboard: no border, slightly rounded corners (on each of board.parts,
// [{ minX, minY, maxX, maxY }], if given), rank numbers and file
// letters inset in the edge squares in the opposite square colour, the
// selected square filled dark green, and move targets as green dots (empty
// squares) or green corners (captures), under the pieces.

import { svgEl } from "./ui/dom.js";
import { round4, edgeKey, rotatePoint } from "./board/graph.js";

const pointsAttr = (poly) => poly.map(([x, y]) => `${round4(x)},${round4(y)}`).join(" ");

// Path data for line segments [[[x1, y1], [x2, y2]], ...].
const segmentsPath = (segments) =>
  segments.map(([[x1, y1], [x2, y2]]) => `M${round4(x1)} ${round4(y1)}L${round4(x2)} ${round4(y2)}`).join("");

const DEFAULT_CELL_FILL = "#ffd890";
const CELL_STROKE = "#3a3f4a";
const HIGHLIGHT = "#ffd54f";
const MARKER_DOT = "#969ca6";
const RING_SIZE = 0.52;   // a "ring" marker's default diameter, in cells
const LABEL_PX = 40;  // font size piece labels are set at before scaling (see drawPieces)
const BADGE = "#d85000";      // count badges, as on the hand panels' slots
const LAST_TINT = "rgba(155, 199, 0, 0.41)";   // Lichess's last-move green
// Lichess's selected square and move-destination greens.
const LICHESS_SELECTED = "rgba(20, 85, 30, 0.5)";
const LICHESS_DEST = "rgba(20, 85, 30, 0.5)";
const LICHESS_CAPTURE = "rgba(20, 85, 0, 0.3)";
// Darker greens for strong targets (moves a game sets apart, see draw()).
const LICHESS_DEST_STRONG = "rgba(14, 66, 21, 0.74)";
const LICHESS_CAPTURE_STRONG = "rgba(14, 66, 0, 0.5)";
const CORNER_RADIUS = 0.05;   // a Lichess board's rounded corners, in cells
const COORD_SIZE = 0.17;      // coordinate font size, in cells

const TEXT_SIZE = 0.3;        // decor text's default font size, in cells

let filterSeq = 0;

// Points bounding decor texts (a square of the font size round each), which
// widen the view.
function textExtent({ texts, size = TEXT_SIZE }, u) {
  const r = size * u * 0.75;
  return texts.flatMap(({ x, y }) => [[x - r, y - r], [x + r, y + r]]);
}

// The viewBox "x y w h" of `board` drawn turned by `deg` (clockwise on
// screen) about the origin: the bounds of the rotated cells, with the same
// margin as the board's own viewBox. Exact at any angle, not just 90 degrees.
// `extra` points widen the view (e.g. decor drawn beyond the cells).
export function rotatedViewBox(board, deg, extra = []) {
  if (!deg && !extra.length) return board.viewBox;
  const pad = board.pad;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of [...board.cells.flatMap((c) => c.poly), ...(board.extent || []), ...extra]) {
    const [rx, ry] = rotatePoint(p, deg);
    if (rx < minX) minX = rx;
    if (ry < minY) minY = ry;
    if (rx > maxX) maxX = rx;
    if (ry > maxY) maxY = ry;
  }
  return [minX - pad, minY - pad, maxX - minX + 2 * pad, maxY - minY + 2 * pad].map(round4).join(" ");
}

// The board's outer edge as an SVG path: every cell edge that no other cell
// shares.
export function perimeterPath(board) {
  const count = new Map();
  const edges = [];
  for (const { poly } of board.cells) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const k = edgeKey(a, b);
      count.set(k, (count.get(k) || 0) + 1);
      edges.push([k, a, b]);
    }
  }
  return segmentsPath(edges.filter(([k]) => count.get(k) === 1).map(([, a, b]) => [a, b]));
}

// Width / height of a viewBox string.
export function viewBoxAspect(viewBox) {
  const [, , w, h] = viewBox.split(" ").map(Number);
  return w / h;
}

export function createRenderer(svg) {
  let board = null;
  let cellFill = () => DEFAULT_CELL_FILL;
  let cellNodes = [];
  let surface = null;
  let layers = null;
  let clickHandler = null;
  let rotation = 0;
  let copies = [];   // [{ node, of, tiles }]: decor copies of cells (see setBoard)
  let extra = [];    // points of decor beyond the cells, which widen the view
  let defsNode = null;
  let brickPatterns = new Map();   // mortar colour -> pattern id, for tiles with bricks
  let haloFilters = new Map();     // colour -> the filter outlining an image in it
  const seq = ++filterSeq;
  const shadowId = `pieceShadow${seq}`;
  const hatchId = `cellHatch${seq}`;
  const fineHatchId = `cellHatchFine${seq}`;
  const glowId = `checkGlow${seq}`;
  const destId = `moveDest${seq}`;
  const captureId = `captureDest${seq}`;
  const destStrongId = `moveDestStrong${seq}`;
  const captureStrongId = `captureDestStrong${seq}`;
  const clipId = `boardClip${seq}`;
  let coordNodes = [];
  let keyedDecor = [];   // [{ key, fill, nodes }]: decor polygons that draw() may fill anew

  svg.addEventListener("click", (e) => {
    const target = e.target instanceof Element ? e.target.closest(".cell") : null;
    if (!target || !clickHandler) return;
    clickHandler(Number(target.dataset.id), boardPoint(e));
  });

  // Where a click landed, [x, y] in the board's own coordinates (without the
  // display rotation), or null if it has no place on screen.
  function boardPoint(e) {
    const ctm = svg.getScreenCTM();
    if (!ctm || !e.detail) return null;   // detail 0: a click made by a script
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    return rotatePoint([p.x, p.y], -rotation);
  }

  // decor: [{ segments: [[[x1, y1], [x2, y2]], ...], stroke, halo?, width?,
  // outside? }] lines drawn over the cells (e.g. players' goal edges); width
  // is in multiples of board.unit, and a halo is a thin outline around the
  // line. outside: for segments on the board's edge, the line goes under the
  // cells and only its outer half, width wide, shows. Or [{ polygons:
  // [[[x, y], ...], ...], fill, stroke?, width? }]: shapes under the cells
  // (e.g. a frame), outlined in stroke if given; with a key, draw() may give
  // them another fill for the position (see decorFills). Or [{ copies: [{ poly, of
  // }], opacity? }]: copies of cells drawn elsewhere, faded to opacity
  // (default 0.4), e.g. the cells across a glued edge. Each is filled as cell
  // `of` and shows its tile pieces; copies are display only (not clickable)
  // and widen the view. Or [{ texts: [{ x, y, text }], size?, fill? }]:
  // labels centred at each point (e.g. column numbers beside the board),
  // size in multiples of board.unit (default 0.3), kept upright under the
  // display rotation, in the page's dim text colour unless fill is given;
  // they widen the view. Polygons may be hatched instead of filled (hatch:
  // the lines' colour, hatchAngle: their angle in degrees, default 45). Any
  // decor with tiles: true is drawn over the pieces' cell tiles (e.g. a
  // region's outline and hatching that should show on shaded cells too),
  // under everything else.
  // rotate: display rotation in degrees (clockwise on screen).
  function setBoard(newBoard, fill, decor = [], rotate = 0) {
    board = newBoard;
    rotation = rotate;
    if (fill) cellFill = fill;
    const u = board.unit;
    extra = decor.flatMap((d) => (d.copies ? d.copies.flatMap((c) => c.poly) : d.texts ? textExtent(d, u) : []));
    svg.setAttribute("viewBox", rotatedViewBox(board, rotate, extra));
    svg.replaceChildren();

    // The shadow offset is in the rotated frame: turn it back so shadows
    // always fall down the screen.
    const [dx, dy] = rotatePoint([0.03 * u, 0.09 * u], -rotate);
    const defs = svgEl("defs");
    defsNode = defs;
    brickPatterns = new Map();
    haloFilters = new Map();
    const filter = svgEl("filter", { id: shadowId, x: "-60%", y: "-60%", width: "220%", height: "220%" });
    filter.appendChild(svgEl("feDropShadow", {
      dx: +dx.toFixed(5), dy: +dy.toFixed(5),
      stdDeviation: 0.1 * u, "flood-color": "#000", "flood-opacity": 0.5,
    }));
    defs.appendChild(filter);
    // Diagonal hatching for "shade" markers, and a red glow for "check".
    const hatch = svgEl("pattern", {
      id: hatchId, patternUnits: "userSpaceOnUse", width: 0.2 * u, height: 0.2 * u,
      patternTransform: "rotate(45)",
    });
    hatch.appendChild(svgEl("rect", { x: 0, y: 0, width: 0.07 * u, height: 0.2 * u, fill: "rgba(14, 15, 19, 0.3)" }));
    defs.appendChild(hatch);
    // Finer, denser hatching ("shade" with fine: true).
    const fine = svgEl("pattern", {
      id: fineHatchId, patternUnits: "userSpaceOnUse", width: 0.09 * u, height: 0.09 * u,
      patternTransform: "rotate(45)",
    });
    fine.appendChild(svgEl("rect", { x: 0, y: 0, width: 0.03 * u, height: 0.09 * u, fill: "rgba(14, 15, 19, 0.3)" }));
    defs.appendChild(fine);
    // Lichess's check glow: an ellipse out to the cell's corners, solid red
    // in the middle, fading out before the corners.
    const glow = svgEl("radialGradient", { id: glowId, r: Math.SQRT1_2 });
    glow.append(
      svgEl("stop", { offset: "0%", "stop-color": "#ff0000", "stop-opacity": 1 }),
      svgEl("stop", { offset: "25%", "stop-color": "#e70000", "stop-opacity": 1 }),
      svgEl("stop", { offset: "89%", "stop-color": "#a90000", "stop-opacity": 0 }),
      svgEl("stop", { offset: "100%", "stop-color": "#9e0000", "stop-opacity": 0 }));
    defs.appendChild(glow);
    // Lichess's move destinations (radial gradients out to the cell's
    // corners, as its CSS draws them): a dot on an empty square, and on an
    // occupied one the corners outside a circle.
    for (const [id, colour] of [[destId, LICHESS_DEST], [destStrongId, LICHESS_DEST_STRONG]]) {
      const dest = svgEl("radialGradient", { id, r: Math.SQRT1_2 });
      dest.append(
        svgEl("stop", { offset: "19%", "stop-color": colour }),
        svgEl("stop", { offset: "20%", "stop-color": colour, "stop-opacity": 0 }));
      defs.appendChild(dest);
    }
    for (const [id, colour] of [[captureId, LICHESS_CAPTURE], [captureStrongId, LICHESS_CAPTURE_STRONG]]) {
      const capture = svgEl("radialGradient", { id, r: Math.SQRT1_2 });
      capture.append(
        svgEl("stop", { offset: "79%", "stop-color": colour, "stop-opacity": 0 }),
        svgEl("stop", { offset: "80%", "stop-color": colour }));
      defs.appendChild(capture);
    }
    const lichess = board.look === "lichess";
    if (lichess) {
      // Each part (board.parts, default the whole board) gets rounded corners.
      const clip = svgEl("clipPath", { id: clipId });
      for (const { minX, minY, maxX, maxY } of board.parts || [board.bounds]) {
        clip.appendChild(svgEl("rect", {
          x: minX, y: minY, width: maxX - minX, height: maxY - minY, rx: CORNER_RADIUS * u,
        }));
      }
      defs.appendChild(clip);
    }
    svg.appendChild(defs);
    const root = svgEl("g", {
      ...(rotate ? { transform: `rotate(${rotate})` } : {}),
      ...(lichess ? { "clip-path": `url(#${clipId})` } : {}),
    });
    svg.appendChild(root);

    const points = board.style === "points";
    // Boards with grid: false (e.g. a chessboard) draw their cells without
    // outlines and get a single border around the board instead.
    const plain = board.grid === false;
    // Points boards: one continuous surface under the cells, so the hairline
    // seams that anti-aliasing leaves between neighbouring cells show the
    // board colour rather than the page behind it.
    surface = null;
    if (points) {
      const { minX, minY, maxX, maxY } = board.bounds;
      surface = svgEl("rect", {
        x: minX, y: minY, width: maxX - minX, height: maxY - minY,
        fill: cellFill(board.cells[0]), "pointer-events": "none",
      });
      root.appendChild(surface);
    }
    copies = [];
    for (const d of decor.filter((d) => d.copies)) {
      const g = svgEl("g", { "pointer-events": "none", opacity: d.opacity ?? 0.4 });
      const cellsOf = svgEl("g"), tiles = svgEl("g");
      for (const { poly, of } of d.copies) {
        const node = svgEl("polygon", {
          points: pointsAttr(poly), fill: cellFill(board.cells[of]),
          stroke: CELL_STROKE, "stroke-width": 0.025 * u, "stroke-linejoin": "round",
        });
        cellsOf.appendChild(node);
        copies.push({ node, of, poly, tiles });
      }
      g.append(cellsOf, tiles);
      root.appendChild(g);
    }
    const cellsG = svgEl("g", { class: "cells" + (points ? " points" : "") });
    // board.shown: the cells drawn, if not all (boardWindow() in graph.js).
    cellNodes = [];
    for (const c of board.shown ? board.shown.map((id) => board.cells[id]) : board.cells) {
      const fill = cellFill(c);
      const poly = svgEl("polygon", {
        class: "cell",
        "data-id": c.id,
        points: pointsAttr(c.poly),
        fill,
        // Points and plain boards, and cells tagged seamless (e.g. pockets
        // that together make one area): a hairline stroke in the fill colour
        // hides the anti-aliasing seams between cells. Lichess boards instead snap
        // their squares to whole pixels (as their highlights are, below), as
        // a stroke would spill onto neighbouring squares and show beside a
        // highlight.
        ...(lichess ? { stroke: "none", "shape-rendering": "crispEdges" } : {
          stroke: points || plain || c.tags.seamless ? fill : CELL_STROKE,
          "stroke-width": (points ? 0.01 : plain || c.tags.seamless ? 0.02 : 0.025) * u,
          "stroke-linejoin": "round",
        }),
      });
      cellsG.appendChild(poly);
      cellNodes[c.id] = poly;
    }
    // Decor marked outside goes under the cells, which hide its inner half.
    let hatches = 0;
    const hatchFill = (color, angle) => {
      const id = `${hatchId}-${hatches++}`;
      const pattern = svgEl("pattern", {
        id, patternUnits: "userSpaceOnUse", width: 0.2 * u, height: 0.2 * u, patternTransform: `rotate(${angle})`,
      });
      pattern.appendChild(svgEl("rect", { x: 0, y: 0, width: 0.05 * u, height: 0.2 * u, fill: color }));
      defs.appendChild(pattern);
      return `url(#${id})`;
    };
    keyedDecor = [];
    const decorGroup = (list) => {
      const g = svgEl("g", { "pointer-events": "none", "stroke-linecap": "round", fill: "none" });
      for (const { key, segments, polygons, texts, size = TEXT_SIZE, fill, hatch, hatchAngle = 45, stroke, halo, width = 0.1, outside } of list) {
        if (texts) {
          for (const { x, y, text } of texts) {
            const t = svgEl("text", {
              "font-size": LABEL_PX, "font-weight": 600, "text-anchor": "middle", "dominant-baseline": "central",
              stroke: "none", ...(fill ? { fill } : { style: "fill: var(--text-dim)" }),
              transform: `translate(${round4(x)} ${round4(y)})${rotation ? ` rotate(${-rotation})` : ""} scale(${(size * u) / LABEL_PX})`,
            });
            t.textContent = text;
            g.appendChild(t);
          }
          continue;
        }
        if (polygons) {
          const paint = hatch ? hatchFill(hatch, hatchAngle) : fill;
          const nodes = polygons.map((poly) => svgEl("polygon", {
            points: pointsAttr(poly), fill: paint, stroke: stroke || "none", "stroke-width": width * u, "stroke-linejoin": "round",
          }));
          g.append(...nodes);
          if (key !== undefined) keyedDecor.push({ key, fill: paint, nodes });
          continue;
        }
        const d = segmentsPath(segments);
        const w = outside ? 2 * width : width;
        if (halo) g.appendChild(svgEl("path", { d, stroke: halo, "stroke-width": (w + (outside ? 0.04 : 0.08)) * u }));
        g.appendChild(svgEl("path", { d, stroke, "stroke-width": w * u }));
      }
      return g;
    };
    const onTiles = decor.filter((d) => d.tiles);
    decor = decor.filter((d) => !d.tiles);
    const under = decor.filter((d) => d.outside || d.polygons);
    if (under.length) root.appendChild(decorGroup(under));
    root.appendChild(cellsG);

    if (points) {
      const grid = svgEl("g", { "pointer-events": "none", stroke: CELL_STROKE, "stroke-width": 0.03 * u, "stroke-linecap": "square" });
      for (const [x1, y1, x2, y2] of board.lines || []) grid.appendChild(svgEl("line", { x1, y1, x2, y2 }));
      for (const id of board.dots || []) {
        const c = board.cells[id];
        grid.appendChild(svgEl("circle", { cx: c.x, cy: c.y, r: 0.08 * u, fill: CELL_STROKE, stroke: "none" }));
      }
      root.appendChild(grid);
    }

    if (plain && !lichess) {
      root.appendChild(svgEl("path", {
        d: perimeterPath(board), fill: "none", stroke: CELL_STROKE, "stroke-width": 0.05 * u,
        "stroke-linecap": "square", "pointer-events": "none",
      }));
    }

    const over = decor.filter((d) => !d.outside && !d.polygons && !d.copies);
    if (over.length) root.appendChild(decorGroup(over));

    // Overlays never intercept clicks: they always reach the cell below.
    layers = {
      tiles: svgEl("g", { "pointer-events": "none" }),   // shaded cells, under everything else
      highlights: svgEl("g", { "pointer-events": "none", ...(lichess ? { "shape-rendering": "crispEdges" } : {}) }),
      coords: svgEl("g", { "pointer-events": "none", "font-weight": 600 }),
      pieces: svgEl("g", { filter: `url(#${shadowId})`, "pointer-events": "none" }),
      images: svgEl("g", { "pointer-events": "none" }),   // image pieces and unshadowed discs
      markers: svgEl("g", { "pointer-events": "none" }),
    };
    root.append(layers.tiles, ...(onTiles.length ? [decorGroup(onTiles)] : []), layers.highlights, layers.coords, layers.pieces, layers.images, layers.markers);
    drawCoords();
  }

  // Lichess-style coordinates: rank numbers in the top-left corner of the
  // first file's squares, file letters in the bottom-right corner of the
  // first rank's, each in the other square colour. A cell's tags.rankLabel
  // and tags.fileLabel, when given, replace these (null: none), e.g. for
  // several boards drawn as one. Not drawn on a rotated board, where those
  // corners would be on the wrong sides.
  function drawCoords() {
    layers.coords.replaceChildren();
    coordNodes = [];
    if (board.look !== "lichess" || rotation) return;
    const u = board.unit, k = (COORD_SIZE * u) / LABEL_PX;
    for (const c of board.cells) {
      const { col, row } = c.coord, name = c.tags.name;
      const labels = [];
      const rank = c.tags.rankLabel !== undefined ? c.tags.rankLabel : col === 0 ? name.slice(1) : null;
      const file = c.tags.fileLabel !== undefined ? c.tags.fileLabel : row === 0 ? name[0] : null;
      if (rank !== null) labels.push([rank, -0.45, -0.45, "start", "hanging"]);
      if (file !== null) labels.push([file, 0.45, 0.43, "end", "auto"]);
      for (const [text, dx, dy, anchor, baseline] of labels) {
        const t = svgEl("text", {
          "font-size": LABEL_PX, "text-anchor": anchor, "dominant-baseline": baseline,
          transform: `translate(${c.x + dx * u} ${c.y + dy * u}) scale(${k})`,
        });
        t.textContent = text;
        layers.coords.appendChild(t);
        coordNodes.push([t, c]);
      }
    }
    colourCoords();
  }

  function colourCoords() {
    if (!coordNodes.length) return;
    const light = board.cells.find((c) => !c.tags.dark), dark = board.cells.find((c) => c.tags.dark);
    for (const [t, c] of coordNodes) t.setAttribute("fill", cellFill(c.tags.dark ? light : dark));
  }

  function setCellFill(fill) {
    cellFill = fill;
    if (!board) return;
    if (surface) surface.setAttribute("fill", cellFill(board.cells[0]));
    board.cells.forEach((c, i) => {
      if (!cellNodes[i]) return;
      const fill = cellFill(c);
      cellNodes[i].setAttribute("fill", fill);
      if ((board.style === "points" || board.grid === false) && board.look !== "lichess") cellNodes[i].setAttribute("stroke", fill);
    });
    for (const { node, of } of copies) node.setAttribute("fill", cellFill(board.cells[of]));
    colourCoords();
  }

  // A piece's colours: its own fill and mark (neutral pieces, which belong
  // to no player), else its player's.
  const pieceSpec = (p, players) => (p.fill ? p : players[p.player] || {});

  // A filter drawing an outline of `colour` round an image's shape, made
  // when first used on a board.
  function haloFilter(colour, u) {
    if (!haloFilters.has(colour)) {
      const id = `${shadowId}-halo-${haloFilters.size}`;
      const filter = svgEl("filter", { id, x: "-20%", y: "-20%", width: "140%", height: "140%" });
      const merge = svgEl("feMerge");
      merge.append(svgEl("feMergeNode", { in: "outline" }), svgEl("feMergeNode", { in: "SourceGraphic" }));
      filter.append(
        svgEl("feMorphology", { in: "SourceAlpha", operator: "dilate", radius: 0.035 * u, result: "wide" }),
        svgEl("feFlood", { "flood-color": colour }),
        svgEl("feComposite", { in2: "wide", operator: "in", result: "outline" }),
        merge);
      defsNode.appendChild(filter);
      haloFilters.set(colour, `url(#${id})`);
    }
    return haloFilters.get(colour);
  }

  // Rebuild the piece layers.
  function drawPieces(pieces, players) {
    const u = board.unit;
    layers.tiles.replaceChildren();
    layers.pieces.replaceChildren();
    layers.images.replaceChildren();
    for (const { tiles } of copies) tiles.replaceChildren();
    for (const p of pieces) {
      const c = board.cells[p.id];
      const spec = pieceSpec(p, players);
      if (p.image) {
        // A full cell, as Lichess's chessground draws its pieces (12.5% of an
        // 8x8 board, background-size: cover); the margin is in the image.
        // p.rotate turns the image on the board (e.g. 180 for an upside-down
        // piece); it stays at that angle under the display rotation.
        // p.imageSize: [width, height] in cells, for an image of another
        // shape (default [1, 1]); p.offset: [dx, dy], the image's centre from
        // the cell's, in cells (on screen, whatever the display rotation).
        const [iw, ih] = (p.imageSize || [1, 1]).map((k) => k * u);
        const [ox, oy] = p.offset ? rotatePoint([p.offset[0] * u, p.offset[1] * u], -rotation) : [0, 0];
        const x = c.x + ox, y = c.y + oy;
        const turn = (p.rotate || 0) - rotation;
        layers.images.appendChild(svgEl("image", {
          href: p.image, x: x - iw / 2, y: y - ih / 2, width: iw, height: ih,
          ...(turn ? { transform: `rotate(${turn} ${x} ${y})` } : {}),
          ...(p.opacity != null ? { opacity: p.opacity } : {}),
          ...(p.halo ? { filter: haloFilter(p.halo, u) } : {}),
        }));
        // A label goes in the cell's bottom-right corner (on screen), in the
        // player's colours with a halo so it reads on any square.
        if (p.badge) drawBadge(p.badge, c, u);
        if (p.label) {
          const [dx, dy] = rotatePoint([0.47 * u, 0.46 * u], -rotation);
          const text = svgEl("text", {
            "font-size": LABEL_PX, "font-weight": 800, "text-anchor": "end",
            fill: spec.fill || "#fff", stroke: spec.mark || "#000", "stroke-width": LABEL_PX * 0.16,
            "stroke-linejoin": "round", "paint-order": "stroke",
            transform: `translate(${c.x + dx} ${c.y + dy})${rotation ? ` rotate(${-rotation})` : ""} scale(${(0.22 * u) / LABEL_PX})`,
          });
          text.textContent = p.label;
          layers.images.appendChild(text);
        }
        continue;
      }
      if (p.tile) {
        const tile = (poly) => {
          const poly0 = svgEl("polygon", {
            points: pointsAttr(poly), fill: spec.fill || "#888",
            stroke: CELL_STROKE, "stroke-width": 0.025 * u, "stroke-linejoin": "round",
          });
          if (!p.bricks) return poly0;
          const g = svgEl("g");
          g.append(poly0, svgEl("polygon", { points: pointsAttr(poly), fill: brickFill(p.bricks, u) }));
          return g;
        };
        layers.tiles.appendChild(tile(c.poly));
        for (const copy of copies) if (copy.of === p.id) copy.tiles.appendChild(tile(copy.poly));
        continue;
      }
      if (p.bar) {
        drawBar(p, c, spec, u);
        continue;
      }
      // offset: the disc's centre from the cell's, in cells (board axes).
      const cx = c.x + (p.offset ? p.offset[0] * u : 0), cy = c.y + (p.offset ? p.offset[1] * u : 0);
      (p.shadow === false ? layers.images : layers.pieces).appendChild(svgEl("circle", {
        cx, cy, r: ((p.size || 0.84) / 2) * u,
        fill: spec.fill || "#888", stroke: spec.edge || "#0e0f13", "stroke-width": (spec.edge ? 0.05 : 0.03) * u,
      }));
      if (p.label) {
        // Board units are about 1, and browsers lay out sub-pixel font sizes
        // imprecisely (Chromium misplaces the baseline), so the text is set
        // at LABEL_PX and scaled down to 0.4 of a cell.
        const text = svgEl("text", {
          "font-size": LABEL_PX, "font-weight": 700, "text-anchor": "middle",
          "dominant-baseline": "central", fill: spec.mark || "#fff",
          transform: `translate(${cx} ${cy})${rotation ? ` rotate(${-rotation})` : ""} scale(${(0.4 * u) / LABEL_PX})`,
        });
        text.textContent = p.label;
        (p.shadow === false ? layers.images : layers.pieces).appendChild(text);
      }
    }
  }

  // Mortar lines of a brick wall in the given colour, as a fill over a tile:
  // courses of bricks a quarter of a cell long, each course offset by half a
  // brick. One pattern per colour.
  function brickFill(color, u) {
    if (!brickPatterns.has(color)) {
      const id = `${shadowId}-bricks-${brickPatterns.size}`;
      const w = 0.3 * u, h = 0.15 * u, t = 0.025 * u;
      const pattern = svgEl("pattern", { id, patternUnits: "userSpaceOnUse", width: w, height: 2 * h });
      for (const [x, y, rw, rh] of [[0, 0, w, t], [0, h, w, t], [0, 0, t, h], [w / 2, h, t, h]]) {
        pattern.appendChild(svgEl("rect", { x, y, width: rw, height: rh, fill: color }));
      }
      defsNode.appendChild(pattern);
      brickPatterns.set(color, id);
    }
    return `url(#${brickPatterns.get(color)})`;
  }

  // A count badge in the cell's bottom-right corner (on screen), as the
  // shell's hand panels show one (.hand-count in base.css): white on orange.
  function drawBadge(text, c, u) {
    const size = 0.26, h = 1.35 * size, w = Math.max(1.4 * size, (0.62 * text.length + 0.6) * size);
    const [dx, dy] = rotatePoint([0.5 * u, 0.5 * u], -rotation);
    const g = svgEl("g", { transform: `translate(${c.x + dx} ${c.y + dy})${rotation ? ` rotate(${-rotation})` : ""} scale(${u})` });
    g.appendChild(svgEl("rect", { x: -w, y: -h, width: w, height: h, rx: 0.08, fill: BADGE }));
    const t = svgEl("text", {
      "font-size": LABEL_PX, "font-weight": 700, "text-anchor": "middle", "dominant-baseline": "central", fill: "#fff",
      transform: `translate(${-w / 2} ${-h / 2}) scale(${size / LABEL_PX})`,
    });
    t.textContent = text;
    g.appendChild(t);
    layers.images.appendChild(g);
  }

  // A bar piece: a rounded rectangle offset from the cell's centre, kept
  // level on screen under the display rotation, with its label on it.
  function drawBar(p, c, spec, u) {
    const { width, height, x = 0, y = 0, labelSize = 0.4, labelX = x, labelY = y } = p.bar;
    const g = svgEl("g", { transform: `translate(${c.x} ${c.y})${rotation ? ` rotate(${-rotation})` : ""} scale(${u})` });
    g.appendChild(svgEl("rect", {
      x: x - width / 2, y: y - height / 2, width, height, rx: Math.min(height / 2, 0.05),
      fill: spec.fill || "#888", stroke: spec.edge || "#0e0f13", "stroke-width": p.stroke || 0.03,
    }));
    if (p.label) {
      const text = svgEl("text", {
        "font-size": LABEL_PX, "font-weight": 700, "text-anchor": "middle",
        "dominant-baseline": "central", fill: spec.mark || "#fff",
        transform: `translate(${labelX} ${labelY}) scale(${labelSize / LABEL_PX})`,
      });
      text.textContent = p.label;
      g.appendChild(text);
    }
    (p.shadow === false ? layers.images : layers.pieces).appendChild(g);
  }

  // pieces:   [{ id, player, label?, image?, rotate?, fill?, mark?, size?,
  //           shadow?, bar?, stroke? }]; image is a URL drawn in place of the disc (e.g. a
  //           chess piece), without a drop shadow, turned by rotate degrees, faded to
  //           opacity (0-1, default opaque) and halo (a colour to outline
  //           the image in), with any label small in the cell's
  //           bottom-right corner, or a badge there (text, e.g. a count held,
  //           white on orange as on the hand panels);
  //           fill and mark colour a neutral piece (player null); size is the
  //           disc's diameter as a fraction of a cell (default 0.84);
  //           offset: [dx, dy] moves the disc off the cell's centre, in
  //           cells along the board's axes (e.g. checkers stacked along a
  //           point); shadow: false drops the disc's shadow; bar: { width, height,
  //           x?, y?, labelSize?, labelX?, labelY? } draws a level rounded
  //           rectangle instead of a disc, centred at (x, y) from the cell's
  //           centre (all in cells; y < 0 is up), with the label at
  //           labelSize (default 0.4) on the bar or at (labelX, labelY);
  //           stroke: its outline width; tile: true fills the whole cell
  //           with the piece's colour, under the highlights (bricks: a
  //           colour draws a brick wall's mortar over it in that colour)
  // players:  game.players ({ [player]: { fill, mark, edge? } }); edge
  //           colours a piece's outline (default near black)
  // markers:  [{ id, kind, color?, y?, size? }]. Over the pieces: "ring"
  //           (colour follows the piece, or a given colour, which also
  //           draws it on an empty cell; size: its diameter in cells,
  //           default 0.52, the stroke scaled to match), "dot", and "target"
  //           (the highlight dot of a selectable cell, y cells below the
  //           centre, e.g. clear of a label). Under the pieces: "shade"
  //           (hatched cell; fine: true for denser, finer hatching), "square" (cell outline, default highlight
  //           colour; scale: its size against the cell, default 0.94), "tint" (cell filled with a translucent colour, by
  //           default Lichess's last-move green) and "check" (red glow over
  //           the cell, as Lichess shows a King in check), and "path" (a line
  //           through the centres of cells `ids`, in order: color, width in
  //           cells (default 0.06), casing: a colour drawn wider beneath it,
  //           closed: back to the first; id is the first of ids), and
  //           "corners" (an L at each corner of the cell, as a frame:
  //           color, default black).
  // selected: cell ids in the current partial move
  // targets:  cell ids that would extend the partial move (Lichess boards:
  //           green dots, or corners on an occupied cell)
  // strong:   those of targets drawn in a darker green (Lichess boards only)
  // decorFills: { key: fill } for decor polygons with a key (the others keep
  //           the fill they were set with)
  function draw({ pieces = [], players = {}, markers = [], selected = [], targets = [], strong = [], decorFills = {} }) {
    const u = board.unit;
    for (const { key, fill, nodes } of keyedDecor) for (const node of nodes) node.setAttribute("fill", decorFills[key] || fill);
    const owner = new Map(pieces.map((p) => [p.id, pieceSpec(p, players)]));

    layers.highlights.replaceChildren();
    for (const m of markers) {
      const c = board.cells[m.id];
      if (!c) continue;
      if (m.kind === "shade") {
        layers.highlights.appendChild(svgEl("polygon", { points: pointsAttr(c.poly), fill: `url(#${m.fine ? fineHatchId : hatchId})` }));
      } else if (m.kind === "square") {
        const k = m.scale || 0.94;
        const inset = c.poly.map(([x, y]) => [c.x + (x - c.x) * k, c.y + (y - c.y) * k]);
        layers.highlights.appendChild(svgEl("polygon", {
          points: pointsAttr(inset), fill: "none", stroke: m.color || HIGHLIGHT,
          "stroke-width": 0.06 * u, "stroke-linejoin": "round",
        }));
      } else if (m.kind === "tint") {
        layers.highlights.appendChild(svgEl("polygon", { points: pointsAttr(c.poly), fill: m.color || LAST_TINT }));
      } else if (m.kind === "corners") {
        // Along each corner's two edges, a fifth of the way, inset from
        // the cell's edge.
        const w = 0.055 * u, gap = (w / 2 + 0.05 * u) * Math.SQRT2, n = c.poly.length;
        const inset = c.poly.map(([x, y]) => {
          const k = 1 - gap / Math.hypot(x - c.x, y - c.y);
          return [c.x + (x - c.x) * k, c.y + (y - c.y) * k];
        });
        const toward = ([x, y], [px, py]) => [x + (px - x) * 0.2, y + (py - y) * 0.2];
        inset.forEach((p, i) => {
          layers.highlights.appendChild(svgEl("polyline", {
            points: pointsAttr([toward(p, inset[(i + n - 1) % n]), p, toward(p, inset[(i + 1) % n])]),
            fill: "none", stroke: m.color || "#000", "stroke-width": w, "stroke-linejoin": "miter",
          }));
        });
      } else if (m.kind === "check") {
        layers.highlights.appendChild(svgEl("polygon", { points: pointsAttr(c.poly), fill: `url(#${glowId})` }));
      } else if (m.kind === "path") {
        const points = pointsAttr(m.ids.map((id) => [board.cells[id].x, board.cells[id].y]));
        const width = (m.width || 0.06) * u, tag = m.closed ? "polygon" : "polyline";
        for (const [stroke, w] of [[m.casing, width + 0.035 * u], [m.color || HIGHLIGHT, width]]) {
          if (!stroke) continue;
          layers.highlights.appendChild(svgEl(tag, {
            points, fill: "none", stroke, "stroke-width": w, "stroke-linejoin": "round", "stroke-linecap": "round",
          }));
        }
      }
    }
    const lichess = board.look === "lichess";
    for (const id of selected) {
      if (lichess) {
        layers.highlights.appendChild(svgEl("polygon", { points: pointsAttr(board.cells[id].poly), fill: LICHESS_SELECTED }));
        continue;
      }
      layers.highlights.appendChild(svgEl("polygon", {
        points: pointsAttr(board.cells[id].poly),
        fill: "rgba(255, 213, 79, 0.25)",
        stroke: HIGHLIGHT,
        "stroke-width": 0.07 * u,
        "stroke-linejoin": "round",
      }));
    }

    drawPieces(pieces, players);

    layers.markers.replaceChildren();
    for (const m of markers) {
      const c = board.cells[m.id];
      if (!c) continue;
      if (m.kind === "dot") {
        layers.markers.appendChild(svgEl("circle", { cx: c.x, cy: c.y, r: 0.14 * u, fill: m.color || MARKER_DOT }));
      } else if (m.kind === "ring" && (owner.has(m.id) || m.color)) {
        const spec = owner.get(m.id) || {}, size = m.size || RING_SIZE;
        layers.markers.appendChild(svgEl("circle", {
          cx: c.x, cy: c.y, r: (size / 2) * u, fill: "none",
          stroke: m.color || spec.mark || "#fff", "stroke-width": ((0.06 * size) / RING_SIZE) * u,
        }));
      }
    }
    // Lichess boards: targets under the pieces, a dot or capture corners.
    if (lichess) {
      for (const id of targets) {
        const dark = strong.includes(id);
        const fill = owner.has(id) ? (dark ? captureStrongId : captureId) : (dark ? destStrongId : destId);
        layers.highlights.appendChild(svgEl("polygon", { points: pointsAttr(board.cells[id].poly), fill: `url(#${fill})` }));
      }
    }
    const targetDots = [...(lichess ? [] : targets.map((id) => ({ id }))), ...markers.filter((m) => m.kind === "target")];
    for (const { id, y = 0 } of targetDots) {
      const c = board.cells[id];
      // y: below the centre on screen, whatever the display rotation.
      const [dx, dy] = rotatePoint([0, y * u], -rotation);
      layers.markers.appendChild(svgEl("circle", {
        cx: c.x + dx, cy: c.y + dy, r: 0.12 * u, fill: HIGHLIGHT, stroke: "#0e0f13", "stroke-width": 0.02 * u,
      }));
    }
  }

  return {
    setBoard,
    setCellFill,
    draw,
    onCellClick(handler) { clickHandler = handler; },
    // The viewBox at a display rotation, widened for the current decor.
    viewBoxAt(deg) { return rotatedViewBox(board, deg, extra); },
    get board() { return board; },
    get rotation() { return rotation; },
  };
}
