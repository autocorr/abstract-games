// Six Winds: first moves that leave the players about even, by board side, for
// the AI to open with under the swap rule. Each line holds one move and its
// mirror images. Data only.
//
// Each looked even to a deep search, and White won 42 to 58% of the self-play
// games that began with it (some 40 to 150 a line, so within 8 to 15%).

export const OPENINGS = {
  5: `
    d2-d4 i2-g4 b4-d4 i4-g4 b9-d7 d9-d7
    d2-f2 i2-g2 b4-b6 i4-g6 b9-b7 d9-f7
    d2-g2 i2-f2 b4-b7 i4-f7 b9-b6 d9-g6
    c3-e3 c3-c5 i3-g3 i3-g5 c9-e7 c9-c7`,
  6: `
    d3-d8 k3-f8 c4-h4 k4-f4 c11-h6 d11-d6
    e2-i2 k2-g2 b5-b9 k5-g9 b11-b7 e11-i7
    d3-h3 k3-g3 c4-c8 k4-g8 c11-c7 d11-h7
    e2-e5 k2-h5 b5-e5 k5-h5 b11-e8 e11-e8
    e2-h2 k2-h2 b5-b8 k5-h8 b11-b8 e11-h8
    e2-g2 k2-i2 b5-b7 k5-i7 b11-b9 e11-g9`,
  7: `
    f2-i2 m2-j2 b6-b9 m6-j9 b13-b10 f13-i10
    f2-k2 m2-h2 b6-b11 m6-h11 b13-b8 f13-k8
    f2-f5 m2-j5 b6-e6 m6-j6 b13-e10 f13-f10
    e3-h3 m3-j3 c5-c8 m5-j8 c13-c10 e13-h10
    d4-j4 d4-d10 m4-g4 m4-g10 d13-j7 d13-d7
    f2-j2 m2-i2 b6-b10 m6-i10 b13-b9 f13-j9
    f2-h2 m2-k2 b6-b8 m6-k8 b13-b11 f13-h11`,
  8: `
    f3-f7 o3-k7 c6-g6 o6-k6 c15-g11 f15-f11
    g2-l2 o2-j2 b7-b12 o7-j12 b15-b10 g15-l10
    g2-g11 o2-f11 b7-k7 o7-f7 b15-k6 g15-g6
    f3-k3 o3-j3 c6-c11 o6-j11 c15-c10 f15-k10
    g2-i2 o2-m2 b7-b9 o7-m9 b15-b13 g15-i13
    g2-m2 o2-i2 b7-b13 o7-i13 b15-b9 g15-m9
    e4-e11 o4-h11 d5-k5 o5-h5 d15-k8 e15-e8`,
};
