# Measures

Pick those that bear on the question. Play matches in pairs from the same random
opening with sides swapped, and always run a control with no restriction.

## Opening variety

- Share of games with the same first move, up to the board's symmetry, and how
  alike the first 8 and 16 plies are (`analyze.py`).
- Uniform openings are common: 94 of 95 deep games in Causeway, 92% in
  Superposition. Find out whether the opening is **forced** or a **habit**: ban
  it for one side and see what that costs. In Causeway it cost nothing.
- The value of each first move, deeply searched and then played out. Some near
  50% mean a swap rule would work.
- An engine without noise repeats itself. Add a little, and say how much.

## Mirror play

One side copies the other's moves under a symmetry of the board. Self-play may
never show it, so test it directly.

1. **Can it happen?** Look for a symmetry (half turn, reflection, with colors
   swapped) that takes one side's setup to the other's. If there is none, stop.
   Try both the second player copying from the start and the first player taking
   the center, then copying.
2. **What breaks it?** A center cell or line, capturing the piece that would copy,
   contact across the center, a shared supply, or the leader winning first.
3. **How does it score?** Hold a side to copying while it is legal, then let it
   play normally. Let it take an immediate win. Report its score and how many
   plies the copying lasts.
4. **Is the answer findable?** If the engine beats it, describe the plan. If it
   takes deep search, people will still meet the problem.

A swap rule alone doesn't cure this. An asymmetric setup, a special center or
contact that breaks the symmetry may.

## Degenerate strategies

Hold one side to a crude rule against the full engine (`style.cpp`): always or
never capture, only shuffle, hug the edge, rush the center, block and never
build, stall. Add the crude plans this game invites. A crude rule that scores near
the control is a warning; one that scores above it means the engine is weak
there. Also report how often the rule changed the move, since a rule that rarely
bites proves nothing.

## Win/loss by game phase

- **When it is decided:** how often the side ahead at 1/4, 1/2 and 3/4 of the game
  goes on to win; when the winner stays above 80% for good; changes of leader; how
  often the winner was once under 25%.
- **When skill matters:** the score of 8x search in only the first or second half,
  and of random moves in the first few turns.

Hope for a leader's share that climbs steadily. High by halfway, the rest is a
formality. Near 50% until late, the early play may not matter; the second measure
tells. The leader is the engine's judgment, so a poor evaluation blurs this.

## Basics

Length (mean, tenths, longest), first-player score, draws, choices a turn by
quarter, forced turns and passes, and how much 4x search wins. Repeat length and
balance at two or more search efforts: a number that still moves isn't settled.
