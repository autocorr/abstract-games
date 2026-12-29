# Pages

Made only on request. Each is one self-contained HTML file, dark, readable at
phone width, with no network requests. Send it with SendUserFile, not as an
artifact, and keep a copy in the study's `pages/`.

Text is plain and factual with American spelling, and rules follow
`~/code/new-classic-boardgames/writing_style.md`.

**General report.** The study's findings for a reader who hasn't followed it: the
question, the answer, a few charts or tables with their margins, and open
questions.

**Annotated deep game.** One game searched as deeply as time allows, from an even
opening. Copy `experiments/superposition/annotated-games/` (or Causeway's
`annotated-game/`):

- `long` plays the game and writes candidates, estimates and main lines to `data/`.
- `notes.py` holds all the words, `template.html` the page, `mk.py` joins them.
- `facts.mjs` replays every ply by the page's own rules and prints facts for the
  notes; the build stops if one is illegal.
- `shot.py` clicks through the page in a sandboxed phone-width frame. Look at the
  pictures as well.
- `gif.py` records the game on the site's own board, if asked.

Annotate turning points, not every move. Search them again more deeply before
calling anything a mistake: in Causeway the engine's favorite step lost by force.

**Strategy explained.** An interactive page on one or a few ideas, with positions
to play through. Examples: `experiments/causeway/pages/causeway-peeling.html` and
`experiments/morph-chess/pages/endgames.src.html`. Check every line shown against
the rules, and claim that a plan is good only if a measure supports it.
