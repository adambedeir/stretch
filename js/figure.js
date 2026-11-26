/* Pose illustrations.
 *
 * Every figure is built from joint angles (forward kinematics), so limbs always
 * keep the same proportions and any two poses can be blended for animation.
 * Body parts are drawn as tapered, filled shapes, and each figure is set down on
 * the floor and centred automatically, so a pose only needs its angles.
 *
 * Angles are in degrees: 0 = straight down, 90 = forward (right), 180 = up,
 * -90 = back (left). The figure faces right in side view.
 *
 * Pose fields
 *   view      'side' | 'front' | 'top' (front-view body seen from above, on a mat)
 *   mat       side view seen from above, for lying on one side (drawn on a mat, no floor)
 *   t         torso angle (hip -> neck); c = spine curve (+ rounds the back in side view,
 *             bows toward screen-left in front view)
 *   ts        torso length scale (negative folds toward the viewer in front view)
 *   sw        shoulder width scale in front view (< 1 shows the chest turned away)
 *   h / hr    head angle (absolute) or offset from the top of the spine
 *   a1, a2    arms  [upper, fore, hand?]   a1 = near / screen-left arm
 *   l1, l2    legs  [thigh, shin, foot?]   l1 = near / screen-left leg
 *   sa1.. sl2 per-segment length scales (foreshortening)
 *   dx        horizontal nudge after centring
 *   y         fixed hip height instead of resting on the floor
 *   anchor    joint that stays put while animating (default: the lowest one), e.g. 'l1a'
 *   z         draw order, e.g. ['l2', 'a2', 'torso', 'head', 'l1', 'a1']
 *   dim       parts drawn in the darker far-side colour (side view default: l2, a2)
 *   hl        highlighted muscles, see highlights()
 *   props     [{ k: 'wall' | 'chair' | 'desk' | 'seat', at: joint, ... }], placed against the
 *             finished pose: a wall touches `at`, a chair or seat sits under the hips,
 *             a desk top sits under `at`
 *
 * Joint names (for anchor and props): H hip, N neck, hc head, S1 S2 shoulders,
 * a1e elbow, a1w wrist, a1t fingertips, l1k knee, l1a ankle, l1t toes (and 2).
 */
(function () {
  'use strict';

  const L = { torso: 44, upper: 25, fore: 23, hand: 7.5, thigh: 31, shin: 30, foot: 9 };
  const R = { hip: 6.4, knee: 4.8, ankle: 3.1, heel: 3.2, toe: 2.1, sh: 4.7, elbow: 3.7, wrist: 2.7, tip: 2.2, neck: 3.9, head: 9.7 };
  const FLOOR = 150;
  const DEF = { view: 'side', t: 180, c: 0, ts: 1, sw: 1, dx: 0, a1: [8, 4], a2: [-6, -2], l1: [0, 0], l2: [0, 0] };
  const RAD = Math.PI / 180;

  const mv = (p, a, n) => [p[0] + Math.sin(a * RAD) * n, p[1] + Math.cos(a * RAD) * n];
  const ang = (p, q) => Math.atan2(q[0] - p[0], q[1] - p[1]) / RAD;
  const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const r1 = n => Math.round(n * 10) / 10;
  const pt = p => r1(p[0]) + ' ' + r1(p[1]);
  const clamp01 = u => Math.max(0, Math.min(1, u));
  const smoothstep = (a, b, x) => { const k = clamp01((x - a) / (b - a)); return k * k * (3 - 2 * k); };

  // Torso outline, sampled along the spine (0 = hip joint, 1 = base of the neck).
  // Side view: [u, front, back] half-depths. Front view: [u, half-width].
  const SIDE_PROFILE = [[-0.17, 3.6, 6.0], [-0.09, 6.0, 8.6], [0.03, 7.0, 9.2], [0.17, 7.2, 8.0], [0.33, 7.0, 6.5],
    [0.5, 7.6, 6.5], [0.67, 8.9, 7.3], [0.82, 8.6, 7.9], [0.93, 7.0, 7.4], [0.995, 4.8, 5.4], [1.04, 2.2, 2.8]];
  const FRONT_PROFILE = [[-0.16, 5.5], [-0.06, 11.6], [0.06, 12.6], [0.22, 11.4], [0.4, 9.9], [0.58, 10.7],
    [0.74, 11.9], [0.86, 13.2], [0.93, 12.8], [0.985, 8.6], [1.03, 4.0]];

  function interp(prof, u, col) {
    if (u <= prof[0][0]) return prof[0][col];
    for (let i = 1; i < prof.length; i++) {
      if (u <= prof[i][0]) {
        const a = prof[i - 1], b = prof[i];
        return a[col] + (b[col] - a[col]) * (u - a[0]) / (b[0] - a[0]);
      }
    }
    return prof[prof.length - 1][col];
  }

  // Quadratic spine from the hip (H) to the neck (N), extended in straight lines past either end.
  function spineOf(H, C, N) {
    const len = Math.hypot(N[0] - H[0], N[1] - H[1]);
    const q = u => [(1 - u) * (1 - u) * H[0] + 2 * (1 - u) * u * C[0] + u * u * N[0],
      (1 - u) * (1 - u) * H[1] + 2 * (1 - u) * u * C[1] + u * u * N[1]];
    const tan = u => {
      u = clamp01(u);
      return ang([0, 0], [(1 - u) * (C[0] - H[0]) + u * (N[0] - C[0]), (1 - u) * (C[1] - H[1]) + u * (N[1] - C[1])]);
    };
    const at = u => (u < 0 ? mv(H, tan(0), u * len) : u > 1 ? mv(N, tan(1), (u - 1) * len) : q(u));
    return { at, tan };
  }

  function limb(o, a, lens, sc, endDefault) {
    sc = sc || [];
    const s = i => (sc[i] == null ? 1 : sc[i]);
    const j = mv(o, a[0], lens[0] * s(0));
    const e = mv(j, a[1], lens[1] * s(1));
    const ea = a[2] != null ? a[2] : endDefault(a[1]);
    return { pts: [o, j, e, mv(e, ea, lens[2] * s(2))], ang: [a[0], a[1], ea], sc: [s(0), s(1), s(2)] };
  }

  // Joint positions for a pose, with the hip at the origin.
  function solve(pose) {
    const p = Object.assign({}, DEF, pose);
    const side = p.view === 'side';
    const flat = p.view === 'top' || !!p.mat;
    const flip = p.ts < 0 ? -1 : 1;
    const H = [0, 0];
    const N = mv(H, p.t, L.torso * p.ts);
    const sp = spineOf(H, mv(mid(H, N), p.t + 90, (p.c || 0) * 13), N);
    const swk = u => 1 + (p.sw - 1) * smoothstep(0.3, 0.88, u);
    // k = 1: front of the body (side view) or the screen-left side (front view); k = -1: the other side
    const nrm = (u, k) => (side ? sp.tan(u) - 90 * k : sp.tan(u) + 90 * k * flip);
    const rad = (u, k) => (side ? interp(SIDE_PROFILE, u, k > 0 ? 1 : 2) : interp(FRONT_PROFILE, u, 1) * swk(u));
    const off = (u, k, d) => mv(sp.at(u), nrm(u, k), d);

    const prof = side ? SIDE_PROFILE : FRONT_PROFILE;
    const torso = prof.map(r => off(r[0], 1, rad(r[0], 1)))
      .concat(prof.map(r => off(r[0], -1, rad(r[0], -1))).reverse());

    let S1, S2, H1, H2;
    if (side) { S1 = S2 = sp.at(0.915); H1 = H2 = H; }
    else {
      S1 = off(0.89, 1, 12 * swk(0.89)); S2 = off(0.89, -1, 12 * swk(0.89));
      H1 = off(0, 1, 5.8); H2 = off(0, -1, 5.8);
    }
    const h = p.h != null ? p.h : sp.tan(1) + (p.hr || 0);
    let hc = mv(N, h, 12.6);
    if (side) hc = mv(hc, h - 90, 1.1);

    const footSc = side ? 1 : 0.6;
    const sl = s => { s = (s || []).slice(); if (s[2] == null) s[2] = footSc; return s; };
    const F = { p, side, flat, sp, nrm, rad, off, torso, H, N, S1, S2, H1, H2, h, hc, neck: [sp.at(0.95), mv(N, h, 5.5)] };
    const LIMBS = {
      l2: [H2, [L.thigh, L.shin, L.foot], a => a + 90],
      l1: [H1, [L.thigh, L.shin, L.foot], side ? a => a + 90 : a => a - 90],
      a1: [S1, [L.upper, L.fore, L.hand], a => a],
      a2: [S2, [L.upper, L.fore, L.hand], a => a],
    };
    // Limbs given as angles first, then the ones reaching for a spot, which may be on another limb.
    const keys = Object.keys(LIMBS);
    for (const pass of [false, true]) {
      for (const k of keys) {
        const spec = p[k], ik = !Array.isArray(spec);
        if (ik !== pass) continue;
        const [o, lens, end] = LIMBS[k];
        const sc = k[0] === 'l' ? sl(ik ? spec.sc : p['s' + k]) : (ik ? spec.sc : p['s' + k]);
        F[k] = limb(o, ik ? reach(F, o, spec, lens, sc, end) : spec, lens, sc, end);
      }
    }
    return F;
  }

  // A limb given as { to, off: [dx, dy], r, a, bend, end, endRel, sc } puts its wrist or ankle on
  // joint `to` (moved by off, or by r at angle a relative to that joint's own direction), bending
  // the elbow or knee to the `bend` side (1 or -1). end is the hand or foot angle.
  function reach(F, o, spec, lens, sc, endDefault) {
    const ref = refAngle(F, spec.to);
    let T = joint(F, spec.to);
    if (spec.off) T = [T[0] + spec.off[0], T[1] + spec.off[1]];
    if (spec.r) T = mv(T, ref + (spec.a || 0), spec.r);
    sc = sc || [];
    const a = lens[0] * (sc[0] == null ? 1 : sc[0]), b = lens[1] * (sc[1] == null ? 1 : sc[1]);
    const d = Math.min(a + b - 1e-6, Math.max(Math.abs(a - b) + 1e-6, Math.hypot(T[0] - o[0], T[1] - o[1])));
    const al = Math.acos(Math.max(-1, Math.min(1, (a * a + d * d - b * b) / (2 * a * d)))) / RAD;
    const up = ang(o, T) + (spec.bend || 1) * al;
    const fore = ang(mv(o, up, a), T);
    const end = spec.end == null ? endDefault(fore) : spec.endRel ? ref + spec.end : spec.end;
    return [up, fore, end];
  }

  function joint(F, name) {
    if (name === 'H' || name === 'N' || name === 'S1' || name === 'S2' || name === 'hc') return F[name];
    const m = /^([al])([12])([a-z])$/.exec(name);
    if (!m || !F[m[1] + m[2]]) return F.H;
    const pts = F[m[1] + m[2]].pts;
    return pts[{ k: 1, e: 1, a: 2, w: 2, t: 3 }[m[3]] || 2];
  }
  // The direction a joint faces: the head's angle, the spine's, or the limb segment ending there.
  function refAngle(F, name) {
    if (name === 'hc') return F.h;
    if (name === 'H') return F.sp.tan(0);
    if (name === 'N' || name === 'S1' || name === 'S2') return F.sp.tan(1);
    const m = /^([al])([12])([a-z])$/.exec(name);
    const lb = m && F[m[1] + m[2]];
    return lb ? lb.ang[{ k: 0, e: 0, a: 1, w: 1, t: 2 }[m[3]] || 0] : 0;
  }
  const jointR = name => ({ e: R.elbow, w: R.wrist, t: R.tip, k: R.knee, a: R.ankle }[name.slice(-1)] || R.hip);

  // ───────────────── shapes

  // A rounded, tapered segment from A (radius ra) to B (radius rb). Always wound the same way.
  function capsule(A, B, ra, rb) {
    const dx = B[0] - A[0], dy = B[1] - A[1], d = Math.hypot(dx, dy);
    if (d <= Math.abs(ra - rb) + 0.01) return ra > rb ? circle(A, ra) : circle(B, rb);
    const th = Math.atan2(dy, dx), ph = Math.acos((ra - rb) / d);
    const at = (c, r, a) => [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];
    return `M${pt(at(A, ra, th + ph))}L${pt(at(B, rb, th + ph))}A${rb} ${rb} 0 0 0 ${pt(at(B, rb, th - ph))}` +
      `L${pt(at(A, ra, th - ph))}A${ra} ${ra} 0 1 0 ${pt(at(A, ra, th + ph))}Z`;
  }
  const circle = (c, r) => `M${r1(c[0] + r)} ${r1(c[1])}A${r} ${r} 0 1 0 ${r1(c[0] - r)} ${r1(c[1])}` +
    `A${r} ${r} 0 1 0 ${r1(c[0] + r)} ${r1(c[1])}Z`;

  // Closed Catmull-Rom curve through the points.
  function smooth(ps) {
    const n = ps.length;
    let d = `M${pt(ps[0])}`;
    for (let i = 0; i < n; i++) {
      const p0 = ps[(i - 1 + n) % n], p1 = ps[i], p2 = ps[(i + 1) % n], p3 = ps[(i + 2) % n];
      d += `C${pt([p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6])} ` +
        `${pt([p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6])} ${pt(p2)}`;
    }
    return d + 'Z';
  }

  // Segments of a limb as [A, B, radiusA, radiusB].
  function limbSegs(F, key) {
    const lb = F[key], [o, j, e, tip] = lb.pts, isLeg = key[0] === 'l';
    const knee = R.knee * (F.side ? 1 : 1 + 0.7 * Math.max(0, 1 - lb.sc[0]));
    const rs = isLeg ? [R.hip, knee, R.ankle] : [R.sh, R.elbow, R.wrist];
    const segs = [[o, j, rs[0], rs[1]], [j, e, rs[1], rs[2]]];
    if (isLeg && F.side) {
      const sa = lb.ang[1], fa = lb.ang[2];
      segs.push([mv(mv(e, sa, 1.2), fa, -2.4), mv(mv(e, fa, L.foot * lb.sc[2]), sa, 2.3), R.heel, R.toe]);
    } else segs.push([e, tip, rs[2], isLeg ? 2.4 : R.tip]);
    return segs;
  }

  // Wind a closed outline the same way as capsule(), so overlapping shapes in one path fill solidly.
  function ccw(ps) {
    let a = 0;
    for (let i = 0; i < ps.length; i++) { const p = ps[i], q = ps[(i + 1) % ps.length]; a += p[0] * q[1] - q[0] * p[1]; }
    return a > 0 ? ps.slice().reverse() : ps;
  }

  function geometry(F) {
    const G = {};
    for (const k of ['l1', 'l2', 'a1', 'a2']) {
      const segs = limbSegs(F, k);
      G[k] = { segs, d: segs.map(s => capsule(...s)), ext: segs.flatMap(s => [[s[0], s[2]], [s[1], s[3]]]) };
    }
    G.torso = { d: [smooth(ccw(F.torso)), capsule(F.neck[0], F.neck[1], R.neck, R.neck * 0.92)],
      ext: F.torso.map(q => [q, 0.6]).concat([[F.neck[1], R.neck]]) };
    // the pelvis, painted over the tops of the thighs so the hip joints show no seam
    const n = (F.side ? SIDE_PROFILE : FRONT_PROFILE).findIndex(r => r[0] > (F.side ? 0.34 : 0.23));
    G.pelvis = smooth(ccw(F.torso.slice(0, n).concat(F.torso.slice(F.torso.length - n))));
    G.head = { d: [circle(F.hc, R.head)], ext: [[F.hc, R.head]] };
    return G;
  }

  const allExt = G => ['l1', 'l2', 'a1', 'a2', 'torso', 'head'].flatMap(k => G[k].ext);
  const lowest = G => Math.max(...allExt(G).map(([q, r]) => q[1] + r));
  function bboxOf(ext) {
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [q, r] of ext) {
      b[0] = Math.min(b[0], q[0] - r); b[1] = Math.min(b[1], q[1] - r);
      b[2] = Math.max(b[2], q[0] + r); b[3] = Math.max(b[3], q[1] + r);
    }
    return b;
  }

  // ───────────────── highlights

  // A muscle-shaped band along a path: pos(u) the spine of it, dir(u) the side it sits on,
  // rad(u) the body's half-thickness there. It spans offsets a..b (in radii) at its widest.
  function bandD(pos, dir, rad, u0, u1, a, b) {
    const out = [], back = [], n = 10;
    for (let i = 0; i <= n; i++) {
      const v = i / n, u = u0 + (u1 - u0) * v, e = Math.pow(Math.sin(Math.PI * v), 0.55);
      const m = (a + b) / 2, hw = (b - a) / 2 * e, P = pos(u), r = rad(u), d = dir(u);
      out.push(mv(P, d, r * (m + hw)));
      if (i > 0 && i < n) back.push(mv(P, d, r * (m - hw)));
    }
    return smooth(out.concat(back.reverse()));
  }

  // Limb muscles: [limb, segment (0 upper, 1 lower, 2 hand/foot), from, to, side].
  // side 1 = front of the limb in side view, -1 = back, 0 = all round, 'in' = inner thigh in front view.
  const LIMB_MUSCLES = {
    quad: ['l', 0, 0.1, 0.92, 1], ham: ['l', 0, 0.08, 0.9, -1], adductor: ['l', 0, 0.04, 0.82, 'in'],
    calf: ['l', 1, 0.05, 0.62, -1], soleus: ['l', 1, 0.32, 0.96, -1], shin: ['l', 1, 0.08, 0.92, 1],
    biceps: ['a', 0, 0.12, 0.92, 1], triceps: ['a', 0, 0.08, 0.92, -1],
    forearm: ['a', 1, 0.06, 0.94, 0], flexors: ['a', 1, 0.06, 0.94, 1], extensors: ['a', 1, 0.06, 0.94, -1],
    palm: ['a', 2, 0, 1, 0],
  };

  // Highlight names:
  //   side view: chest abs upperback lowerback spine glute hipfront neck, lat1, hipflex1 (front of hip
  //     and thigh), delt1f / delt1b (front / rear of the shoulder)
  //   front view: chest (or chest1 for one side) side1 neck1 trap1 delt1
  //   any view: the LIMB_MUSCLES names with a limb number (ham1, calf2, biceps1 ...), or a whole
  //     segment (a1u a1l a1h l1u l1l l1f), optionally with + or - for one side of it.
  function highlights(F, G, names) {
    const out = [];
    const torso = (u0, u1, k, a = 0.08, b = 0.98) => out.push({ on: 'torso', low: u0 < 0.25,
      d: bandD(F.sp.at, u => F.nrm(u, k), u => F.rad(u, k), u0, u1, a, b) });
    const seg = (key, i, u0, u1, k, a = 0.06, b = 0.98) => {
      const [A, B, ra, rb] = G[key].segs[i], an = ang(A, B);
      if (!k) { a = -0.9; b = 0.9; }
      out.push({ on: key, d: bandD(u => [A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u],
        () => an + 90 * (k || 1), u => ra + (rb - ra) * u, u0, u1, a, b) });
    };
    const line = (A, B, r) => out.push({ on: 'torso', d: bandD(u => [A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u],
      () => ang(A, B) + 90, () => r, 0, 1, -0.95, 0.95) });
    const spot = (c, r, on) => out.push({ on: on || 'top', d: circle(c, r) });
    const front = !F.side;

    for (const name of names || []) {
      let m;
      if ((m = /^([al][12])([ulhf])([+-]?)$/.exec(name))) {
        seg(m[1], { u: 0, l: 1, h: 2, f: 2 }[m[2]], 0.06, 0.94, m[3] === '+' ? 1 : m[3] === '-' ? -1 : 0);
        continue;
      }
      if ((m = /^([a-z]+)([12])$/.exec(name)) && LIMB_MUSCLES[m[1]]) {
        const [kind, i, u0, u1, k] = LIMB_MUSCLES[m[1]], key = kind + m[2];
        seg(key, i, u0, u1, k === 'in' ? (m[2] === '1' ? 1 : -1) : k);
        continue;
      }
      const n = (m = /([12])/.exec(name)) ? +m[1] : 1, kk = n === 1 ? 1 : -1;
      const base = name.replace(/[12]/, '');
      if (!front) {
        if (base === 'chest') torso(0.58, 0.92, 1);
        else if (base === 'abs') torso(0.1, 0.56, 1);
        else if (base === 'upperback') torso(0.5, 0.97, -1);
        else if (base === 'lowerback') torso(0.04, 0.48, -1);
        else if (base === 'spine') torso(0.03, 0.98, -1);
        else if (base === 'lat') { torso(0.3, 0.9, -1); seg('a' + n, 0, 0, 0.38, -1); }
        else if (base === 'glute') torso(-0.17, 0.2, -1, 0.1, 1);
        else if (base === 'hipfront') torso(-0.12, 0.24, 1);
        else if (base === 'hipflex') { torso(-0.12, 0.24, 1); seg('l' + n, 0, 0, 0.45, 1); }
        else if (base === 'neck') {
          const [A, B] = F.neck;
          out.push({ on: 'torso', d: bandD(u => [A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u],
            () => ang(A, B) + 90, () => R.neck, -0.25, 1.25, 0.05, 1) });
          torso(0.86, 1.03, -1);
        } else if (base === 'deltf' || base === 'deltb') spot(mv(F.S1, F.sp.tan(0.9) + (base === 'deltf' ? -90 : 90), 3.2), 3.6);
      } else {
        if (base === 'chest') {
          // chest1 / chest2 mark one side only, for stretches done a side at a time
          if (!m || n === 1) torso(0.6, 0.86, 1, 0.12, 0.85);
          if (!m || n === 2) torso(0.6, 0.86, -1, 0.12, 0.85);
        }
        else if (base === 'side') torso(0.14, 0.88, kk);
        else if (base === 'neck') {
          const [A, B] = F.neck;
          out.push({ on: 'torso', d: bandD(u => [A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u],
            () => ang(A, B) + 90 * kk, () => R.neck, -0.2, 1.2, 0.05, 1) });
          line(F.off(1.0, kk, 3.6), F.off(0.9, kk, 9.4), 3.2);
        } else if (base === 'trap') line(F.off(1.0, kk, 3.6), F.off(0.9, kk, 9.4), 3.2);
        else if (base === 'delt') spot(n === 1 ? F.S1 : F.S2, 4.2);
        else if (base === 'abs') torso(0.12, 0.6, 1, -0.55, 0.55);
      }
    }
    return out;
  }

  // ───────────────── props

  function placeProps(F, G, list) {
    // the lowest point under a joint: the seat of the pelvis, or the bottom of a hand or foot
    const under = name => {
      if (name === 'H') return Math.max(...F.torso.map(q => q[1]));
      const m = /^([al][12])([wta])$/.exec(name);
      if (m) { const [A, B, ra, rb] = G[m[1]].segs[2]; return Math.max(A[1] + ra, B[1] + rb); }
      return joint(F, name)[1] + jointR(name);
    };
    return (list || []).map(pr => {
      const q = Object.assign({ dx: 0, dy: 0 }, pr), at = pr.at || 'H';
      const J = joint(F, at);
      if (q.k === 'wall') q.x = J[0] + (q.side || 1) * (pr.at ? jointR(at) : 0) + q.dx;
      else { q.x = J[0] + q.dx; q.y = under(at) + q.dy; }
      if (q.k === 'seat') q.yf = Math.max(F.l1.pts[1][1], F.l2.pts[1][1]) + R.knee * 0.6 + q.dy;
      return q;
    });
  }

  // Bounding box of a placed prop, in the same coordinates as the prop.
  function propBox(q, top) {
    if (q.k === 'wall') { const s = q.side || 1; return [Math.min(q.x, q.x + s * 6), top, Math.max(q.x, q.x + s * 6), FLOOR]; }
    if (q.k === 'chair') {
      const w = q.w || 34, fr = q.front == null ? 17 : q.front, back = q.back || -1;
      const x0 = back < 0 ? q.x - (w - fr) : q.x - fr, x1 = x0 + w;
      return [x0, q.y - (q.bh == null ? 34 : q.bh), x1, FLOOR];
    }
    if (q.k === 'seat') { const w = q.w || 48; return [q.x - w / 2, q.y - (q.bh || 0), q.x + w / 2, FLOOR]; }
    if (q.k === 'desk') { const w = q.w || 56, x0 = q.x - (q.side === -1 ? w - 10 : 10); return [x0, q.y, x0 + w, FLOOR]; }
    return [q.x || 0, q.y || 0, q.x || 0, q.y || 0];
  }

  function propSVG(q, tx, ty, top) {
    const b = propBox(q, top - ty), x0 = b[0] + tx, x1 = b[2] + tx, y = (q.y || 0) + ty;
    const rect = (x, yy, w, h, rr) => `<rect x="${r1(x)}" y="${r1(yy)}" width="${r1(w)}" height="${r1(Math.max(0, h))}" rx="${rr}" class="fg-prop"/>`;
    if (q.k === 'wall') return rect(x0, b[1] + ty, x1 - x0, FLOOR - b[1] - ty, 1.5);
    if (q.k === 'chair') {
      const back = q.back || -1, bh = q.bh == null ? 34 : q.bh, bx = back < 0 ? x0 : x1 - 4;
      return rect(x0 + 2, y + 2, 3.2, FLOOR - y - 2, 1) + rect(x1 - 5.2, y + 2, 3.2, FLOOR - y - 2, 1) +
        (bh ? rect(bx, y - bh, 4, bh + 2, 2) : '') + rect(x0, y, x1 - x0, 4.5, 2);
    }
    if (q.k === 'seat') {
      // seen from the front and a little above: the top of the seat shows under the thighs,
      // running from the backrest (narrower, further away) to the front edge under the knees
      const cx = (x0 + x1) / 2, hf = (x1 - x0) / 2, hb = hf * 0.8, bh = q.bh || 0;
      const yb = y - 4, yf = Math.max(y + 4, (q.yf == null ? y + 10 : q.yf + ty));
      const top = `<path d="M${r1(cx - hb)} ${r1(yb)}H${r1(cx + hb)}L${r1(cx + hf)} ${r1(yf)}H${r1(cx - hf)}Z" class="fg-prop-top"/>`;
      return (bh ? rect(cx - hb + 2, yb - bh, 2 * hb - 4, bh + 2, 3) : '') +
        rect(cx - hb + 1.5, yb, 2.6, FLOOR - 6 - yb, 1) + rect(cx + hb - 4.1, yb, 2.6, FLOOR - 6 - yb, 1) +
        top + rect(cx - hf, yf, 2 * hf, 5, 1.5) +
        rect(cx - hf + 1, yf + 3, 3.4, FLOOR - yf - 3, 1) + rect(cx + hf - 4.4, yf + 3, 3.4, FLOOR - yf - 3, 1);
    }
    if (q.k === 'desk') {
      return rect(x0 + 4, y + 2, 3.2, FLOOR - y - 2, 1) + rect(x1 - 7.2, y + 2, 3.2, FLOOR - y - 2, 1) + rect(x0, y, x1 - x0, 4.5, 2);
    }
    return '';
  }

  // ───────────────── layout

  // Where the finished pose sits in the 200 x 160 frame. Animation frames keep `anchor`
  // where it is here, so planted feet, knees or hands don't slide.
  function layout(pose) {
    const F = solve(pose), G = geometry(F);
    const props = placeProps(F, G, F.p.props);
    const fb = bboxOf(allExt(G));
    const top = fb[1] - 10;
    const bb = props.reduce((b, q) => {
      const pb = propBox(q, top);
      return [Math.min(b[0], pb[0]), b[1], Math.max(b[2], pb[2]), b[3]];
    }, fb.slice());
    const tx = 100 - (bb[0] + bb[2]) / 2 + F.p.dx;
    const ty = F.flat ? 80 - (fb[1] + fb[3]) / 2 : F.p.y != null ? F.p.y : FLOOR - lowest(G);
    let anchor = F.p.anchor;
    if (!anchor) {
      const cands = F.flat ? ['H'] : ['l1a', 'l2a', 'l1k', 'l2k', 'H', 'a1w', 'a2w'];
      let best = -Infinity;
      for (const c of cands) { const y = joint(F, c)[1] + jointR(c); if (y > best + 1.5) { best = y; anchor = c; } }
    }
    const J = joint(F, anchor);
    return { F, G, props, tx, ty, top: top + ty, anchor, A: [J[0] + tx, J[1] + ty], mat: F.flat ? [fb[0] + tx - 12, fb[1] + ty - 12, fb[2] + tx + 12, fb[3] + ty + 12] : null };
  }

  // Place a (possibly in-between) pose against the finished layout.
  function place(lay, pose) {
    if (pose === lay.pose) return lay;
    const F = solve(pose), G = geometry(F);
    const J = joint(F, lay.anchor);
    const ty = lay.F.flat ? lay.A[1] - J[1] : F.p.y != null ? F.p.y : FLOOR - lowest(G);
    return { F, G, tx: lay.A[0] - J[0], ty };
  }

  function render(lay, fr) {
    const { F, G, tx, ty } = fr;
    const p = F.p;
    let s = '';
    if (lay.mat) {
      const m = lay.mat;
      s += `<rect x="${r1(m[0])}" y="${r1(m[1])}" width="${r1(m[2] - m[0])}" height="${r1(m[3] - m[1])}" rx="14" class="fg-mat"/>`;
    }
    s += lay.props.map(q => propSVG(q, lay.tx, lay.ty, lay.top)).join('');
    if (!lay.mat) s += `<path d="M-400 ${FLOOR + 1}H600" class="fg-floor" stroke-width="2"/>`;

    const order = p.z || (F.side ? ['l2', 'a2', 'torso', 'head', 'l1', 'a1'] : ['torso', 'l2', 'l1', 'head', 'a2', 'a1']);
    const dim = new Set(p.dim || (F.side ? ['l2', 'a2'] : []));
    const hls = highlights(F, G, p.hl);
    const glow = h => `<path d="${h.d}" class="fg-glow"/>`;
    const hl = h => `<path d="${h.d}" class="fg-hl"/>`;
    // Thighs drawn over the torso get the pelvis painted back over their tops, and anything
    // highlighted around the hips waits until after that.
    const lastLeg = order.indexOf('l1') > order.indexOf('l2') ? 'l1' : 'l2';
    const pelvisAfter = !dim.has(lastLeg) && order.indexOf(lastLeg) > order.indexOf('torso') ? lastLeg : null;
    const late = h => pelvisAfter && h.on === 'torso' && h.low;
    let body = '';
    const part = (d, cls) => `<path d="${d}" class="fg-ol"/><path d="${d}" class="${cls}"/>`;
    for (const k of order) {
      const cls = dim.has(k) ? 'fg-d' : 'fg-b';
      // a thigh pointing at the viewer (sitting, seen from the front) is drawn over its shin,
      // so the knee shows as coming forward
      if (!F.side && k[0] === 'l' && F[k].sc[0] < 0.7) body += part(G[k].d[1] + G[k].d[2], cls) + part(G[k].d[0], cls);
      else body += part(G[k].d.join(''), cls);
      if (k === 'head' && F.side && p.face !== false) {
        // a small nose shows which way the face points
        const c = F.hc, na = F.h - 104;
        body += `<path d="M${pt(mv(c, na - 16, R.head - 0.8))}Q${pt(mv(c, na - 2, R.head + 3.4))} ${pt(mv(c, na + 14, R.head - 0.8))}Z" class="${dim.has(k) ? 'fg-d' : 'fg-b'}"/>`;
      }
      if (k === pelvisAfter) {
        body += `<path d="${G.pelvis}" class="fg-b"/>`;
        for (const h of hls) if (late(h)) body += glow(h) + hl(h);
      }
      for (const h of hls) if (h.on === k && !late(h)) body += glow(h) + hl(h);
    }
    for (const h of hls) if (h.on === 'top') body += glow(h) + hl(h);
    return s + `<g transform="translate(${r1(tx)} ${r1(ty)})">${body}</g>`;
  }

  function lerpVal(va, vb, k) {
    if (typeof vb === 'number' && typeof va === 'number') return va + (vb - va) * k;
    if (Array.isArray(vb) && Array.isArray(va)) return vb.map((v, i) => lerpVal(va[i], v, k));
    if (vb && va && typeof vb === 'object' && typeof va === 'object' && vb.to === va.to) {
      const o = Object.assign({}, vb);
      for (const key in vb) o[key] = lerpVal(va[key], vb[key], k);
      return o;
    }
    return vb;
  }
  const lerpPose = (a, b, k) => lerpVal(a, b, k);

  // Box around the figure (and its props) for a layout or frame, in frame coordinates.
  function boxOf(lay, fr) {
    const b = bboxOf(allExt(fr.G));
    const out = [b[0] + fr.tx, b[1] + fr.ty, b[2] + fr.tx, b[3] + fr.ty];
    for (const q of lay.props) {
      const pb = propBox(q, lay.top - lay.ty);
      out[0] = Math.min(out[0], pb[0] + lay.tx); out[2] = Math.max(out[2], pb[2] + lay.tx);
    }
    if (lay.mat) return [lay.mat[0] - 2, lay.mat[1] - 2, lay.mat[2] + 2, lay.mat[3] + 2];
    out[3] = Math.max(out[3], FLOOR + 2);
    return out;
  }

  // A viewBox around `box` with the given aspect ratio, at least `minW` wide.
  function frame(box, pad, aspect, minW) {
    let x0 = box[0] - pad, x1 = box[2] + pad, y0 = box[1] - pad, y1 = box[3] + pad * 0.4;
    let w = Math.max(x1 - x0, minW || 0), h = y1 - y0;
    const need = y1 - y0;
    if (w / h < aspect) w = h * aspect; else h = w / aspect;
    // short figures (lying, kneeling) sit a little below centre, nearer the floor
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2 - (h - need) * 0.15;
    return [cx - w / 2, cy - h / 2, w, h];
  }

  function wrap(inner, mirror, cls, vb) {
    const g = mirror ? `<g transform="translate(200 0) scale(-1 1)">` : '<g>';
    return `<svg class="fg ${cls || ''}" viewBox="${vb || '0 0 200 160'}" aria-hidden="true">${g}${inner}</g></svg>`;
  }
  const mirrorBox = (b, mirror) => (mirror ? [200 - b[0] - b[2], b[1], b[2], b[3]] : b).map(r1).join(' ');

  function svg(pose, opts) {
    opts = opts || {};
    const lay = layout(pose);
    const vb = opts.fit ? mirrorBox(frame(boxOf(lay, lay), opts.pad == null ? 7 : opts.pad, 1.25), opts.mirror) : null;
    return wrap(render(lay, lay), opts.mirror, opts.cls, vb);
  }

  const draw = pose => { const lay = layout(pose); return render(lay, lay); };

  // Ease into the stretch, hold, ease out — like breathing into it.
  function cycle(u) {
    u = u % 1;
    const ease = x => 0.5 - 0.5 * Math.cos(Math.PI * x);
    if (u < 0.35) return ease(u / 0.35);
    if (u < 0.75) return 1;
    return 1 - ease((u - 0.75) / 0.25);
  }

  const reduceMotion = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Renders an animated figure into `el`, framed around both ends of the movement. Returns a controller.
  function mount(el, stretch, opts) {
    opts = opts || {};
    let mirror = !!opts.mirror, raf = 0, running = true;
    const pose = stretch.pose;
    const from = stretch.from ? Object.assign({}, pose, stretch.from) : null;
    const dur = stretch.dur || 6500;
    const t0 = performance.now();
    const lay = layout(pose);
    lay.pose = pose;
    let box = boxOf(lay, lay);
    if (from) {
      const b = boxOf(lay, place(lay, from));
      box = [Math.min(box[0], b[0]), Math.min(box[1], b[1]), Math.max(box[2], b[2]), Math.max(box[3], b[3])];
    }
    const vb = frame(box, 10, opts.aspect || 1.25, 150);
    el.innerHTML = wrap('', mirror, opts.cls, mirrorBox(vb, mirror));
    const svgEl = () => el.querySelector('svg');

    function paint(k) {
      const s = svgEl(); if (!s) return;
      s.setAttribute('viewBox', mirrorBox(vb, mirror));
      const g = s.firstElementChild;
      g.setAttribute('transform', mirror ? 'translate(200 0) scale(-1 1)' : '');
      g.innerHTML = render(lay, from && k < 1 ? place(lay, lerpPose(from, pose, k)) : lay);
    }
    function tick(now) {
      if (!running) return;
      paint(cycle((now - t0) / dur));
      raf = requestAnimationFrame(tick);
    }
    if (from && opts.animate !== false && !reduceMotion()) raf = requestAnimationFrame(tick);
    else paint(1);

    return {
      setMirror(m) { mirror = !!m; if (!raf) paint(1); },
      stop() { running = false; cancelAnimationFrame(raf); },
    };
  }

  // Joint positions in frame coordinates, for checking poses while editing them.
  function joints(pose) {
    const lay = layout(pose), F = lay.F, o = {};
    const add = (k, q) => { o[k] = [r1(q[0] + lay.tx), r1(q[1] + lay.ty)]; };
    ['H', 'N', 'S1', 'S2', 'hc'].forEach(k => add(k, F[k]));
    for (const k of ['a1', 'a2', 'l1', 'l2']) {
      const n = k[0] === 'a' ? ['e', 'w', 't'] : ['k', 'a', 't'];
      F[k].pts.slice(1).forEach((q, i) => add(k + n[i], q));
    }
    return o;
  }

  // How far each part's lowest point sits above the floor, for checking that the right
  // feet, knees and hands touch down.
  function clearance(pose) {
    const lay = layout(pose), o = {};
    const up = y => r1(FLOOR - (y + lay.ty));
    for (const k of ['l1', 'l2', 'a1', 'a2']) o[k] = lay.G[k].segs.map(([A, B, ra, rb]) => up(Math.max(A[1] + ra, B[1] + rb)));
    o.torso = up(Math.max(...lay.F.torso.map(q => q[1])));
    o.head = up(lay.F.hc[1] + R.head);
    return o;
  }

  window.Figure = { svg, mount, draw, solve, joints, clearance, FLOOR };
})();
