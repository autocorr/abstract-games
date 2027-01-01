# Architecture

The site is static files served by GitHub Pages with no build step. Code is
shared between games through native ES modules. Each game supplies its rules
and a board; everything else (layout, rendering, input, AI, history, the move
log, tests) comes from `common/`.

## Layout

```
index.html                  landing page: one card per game, in sections Favorites (once a
                            game is starred), Original games, Other games, Solitaire
                            and puzzle games, and Sandbox (once there is one)
games.js                    registry of games: { id, title, blurb, path, module }; other: true
                            marks a traditional game or one by another designer, solitaire:
                            true a game with its own page code (see "Solitaire games"),
                            listed under Solitaire and puzzle games, sandbox: true such a
                            board to try out play on (see "Sandboxes"), listed under
                            Sandbox; ownPage(entry) is true for either
sw.js                       service worker: stores every site file for offline play (see "Offline")
common/
  base.css                  tokens (light/dark colours, radii, spacing), controls, game page
                            layout, landing page
  favicon.svg               site icon: a 2x2 brown checkerboard, linked by each page head
  fonts/                    Inter variable font (SIL OFL), subset by .tools/scripts/subset_inter.py
  theme.js                  the site-wide Theme setting (auto / light / dark); isDark(),
                            onThemeChange(), themedScheme() for schemes with dark colours
  theme-init.js             classic script in each page head: applies the saved theme before paint
  landing.js                mountLanding(entries): the landing page's collapsible sections of
                            cards, thumbnails (loaded as they near the viewport), favorite stars (starred games also linked by
                            title under Favorites, saved site-wide), the search dialog, Theme
                            and Cache
  offline.js                cacheSite(): the landing page's Cache link; registers sw.js, stores a copy
  engine.js                 helpers over the Game contract: move keys, option choices, replay,
                            playouts, cachedBoards(), CHANCE
  log.js                    move-log text: describeMove(), moveLabel(), turns of plies
  timeline.js               the move line with a cursor: review, branching, Undo
  rng.js                    seedable RNG for reproducible playouts and tests
  players.js                BLACK_PLAYER and WHITE_PLAYER, the usual entries of game.players
  bag.js                    bags of coloured marbles: draws as chance plies, refills, bagPanel()
  dice.js                   dice: rolls as chance plies, dicePanel()
  match-play.js             matches with the doubling cube: score, cube, Crawford rule, the AI's
                            cube decisions (Backgammon, Broadcast)
  stacks.js                 stacks of checkers drawn as piles of bars, in three styles
                            (Broadcast, Buoyancy)
  swap.js                   withSwap(game): the swap (pie) rule for any two-player game;
                            swapStones() for games that only recolour stones
  largest-groups.js         group sizes and the "largest groups cascading" win condition, with
                            piecesOf / scoreSummary / outcomeLines hooks (Nucleation, Coagulate)
  fill-scoring.js           fillScoringGame(): fill the board one stone a turn, higher score wins,
                            with komi or a two-stone swap opening (Moorings, Harbor Lights)
  four-not-three.js         fourNotThreeGame(): four in a row wins, three loses or is barred, over a
                            flat table of a grid's lines (Yavalath, Squava; the table also in Pentalath)
  mancala.js                mancalaGame(spec): sowing games on two rows of houses,
                            from a rules spec (relay sowing, capture and extra-turn hooks);
                            see "Mancala games" (Oware)
  ordo.js                   the Ordo games' board, setup, groups and moves: single pieces and
                            ordos (lines of pieces moving together) in the directions a game
                            allows (Ordo, Ordo Classic)
  sandbox/                  sandboxes (see "Sandboxes")
    position.js             stones, placing modes, Undo and Clear
    options.js              a spec's options: the choices offered, the values chosen
    page.js                 mountSandbox(spec): the page every sandbox shares
    thumbnail.js            sandboxThumbnail(spec): a landing-page thumbnail
    sandbox.css             its styles, linked by each sandbox's page
  cards/                    playing cards for the card solitaires
    faces.js                card faces and backs as SVG, in three styles (FreeCell, Spider,
                            Golf, TriPeaks); The Bogey draws its own faces in these styles
    waste.js                waste-pile solitaires (Golf, TriPeaks): rules over a layout spec
    waste-page.js           mountWasteSolitaire(): the page of a waste-pile solitaire
    waste.css               its styles, linked by each such game's page
    waste-thumbnail.js      its landing-page thumbnail
    spider-page.js          mountSpiderPage(): the page of a solitaire like Spider
    spider-page.css         its styles, linked by each such game's page after table.css
    table.js                tableau solitaires (Klondike, FreeCell, Shenzhen, Spider): cardDrag()
                            to drag cards to a pile, cardRects() and slideCards() to animate moves
    table.css               their shared styles (tb- classes), linked by each such game's page
  decktet/                  the Decktet's basic deck (art CC BY-NC-SA, not MIT; see its README)
    deck.js                 its 36 cards: names, ranks, suits, types (no DOM)
    faces.js                card faces (whole, square, or stacked in columns) and back as SVG
                            around the art, preloadArt()
    emblems.js              emblemCard(): simplified cards with no pictures, for thumbnails
    art/                    the illustrations and suit symbols (WebP)
  board/
    graph.js                makeBoard(): polygons -> adjacency, bounds, viewBox; geometry
                            helpers (offsetOutline: a frame round a board; boardWindow:
                            a view of part of a board); groups,
                            liberties, side-to-side connection, directions (ray, lineLength)
    square.js               square grids: chess/draughts boards and Go-style points boards
    hex.js                  hex rhombus (Hex), hex-hex and triangle (Y) boards; rhombusSides and
                            rhombusFrame for goal edges, hexHexFrame for side bands
    hex-loops.js            the six cells round each cell of a hex board: loops of stones, and
                            bridges to save in playouts (Havannah, Starweb, Stibro)
    cairo.js                Cairo pentagonal tiling patches; cairoCentres(r) to cut them
    honeycomb.js            Go-style points on the corners of hexagons (Projection, Rosette):
                            honeycombBoard(hexes), hexHexCentres(side)
    ball-stack.js           balls stacked on a square board (Akron, Margo): points and their
                            neighbours, connection (over/under rule), ballBoard()
    pockets.js              pocketSpecs(): two pockets below a board, a shared supply of stones
                            of two colors to place from (Odd, Twin Flames)
    goldberg.js             Goldberg polyhedra, and hemi-Goldberg boards (projective plane)
  chess/                    chess-like games, generic over piece movement (see "Chess variants")
    movement.js             movement atoms (leap, ride, cannon), standard movements, compiled tables
    rules.js                rules specs: the standard pieces, move generation, attacks and check,
                            castling, en passant, promotion, notation
    game.js                 chessGame(variant): a whole Game from a rules spec and hooks
  mahjong/
    art.js                  Mahjong tile faces as SVG and the tile styles (Mahjong Solitaire,
                            Shenzhen)
  words/                    word lists for the word games (see "Word lists")
    dawg.js                 loadDawg(), hasWord(), letter-by-letter walks over a packed DAWG
    words.dawg.gz           every word a player may make (SCOWL 70, filtered)
    common.dawg.gz          familiar words, for words a game picks itself (SCOWL 35)
  render.js                 SVG renderer: cell, highlight, piece and marker layers
  chance-view.js            bag, open pool and dice panels shown in the turn card
  pieces/cburnett/          chess piece images (Cburnett, BSD; see its README)
    outline.js              the outline designs inlined, pieceSvg() to recolor them
  pieces/balls.js           ballPieces(): stacked glass balls seen from above, and the decor of
                            the board with holes they lie in (Akron, Margo)
  pieces/coins.js          coinStack(): a stack of checkers as coins seen from a low angle,
                            centred or standing on one level, optionally lifted and
                            haloed (Murus Gallicus, Puluc, GIPF, Tablero di Berona)
  pieces/slabs.js           stackImage(): stacks of square slabs seen from a low angle, with
                            Tak's standing stones and capstones (Tak, Mixtour)
  pieces/svg-image.js       svgImage(): an SVG document as a data: URL, for a piece's image
  pieces/triangles.js       triangle pieces pointing each side's way (Wavefunction Collapse,
                            Transmission)
  shell.js                  mount(game): builds the page UI around a Game
  ui/
    dom.js                  h(), svgEl(), collapsible sections with remembered open state
                            (rememberOpen() for any <details>), readStored() / writeStored()
    page.js                 gamePage(): the game page's frame (head, board column, gutter, Setup
                            if any, Rules), the room the board has, resize listeners;
                            used by the shell and the solitaire pages
    settings.js             saved Setup settings (localStorage) and the URL hash
    setup.js                the Setup section (players, AI time, options, colours); segmented
                            buttons for short choice lists, dropdowns for long ones
    move-list.js            the Log section (turns, navigation, Copy link); not named
                            log-view.js, which EasyPrivacy blocks (see "Blocked file names")
  ai/
    mcts.js                 generic UCT Monte Carlo tree search over the Game contract
    alphabeta.js            alpha-beta search for games with an evaluation (chess variants)
    board-search.js         alpha-beta search on a board the game writes for it, which plays
                            moves and takes them back: much faster (Six Winds,
                            Sea Battle Tafl)
    network.js              the arithmetic of small trained networks, for evaluations
    worker.js               module Web Worker that runs searchMove() off the main thread
    player.js               AIPlayer: talks to the worker, falls back to the main thread
games/
  <id>/
    index.html              page shell: title, rules text, mount(game)
    game.js                 pure rules module (no DOM)
test/
  conformance.js            contract checks run against every registered game
  conformance-<n>.test.js   shards of those checks, run in parallel
  <topic>.test.js           unit tests for shared modules and individual games
```

## Boards

Every board is a graph of polygonal cells, regardless of tiling. A board is
built from a list of cells by `makeBoard()` in `common/board/graph.js`:

```js
{
  cells: [{ id, x, y, poly: [[x, y], ...], coord, tags }],
  neighbours: [[id, ...], ...],  // derived from shared polygon edges by default
  unit,                          // shortest centre-to-centre neighbour distance
  bounds: { minX, minY, maxX, maxY },
  viewBox: "x y w h",
}
```

- `x, y` is the cell centre, where pieces are drawn.
- `coord` is optional tiling-specific data (e.g. `{ q, r }` on a hex grid).
- `tags` holds per-cell metadata a game or colour scheme may use (edge
  membership, colour classes, ...).
- Two cells are neighbours when their polygons share an edge; cells touching
  only at a corner are not. A generator may pass an explicit `neighbours`
  array instead (e.g. a square board with diagonal adjacency).

Tiling generators live in `common/board/`:

| Generator | Coord | Tags |
| --------- | ----- | ---- |
| `squareBoard({ cols, rows, adjacency, style, stars, grid, look })` | `{ col, row }`, row 0 = rank 1 at the bottom | `name` ("a1"), `dark` (a1 dark), `quad` (Dabbaba sub-grid 0-3), `edges` ("N"/"S"/"E"/"W") |
| `rhombusBoard(n)`, `hexHexBoard(side)`, `triangleBoard(n)` | axial `{ q, r }`, pointy-top; a triangle adds `d`, the distances to its sides | `tri` (3-colouring), `edges` (rhombus "N"/"S"/"E"/"W"; hex-hex side 0-5; triangle "W"/"E"/"S"), `name` ("a1": column from q, row from r, top row 1) |
| `cairoBoard(centres, { rotate })` | (none) | `tone` (pentagon orientation), `name` ("1".."n" in reading order) |
| `honeycombBoard(hexes, { margin })` | `{ col, row }` | `name` ("a1": a letter per distinct x, rows from the bottom) |
| `hemiGoldbergBoard(m, n)` | `{ sphere }`, the centre on the unit sphere | `pentagon`, `name` ("1".."n" spiralling out from the centre) |

A honeycomb board puts the points on the corners of pointy-topped hexagons
(`hexCentre(q, r)`, `hexHexCentres(side)`), each point adjacent to the
two or three along the hexagons' edges. Its cells are the triangles of the
dual grid, invisible click targets on a `"points"` board drawn as the
hexagons' edges (`board.lines`) over `board.frame`, the outline pushed out
by `margin`. `board.hexes` lists each hexagon's six corner ids,
`board.hexesOf[id]` the hexagons a point is a corner of, `board.steps[id]`
its three unit steps toward neighbours (on the board or not) and
`board.pointAt(x, y)` the point there (-1 for none).

A hemi-Goldberg board keeps one cell of each opposite pair of a centrally
symmetric Goldberg polyhedron (GP(m, 0) or GP(m, m)), a tiling of the
projective plane. It is drawn as the northern hemisphere in an equal-area
projection, its rim glued to itself; `board.twists[id]` parallels
`board.neighbours[id]` with 1 for an adjacency that crosses the rim.
`board.rim` is the rim as line segments, and `board.copies` the cells just
beyond it (`{ poly, x, y, of, ring }`: drawn where they lie, each standing for
the board cell `of` on the far side, `ring` cells out), for drawing the
far side of the rim as `copies` decor.

Cell names (`tags.name`) are what the move log shows, so every generator
gives one; the conformance tests check that they are unique.

`squareBoard` adjacency is `"orth"` (default), `"diag"` or `"king"`. With
`grid: false` the squares are drawn without outlines between them and the
board gets one border around its edge, as on a chessboard (Liquefaction). With
`look: "lichess"` (the chess variants' default board, and Tunneling's and
Wavefunction Collapse's) a chessboard is drawn
as Lichess draws it: no border, margin or framing panel, slightly rounded
corners, rank numbers and file letters inset in the edge squares, the
selected square filled dark green, and move targets as green dots, or green
corners on a capture. A board made of several pieces (two boards drawn as
one) may list them as `board.parts` (`{ minX, minY, maxX, maxY }` each), and
each gets its own rounded corners; cells may give `tags.rankLabel` and
`tags.fileLabel` (null for none) in place of the coordinates read from their
names on the first file and rank. A cell tagged `seamless` is drawn without
an outline, as on a plain board, so cells side by side can make one area
(e.g. pockets that hold a supply of pieces beside the board). With
`style: "points"` pieces sit on intersections as in Go: the renderer draws
`board.lines` and star points (`board.dots`) over a continuous surface, and
the cells stay as click targets. `starPoints(n)` gives the usual Go layout
for `stars`.

Grid boards also carry directions for line-based rules: `board.dirs` (8 king
steps for squares, 6 for hexes, listed so that the opposite of `d` is
`opposite(board, d)`), `board.at(...coord)` and `board.step(id, d)` (both -1
off the board). `graph.js` builds on these with `ray()` and `lineLength()`,
and on adjacency alone with `components()`, `groupAt()` and `liberties()`.
For connection games, `goalMasks(board, players)` marks each player's
`sides` (edge tags) and `connectsSides(board, cells, id, mask, sides = 2)`
tells whether a group touches all of them (two opposite sides in Hex, three
in Y).

Boards depend only on the options and are never mutated, so a game can
build each one once with `createBoard: cachedBoards(keyOf, build)` from
`engine.js`, keyed on the options that shape the board.

## The Game contract

A game is an ES module whose default export is a plain object:

```js
export default {
  id: "filament",
  title: "Filament",
  url: import.meta.url,             // lets the AI worker import this module
  players: {
    1: { name: "Black", fill: "#202329", mark: "#ffffff" },
    2: { name: "White", fill: "#f2f2f0", mark: "#0e0f13" },
  },
  options: {                        // the shell builds the Setup section from this
    size: { label: "Board size", choices: [48, 160], default: 48 },
  },
  colorSchemes: {                   // optional; first entry is the default; a single entry
                                    //   fixes the colours (Setup offers no choice)
    sand: { name: "Sand", cellFill: (cell) => "#ffd890" },
    // optional marbles: { W: { name, fill } } recolours the bag panels
    // optional players: { 1: { name, fill, mark?, edge? }, ... } renames and
    //   recolours the players (player rows, log, hints); the game's own hooks
    //   get the scheme
    // optional dark: { cellFill, ... } overrides used while the page is in
    //   the dark theme (themedScheme() in theme.js); boardDecor and the
    //   other hooks get the merged scheme, and the board redraws when the
    //   theme changes
  },
  schemesInText: false,             // optional: the schemes change only colours, never
                                    //   text, so the conformance tests check the log
                                    //   with the default scheme alone

  createBoard(opts),                // -> Board
  initialState(board, opts),        // -> state; state.board is the shared Board
  clone(state),                     // deep enough that applyMove on the copy is safe
  toMove(state),                    // player number to move, or CHANCE (0)
  legalMoves(state),                // -> Move[]; empty iff the game is over
  applyMove(state, move),           // mutates state; returns info for display
  outcome(state),                   // null while ongoing, else { winner: 0 | player }

  // chance (required if toMove can return CHANCE)
  chances(state),                   // -> [{ move, p }] at a chance ply
  currentPlayer(state),             // whose turn a chance ply belongs to, for display
  marbles,                          // { W: { name, fill } } colours used by chanceView, or
                                    //   { N: { name, image, takenImage? } } for figures in place of marbles
  chanceView(state),                // -> panels: bags [{ title, owner, counts, drawn, active }],
                                    //   or an open pool { title, taken, left, active } (chance-view.js)
                                    //   or dice [{ title, owner, dice: [4 | null], active, result? }]

  // the swap rule: withSwap() (common/swap.js) needs swapColours and adds the rest
  swapColours(state),               // exchange the position's colours (and reflect the board)
  swap,                             // true
  swapOffered(state),               // whether "swap" is legal now; see "Swap"

  // optional hooks (currentPlayer may also return null for plies that
  // belong to no player, e.g. filling a bag before the game starts)
  defaultPlayers,                   // e.g. { 1: "human", 2: "ai" } (the default)
  moveLabels,                       // button labels for string moves, e.g. { pass: "Pass" }
  moveLabel(state, move),           // the same, computed (takes precedence)
  moveText(before, move, info, scheme), // log text for a ply (see "The move log"); null for the default, "" to omit it
  decorFills(state, scheme),        // -> { key: fill }: for boardDecor polygons with that `key`,
                                    //   their fill in this position
  turnHint(state, scheme),          // status line text while the game is on (scheme: the
                                    //   active colour scheme object, or null)
  boardDecor(board, scheme),        // -> lines over the cells, e.g. goal edges (outside: true
                                    //   draws an edge line outside the cells instead;
                                    //   { polygons, fill } are shapes under the cells, e.g. a
                                    //   frame, widening the view with extendView(board, points);
                                    //   { copies: [{ poly, of }], opacity? } are faded,
                                    //   unclickable copies of cells drawn elsewhere, showing
                                    //   their tile pieces and widening the view;
                                    //   { texts: [{ x, y, text }], size? } are upright
                                    //   labels, e.g. column numbers beside the board;
                                    //   polygons may take hatch: colour (and hatchAngle)
                                    //   instead of fill; tiles: true draws decor over
                                    //   the pieces' cell tiles, e.g. a hatched region;
                                    //   optional: true only with optionalDecor shown;
                                    //   scheme: the active colour scheme or null, as for
                                    //   decor in the scheme's colours)
  optionalDecor,                    // e.g. "Corner marks": Setup offers Show / Hide (saved,
                                    //   no new game; Hide by default) for optional decor
  markerAid,                        // e.g. "Capturable pieces": Setup offers Off / On (saved,
                                    //   no new game; off by default) for aidMarkers
  markerAidDefault,                 // "on": the aid starts on (default "off")
  aidMarkers(s, scheme),            // -> markers (as for markers) drawn while markerAid is on;
                                    //   scheme: the colour scheme shown (themed), or null
  pieceStyles,                      // e.g. { bars: { name: "Bars" }, discs: { name: "Discs" } }:
                                    //   Setup offers them as "Pieces" (saved, no new game; the
                                    //   first is the default) and piecesOf and markers get the key
  pieceStylesLabel,                 // e.g. "Links": the Setup row's label in place of "Pieces"
  pieceLabels,                      // e.g. "Group sizes": the pieces carry labels, and Setup
                                    //   offers Show / Hide for them (saved, no new game)
  pieceLabelsDefault,               // "off": the labels start hidden (default "on")
  placementAid,                     // true: Setup offers Confirm moves (Off / On, saved, off by
                                    //   default): a move's first cell is chosen by a tap or by
                                    //   dragging a stone (with a magnifier above a finger), and
                                    //   played with Place, which shows the whole move's stones
                                    //   if only one starts there; if several do, Place selects
                                    //   the cell and the rest are chosen by taps (Scaffold)
  stoneSequences,                   // true: a move is stones placed in order (Scaffold): the
                                    //   selected cells show the mover's stones, and a selection
                                    //   only one move extends plays that move at once
  repeatCells,                      // true: a move may list a cell several times in a row
                                    //   (Tak: pieces taken off a stack, then dropped one by
                                    //   one): clicking the last selected cell again extends
                                    //   the selection when a move goes on so, and a click
                                    //   that would restart the selection with a whole move
                                    //   (a placement) only drops it
  tapSelection(state, id, selection), // -> the selection after a tap on cell id, in place
                                    //   of the shell's own reading of clicks, for a move that
                                    //   is changed until it is right (e.g. tiles turned by
                                    //   tapping them again). Nothing is played by a tap: the
                                    //   shell shows Place, which plays the selection once it is
                                    //   a whole legal move, and Cancel. Draw the selection
                                    //   with selectionPieces (Palago)
  forcedCell(state),                // -> the cell every legal move starts at, which the shell
                                    //   then selects for a human, or null: e.g. a piece that
                                    //   must move on, on a ply of its own (Paco Ŝako)
  clickCell(state, x, y, selection), // -> the cell meant by a click at (x, y), in board
                                    //   coordinates, in place of the cell there: for pieces
                                    //   that reach over other cells, e.g. stacked balls
  selectionPieces(state, selection, style, scheme), // -> pieces (as for piecesOf) drawn
                                    //   while a human's selection is in progress, e.g. a
                                    //   stack's pieces lifted and dropped so far; null for
                                    //   piecesOf
  rotatable,                        // true: the shell may turn the board 90 degrees;
                                    //   a number: by that angle (clockwise, degrees)
  view(state),                      // -> the part of the board to draw in this position, from
                                    //   boardWindow(board, ids, bounds) in graph.js, for games
                                    //   without a board, whose play grows over a plane (a board
                                    //   too large to be outgrown); the same object as long as
                                    //   the view is the same. Not with layouts or rotatable
  layouts(board),                   // -> [board, ...]: arrangements of the same cells (same
                                    //   ids, coords and tags; other x, y and polygons) for
                                    //   display, e.g. boards side by side or stacked; the
                                    //   shell draws the one that fits largest (the first
                                    //   unless another is clearly larger)
  piecesOf(state, style, scheme),   // -> [{ id, player, label?, image? }]; default reads state.cells;
                                    //   label: short text on the disc (e.g. a group size), or
                                    //   small in the corner of an image;
                                    //   image: URL drawn instead of a disc (e.g. a chess piece);
                                    //   a neutral piece has player null and its own fill (and mark)
                                    //   badge: text in an orange badge in an image's corner,
                                    //   as the hand panels show counts;
                                    //   rotate: degrees to turn an image (180: upside down);
                                    //   opacity: 0-1 to fade an image (default opaque);
                                    //   halo: a colour to outline an image in, e.g. a piece in hand;
                                    //   imageSize: [width, height] of an image in cells
                                    //   (default [1, 1]), e.g. a tall stack in a tall cell;
                                    //   size: disc diameter as a fraction of a cell (default 0.84);
                                    //   offset: [dx, dy], the disc's centre from the cell's, in
                                    //   cells (board axes), e.g. checkers along a point; or an
                                    //   image's (on screen), e.g. two pieces sharing a square;
                                    //   shadow: false draws a disc without its drop shadow;
                                    //   bar: { width, height, x?, y?, labelSize?, labelX?, labelY? }
                                    //   draws a level rounded rectangle instead, centred (x, y)
                                    //   from the cell's centre (cell units, y down), with the
                                    //   label on it or at (labelX, labelY); stroke: its outline
                                    //   width; tile: true shades the whole cell in the piece's
                                    //   colour (e.g. a neutral piece with a fill), and
                                    //   bricks: a colour draws a brick wall's mortar over
                                    //   the tile in that colour
  markers(state, move, info, style, scheme), // -> [{ id, kind, color?, y?, size? }] for the
                                    //   last move; scheme: the colour scheme shown (with its
                                    //   dark-theme colours while the page is dark). Over
                                    //   pieces: "ring" (size: diameter in cells, default 0.52;
                                    //   color: its stroke, which also draws it on an empty cell)
                                    //   | "dot" (color: its fill) | "target" (y: cells below the centre, level
                                    //   on screen); under pieces: "shade" (hatched
                                    //   cell; fine: true for finer hatching), "square" (cell outline;
                                    //   scale: its size against the cell, default 0.94), "tint" (translucent
                                    //   fill, by default Lichess's last-move green), "check"
                                    //   (Lichess's red glow over the cell), "path" ({ ids,
                                    //   color, width?, casing?, closed? }: a line through the
                                    //   cells' centres; id: the first of ids), "corners" (an L
                                    //   at each corner of the cell, default black); style: the
                                    //   pieceStyles key
  animate(before, move, info),      // -> [{ state, markers? }]: frames the shell shows 0.15 s
                                    //   apart (pieces by piecesOf, markers as for markers)
                                    //   before the position after a move just played, e.g.
                                    //   each seed sown; the board takes no input and the AI
                                    //   waits meanwhile; none with reduced motion
  positionMarkers(state),           // -> markers that are part of the position, not the last
                                    //   move (e.g. Aperture's portals): the landing-page
                                    //   thumbnail draws these, as does the board before the
                                    //   first move; markers() should include them
  strongTarget(state, move),        // -> true to draw the move's target in a darker green
                                    //   when a partial move is selected (Lichess boards),
                                    //   e.g. moves a piece has only for the moment
  hands(state, scheme),             // -> [{ player, side: "top" | "bottom", slots: [{ id, image,
                                    //   name, count }] }]: pieces held off the board, shown
                                    //   above and below it; slot ids come after the cells
                                    //   (id >= board.size) and start drop moves (see "Moves");
                                    //   scheme: the colour scheme shown, or null
  scoreSummary(state, player, scheme), // -> { main, sub, title } for the turn panel
  outcomeLines(state, outcome, scheme), // -> HTML lines shown under the game-over verdict
  playout(state, rng),              // faster rollout for MCTS; returns a winner
  winChance(state, rng),            // instead of a playout: the chance (0 to 1) that player 1
                                    //   wins (see "AI"); may change the state it is given
  exploration,                      // MCTS's UCT constant (default sqrt 2)
  aiMove(state, { timeMs, iterations, rng }), // the AI's move where the game decides
                                    //   it itself (e.g. a choice MCTS judges badly), or
                                    //   null to search as usual
  amaf: { index(move), owners(state) },       // RAVE in the search (see "AI"): a move's slot
                                    //   (-1: none), and per slot the player who made that
                                    //   move by the end of a playout
};
```

An option may also declare `allowed(value, opts)` to rule out combinations
(e.g. a minimum too high for a small board): `resolveOptions()` replaces a
disallowed value with the nearest allowed choice before it, the Setup
section disables it, and the conformance tests skip those combinations.
An option that means nothing alongside the others (e.g. a choice of pieces
when the pieces are drawn at random) declares `inactive(opts)`: Setup greys
the whole row out and keeps its value, the game ignores it, and the
conformance tests try only its default. An option with many values that
change little (e.g. a komi, which only shifts the final score) may set
`testDefault: true`, and the conformance tests try only its default too.

`applyMove` mutates in place and `clone` copies: search code clones once per
tree node and then mutates freely, which keeps playouts fast. A turn may span
several plies: `toMove` can return the same player (or `CHANCE`) more than
once in a row. Option values
in `choices` may be plain values or `{ value, label }` objects. Rules must be
deterministic: the same options and moves always give the same position.

### Moves

A move is either an **array of cell ids** or a **string**:

| Kind            | Example          |
| --------------- | ---------------- |
| Placement       | `[17]`           |
| Movement        | `[17, 23]`       |
| Multi-step jump | `[17, 23, 31]`   |
| Drop from hand  | `[70, 28]` (70: a hand slot) |
| Special         | `"pass"`, `"swap"` |

The shell turns clicks into moves without game-specific code. It keeps the
cells clicked so far, filters `legalMoves()` by that prefix, highlights the
valid next cells and plays the move once the selection matches a complete
move. Clicking the last selected cell again steps the selection back (or
commits it, if it is a complete move that is also a prefix of longer moves).
A game with `hands` may start a move at a hand slot, an id past the
board's cells: clicking the slot in its hand panel selects it like a cell,
and the targets are shown on the board. Legal string moves are shown as buttons. `moveKey()` in
`common/engine.js` gives each move a canonical string (`"17-23"`, `"pass"`)
for comparison and for the URL hash.

### Chance

Random events (drawing a marble, rolling a die) are **chance plies**:
`toMove(state)` returns `CHANCE` (0, exported from `engine.js`),
`chances(state)` lists the outcomes as `[{ move, p }]`, and `legalMoves`
returns the same moves. Outcomes are string moves such as `"draw:W"` or `"roll:4"`. They
are applied and recorded like any other move, so a game with chance is still
fully described by its options and move list, and replay, the URL hash, the
AI worker and the tests work unchanged. Drawing several marbles is several
chance plies, which lets a player decide between draws (push-your-luck).

`common/bag.js` implements bags as plain objects
(`{ counts: { W: 3, B: 3 }, drawn: [] }`): `drawOutcomes(bag)` gives a chance
ply's outcomes, `drawMarble(bag, move)` applies one, and helpers add, remove,
replace and return marbles. Bags are always public: `chanceView` shows their
contents and the drawn marbles in order.

`common/dice.js` does the same for dice: `rollOutcomes(sides)` gives a
roll's outcomes (`"roll:1"` .. `"roll:6"`), `rolledValue(move)` reads one
back, and `dicePanel(values, { owner, active })` shows the faces (null for
a die not rolled yet), optionally followed by `result` text such as what
the roll comes to. Each die is its own ply. Nucleation rolls one die a
turn.

### Swap

The swap (pie) rule is generic: `export default withSwap({ ... })` adds it
to a two-player game, which supplies `swapColours(state)`. Swapping takes
over the opponent's opening without anyone changing colour, as in Hex: the
colours of the whole position are exchanged (stones, the player to move,
and anything owned by a colour, such as claims or marble colours), and the
board is reflected where the players' goals differ (Determinant mirrors it
across the diagonal, so N-S edges become W-E). After White swaps on move 2,
the opening stone is White's and Black moves next. This is the same game as
the players trading sides, but each player keeps their colour, and so do
their human/AI settings and the AI's sense of who wins.

`swapStones(state)` from `swap.js` is the `swapColours` of a game whose
`state.cells` holds player numbers and `state.turn` the player to move, on
a board that needs no reflection (Zone Y). A game with more owned by a
colour calls it and recolours the rest (Cliques' claims).

By default the string move `"swap"` is offered once, at player 2's first
decision in their own turn (`currentPlayer`, so not when player 2 acts
inside player 1's turn); `withSwap(game, { offer })` narrows that.
Nucleation offers it at a decision ply before White's first roll, so it is
made without knowing the die; its `swapColours` moves on to the roll. The
state gains `swapClosed`.

## The shell

`mount(game)` in `common/shell.js` builds the whole page around a game.

### Layout

```
.page
  .board-col > .board-wrap > svg.board
                          (with hands: a .hand panel above and below the wrap,
                          slots a cell wide, greyed out when empty, with a
                          count badge, as Lichess shows Crazyhouse pockets)
  aside.gutter
    header.page-head      title, the registry blurb, link back to the games
    .card.turn-card       players (score, AI tag, thinking dots), status,
                          bags, move buttons, Undo, New game, Share (with no
                          AI player); while
                          reviewing, a strip with "Back to latest"
    details Log           (open by default)
    details Setup         human or AI per player, AI think time, the game's options
                          and colour schemes (open on wide screens)
    details Rules         the page's <template id="rules">, after the blurb
```

On landscape screens and wide windows (`WIDE_QUERY` in shell.js, mirrored
in base.css) the board takes the left column and the gutter is a sticky
right-hand column that scrolls on its own. Otherwise the gutter's children
flow under the board, and the head becomes a slim bar above it. Which
sections are open is saved site-wide. Settings are saved per game in
`localStorage` (`common/ui/settings.js`); option changes start a new game
at once, and a link's options become the saved ones. Display settings
(colour scheme, piece style, Show / Hide for a game's `pieceLabels` and
`optionalDecor`, Confirm moves for a `placementAid` game, a game's
`markerAid`) only redraw, and stay out of the URL.

A board whose cells fill a rectangle (square grids) sits on a framing panel;
other shapes (hexagons, diamonds, Cairo patches) are drawn straight on the
page.

The board is sized to its column and capped by the viewport height (on one
column it leaves room below for the top of the turn card). A `rotatable`
game's board is turned (display only; 90 degrees, or the game's angle) when
that draws it clearly larger, e.g. a wide board on a portrait phone.
Depletion turns its diamond by -60 degrees so that Black's edges stand
vertical.

### Play

- Move input and highlighting as described above, plus last-move markers
  (by default a ring on the destination of the last cell move).
- Chance plies: after a short pause the shell samples an outcome and plays
  it; `chanceView` panels appear in the turn card and `turnHint` in the
  status line.

### The move line, review and the URL hash

The shell keeps the game as a *line* of moves with a cursor
(`common/timeline.js`); the board shows the position after the plies
before the cursor. At the end of the line the game is live. Before it:

- the AI and chance wait; only a human to move can play;
- playing the line's next move just moves the cursor on, and any other move
  replaces the plies after the cursor (a branch), after which the game is
  live again;
- Undo moves the cursor back to the last human decision and keeps the later
  plies, so stepping forward redoes them. Draws before that decision are
  kept, so Undo cannot re-roll chance. With no earlier human decision (a
  human moving second, at their first move) Undo does nothing.

The Log section, the arrow keys and Home/End move the cursor. The URL hash
holds the options and the whole line, plus the cursor while reviewing
(`#size=48&moves=17.23.4&at=2`), so any position can be shared as a link; an
illegal move in a hand-edited hash truncates the line there. Copy link
copies it. When the players differ from the game's default ones, the hash
also names them, a letter per player (`players=hh`: two humans). A link's
players apply to that page but are not saved; changing a player in Setup
saves that player.

With no AI player, the turn card's Share button sends a link to the end of
the line (no `at`), through the system share sheet or else the clipboard,
so two people can play by sending each other links, chance games included.

### The move log

`common/log.js` describes each ply. `game.moveText(before, move, info,
scheme)` is asked first (`before` is the position before the move, `info`
what `applyMove` returned, `scheme` the active colour scheme or null);
returning "" leaves a string move's ply out of the log (for plies the
next one makes plain, such as choosing to roll again before the roll;
stepping back and forward passes over them), and null falls
back to the defaults: cell moves join cell names with
"–", `"draw:X"` reads "drew red" (marble names from the scheme's or the
game's marbles), `"roll:4"` reads "rolled 4", and other string moves use their button label. Plies are
grouped into turns by `currentPlayer`, so a draw is listed with the move
after it; plies of no player get an unnumbered line.

### Theme

`base.css` has dark and light palettes in the same variables, chosen by
`prefers-color-scheme`. The Theme setting (Auto / Light / Dark, saved
site-wide by `theme.js`) overrides it with `data-theme` on `<html>`, and
`theme-init.js` applies a saved choice before first paint. The control is on
the landing page only; game pages follow it. Board colours belong to the games and do not change
with the theme, though the dark theme dims boards slightly; a colour scheme
may give `dark` overrides, which the page uses while the theme is dark (the
board redraws when it changes). Text is set in
Inter, self-hosted and preloaded by each page.

`mount()` returns a small handle (`state`, `moves` (the whole line),
`cursor`, `play`, `jump`, `live`, `undo`, `reset`); game pages expose it as
`window.app` for the console.

Because rules are deterministic, a position is fully described by the
options plus the move list. The shell, the AI worker and the tests all rebuild
positions by replaying moves (`replay()` in `common/engine.js`) rather than by
serialising game state.

## AI

`common/ai/mcts.js` is a generic UCT search over the Game contract. At
chance plies it samples an outcome by probability instead of applying UCT,
so decision values are expectations over the randomness. Tree nodes don't
keep positions: each iteration clones the root's and plays the path's
moves on it on the way down, so a node is a few dozen bytes plus its
untried moves. The tree stops growing at an estimated 24 MB (the estimate
counts nodes, their untried moves and chance outcomes, and RAVE's tables):
selection then goes on among the nodes there are, and playouts from its
leaves, so a 30 s search stays within a 50 MB heap. The search is only
asked at decision plies, and it never sees a real draw before the shell makes
it. It runs in
a module Web Worker (`common/ai/worker.js`) that imports the game from
`game.url`, replays the move list and searches for the requested time
(`searchMove()` in `mcts.js`). If a worker cannot be created the same
search runs on the main thread instead. A game
can speed up rollouts by providing `playout(state, rng)`, and may make
the AI's choice itself at some positions with `aiMove(state, { timeMs,
iterations, rng })` (null to search), within the same time or iteration
budget. A two-player game with an evaluation that says more than random
playouts may give `winChance(state, rng)`, which the search averages in
their place, and a lower `exploration` to suit (Pods, whose
playouts count by their margin as well as their winner). Causeway answers every
`aiMove` with a search of its own (`games/causeway/ai.js`): it plays nothing
out, starts each move from its evaluation (`evaluate.js`: a logistic fit to
self-play, and on 60 cells a small network, `networks.js`, run by
`common/ai/network.js`), and proves the
endings it can see to the end. Six Winds answers
with `boardSearch()` (`common/ai/board-search.js`), alpha-beta on a board that
the game writes for it (`games/six-winds/ai.js`): integer moves, `play` and
`unplay`, a `verdict` on positions that need no search and a `score` for the
rest, from a small network for each board side, whose sums it keeps up move by
move (`evaluate.js`, `networks.js`). It swaps when its search favors the
opener, and opens with one of the even first moves in `openings.js`. Sea
Battle Tafl does the same, with a network for each side to move, as the sides
have different aims; its board also has a `pass`, for the search to skip
positions good enough without a move, and `rules.js` holds the rules that the
game and that board share. Yavalath's board (`games/yavalath/ai.js`) numbers what
stands on each line and looks up in tables where either side would win or may not
play; its `forced` names the one answer to a threat, which costs the search no
depth, and its evaluation adds up trained weights for lines and for cells with
their neighbors (`evaluate.js`, `weights.js`). Slither's `aiMove` (`games/slither/ai.js`) searches
whole turns, a stone's move and a placement, though each is a ply of its own,
and scores them by both sides' shortest paths. Hordes' Realm
(`games/hordes-realm/ai.js`) does the same, with a ply for each column that
moves, and scores them by the counts of pieces. A game whose moves can be read off a playout's final position (a
placement game: who owns each cell) can give `amaf`, and the search then
uses RAVE: every node also keeps "all moves as first" statistics from the
playouts through it, blended into selection with MoHex's weights, and a
node gets children only after 10 playouts. Hex uses it with playouts that fill the board at random
but save intruded bridges, scored by one search on the full board, and
`aiMove` takes an immediate win or blocks the opponent's only one.
Successive Chess uses `aiMove` for whether to roll again: MCTS judges it
badly, because after rolling the mover's next move is a decision in the
tree, whose exploration of poor moves drags its value down, but after
stopping it is the opponent's.
Backgammon makes every decision in `aiMove` (`games/backgammon/ai.js`):
random rollouts of a long dice game say little, so it plays the way to
play a roll that a hand-tuned evaluation scores best, and decides the
doubling cube from rollouts in which both sides play so, with a small
match-equity table (`common/match-play.js`). In a Broadcast match, `aiMove`
decides the cube from greedy rollouts of its own (`games/broadcast/ai.js`),
since who wins a random playout says little about who is ahead, and
searches every other decision as in a single game, for the win alone.

A deterministic game with a static evaluation may give `alphaBeta` hooks
(`evaluate(s, player)`, `key(s)`, `noisy(s, move)`, `order(s, move)`,
`enabled(s)`), and `mcts()` then hands its positions to
`common/ai/alphabeta.js` instead, within the same time: iterative-deepening
negamax with a transposition table, killer moves and a quiescence search of
noisy moves. Plies are played with `clone` and `applyMove`, so each node
costs a full move generation, unless the variant gives `chessGame` an
`anyMove` hook (Aperture): a turn then only asks whether a move exists,
and the many quiescence nodes that stand pat never list theirs. A ply after which the same player moves again
(a promotion choice) costs no depth. `chessGame` supplies the hooks for a
variant that sets `alphaBeta` (a material and placement evaluation,
captures and promotions as noisy moves); Aperture, Grounded Chess, Alice
Chess, Shaolin King, Benedict Chess and Hamiltonian Chess use it. To
compare the two searches, `node .tools/scripts/match.mjs <game id> [games]
[ms per move]` plays them against each other.

## Mancala games

`common/mancala.js` builds a whole Game for a sowing game on two or four
rows of houses, with a store each for captured seeds: `mancalaGame(spec)`. Pits are numbered
counter-clockwise (South's houses left to right, then North's right to
left), then South's store and North's; `state.pits` holds them all, and a
store's seeds are its owner's score. Each player sows along a *circuit*,
a next-pit table per player (`geometry()`): every house, plus their own
store with `sowStores`, in either direction; with four rows, their own
two rows only (numbered counter-clockwise round them). A move is `[house]`. Its turn
is (1) sow, and with relay sowing, while the `relay` hook holds for the
pit the last seed fell in, pick up that pit's seeds and sow on (at most
`MAX_LAPS` laps, as some relay rules never end); (2) capture: the
`capture` hook lists the pits taken, subject to the `grandSlam` rule;
(3) the `again` hook gives the mover another turn. `mustFeed` keeps only
moves that give an opponent with no seeds some, `restrict` narrows
the houses a player may sow from, and `endless: "illegal"` rules out a
move whose relay never ends. The game ends at the `goal`, when the
player to move has no move, or at a position's `repetition`-th
occurrence since the last capture; in the last two each player takes the
seeds on their side, unless `stuck: "lose"` or `cycle: "draw"`. Hooks get `{ g, pits, p, from,
last, laps }`. The module supplies the common rules as hooks
(`relayWhenOccupied`, `captureCounts([2, 3])` with its chain back along
the opponent's houses, `captureOpposite()`, `captureAcross` from an
inner row, `lastInOwnStore`), the
board (the houses only, as rounded squares; up to four seeds drawn as
square pips, as on a die, more as the count, both in the color of the
row's owner; `seedPieces()` draws them on other boards), the sowing animated a seed at a time, the log text, the
markers and an alpha-beta search on
the difference in seeds captured. Oware and Hawalis are built this way.

## Solitaire games

A one-player game played against the clock rather than an opponent (Groups)
does not fit the Game contract: there is no AI, and a wrong guess is a
counted mistake rather than an illegal move the shell would filter out. Its
registry entry sets `solitaire: true`, and its page builds its own UI
instead of calling `mount()`. It still uses the game page's frame,
`gamePage()` from `common/ui/page.js`, as the shell does: it supplies its
board, turn card and Setup rows, and sizes its board from `room()`. Its module exports `thumbnail(svg)`, which the landing
page calls instead of playing seeded moves, and the conformance tests skip
it; its own tests cover the rules.

`ownPage(entry)` in `games.js` is true for these and for sandboxes.

A game against an opponent may also need a page of its own, e.g. a card
game with hidden hands. It still implements the Game contract, so the
conformance tests, the AI and its worker apply, and has no `solitaire`
flag, but its page uses `gamePage()`, `buildSetup()` and `AIPlayer` instead
of `mount()`, and its module may export `thumbnail(svg)`.

## Sandboxes

A sandbox (`sandbox: true`) is a board to try out play on, with no rules to
enforce, listed in the landing page's Sandbox section (hidden while there is
none). Every sandbox shares one page, `mountSandbox(spec)` in
`common/sandbox/page.js`: black and white stones placed with a tap, in a
mode (Alternate, Black, White, 1-2-2 or Remove; `position.js`), with Undo and
Clear, the position kept across visits. Its card has no byline. The spec
gives the board:

```js
export const sandbox = {
  id: "decagon", title: "Decagon",
  options: {                        // Setup rows; choices may be a function of
    size: { label: "Board size", choices: [40, 90, 160], default: 90 },
    board: { label: "Board", choices: (values) => [...], default: 1 },
  },                                // the values before them (e.g. a size's
                                    // boards), and so may a default
  createBoard(values),              // -> a Board from makeBoard()
  cellFill(cell, dark),             // an empty cell's fill
};
export const thumbnail = sandboxThumbnail(sandbox);   // common/sandbox/thumbnail.js
```

Changing an option sets those after it to their defaults (`options.js`).
Any board generator serves (squares, hexes, Cairo pentagons, ...). The page
links `common/sandbox/sandbox.css` after `base.css`, and its `<template
id="rules">` describes the board; the page adds the placing rules after it.
`test/sandbox.test.js` builds each registered sandbox's boards.

Golf and TriPeaks share one page (`common/cards/waste-page.js`): each game is
a spec for `common/cards/waste.js` (the layout as slots with the slots that
cover them, what may go on a King, and whether covered cards
are dealt face down), its rules text, and `mountWasteSolitaire()`. A game's
options are Setup rows that set fields of its spec (Golf's `kings`), with
results kept for each setting.

Klondike, FreeCell, Shenzhen and Spider keep their own rules, layout and
rendering, but share their interaction (`common/cards/table.js`: tap, drag
to the nearest pile that takes the cards, slide cards from where they were)
and styles (`common/cards/table.css`, whose `tb-` classes they all use).
Spider's page itself is `mountSpiderPage()` in `common/cards/spider-page.js`,
for any game of dealt columns, runs taken off and a stock dealt onto the
columns: a game gives its rules module, card faces and Setup rows.

## Word lists

`common/words/` holds two word lists built by
`node .tools/scripts/build_words.mjs` from SCOWL (license notice in
`SCOWL-COPYRIGHT.txt`): `words.dawg.gz`, every lowercase a-z word of 3-16
letters at SCOWL size 70, and `common.dawg.gz`, the size-35 subset, for
words a game shows unasked (bonus words, answers). Both leave out slurs,
profanity and words unsuited to children; the script's header describes
the blocklists and the allowlist that keeps innocent words they catch.

A list is a minimal DAWG packed as one Uint32 per edge (child index,
last-edge and end-of-word flags, letter), about 400 KB in memory for
110,000 words, against several MB for a `Set` of strings. The files are
gzipped in the repo and fetched by name; `loadDawg()` unpacks them with
`DecompressionStream`, since GitHub Pages serves gzip only for text and
never serves a pre-compressed copy in place of a file. Lookups and solvers
read the array directly: `walk()` and `edgeFor()` step letter by letter, so
a search over a board stops as soon as no word starts with its path.

## Chess variants

`common/chess/` plays chess-like games without assuming standard chess.
Pieces are data: a type lists its movement as atoms from `movement.js`
(`leap(1, 2)` a Knight, `ride(1, 0)` a Rook, `ride(1, 2)` a Nightrider,
`cannon(1, 0)` a Janggi Cannon, `grasshopper()` a Grasshopper; `mode` "m" or "c" for move- or capture-only,
`relative` vectors for pawns, `initial` for a double step), plus flags:
`royal` (the piece check is about), `becomes` (the type it turns into after
moving, for two-faced pieces; castling turns both the royal and its
castler, unless the spec sets `castleTurns: false`), `castler`, `pawn`,
`promote`. A variant's
rules spec adds castling (by square names, mirrored for Black; castling may
be entered as the royal's move to its square or onto its own Rook), whether
check applies, and whether stalemate draws or loses. `attachRules(board,
spec)` compiles it onto the board as `board.chess`: rays from every square
along every vector used, and an attack index that walks out from the
attacked square, so attack tests do not depend on which pieces exist.
`rules.js` also has chess's own pieces as types (`STANDARD`, by key; a
variant spreads one to change it), `standardTypes(keys)` for a list of them
in the variant's order (which sets the piece codes) with the Rook as
castler, and `STANDARD_CASTLING` and `STANDARD_SETUP`.

`chessGame(variant)` (`game.js`) builds a whole Game on that: positions
(`cells` of piece codes, `royal` squares, castling rights, en passant,
fifty-move clock), turns of a move plus a promotion choice, algebraic
notation with check marks, last-move and check markers, Cburnett images,
material scores and a capture-biased playout. A rules spec may list
`drops`, the types a player can hold in hand: positions then carry
`hand` counts, drops ("N@f3") are legal moves onto empty squares (pawns not
on the first or last rank; check rules apply), material counts the hand,
and `hands(s)` shows Black's hand above the board and White's below.
`addToHand(s, player, key)` gives a player a piece. Hooks let a variant add state,
chance plies before the game (`setupPly`) or before each move (`drawPly`,
one ply or several until its `done(s)`),
rule out moves (`allow`), replace move generation, check, playing a move
and notation outright (`moves`, `inCheck`, `play`, `notation`, for movement
the compiled rays can't describe), give the mover another move before the
turn ends (`again`), act after a turn (`afterMove`, which may also
end the game) and decide what having no move means (`noMoves`). A variant
sets `repetition: 3` for the threefold rule (positions since the last
capture or pawn move are kept in `s.history`); the returned object can be spread and its
methods overridden. Liquefaction is built this way (a marble draw before
each move, a colour-check in `allow`, and its own four-colour board without
the Lichess look, whose greens would muddy its colours), as is Shaolin King (two-faced
royals that turn over as they move but not when castling, dealt at
random by `setupPly`). So is Lottery
Chess (drops, and a `drawPly` of one or two plies: a marble from the
mover's bag, then on white a d10 for the piece put in hand). So is Grounded Chess (two-faced
pieces whose dark-side count `allow` keeps above zero and `afterMove` checks,
with color schemes that recolor the Cburnett pieces and name the players). So is
Morph Chess (its `drawPly` is the mover's choice of a figurine, not chance: `toMove` is
overridden. Its Hybrids are one type with every move, of which `allow` keeps
those of the taken figurine. Its AI, `ai.js` through `aiMove`, is an alpha-beta
search over whole turns on a board of its own, built around the safety of the
King).

Paco Ŝako captures nothing and holds two pieces on a square, so it has its
own rules (`games/paco-sako/rules.js`) and takes only the board colors and
piece images from here. Each link of a chain is a ply (`forcedCell` selects
the released piece), and its AI (`ai.js`, through `aiMove`) is an alpha-beta
search over whole turns, listing the distinct positions a turn can end in.
It judges them by a few terms and a small network (`evaluate.js`,
`networks.js`), seen from both sides of the board, whose sums it keeps up turn
by turn and whose scores also order the turns.

## Testing

`npm test` runs `node --test test/*.test.js`. Because games are plain
modules, tests import them directly. `test/conformance.js` runs every
game in `games.js`, for every combination of option values, through contract
checks: seeded random playouts terminate, `legalMoves` is empty exactly when
the game is over, moves are well formed and round-trip through `moveKey`,
`clone` is independent, replay reproduces the final position, MCTS returns a
legal move, and boards are well formed. At chance plies it also checks that
`chances()` matches `legalMoves()` with probabilities summing to 1, that
`chanceView` uses declared marble colours, and that MCTS never chooses for
chance; playouts sample chance by probability. Every ply must get log text
under every colour scheme. Two fixtures in
`test/fixtures/` exercise the suite and the MCTS tests: tic-tac-toe, and bag
tic-tac-toe (a marble draw picks the square colour to play on). Each game adds its
own rule tests.

`node --test` runs test files in parallel but the tests in one file serially,
so the conformance checks are dealt round-robin, one game's option set at a
time, across `SHARDS` files `test/conformance-<n>.test.js`. A test checks
that there is one file per shard; to change the count, change `SHARDS` and
add or remove files.

The page shell is not covered by `npm test`; check it in a browser with
`npm run serve`.

## Blocked file names

Content blockers (uBlock Origin, AdGuard, Brave) block scripts whose URLs
match tracker patterns, e.g. EasyPrivacy's `/log-view.js`. A blocked module
breaks every module that imports it, leaving the page blank. Check new file
names with:

```
uv run --project .tools python .tools/scripts/check_blocklists.py
```

It downloads uBlock Origin's default lists and reports any site file they
block.

## Offline

Offline play is opt-in and manual. Nothing is stored until the Cache link in
the footer of the landing page is clicked; it stores the whole site. `cacheSite()` in `common/offline.js` then
asks for persistent storage (Firefox may prompt), registers `sw.js`, and sends
it "cache" over a `MessageChannel`. The worker fetches every file in `FILES`
and replaces the stored copy; if any fetch fails, the old copy stays. Clicking
again saves a fresh copy; nothing updates it otherwise. Requests always go to
the network and fall back to the stored copy only when the network fails. The
footer shows the date of the last save while a copy exists.

`FILES` is generated: after adding, renaming or removing any `.html`, `.js`,
`.css`, `.svg`, `.webp`, `.woff2` or `.gz` file under `common/` or `games/`, run
`node .tools/scripts/offline_files.mjs`. `test/offline.test.js` fails until
the list matches. Click Cache again after an update to store the new files.

## Adding a game

1. Create `games/<id>/game.js` implementing the contract, building its board
   with a generator from `common/board/`.
2. Create `games/<id>/index.html` with the rules in `<template id="rules">`
   and a module script that calls `mount(game)`. Copy Filament's: its head
   also loads `theme-init.js` and the favicon. The title and blurb come from the registry.
3. Register it in `games.js`, with `other: true` for a traditional game or
   one by another designer, which the landing page lists under Other games.
   The game still lives in `games/<id>/`.
4. Optionally add `moveText` if the default log text (cell names) does not
   read well for the game's moves.
5. Add `test/<id>.test.js` with rule tests.
6. Run `node .tools/scripts/offline_files.mjs` to add its files to the
   offline cache, then `npm test`.
7. Check the AI's memory: `node .tools/scripts/ai_memory.mjs <id>` runs a
   30 s search (MCTS with the game's playouts, or alpha-beta) in a 50 MB
   heap, the target for any game. The tree's budget (see "AI") covers
   MCTS's nodes, but not what a game's own `playout`, `aiMove` or state
   allocates and keeps; a failure means that needs trimming.
