// Rubik's Cube solver for rubiks-cube-solver-01-run-20261206.
//
// Strategy: Herbert Kociemba's two-phase algorithm (the coordinate scheme follows the public cubejs
// conventions: twist/flip/slice coordinates in phase 1, URFtoDLF/URtoDF coordinates in phase 2), driven
// harder than a first-solution search: the search keeps going for shorter solutions until a fixed node
// budget is spent, every cube is solved from six views (the cube, two axis rotations, and the inverse
// of each), and the best answer is then shortened by exact move-string reductions. All budgets are
// counted in search nodes and passes, never in wall-clock time, so two runs of this program on the
// same input produce byte-identical output.
//
//   node main.ts    reads /input/<id>/cube.txt, writes /output/<id>/solution.txt
// (MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR override the mounts for local runs.)

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ------------------------------------------------------------------ cubie cube
// Corners URF UFL ULB UBR DFR DLF DBL DRB = 0..7, edges UR UF UL UB DR DF DL DB FR FL BL BR = 0..11.

const FACES = 'URFDLB';
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// The six clockwise face turns as cubie permutations/orientation deltas (the standard cubie model).
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];

class Cube {
  cp = [0, 1, 2, 3, 4, 5, 6, 7];
  co = [0, 0, 0, 0, 0, 0, 0, 0];
  ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

  clone() {
    const c = new Cube();
    c.cp = this.cp.slice(); c.co = this.co.slice();
    c.ep = this.ep.slice(); c.eo = this.eo.slice();
    return c;
  }

  cornerMultiply(m) {
    const cp = new Array(8), co = new Array(8);
    for (let to = 0; to < 8; to++) {
      const from = m.cp[to];
      cp[to] = this.cp[from];
      co[to] = (this.co[from] + m.co[to]) % 3;
    }
    this.cp = cp; this.co = co;
    return this;
  }

  edgeMultiply(m) {
    const ep = new Array(12), eo = new Array(12);
    for (let to = 0; to < 12; to++) {
      const from = m.ep[to];
      ep[to] = this.ep[from];
      eo[to] = (this.eo[from] + m.eo[to]) % 2;
    }
    this.ep = ep; this.eo = eo;
    return this;
  }

  /** Move number m: face*3 + power (0 quarter, 1 half, 2 counter-quarter). */
  turn(m) {
    const face = BASIC[(m / 3) | 0];
    for (let k = 0; k <= m % 3; k++) { this.cornerMultiply(face); this.edgeMultiply(face); }
    return this;
  }

  apply(moves) { for (const m of moves) this.turn(m); return this; }

  isSolved() {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }

  /** The inverse cube: a solution of it, reversed and inverted move by move, solves this cube. */
  inverse() {
    const c = new Cube();
    for (let j = 0; j < 8; j++) {
      c.cp[this.cp[j]] = j;
      c.co[this.cp[j]] = (3 - this.co[j]) % 3;
    }
    for (let j = 0; j < 12; j++) {
      c.ep[this.ep[j]] = j;
      c.eo[this.ep[j]] = this.eo[j];
    }
    return c;
  }

  /** The facelet string of this cube (the net in the header of the task's cube model). */
  toFacelets() {
    const out = new Array(54);
    for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
    for (let i = 0; i < 8; i++) {
      for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + this.co[i]) % 3]] = CORNER_COLOR[this.cp[i]][n];
    }
    for (let i = 0; i < 12; i++) {
      for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + this.eo[i]) % 2]] = EDGE_COLOR[this.ep[i]][n];
    }
    return out.join('');
  }

  static fromFacelets(s) {
    const cube = new Cube();
    for (let i = 0; i < 8; i++) {
      let ori = 0;
      for (let n = 0; n < 3; n++) {
        const col = s[CORNER_FACELET[i][n]];
        if (col === 'U' || col === 'D') { ori = n; break; }
      }
      const col1 = s[CORNER_FACELET[i][ori]];
      const col2 = s[CORNER_FACELET[i][(ori + 1) % 3]];
      for (let j = 0; j < 8; j++) {
        if (col1 === CORNER_COLOR[j][0] && col2 === CORNER_COLOR[j][1]) {
          cube.cp[i] = j; cube.co[i] = ori; break;
        }
      }
    }
    for (let i = 0; i < 12; i++) {
      for (let j = 0; j < 12; j++) {
        if (s[EDGE_FACELET[i][0]] === EDGE_COLOR[j][0] && s[EDGE_FACELET[i][1]] === EDGE_COLOR[j][1]) {
          cube.ep[i] = j; cube.eo[i] = 0; break;
        }
        if (s[EDGE_FACELET[i][0]] === EDGE_COLOR[j][1] && s[EDGE_FACELET[i][1]] === EDGE_COLOR[j][0]) {
          cube.ep[i] = j; cube.eo[i] = 1; break;
        }
      }
    }
    return cube;
  }
}

const moveName = (m) => FACES[(m / 3) | 0] + (m % 3 === 1 ? '2' : m % 3 === 2 ? "'" : '');

// ------------------------------------------------------------------ coordinates

const Cnk = (n, k) => {
  if (n < k) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) { s *= i; s /= j; }
  return s;
};
const factorial = (n) => { let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; };
const rotateLeft = (a, l, r) => { const t = a[l]; for (let i = l; i < r; i++) a[i] = a[i + 1]; a[r] = t; };
const rotateRight = (a, l, r) => { const t = a[r]; for (let i = r; i > l; i--) a[i] = a[i - 1]; a[l] = t; };

/** Permutation index over cubies start..end of the corners or edges (cubejs's permutationIndex scheme). */
function permutationIndex(corners, start, end, fromEnd = false) {
  const maxOur = end - start;
  const maxB = factorial(maxOur + 1);
  const maxAll = corners ? 7 : 11;
  const name = corners ? 'cp' : 'ep';
  const our = new Array(maxOur + 1).fill(0);
  return {
    set(cube, index) {
      for (let i = 0; i <= maxOur; i++) our[i] = i + start;
      let b = index % maxB;
      let a = (index / maxB) | 0;
      const perm = cube[name];
      for (let i = 0; i <= maxAll; i++) perm[i] = -1;
      for (let j = 1; j <= maxOur; j++) {
        let k = b % (j + 1);
        b = (b / (j + 1)) | 0;
        while (k > 0) { rotateRight(our, 0, j); k--; }
      }
      let x = maxOur;
      if (fromEnd) {
        for (let j = 0; j <= maxAll; j++) {
          const c = Cnk(maxAll - j, x + 1);
          if (a - c >= 0) { perm[j] = our[maxOur - x]; a -= c; x--; }
        }
      } else {
        for (let j = maxAll; j >= 0; j--) {
          const c = Cnk(j, x + 1);
          if (a - c >= 0) { perm[j] = our[x]; a -= c; x--; }
        }
      }
      return cube;
    },
    get(cube) {
      const perm = cube[name];
      for (let i = 0; i <= maxOur; i++) our[i] = -1;
      let a = 0, b = 0, x = 0;
      if (fromEnd) {
        for (let j = maxAll; j >= 0; j--) {
          if (start <= perm[j] && perm[j] <= end) { a += Cnk(maxAll - j, x + 1); our[maxOur - x] = perm[j]; x++; }
        }
      } else {
        for (let j = 0; j <= maxAll; j++) {
          if (start <= perm[j] && perm[j] <= end) { a += Cnk(j, x + 1); our[x] = perm[j]; x++; }
        }
      }
      for (let j = maxOur; j >= 0; j--) {
        let k = 0;
        while (our[j] !== start + j) { rotateLeft(our, 0, j); k++; }
        b = (j + 1) * b + k;
      }
      return a * maxB + b;
    },
  };
}

const COORD = {
  twist: {
    set(cube, twist) {
      let parity = 0;
      for (let i = 6; i >= 0; i--) {
        const ori = twist % 3;
        twist = (twist / 3) | 0;
        cube.co[i] = ori;
        parity += ori;
      }
      cube.co[7] = (3 - (parity % 3)) % 3;
      return cube;
    },
    get(cube) { let v = 0; for (let i = 0; i <= 6; i++) v = 3 * v + cube.co[i]; return v; },
  },
  flip: {
    set(cube, flip) {
      let parity = 0;
      for (let i = 10; i >= 0; i--) {
        const ori = flip % 2;
        flip = (flip / 2) | 0;
        cube.eo[i] = ori;
        parity += ori;
      }
      cube.eo[11] = (2 - (parity % 2)) % 2;
      return cube;
    },
    get(cube) { let v = 0; for (let i = 0; i <= 10; i++) v = 2 * v + cube.eo[i]; return v; },
  },
  URFtoDLF: permutationIndex(true, 0, 5),
  URtoUL: permutationIndex(false, 0, 2),
  UBtoDF: permutationIndex(false, 3, 5),
  URtoDF: permutationIndex(false, 0, 5),
  FRtoBR: permutationIndex(false, 8, 11, true),
};

const cornerParity = (cube) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cube.cp[j] > cube.cp[i]) s++;
  return s % 2;
};

// ------------------------------------------------------------------ tables

const N_TWIST = 2187, N_FLIP = 2048, N_FRtoBR = 11880, N_SLICE1 = 495, N_SLICE2 = 24;
const N_URFtoDLF = 20160, N_URtoDF = 20160, N_URtoUL = 1320, N_UBtoDF = 1320;
const PARITY_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

/** Moves allowed after a move of face `last` (6 = none): no face twice, opposite faces in fixed order. */
const NEXT1 = Array.from({ length: 7 }, (_, last) => {
  const out = [];
  for (let face = 0; face < 6; face++) {
    if (last === 6 || (face !== last && face !== last - 3)) for (let p = 0; p < 3; p++) out.push(face * 3 + p);
  }
  return Int8Array.from(out);
});
const NEXT2 = Array.from({ length: 7 }, (_, last) =>
  Int8Array.from(MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3))));

const T = {};

function moveTable(corners, coord, size) {
  const table = new Int32Array(size * 18);
  const cube = new Cube();
  const apply = corners ? 'cornerMultiply' : 'edgeMultiply';
  for (let i = 0; i < size; i++) {
    COORD[coord].set(cube, i);
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) {
        cube[apply](BASIC[j]);
        table[i * 18 + j * 3 + k] = COORD[coord].get(cube);
      }
      cube[apply](BASIC[j]);
    }
  }
  return table;
}

/** Breadth-first distances from index 0 over the given moves (a queue, not repeated scans). */
function pruningTable(size, moves, next) {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const i = queue[head++];
    const d = table[i] + 1;
    for (const m of moves) {
      const j = next(i, m);
      if (table[j] === 255) { table[j] = d; queue[tail++] = j; }
    }
  }
  return table;
}

function initTables() {
  if (T.ready) return;
  T.twist = moveTable(true, 'twist', N_TWIST);
  T.flip = moveTable(false, 'flip', N_FLIP);
  T.FRtoBR = moveTable(false, 'FRtoBR', N_FRtoBR);
  T.URFtoDLF = moveTable(true, 'URFtoDLF', N_URFtoDLF);
  T.URtoDF = moveTable(false, 'URtoDF', N_URtoDF);
  T.URtoUL = moveTable(false, 'URtoUL', N_URtoUL);
  T.UBtoDF = moveTable(false, 'UBtoDF', N_UBtoDF);
  T.merge = new Int32Array(336 * 336);
  const a = new Cube(), b = new Cube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      COORD.URtoUL.set(a, x);
      COORD.UBtoDF.set(b, y);
      let bad = false;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) { bad = true; break; }
          b.ep[i] = a.ep[i];
        }
      }
      T.merge[x * 336 + y] = bad ? -1 : COORD.URtoDF.get(b);
    }
  }
  const all = Array.from({ length: 18 }, (_, m) => m);
  T.sliceTwist = pruningTable(N_SLICE1 * N_TWIST, all, (i, m) => {
    const slice = i % N_SLICE1, twist = (i / N_SLICE1) | 0;
    return T.twist[twist * 18 + m] * N_SLICE1 + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceFlip = pruningTable(N_SLICE1 * N_FLIP, all, (i, m) => {
    const slice = i % N_SLICE1, flip = (i / N_SLICE1) | 0;
    return T.flip[flip * 18 + m] * N_SLICE1 + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceURFtoDLFParity = pruningTable(N_SLICE2 * N_URFtoDLF * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = (i / 2 / N_SLICE2) | 0;
    return (T.URFtoDLF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.sliceURtoDFParity = pruningTable(N_SLICE2 * N_URtoDF * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = (i / 2 / N_SLICE2) | 0;
    return (T.URtoDF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.ready = true;
}

// ------------------------------------------------------------------ two-phase search

const dist1 = (flip, twist, slice) =>
  Math.max(T.sliceFlip[N_SLICE1 * flip + slice], T.sliceTwist[N_SLICE1 * twist + slice]);
const dist2 = (urtodf, urftodlf, frtobr, parity) =>
  Math.max(
    T.sliceURtoDFParity[(N_SLICE2 * urtodf + frtobr) * 2 + parity],
    T.sliceURFtoDLFParity[(N_SLICE2 * urftodlf + frtobr) * 2 + parity]);

/**
 * Two-phase search over one view of the cube. Keeps searching after the first solution for shorter
 * ones until `nodeBudget` search nodes are spent. Returns the best move list found (or null).
 */
function solveTwoPhase(cube, nodeBudget) {
  initTables();
  const flip0 = COORD.flip.get(cube);
  const twist0 = COORD.twist.get(cube);
  const frtobr0 = COORD.FRtoBR.get(cube);
  const slice0 = (frtobr0 / 24) | 0;
  const parity0 = cornerParity(cube);
  const urftodlf0 = COORD.URFtoDLF.get(cube);
  const urtoul0 = COORD.URtoUL.get(cube);
  const ubtodf0 = COORD.UBtoDF.get(cube);

  const path = new Int8Array(64);
  let best = null;
  let bestLen = 23; // one past the longest answer worth writing (a scramble needs at most 18)
  let spent = 0;
  let stop = false;

  function phase2(depth, togo, urtodf, urftodlf, frtobr, parity, last) {
    if (++spent > nodeBudget) { stop = true; return false; }
    if (togo === 0) return dist2(urtodf, urftodlf, frtobr, parity) === 0;
    if (dist2(urtodf, urftodlf, frtobr, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, T.URtoDF[urtodf * 18 + m], T.URFtoDLF[urftodlf * 18 + m],
        T.FRtoBR[frtobr * 18 + m], PARITY_MOVE[parity][m], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let urftodlf = urftodlf0, frtobr = frtobr0, parity = parity0, urtoul = urtoul0, ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = T.URFtoDLF[urftodlf * 18 + m];
      frtobr = T.FRtoBR[frtobr * 18 + m];
      parity = PARITY_MOVE[parity][m];
      urtoul = T.URtoUL[urtoul * 18 + m];
      ubtodf = T.UBtoDF[ubtodf * 18 + m];
    }
    const urtodf = T.merge[urtoul * 336 + ubtodf];
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    for (let d2 = dist2(urtodf, urftodlf, frtobr, parity); d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, frtobr, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > nodeBudget) { stop = true; return; }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m],
        (T.FRtoBR[slice * 24 * 18 + m] / 24) | 0, (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return best;
}

/** A solution found for a rotated view, mapped back into the original frame. */
function unrotateMoves(moves, rot) {
  const inv = new Int8Array(18);
  for (let m = 0; m < 18; m++) inv[rot.moveMap[m]] = m;
  return moves.map((m) => inv[m]);
}

/** A solution of a cube's inverse, read backwards with each move inverted, solves the cube. */
function uninvertMoves(moves) {
  return moves.slice().reverse().map((m) => (m % 3 === 1 ? m : m + (m % 3 === 0 ? 2 : -2)));
}

/**
 * Solve one cube from six views: the cube, its two axis rotations, and the inverse of each. The
 * two-phase search behaves differently in each frame, and the shortest answer wins.
 */
function solveCube(cube, facelets) {
  let best = null;
  const consider = (moves) => {
    if (moves !== null && (best === null || moves.length < best.length)) best = moves;
  };
  consider(solveTwoPhase(cube, 4000000));
  const invDirect = solveTwoPhase(cube.inverse(), 2500000);
  if (invDirect !== null) consider(uninvertMoves(invDirect));
  for (const rot of ROTATIONS) {
    const view = Cube.fromFacelets(rotateFacelets(facelets, rot));
    const direct = solveTwoPhase(view, 2500000);
    if (direct !== null) consider(unrotateMoves(direct, rot));
    const inv = solveTwoPhase(view.inverse(), 1500000);
    if (inv !== null) consider(unrotateMoves(uninvertMoves(inv), rot));
  }
  if (best === null) best = solveTwoPhase(cube, 60000000); // should not happen; a scramble always solves
  return best ?? [];
}

// ------------------------------------------------------------------ whole-cube rotations
// Two fixed rotations of the physical cube, built from the facelets' 3D positions at startup. They give
// the solver two extra views of the cube: the two-phase search runs with a different pair of faces as
// U/D, which behaves differently enough that the best of the views is usually a move or two shorter.

const FACE_NORMAL = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
function faceletPos(i) {
  const face = (i / 9) | 0, r = ((i % 9) / 3) | 0, c = i % 3;
  switch (face) {
    case 0: return [c - 1, 1, r - 1];       // U: rows run B->F
    case 1: return [1, 1 - r, 1 - c];       // R: columns run F->B
    case 2: return [c - 1, 1 - r, 1];       // F
    case 3: return [c - 1, -1, 1 - r];      // D: rows run F->B
    case 4: return [-1, 1 - r, c - 1];      // L: columns run B->F
    default: return [1 - c, 1 - r, -1];     // B: columns run R->L
  }
}

/** A rotation as {perm, moveMap, colorMap}: perm sends each old facelet index to its new index,
 *  moveMap sends each move to the corresponding move of the rotated view, colorMap renames the face
 *  letters so the centres sit back on their own faces (a bare physical rotation moves the centres,
 *  which is no legal cube state; the renamed view is the same cube seen with another pair up). */
function buildRotation(rot) {
  const where = new Map();
  for (let i = 0; i < 54; i++) {
    const p = faceletPos(i), n = FACE_NORMAL[(i / 9) | 0];
    where.set(p.join(',') + '|' + n.join(','), i);
  }
  const perm = new Int32Array(54);
  for (let i = 0; i < 54; i++) {
    const p = rot(faceletPos(i)), n = rot(FACE_NORMAL[(i / 9) | 0]);
    perm[i] = where.get(p.join(',') + '|' + n.join(','));
  }
  const faceMap = new Array(6);
  for (let f = 0; f < 6; f++) {
    const n = rot(FACE_NORMAL[f]);
    faceMap[f] = FACE_NORMAL.findIndex((m) => m[0] === n[0] && m[1] === n[1] && m[2] === n[2]);
  }
  const moveMap = new Int8Array(18);
  for (let m = 0; m < 18; m++) moveMap[m] = faceMap[(m / 3) | 0] * 3 + (m % 3);
  const colorMap = faceMap.map((f) => FACES[f]).join('');
  return { perm, moveMap, colorMap };
}

const ROTATIONS = [
  buildRotation(([x, y, z]) => [x, -z, y]), // about the R-L axis: the F/B pair becomes U/D
  buildRotation(([x, y, z]) => [-y, x, z]), // about the F-B axis: the R/L pair becomes U/D
];

function rotateFacelets(s, rot) {
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[rot.perm[i]] = rot.colorMap[FACES.indexOf(s[i])];
  return out.join('');
}
// ------------------------------------------------------------------ solution shortening
// Two exact ways to shave moves off a two-phase answer, both preserving the cube transformation, so a
// shortened string still solves the cube (a final replay double-checks before anything is written):
//   1. reduction: merge turns of one face that end up adjacent, including across a single move of the
//      opposite face, which commutes with them;
//   2. segment replacement: every move string of up to three moves is tabulated by the transformation
//      it performs; any window of the answer whose transformation appears in the table under a shorter
//      string is swapped for that string.
// Both run to a fixed point under a pass cap: bounded, deterministic work.

const OPPOSITE = [3, 4, 5, 0, 1, 2]; // face -> opposite face

/** Reduce a move list by merging same-face neighbours, also across one commuting opposite move. */
function simplifyMoves(moves) {
  const out = []; // entries [face, power in quarter turns 1..3]
  for (const m of moves) {
    out.push([(m / 3) | 0, [1, 2, 3][m % 3]]);
    for (;;) {
      const n = out.length;
      if (n >= 2 && out[n - 1][0] === out[n - 2][0]) {
        const face = out[n - 1][0];
        const p = (out[n - 2][1] + out[n - 1][1]) % 4;
        out.length = n - 2;
        if (p !== 0) out.push([face, p]);
        continue;
      }
      if (n >= 3 && out[n - 1][0] === out[n - 3][0] && out[n - 2][0] === OPPOSITE[out[n - 1][0]]) {
        const face = out[n - 1][0];
        const p = (out[n - 3][1] + out[n - 1][1]) % 4;
        const mid = out[n - 2];
        out.length = n - 3;
        if (p !== 0) out.push([face, p]);
        out.push(mid);
        continue;
      }
      break;
    }
  }
  return out.map(([face, p]) => face * 3 + (p === 1 ? 0 : p === 2 ? 1 : 2));
}

/** Key of the transformation a move string performs, from the cubie state it reaches from solved. */
function transformKey(moves) {
  const c = new Cube().apply(moves);
  return c.cp.join(',') + '|' + c.co.join(',') + '|' + c.ep.join(',') + '|' + c.eo.join(',');
}

let segmentTable = null;
/** Map from transformation key to a shortest move string (at most 3 moves) performing it. */
function buildSegmentTable() {
  if (segmentTable) return segmentTable;
  segmentTable = new Map();
  segmentTable.set(transformKey([]), []);
  let frontier = [[]];
  for (let len = 1; len <= 3; len++) {
    const next = [];
    for (const prefix of frontier) {
      const last = prefix.length === 0 ? 6 : (prefix[prefix.length - 1] / 3) | 0;
      for (const m of NEXT1[last]) {
        const s = [...prefix, m];
        const key = transformKey(s);
        if (!segmentTable.has(key)) segmentTable.set(key, s);
        next.push(s);
      }
    }
    frontier = next;
  }
  return segmentTable;
}

/** Shorten a solution by reduction and segment replacement, to a fixed point (pass-capped). */
function shortenMoves(cube, moves) {
  const table = buildSegmentTable();
  let best = simplifyMoves(moves);
  for (let pass = 0; pass < 40; pass++) {
    let improved = false;
    for (const size of [5, 4, 3]) {
      if (best.length < size) continue;
      for (let i = 0; i + size <= best.length; i++) {
        const rep = table.get(transformKey(best.slice(i, i + size)));
        if (rep && rep.length < size) {
          best = simplifyMoves([...best.slice(0, i), ...rep, ...best.slice(i + size)]);
          improved = true;
          break;
        }
      }
      if (improved) break;
    }
    if (!improved) break;
  }
  // Safety: never hand back a string that does not solve the cube.
  return cube.clone().apply(best).isSolved() ? best : moves;
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
initTables();
for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const cube = Cube.fromFacelets(facelets);
  const solved = solveCube(cube, facelets);
  const moves = solved.length > 13 ? shortenMoves(cube, solved) : solved;
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
