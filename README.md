# Rubik's Cube Solver — 6 December 2026 run

![make.fun bounty](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)
![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/wandy90/rubiks-cube-solver-20261206/rank.svg)
![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/wandy90/rubiks-cube-solver-20261206/reward.svg)

Entry for the make.fun bounty [Build the best Rubik's Cube solver, 6 December 2026](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206): a single `main.ts` (Node 22, no dependencies) that answers each set of 10 scrambled cubes with a short solution in the half-turn metric.

**Practice set: 700,906** against the house baseline's 585,405 (make.fun's own two-phase 1.0.0, which answers every practice cube at the 22-move cap; this entry answers them in 16–20).

## How it solves

- **Two-phase, driven hard.** Herbert Kociemba's two-phase algorithm (twist/flip/slice coordinates in phase 1, URFtoDLF/URtoDF in phase 2, breadth-first pruning tables), but instead of stopping at the first solution like the reference driver, the search keeps going for shorter ones until a fixed node budget is spent.
- **Six views of every cube.** The search runs on the cube itself, on two whole-cube rotations (a different pair of faces as U/D, built from the facelets' 3D positions), and on the inverse of each view. The frames behave differently enough that the best of the six is usually a move or two shorter than any single view.
- **Exact shortening.** The winning string is then reduced by merging same-face turns that end up adjacent — including across a single opposite-face move, which commutes — and by segment replacement: every move string of up to three moves is tabulated by the transformation it performs, and any window of the answer with a shorter equivalent in the table is swapped for it. Both preserve the transformation exactly, and a final replay verifies the answer solves the cube before it is written.

## Runtime discipline

Every budget is counted in search nodes and passes, never in wall-clock time, and nothing in the program reads a clock or a random source: two executions on the same set produce byte-identical output. Measured on the practice set and on 18 freshly drawn 10-cube sets of the same shape (16–18 move scrambles), one full run takes about 8 seconds of the 60-second wall — the node caps make the time profile flat (worst set 8.0 s), leaving a wide margin for a harder final set on a slower machine.
