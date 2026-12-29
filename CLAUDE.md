# CLAUDE.md

Static site of abstract strategy games: plain HTML + native ES modules, no build step. See `ARCHITECTURE.md`.

## Tooling

- `npm test` runs the Node test suite (`node --test`); CI runs only this, then deploys the repo to GitHub Pages.
- `npm run serve` serves the site at http://localhost:8000.
- Python is dev-only tooling (e.g. Playwright) in the hidden `.tools/` uv project, which Pages does not publish:
  `uv run --project .tools python .tools/scripts/screenshot.py [path] [out.png]`
- Never add Python to the site or to CI (installs are slow).
- To playtest a game away from the server (e.g. in Claude's HTML viewer),
  bundle its page into one self-contained HTML file, then check it loads and
  plays in a sandboxed iframe:
  `node .tools/scripts/bundle.mjs <game id> [out.html]`,
  `uv run --project .tools python .tools/scripts/check_bundle.py <out.html> [out.png]`
- When implementing a new game, check that its AI (playouts and search)
  stays within roughly 50 MB: `node .tools/scripts/ai_memory.mjs <game id>`
  (a 30 s search in a 50 MB heap; `all` checks every game).
- After adding, renaming or removing a site file, regenerate the service
  worker's offline file list: `node .tools/scripts/offline_files.mjs`
  (`npm test` fails until it matches).
- Content blockers block scripts with tracker-like names (EasyPrivacy blocks
  `/log-view.js`), which blanks a page. Check new file names with
  `uv run --project .tools python .tools/scripts/check_blocklists.py`.

## Game ideas

- Before proposing a game idea or rule change, validate it quickly: write a
  minimal version in any language and play some random or simple-search games to
  see that it ends, never gets stuck and has no obvious exploit. Say what you ran.

## Git

- Implement a new game on its own branch (e.g. `game/<id>`), not on `main`,
  which CI deploys. Make logical commits as you go (e.g. rules decisions,
  shared-code changes, the game itself) rather than one commit at the end.
- Keep a game removable with a single revert:
  - Merge shared-code changes (e.g. refactors into `common/`) to `main` on
    their own first, so the game's merge holds only game files.
  - Merge the game branch with `git merge --no-ff`, never a fast-forward.
    `git revert -m 1 <merge>` then removes the whole game. To restore it
    later, revert that revert, or rebuild the branch on the new `main`.
