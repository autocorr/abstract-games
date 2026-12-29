---
name: test-prototype
description: Investigate a prototype game design by engine self-play - opening variety, mirror play, degenerate strategies, win/loss by game phase, length and balance - and propose rule changes that have been tried in code. Use when asked to test, study, analyze or stress a game design, rule variant or prototype, to find out whether a strategy breaks a game, or to make an annotated deep game or strategy page. Not for implementing a game on the site or for ordinary bug tests.
---

# Test a prototype design

These are targeted investigations. Answer the question asked, with the few
measures that bear on it, and **stop for the user's go-ahead** where marked.

Studies live in `experiments/<game>/`, which git ignores: never track it, make a
repository in it or run `git clean -x`. It has no backup, so look before
overwriting. It exists only in the main checkout, not in worktrees or clones. Start
with its inventory, `experiments/README.md`: earlier work may answer the question
or have an engine to copy.

## Stages

1. **Frame.** Write down the exact rules (ask about gaps that change play), the
   question, the target if there is one (e.g. "at least 40 plies"), and the
   measures that would answer it, chosen from `measures.md`. Name one measure
   particular to this game: whether Causeway's chain breaks and re-forms, whether
   planning around Six Winds' bag pays.
2. **Quick look.** Minimal rules, random play and a simple search. Any language
   will do; use the site's `game.js` if the game has one. Look for blatant faults:
   games that never end, stuck positions, a crushing first-move edge, a trivial
   winning plan. Everything found here is provisional.
3. **STOP.** Report what the quick look showed and what it cannot show. Propose the
   next step, its cost (time, threads, memory) and what it would settle. Go on
   only when the user says so.
4. **Study.** A C++ engine, self-play training if judgment matters, then the chosen
   measures on deep games.
5. **Report, then STOP.** Give findings and any proposals. Further studies, rule
   variants at depth and pages each need their own go-ahead.

Weak play misleads. Superposition's hand-made evaluation gave games of 62 and 75
plies; trained play gave 34 and 46. The quick look may reject a design for a
blatant fault, but may not approve one or settle its length or balance.

## Proposing rule changes

Suggest changes when the findings call for them, but **never propose one that has
not run**. Back each with a minimal working implementation: any language, small
board and rough code are fine. Before offering it, check that:

- random games end, and no reachable position is stuck or undefined;
- the rule comes into play, and often enough to matter;
- it moves the fault it is meant to fix, even under weak play;
- it opens no obvious exploit: try the crudest one or two plans against it.

Drop ideas that fail, and mention a failure only if it teaches something. With each
proposal say what was run, how many games, and what is still unknown. This shows
that an idea isn't broken, not that it is good. Keep the code in the study's folder.

## The engine

Copy the nearest earlier engine instead of building a framework; rules and boards
differ too much to share one. `experiments/superposition/deep/` is the best start
(`sea-battle-tafl/` was made from it). Its files, each with its arguments in the
header:

| File | What it does |
|---|---|
| `sp.h`, `search.h` | rules on bitboards and the evaluation; alpha-beta search |
| `check`, `games` + `parity.mjs` | rules against brute force, and against the site |
| `train`, `duel` | self-play training; paired matches between weights or settings |
| `deep` + `analyze.py`, `view.py` | deep games, their statistics, positions as text |
| `style`, `first`, `opener`, `openings` | a side held to a rule; first moves rated and played out |
| `long` | one deep game with candidates and main lines |

For games with too many choices a turn for alpha-beta, see the tree search in
`experiments/causeway/move/`; its `solve` proves endings exactly.

- Take the variant or mode as an argument, so that versions share code.
- Check the rules before believing any number: brute force on random games, and
  the site's `game.js` move for move if there is one.
- Train until a new generation gains little on the last (about 55% or less), and
  check that more search still wins. Say so if it hasn't leveled off.

## Resources

The user is working on this machine. Check `nproc` and `free -g` first.

- Leave two threads free, and run one heavy job at a time.
- Estimate memory (per-thread tables, trees and stored games, times threads) and
  cap every heavy job, at 12 GB at most and no more than half of what is available.
  Ask before going over. The cap kills only the job, not the desktop:

      systemd-run --user --scope -q -p MemoryMax=8G -p MemorySwapMax=0 nice timeout 1800 ./deep ...

- Give every run a time limit, and write results line by line so a stopped run
  still counts. Try a one-minute run before a long one.
- Run long jobs in the background. Stop them by task ID or by a recorded PID that
  you have checked, never with `pkill` or `killall`.
- Delete large regenerable data when done.

## Records and report

Keep in the study's folder: `README.md` (files, commands, every number),
`SUMMARY.md` (a page: the question, what was tried, what is known, what is open),
and `results/` for raw output. Update the study's row in `experiments/README.md`,
and correct old findings that turn out wrong.

Give the number of games, the 95% margin and the search effort with every figure.
Say what is engine self-play and not proof about people. Lead the report with the
answer to the question, then the evidence, then what is unknown.

Pages (an annotated deep game, an interactive strategy page) are made only on
request: see `pages.md`.
