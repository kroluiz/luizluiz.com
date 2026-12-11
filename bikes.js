// Wireframe BMX and downhill bikes with stick riders, rolling across the background and throwing tricks:
// bunny hops, 360s, barspins, suicide no-handers, manuals (BMX) and whips (downhill), plus backflips and
// corked 360s/720s off bigger jumps.
// For the big tricks a dirt jump appears just ahead of the rider, they launch off it, and it fades away soon after.
// If the page's text is in a rider's way, a jump appears that sends them right over it.
// Sometimes a rider gets an S-shaped pair of berms to carve instead. Jumps and berms are drawn out along the
// rider's path just ahead of them, then fade away.
// Click a rider to make them chase your cursor; click again to let them go.
// No libraries: the same hand-made 3D as cars.js (rotate points, squash onto a tilted "ground").
(() => {
  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;   // no riders then (the settings bike viewer still works)

  // camera angle: how much the ground is squashed on screen (lower = more from the side, higher = more from above).
  // Drag up/down on any empty part of the page to tilt it (TILT_MIN..TILT_MAX), sideways (or Q/E) to turn it all the way round.
  // The page's text (.world) tilts and turns with it, lying on the ground.
  const TILT_BASE = 0.6, TILT_MIN = .35, TILT_MAX = .9;
  let TILT = TILT_BASE;
  // camera turn (sideways drag), radians, around the middle of the screen
  const TURN_SPEED = 1.4;                // radians/s when turning with Q/E
  let YAW = 0;
  // camera position: how far it has moved over the ground from the start (WASD / arrow keys)
  let CAMX = 0, CAMY = 0;
  const PAN_SPEED = 520;                 // px/s over the ground; hold Shift for double
  const GRID = 90;                       // ground grid spacing in px, for orientation
  let UP = Math.sqrt(1 - TILT * TILT);   // how much height shows on screen
  const RIDE_SCALE = 1;                   // size of the whole ride (riders, jumps, speeds); 1 = original, independent of the page's --ui-scale
  const SCALE = 15;                       // pixels per model unit (a rider is ~3.4 units tall)
  const MAX_BIKES = 4;
  const SPAWN_MIN = 2, SPAWN_MAX = 8;    // seconds between new riders
  const DOWN = Math.PI / 2;               // the screen is a slope: riders always head down it
  const GRAVITY = 300;                    // px/s² pulling down the slope: the straighter down, the faster
  const DRAG = .9;                        // slows riders back toward their pedaling speed
  const MAX_V = 520;                      // top speed, px/s
  const BERM_PUMP = .1;                   // speed gained pumping through each berm (20%)
  const TRICK_MIN = 1.2, TRICK_MAX = 3;   // seconds of riding between tricks
  // dirt jumps are randomized: lip height, ramp length and half width (px) are picked between these
  const JUMP_H = [12, 26], RAMP = [28, 58], JUMP_W = [11, 21];
  const rand = ([a, b]) => a + Math.random() * (b - a);
  const DIRT = '#8a6a3a';
  const BERM_CHANCE = .3;      // share of planned tricks that are an S of berms instead
  const REVEAL = 2;          // jumps and berms are drawn out this many times faster than the rider moves

  const green = getComputedStyle(document.documentElement).getPropertyValue('--green').trim() || '#6FA300';
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:0;pointer-events:none';   // over the text, under the popups
  document.body.prepend(canvas);
  const ctx = canvas.getContext('2d');
  let W, H, K = 1;
  const resize = () => {
    const dpr = devicePixelRatio || 1;
    // the whole ride is drawn K times bigger (RIDE_SCALE); everything inside works in unscaled px,
    // so screen and mouse positions get divided by K
    K = RIDE_SCALE;
    W = innerWidth / K; H = innerHeight / K;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr * K, 0, 0, dpr * K, 0, 0);
  };
  addEventListener('resize', resize); resize();

  // ---- small 3D helpers; points are [x forward, y up, z sideways] ----
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const len = a => Math.hypot(a[0], a[1], a[2]);
  const norm = a => mul(a, 1 / (len(a) || 1));
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const lerp = (a, b, k) => add(a, mul(sub(b, a), k));
  // rotate point p around the axis through `o` with direction `axis` by angle a (Rodrigues)
  const rotAxis = (p, o, axis, a) => {
    const k = norm(axis), v = sub(p, o), c = Math.cos(a), s = Math.sin(a);
    return add(o, add(add(mul(v, c), mul(cross(k, v), s)), mul(k, dot(k, v) * (1 - c))));
  };
  // two-bone limb (leg or arm): joint placed so both bones keep length L, bending toward `bend`
  const joint = (a, b, L, bend) => {
    const ab = sub(b, a), d = len(ab), half = Math.min(d / 2, L);
    const h = Math.sqrt(Math.max(0, L * L - half * half));
    const perp = norm(sub(bend, mul(norm(ab), dot(bend, norm(ab)))));
    return add(lerp(a, b, .5), mul(perp, h));
  };
  const smooth = t => t * t * (3 - 2 * t);
  const clamp01 = t => Math.max(0, Math.min(1, t));
  const angleDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

  // ---- bike models (side view numbers, x forward, y up, z = 0 is the bike's center plane; 1 unit ≈ 45cm) ----
  // r: wheel radius; gripZ: how far out the hands sit; hipOff: rider's hips relative to the bottom bracket
  const BIKES = {
    bmx: { r: .56, crank: .38, gripZ: .55, hipOff: [-.05, 1.49], lean: .75,
           tricks: ['hop', '360', 'barspin', 'nohander', 'manual', '360', 'barspin', 'backflip', 'backflip', 'cork360', 'cork360', 'cork720'] },
    dh:  { r: .74, crank: .38, gripZ: .72, hipOff: [-.37, 1.54], lean: .6,
           tricks: ['whip', 'nohander', 'hop', 'whip', 'manual', 'backflip', 'backflip', 'cork360', 'cork360'] },
  };
  // ---- frame geometry: the joints of each frame, side view [x, y]. Editable in settings > bike viewer > edit frame;
  // edits are saved in the browser (localStorage) and override these defaults ----
  const GEO_DEFAULTS = {
    bmx: { rear: [-1.02, 0.56], front: [0.8, 0.56], bb: [-0.32, 0.6], seatCluster: [-0.48, 1.11], seat: [-0.55, 1.3], headTop: [0.56, 1.37], headBot: [0.59, 1.21], stem: [0.64, 1.52], bar: [0.59, 2.03] },
    dh:  { rear: [-1.32, 0.74], front: [1.57, 0.74], bb: [-0.25, 0.47], junction: [-0.42, 1.42], seat: [-0.45, 1.58], headTop: [0.89, 1.65], headBot: [1.05, 1.42], downBend: [0.56, 1.09], pivot: [-0.32, 0.8], rocker: [-0.15, 1.08], rockerPivot: [-0.37, 1.21], shockEnd: [0.51, 1.08], stem: [0.89, 1.88], bar: [0.79, 2.02] },
  };
  const GEO_LABELS = { rear: 'rear axle', front: 'front axle', bb: 'bottom bracket', seatCluster: 'seat cluster', seat: 'saddle',
    headTop: 'head tube top', headBot: 'head tube bottom', stem: 'stem / bar clamp', bar: 'grips', junction: 'top tube / seat tube',
    downBend: 'down tube bend', pivot: 'main pivot', rocker: 'rocker / seatstay', rockerPivot: 'rocker pivot', shockEnd: 'shock mount' };
  // tubes between joints, for drawing the editor's side view
  const GEO_TUBES = {
    bmx: [['rear', 'bb'], ['rear', 'seatCluster'], ['bb', 'seatCluster'], ['seatCluster', 'headTop'], ['bb', 'headBot'], ['headTop', 'headBot'],
          ['seatCluster', 'seat'], ['headBot', 'front'], ['headTop', 'stem'], ['stem', 'bar']],
    dh:  [['rear', 'pivot'], ['rear', 'rocker'], ['rocker', 'rockerPivot'], ['rocker', 'shockEnd'], ['bb', 'downBend'], ['downBend', 'headBot'],
          ['bb', 'junction'], ['junction', 'headTop'], ['junction', 'seat'], ['headTop', 'headBot'], ['headBot', 'front'], ['headTop', 'stem'], ['stem', 'bar']],
  };
  const GEO_KEY = 'bike-geometry';
  const copyGeo = o => JSON.parse(JSON.stringify(o));
  let savedGeo = {};
  try { savedGeo = JSON.parse(localStorage.getItem(GEO_KEY)) || {}; } catch (e) {}
  const GEO = { bmx: { ...copyGeo(GEO_DEFAULTS.bmx), ...savedGeo.bmx }, dh: { ...copyGeo(GEO_DEFAULTS.dh), ...savedGeo.dh } };
  // keep the bits the riding code reads (axles, bottom bracket, grips, hips) in step with the geometry
  const applyGeo = type => {
    const G = GEO[type], B = BIKES[type];
    G.rear[1] = G.front[1] = B.r;                       // wheels always sit on the ground
    B.rear = G.rear; B.front = G.front; B.bb = G.bb;
    B.grip = [G.bar[0], G.bar[1], B.gripZ];
    B.hips = [G.bb[0] + B.hipOff[0], G.bb[1] + B.hipOff[1]];
  };
  applyGeo('bmx'); applyGeo('dh');
  const saveGeo = () => { try { localStorage.setItem(GEO_KEY, JSON.stringify(GEO)); } catch (e) {} };
  window.bikeGeometry = {
    points: GEO, labels: GEO_LABELS, tubes: GEO_TUBES, radius: type => BIKES[type].r,
    set(type, key, [x, y]) {
      if (key === 'rear' || key === 'front') y = BIKES[type].r;   // axles only slide back and forth
      GEO[type][key] = [Math.round(x * 100) / 100, Math.round(y * 100) / 100];
      applyGeo(type); saveGeo();
    },
    reset(type) { GEO[type] = copyGeo(GEO_DEFAULTS[type]); applyGeo(type); saveGeo(); },
    export: () => JSON.stringify(GEO, null, 2),
  };
  const P3 = ([x, y], z = 0) => [x, y, z];
  // a polygon in the bike's side plane (x-y) at depth z; `bump` makes every other point stick out (tire knobs)
  const circle = (c, r, n, z = 0, phase = 0, bump = 0) => {
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = phase + i / n * Math.PI * 2, rr = r * (1 + (i % 2 ? bump : 0));
      pts.push([c[0] + Math.cos(a) * rr, c[1] + Math.sin(a) * rr, z]);
    }
    return pts.map((p, i) => [p, pts[(i + 1) % n]]);
  };
  // a tube drawn as a mirrored pair (left and right), for stays and fork legs
  const pair = (a, b, za, zb = za) => [[[a[0], a[1], za], [b[0], b[1], zb]], [[a[0], a[1], -za], [b[0], b[1], -zb]]];
  const wheel = (c, r, spin, knobby) => {
    const segs = knobby ? circle(c, r, 36, 0, spin, .05) : circle(c, r, 24);    // tire (knobs turn with the wheel)
    segs.push(...circle(c, r * .84, 24));                                         // rim
    segs.push(...circle(c, r * .1, 6, 0, spin));                                  // hub
    for (let i = 0; i < 8; i++) {                                                 // spokes, hub to rim
      const a = spin + i / 8 * Math.PI * 2, a2 = a + .35;
      segs.push([[c[0] + Math.cos(a) * r * .1, c[1] + Math.sin(a) * r * .1, 0], [c[0] + Math.cos(a2) * r * .84, c[1] + Math.sin(a2) * r * .84, 0]]);
    }
    return segs;
  };
  // a coil spring between two points, zigzagging in the side plane
  const coil = (a, b, turns, w) => {
    const d = sub(b, a), n = norm([-d[1], d[0], 0]), segs = [];
    let prev = a;
    for (let i = 1; i <= turns * 2; i++) {
      const p = add(lerp(a, b, i / (turns * 2 + 1)), mul(n, i % 2 ? w : -w));
      segs.push([prev, p]); prev = p;
    }
    segs.push([prev, b]);
    return segs;
  };

  // the bike itself: `frame` stays put, `front` turns with the bars (steering and barspins)
  const MODELS = {
    bmx: b => {
      const G = GEO.bmx, r = BIKES.bmx.r, P = k => P3(G[k]);
      const R = P('rear'), F = P('front'), BB = P('bb'), S = P('seatCluster'), HT = P('headTop'), HB = P('headBot');
      const seat = P('seat'), stem = P('stem'), bar = P('bar'), stayTop = lerp(BB, S, .9);
      const frame = [
        [S, HT], [BB, HB], [BB, S],                                              // top tube, down tube, seat tube
        [lerp(S, HT, .8), lerp(BB, HB, .82)],                                    // gusset at the head
        [HT, HB],                                                                 // head tube
        ...pair(R, BB, .09, .04), ...pair(R, stayTop, .09, .04),                 // chainstays, seatstays
        [S, add(seat, [0, -.04, 0])],                                            // seat post
        [add(seat, [.22, 0, 0]), add(seat, [-.22, .03, .13])], [add(seat, [.22, 0, 0]), add(seat, [-.22, .03, -.13])], [add(seat, [-.22, .03, .13]), add(seat, [-.22, .03, -.13])],   // saddle
        ...pair([R[0] - .02, R[1] + .04], [R[0] - .02, R[1] + .04], .08, .3), ...pair([R[0] - .02, R[1] - .04], [R[0] - .02, R[1] - .04], .08, .3),   // rear pegs
        ...circle(BB, .2, 14, -.1), ...circle(R, .08, 8, -.1),                   // chainring, rear cog
        [[BB[0], BB[1] + .2, -.1], [R[0], R[1] + .08, -.1]], [[BB[0], BB[1] - .2, -.1], [R[0], R[1] - .08, -.1]],   // chain
        ...wheel(R, r, b.wheelSpin, false),
      ];
      const crown = lerp(HB, F, .06), cross = lerp(stem, bar, .55);
      const front = [
        ...pair(crown, F, .08), [[crown[0], crown[1], .1], [crown[0], crown[1], -.1]],        // fork legs and crown
        [HT, stem],                                                                             // stem
        ...pair(stem, bar, .1, .3), ...pair(bar, bar, .3, .66),                                 // U-shaped BMX bars and grips
        [[cross[0], cross[1], .22], [cross[0], cross[1], -.22]],                                // crossbar
        ...pair([F[0] + .02, F[1] + .04], [F[0] + .02, F[1] + .04], .08, .26), ...pair([F[0] + .02, F[1] - .04], [F[0] + .02, F[1] - .04], .08, .26),   // front pegs
        ...wheel(F, r, b.wheelSpin, false),
      ];
      return { frame, front, HT, HB };
    },
    dh: b => {
      const G = GEO.dh, r = BIKES.dh.r, P = k => P3(G[k]);
      const R = P('rear'), F = P('front'), BB = P('bb'), HT = P('headTop'), HB = P('headBot'), J = P('junction'), DT = P('downBend');
      const seat = P('seat'), pivot = P('pivot'), rocker = P('rocker'), rockerPivot = P('rockerPivot'), shockEnd = P('shockEnd');
      const stem = P('stem'), bar = P('bar');
      const frame = [
        [J, HT], [BB, DT], [DT, HB], [HT, HB],                                   // top tube, bent down tube, head tube
        [BB, J], [J, add(seat, [0, -.06, 0])],                                   // seat tube, post
        [add(seat, [.2, 0, 0]), add(seat, [-.2, .02, .13])], [add(seat, [.2, 0, 0]), add(seat, [-.2, .02, -.13])], [add(seat, [-.2, .02, .13]), add(seat, [-.2, .02, -.13])],   // saddle
        ...pair(R, pivot, .1, .08), ...pair(R, rocker, .1, .08),                 // swingarm and seatstays
        ...pair(rocker, rockerPivot, .08),                                       // rocker link
        [rocker, shockEnd], ...coil(lerp(rocker, shockEnd, .2), lerp(rocker, shockEnd, .75), 5, .07),   // shock body and coil
        ...circle(BB, .16, 12, -.1), ...circle(R, .09, 8, -.1),                  // chainring, cog
        [[BB[0], BB[1] + .16, -.1], [R[0], R[1] + .09, -.1]], [[BB[0], BB[1] - .16, -.1], [R[0], R[1] - .09, -.1]],   // chain
        [[BB[0] + .05, BB[1] + .24, -.1], [BB[0] - .12, BB[1] + .2, -.1]],      // chain guide
        ...circle(R, .22, 10, .13), [[R[0] + .1, R[1] + .25, .13], [R[0] - .15, R[1] + .24, .13]],   // rear rotor + caliper
        ...wheel(R, r, b.wheelSpin, true),
      ];
      const topCrown = add(HT, [-.03, .1, 0]), lower = lerp(topCrown, F, .55);
      const front = [
        ...pair(topCrown, lower, .16), ...pair(lower, F, .18),                   // stanchions and fatter lowers
        [[topCrown[0], topCrown[1], .2], [topCrown[0], topCrown[1], -.2]], [[HB[0], HB[1], .2], [HB[0], HB[1], -.2]],   // top and bottom crowns
        [topCrown, stem],                                                         // stem
        ...pair(stem, bar, .12, .35), ...pair(bar, bar, .35, .82),               // riser bars
        ...pair(bar, add(bar, [.16, -.08, 0]), .62, .66),                        // brake levers
        ...circle(F, .22, 10, .2), [[F[0] - .05, F[1] + .26, .2], [F[0] + .18, F[1] + .17, .2]],   // front rotor + caliper
        ...wheel(F, r, b.wheelSpin, true),
      ];
      return { frame, front, HT, HB };
    },
  };

  // everything that makes up one bike + rider this frame, as 3D line segments in the bike's own space
  const buildSegments = (b, rider = true) => {
    const g = BIKES[b.type], tr = b.trick, t = tr ? tr.t / tr.dur : 0;
    const R = P3(g.rear), BB = P3(g.bb);
    const { frame, front, HT, HB } = MODELS[b.type](b);
    const segs = [...frame];
    // cranks and pedals turn with pedaling
    const pedal = (a, z) => [BB[0] + Math.cos(a) * g.crank, BB[1] + Math.sin(a) * g.crank, z];
    const pL = pedal(b.crank, .2), pR = pedal(b.crank + Math.PI, -.2);
    segs.push([[BB[0], BB[1], .12], [BB[0], BB[1], -.12]], [[BB[0], BB[1], .12], pL], [[BB[0], BB[1], -.12], pR],
              [add(pL, [-.06, 0, 0]), add(pL, [.06, 0, .12])], [add(pR, [-.06, 0, 0]), add(pR, [.06, 0, -.12])]);
    // front end turns around the head tube
    let barAngle = b.steerVis;
    if (tr && tr.name === 'barspin') barAngle += Math.PI * 2 * tr.rotate(t);
    const axis = sub(HT, HB);
    const turn = p => rotAxis(p, HB, axis, barAngle);
    for (const [p, q] of front) segs.push([turn(p), turn(q)]);
    const gripL = [g.grip[0], g.grip[1], g.grip[2]], gripR = [g.grip[0], g.grip[1], -g.grip[2]];
    if (!rider) return { segs, head: null, R };
    // --- rider ---
    // off-the-bars amount for barspins (hands up in front) and no-handers (hands behind the back)
    let offBars = 0, behind = 0;
    if (tr && tr.name === 'barspin') offBars = clamp01(Math.sin(Math.PI * clamp01((t - .1) / .75)) * 2.5);
    if (tr && tr.name === 'nohander') behind = clamp01(Math.sin(Math.PI * t) * 2.2);
    const manual = tr && tr.name === 'manual' ? clamp01(Math.sin(Math.PI * t) * 2) : 0;
    const crouch = b.air > 0 ? (tr && TRICKS[tr.name].big ? .3 : .12) : 0;   // tuck for big rotations
    const hips = [g.hips[0] - manual * .3 - behind * .1, g.hips[1] - crouch, 0];
    const shoulders = add(hips, [g.lean - behind * .35 - manual * .25, .85, 0]);
    const head = add(shoulders, [.22 - behind * .1, .38, 0]);
    // feet on the pedals; cranks turn while riding on the ground
    const footL = add(pL, [0, 0, .06]), footR = add(pR, [0, 0, -.06]);
    for (const [foot, z] of [[footL, .18], [footR, -.18]]) {
      const hip = add(hips, [0, 0, z]);
      const knee = joint(hip, foot, .98, [1, .4, z * 1.5]);
      segs.push([hip, knee], [knee, foot], [foot, add(foot, [.18, 0, 0])]);
    }
    segs.push([add(hips, [0, 0, .18]), add(hips, [0, 0, -.18])], [hips, shoulders], [add(shoulders, [0, 0, .3]), add(shoulders, [0, 0, -.3])]);
    for (const [grip, z] of [[gripL, .3], [gripR, -.3]]) {
      const sh = add(shoulders, [0, 0, z]);
      let hand = turn(grip);
      if (offBars) hand = lerp(hand, add(shoulders, [.55, -.35, z * 1.6]), offBars);
      if (behind) hand = lerp(hand, add(hips, [-.5, .3, z * .25]), behind);
      const elbow = joint(sh, hand, .72, [-.6, -.2, z * 3]);
      segs.push([sh, elbow], [elbow, hand]);
    }
    return { segs, head, R };
  };

  const COM = [-.1, 1.6, 0];   // rider + bike center of mass, in bike space
  // bike space -> world [gx, gy, height px]: pitch (wheelies, take-off), spins (360s, whips), lean, then heading
  const toWorld = (b, p, pivot) => {
    let [x, y, z] = p;
    if (b.pitch) {
      const c = Math.cos(b.pitch), s = Math.sin(b.pitch), dx = x - pivot[0], dy = y - pivot[1];
      x = pivot[0] + dx * c - dy * s; y = pivot[1] + dx * s + dy * c;
    }
    // backflips and corks rotate around the rider's center of mass
    if (b.flip) {
      const c = Math.cos(b.flip), s = Math.sin(b.flip), dx = x - COM[0], dy = y - COM[1];
      x = COM[0] + dx * c - dy * s; y = COM[1] + dx * s + dy * c;
    }
    // tilted axis, half flat spin and half backflip: the spin direction varies, the flip part always goes backwards
    if (b.cork) [x, y, z] = rotAxis([x, y, z], COM, [0, .75 * b.corkDir, .65], b.cork);
    if (b.spin) { const c = Math.cos(b.spin), s = Math.sin(b.spin); [x, z] = [x * c - z * s, x * s + z * c]; }
    if (b.roll) { const c = Math.cos(b.roll), s = Math.sin(b.roll); [z, y] = [z * c - y * s, z * s + y * c]; }
    const c = Math.cos(b.heading), s = Math.sin(b.heading);
    return [b.x + (x * c - z * s) * SCALE, b.y + (x * s + z * c) * SCALE, y * SCALE + b.air];
  };
  // the ground is pinned at the middle of the screen, so tilting squashes/stretches around the center
  const GC = () => H / 2 / TILT_BASE;                         // ground y that sits at mid-screen
  const toScreen = ([gx, gy, h]) => {
    const dx = gx - W / 2 - CAMX, dy = gy - GC() - CAMY, c = Math.cos(YAW), s = Math.sin(YAW);
    return [W / 2 + dx * c - dy * s, H / 2 + (dx * s + dy * c) * TILT - h * UP];
  };
  // screen point -> ground point (undoing the tilt and turn)
  const toGround = (sx, sy) => {
    const rx = sx - W / 2, ry = (sy - H / 2) / TILT, c = Math.cos(YAW), s = Math.sin(YAW);
    return [W / 2 + CAMX + rx * c + ry * s, GC() + CAMY - rx * s + ry * c];
  };
  const groundY = sy => toGround(W / 2, sy)[1];
  // the page's text lies on the ground too: its layer gets the same tilt and turn as the riders' camera
  // (identity at the default angle). Squash back to flat, turn, squash to the current tilt.
  const world = document.querySelector('.world');
  const applyCamera = () => {
    if (world) world.style.transform = (TILT === TILT_BASE && !YAW && !CAMX && !CAMY) ? ''
      : `scaleY(${TILT}) rotate(${YAW}rad) translate(${-CAMX}px, ${-CAMY}px) scaleY(${1 / TILT_BASE})`;
  };

  // ---- tricks ----
  const TRICKS = {        // dur: seconds; air: peak height in px (0 = stays on the ground)
    hop:      { dur: .6,  air: 18 },
    '360':    { dur: 1.0, air: 32 },
    barspin:  { dur: .85, air: 26 },
    nohander: { dur: 1.0, air: 32 },
    whip:     { dur: 1.0, air: 34 },
    manual:   { dur: 1.4, air: 0 },
    // big tricks: only off big jumps (taller lip, longer ramp, more airtime)
    backflip: { dur: 1.45, air: 40, big: true },
    cork360:  { dur: 1.35, air: 40, big: true },
    cork720:  { dur: 1.7,  air: 40, big: true },
  };
  // how a rotation plays out over the airtime, randomized per trick: it starts right off the lip, builds up,
  // hits its fastest point somewhere random (early or late), then eases off and finishes just as the rider lands
  // (the longer you're rotating, the steezier).
  // Returns progress 0..1 for t (0..1 of the airtime).
  const rotationTiming = name => {
    const start = Math.random() * .04, end = .93 + Math.random() * .06;               // 0–4% after take-off .. 93–99% of the airtime
    const peak = .3 + Math.random() * .35, sharp = 1 + Math.random() * 1.8;           // where it's fastest, and how sharply
    const a = 1 + sharp * peak, c = 1 + sharp * (1 - peak);
    // speed curve shaped like u^(a-1) (1-u)^(c-1); progress is its running total, normalized
    const N = 64, cum = [0];
    for (let i = 1; i <= N; i++) { const u = (i - .5) / N; cum.push(cum[i - 1] + Math.pow(u, a - 1) * Math.pow(1 - u, c - 1)); }
    const steady = .3 + Math.random() * .2;   // part of the rotation that's even throughout, so it's turning from the lip to the landing
    return t => {
      const v = clamp01((t - start) / (end - start)), u = v * N, i = Math.floor(u);
      const shaped = i >= N ? 1 : (cum[i] + (cum[i + 1] - cum[i]) * (u - i)) / cum[N];
      return steady * v + (1 - steady) * shaped;
    };
  };
  // fly: for tricks off a dirt jump, a real projectile arc { base, vz, g, landH } (px, px/s, px/s², px)
  const startTrick = (b, name, dur = TRICKS[name].dur, fly = null) => {
    b.trick = { name, t: 0, dur, dir: Math.random() < .5 ? 1 : -1, fly, rotate: rotationTiming(name) };
  };
  const airTricks = b => BIKES[b.type].tricks.filter(n => TRICKS[n].air >= 20 && !TRICKS[n].big);   // for jumping text
  const BIG_JUMP_H = [28, 40], BIG_RAMP = [55, 80], BIG_JUMP_W = [18, 26];
  // place a dirt jump with its lip `lead` px ahead and its landing `gap` px past the lip; the trick starts at the lip.
  // from here to the landing the rider holds this line and speed, so they come down exactly on the landing
  const placeJump = (b, name, lead, gap, ramp, land, big = false) => {
    b.turn = 0;
    const dur = gap / b.v;
    const c = Math.cos(b.heading), s = Math.sin(b.heading);
    const jump = { x: b.x + c * lead, y: b.y + s * lead, heading: b.heading, gap, age: 0, life: lead / b.v + dur + 1.4,
                   reveal: -lead, revealSpeed: b.v * REVEAL,   // drawn out from the rider's position forward
                   h: rand(big ? BIG_JUMP_H : JUMP_H), ramp, w: rand(big ? BIG_JUMP_W : JUMP_W), big,
                   takeoff: big ? pick({ kicker: 1, roller: 1 }) : pick(TAKEOFFS), landing: big ? pick({ classic: 1, long: 1 }) : pick(LANDINGS), land,
                   wTake: .75 + Math.random() * .6, wLand: .8 + Math.random() * .8,   // some mounds come out wider than others
                   skew: (Math.random() - .5) * .25 };
    jumps.push(jump);
    b.pending = { name, dist: lead, jump, dur };
  };
  // jump styles, picked at random for every jump. Each mound also gets its own width.
  //   take-offs: kicker (steep, punchy lip), mellow (gentle and long), roller (S-shaped, rolls up), box (flat-topped lip)
  //   landings:  classic (soft knuckle, S run-out), long (stretched run-out), steep (short and steep),
  //              step-up (taller landing), rounded (big round knuckle)
  const TAKEOFFS = {
    kicker: { face: u => Math.pow(u, 2.6), flat: 2,  back: .35 },
    mellow: { face: u => Math.pow(u, 1.4), flat: 6,  back: .55 },
    roller: { face: u => smooth(u),        flat: 4,  back: .5 },
    box:    { face: u => Math.pow(u, 1.9), flat: 14, back: .3 },
  };
  const LANDINGS = {
    classic: { h: .92,  knuckle: 4,  run: 1.9 },
    long:    { h: .9,   knuckle: 6,  run: 2.7 },
    steep:   { h: .95,  knuckle: 2,  run: 1.25 },
    'step-up': { h: 1.25, knuckle: 8, run: 2.0 },
    rounded: { h: .85,  knuckle: 12, run: 1.7, round: true },
  };
  const pick = o => { const k = Object.keys(o); return k[Math.floor(Math.random() * k.length)]; };
  const faceY = (j, u) => j.h * TAKEOFFS[j.takeoff].face(u);   // take-off face height, u = 0 at its foot .. 1 at the lip
  const faceSlope = (j, u) => {   // rise per px of the take-off face at u
    const u0 = Math.max(0, u - .02), u1 = Math.min(1, u + .02);
    return (faceY(j, u1) - faceY(j, u0)) / ((u1 - u0) * j.ramp);
  };
  // the arc off a jump: leave the lip at the lip's own angle, and pick gravity so the rider comes down
  // exactly on the landing slope at `gap`. Steep lips throw you high, mellow ones long and low.
  const flight = (j, v, dur) => {
    const Ld = LANDINGS[j.landing], landH = j.h * Ld.h * (1 - smooth(1 / Ld.run));
    let vz = v * faceSlope(j, 1);
    let g = 2 * (j.h + vz * dur - landH) / (dur * dur);
    if (g < 300) { g = 300; vz = (landH - j.h + g * dur * dur / 2) / dur; }          // too floaty: more gravity, flatter launch
    const cap = j.big ? 160 : 110;
    if (j.h + vz * vz / (2 * g) > cap) { vz = Math.sqrt(2 * g * (cap - j.h)); g = 2 * (j.h + vz * dur - landH) / (dur * dur); }   // cap the height
    const roll = j.ramp * j.land * (Ld.run - 1);                                      // landing slope left to roll down
    return { base: j.h, vz, g, landH, roll };
  };
  // smooth side profiles of a jump's two mounds, as [distance from the lip, height] points
  const jumpProfiles = j => {
    const N = 4, R = j.ramp, h = j.h, T = TAKEOFFS[j.takeoff], Ld = LANDINGS[j.landing];
    const hl = h * Ld.h, knuckle = j.gap - R * j.land, run = R * j.land * Ld.run;
    const back = Math.max(4, Math.min(R * T.back, (knuckle - T.flat - Ld.knuckle - 4) / 2));   // short gaps: shorter backsides
    const takeoff = [], landing = [];
    for (let i = 0; i <= N; i++) takeoff.push([-R + R * i / N, faceY(j, i / N)]);
    takeoff.push([T.flat, h]);
    for (let i = 1; i <= N / 2; i++) takeoff.push([T.flat + back * i / (N / 2), h * (1 - smooth(i / (N / 2)))]);
    const kStart = knuckle - Ld.knuckle;
    for (let i = 0; i <= N / 2; i++) landing.push([kStart - back + back * i / (N / 2), hl * smooth(i / (N / 2))]);
    if (Ld.round) for (let i = 1; i < 4; i++) landing.push([kStart + Ld.knuckle * i / 4, hl * (1 + .08 * Math.sin(Math.PI * i / 4))]);   // domed top
    for (let i = 0; i <= N; i++) landing.push([knuckle + run * i / N, hl * (1 - smooth(i / N))]);
    return [{ pts: takeoff, w: j.w * j.wTake, h }, { pts: landing, w: j.w * j.wLand, h: hl }];
  };
  // pick a trick; big air tricks get a dirt jump placed ahead
  // an S of berms: a short straight lead-in, then two linked arcs turning opposite ways, each with a banked wall
  // on its outside. The rider follows the exact line, so the whole path is worked out up front.
  const planBerm = b => {
    const off = angleDiff(DOWN, b.heading);
    const d = off > .15 ? -1 : off < -.15 ? 1 : (Math.random() < .5 ? 1 : -1);   // first turn swings back across the slope
    const A = 1 + Math.random() * .5, r = 105 + Math.random() * 60;
    if (Math.abs(off + d * A) > 1.35) return false;                               // would turn back uphill
    // lead-in, first berm, a straight between them, second berm. Arcs are [direction, radius, angle]
    const segs = [{ len: 50 }, { dir: d, r, A }, { len: 70 + Math.random() * 60 }, { dir: -d, r: r * (.85 + Math.random() * .3), A }];
    // step through the path 60 times a second, speeding up through each berm (pumping), and record it all:
    // the wall geometry, plus the speed and turn the rider uses at every step to stay on the line
    const pts = [], steps = [];
    let x = b.x, y = b.y, h = b.heading, v = b.v;
    for (const sg of segs) {
      const v0 = v, arcLen = sg.r ? sg.r * sg.A : sg.len;
      for (let dist = 0; dist < arcLen; ) {
        const along = dist / arcLen;
        if (sg.r) v = v0 * (1 + BERM_PUMP * along);
        const turn = sg.r ? sg.dir * v / sg.r : 0;
        // wall on the outside of the turn, rising and falling along each arc
        pts.push({ x, y, h, out: sg.r ? -sg.dir : 0, rise: sg.r ? Math.pow(Math.sin(Math.PI * along), .7) : 0 });
        steps.push({ v, turn });
        h += turn / 60; x += Math.cos(h) * v / 60; y += Math.sin(h) * v / 60; dist += v / 60;
      }
    }
    const berm = { pts, age: 0, life: steps.length / 60 + 1.6, reveal: 0, revealSpeed: 60 * REVEAL, h: 10 + Math.random() * 6, w: 16 + Math.random() * 6 };
    berms.push(berm);
    b.berm = { steps, t: 0 };
    return true;
  };
  const planTrick = b => {
    if (!b.following && Math.random() < BERM_CHANCE && planBerm(b)) return;
    let list = BIKES[b.type].tricks;
    if (b.following) list = list.filter(n => !TRICKS[n].big);        // no flips on flat ground
    const name = list[Math.floor(Math.random() * list.length)], big = !!TRICKS[name].big;
    if (TRICKS[name].air < 20 || b.following) return startTrick(b, name);
    if (big) b.v = Math.max(b.v, 260);                                 // pump for speed before a big one
    const ramp = rand(big ? BIG_RAMP : RAMP);
    placeJump(b, name, Math.max(b.v * .6, ramp + 10), b.v * TRICKS[name].dur, ramp, .6 + Math.random() * .4, big);
  };

  // ---- jumping over the page's text ----
  // the text blocks, as rectangles on the ground (screen y unsquashed), refreshed now and then
  let textRects = [], textCheck = 0;
  const readText = () => {
    // where the text sits on the ground: read its flat layout (camera transform off for a moment)
    const saved = world ? world.style.transform : '';
    if (world) world.style.transform = '';
    textRects = [...document.querySelectorAll('.zone p, .links')].map(el => {
      const r = el.getBoundingClientRect();
      return [r.left / K, r.top / K / TILT_BASE, r.right / K, r.bottom / K / TILT_BASE];
    });
    if (world) world.style.transform = saved;
  };
  // distance along the rider's line where it enters and leaves a rectangle (or null if it misses it)
  const crossing = (b, [x0, y0, x1, y1]) => {
    const dx = Math.cos(b.heading), dy = Math.sin(b.heading);
    let tin = -Infinity, tout = Infinity;
    for (const [p, d, lo, hi] of [[b.x, dx, x0, x1], [b.y, dy, y0, y1]]) {
      if (Math.abs(d) < 1e-6) { if (p < lo || p > hi) return null; continue; }
      let a = (lo - p) / d, c = (hi - p) / d;
      if (a > c) [a, c] = [c, a];
      tin = Math.max(tin, a); tout = Math.min(tout, c);
    }
    return tin < tout && tin > 0 ? [tin, tout] : null;
  };
  const MARGIN = 14;   // clearance before and after the text
  const jumpText = b => {
    for (const rect of textRects) {
      const hit = crossing(b, rect);
      if (!hit) continue;
      const ramp = rand(RAMP), land = .6 + Math.random() * .3;
      const lead = hit[0] - MARGIN;                                  // lip just before the text
      if (lead < ramp + 10 || lead > b.v * 1.5) continue;            // too close to make it, or not yet
      // landing's top edge just past the text; thin crossings still get a proper ~0.75s of air
      const gap = Math.max(hit[1] + MARGIN + ramp * land - lead, b.v * .75);
      if (gap > MAX_V * 1.6) continue;                               // way too long to clear: skip it
      const v = Math.max(b.v, Math.min(MAX_V, gap / 1.6));           // long crossings need more speed (max ~1.6s of air)
      b.v = v;
      const list = airTricks(b);
      placeJump(b, list[Math.floor(Math.random() * list.length)], lead, gap, ramp, land);
      return true;
    }
    return false;
  };
  const updateTrick = (b, dt) => {
    b.pitch = 0; b.spin = 0; b.air = 0; b.trickRoll = 0; b.flip = 0; b.cork = 0;
    const tr = b.trick;
    if (!tr) return;
    tr.t += dt;
    const t = clamp01(tr.t / tr.dur), spec = TRICKS[tr.name];
    const f = tr.fly;
    if (f) {
      // off a jump: projectile arc, and the bike follows its angle (nose up leaving the lip, nose down into the landing)
      const ts = Math.min(tr.t, tr.dur);
      b.air = Math.max(0, f.base + f.vz * ts - f.g * ts * ts / 2);
      b.pitch = .8 * Math.atan((f.vz - f.g * ts) / b.v);
    } else {
      b.air = spec.air * 4 * t * (1 - t);                                  // flat-ground hop
      if (spec.air) b.pitch = .22 * Math.cos(Math.PI * t) * (1 - t * .5);
    }
    const rot = tr.rotate(t);
    if (tr.name === '360') b.spin = tr.dir * Math.PI * 2 * rot;
    // whip: thrown out and brought back; the moment it's furthest out moves with the timing curve
    if (tr.name === 'whip') { const w = Math.sin(Math.PI * rot); b.spin = tr.dir * .95 * w; b.trickRoll = tr.dir * .75 * w; }
    if (tr.name === 'manual') b.pitch = .38 * clamp01(Math.sin(Math.PI * t) * 2.2);
    // big rotations follow the same randomized timing curve, finishing before the landing
    if (tr.name === 'backflip') b.flip = Math.PI * 2 * rot;
    if (tr.name === 'cork360') { b.cork = Math.PI * 2 * rot; b.corkDir = tr.dir; }
    if (tr.name === 'cork720') { b.cork = Math.PI * 4 * rot; b.corkDir = tr.dir; }
    if (tr.t >= tr.dur) {
      // touch down; off a jump, keep rolling down the rest of the landing
      if (f && f.landH > 0) b.rollDown = { h: f.landH, len: f.roll, done: 0, angle: Math.atan(f.landH / Math.max(1, f.roll)) };
      b.trick = null; b.pitch = 0; b.spin = 0; b.air = 0; b.trickRoll = 0; b.flip = 0; b.cork = 0; b.nextTrick = TRICK_MIN + Math.random() * (TRICK_MAX - TRICK_MIN);
    }
  };

  // ---- riders ----
  const bikes = [];
  const skids = [];   // [x1, y1, x2, y2, age]
  const jumps = [];   // dirt jumps: lip position, heading, gap to the landing, age, life
  const berms = [];   // berm S-curves: path points with which side the wall is on
  const spawn = () => {
    // riders drop in from the uphill side of what the camera sees (whichever way it's turned), heading downhill
    const corners = [[0, 0], [W, 0], [0, H], [W, H]].map(([cx, cy]) => toGround(cx, cy));
    const xs = corners.map(p => p[0]), minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...corners.map(p => p[1]));
    const x = minX + (maxX - minX) * (.1 + Math.random() * .8), y = minY - 70;
    const dir = DOWN + (Math.random() - .5) * .9;
    const type = Math.random() < .5 ? 'bmx' : 'dh';
    bikes.push({ type, x, y, heading: dir, speed: type === 'dh' ? 120 : 100, line: (Math.random() - .5) * .6,
                 carve: .5 + Math.random() * .5,
                 v: 150, turn: 0, wob: Math.random() * 100, wheelSpin: 0, crank: 0, steerVis: 0,
                 lean: 0, roll: 0, pitch: 0, spin: 0, air: 0, trickRoll: 0, flip: 0, cork: 0, corkDir: 1, trick: null, nextTrick: .8 + Math.random(),
                 age: 0, following: false, entered: false, lastRear: null, pending: null });
  };
  let nextSpawn = 1.2;

  let mouse = null;

  // ---- tilting the camera: drag up/down on any empty part of the page ----
  const NOT_EMPTY = 'a, button, input, label, .hint, .pop, .settings, .settings-btn, .settings-backdrop, .corner';
  let tiltDrag = null, tiltDragged = false;
  // where the drag wants the camera; the real camera glides toward it every frame (smooth, not twitchy)
  const cam = { tilt: TILT_BASE, yaw: 0, x: 0, y: 0 };
  const keys = new Set();
  const setCursor = c => { document.body.style.cursor = c; };   // '' = the page's default (open hand on empty space)
  const stepCamera = dt => {
    const k = REDUCED ? 1 : Math.min(1, dt * 12);
    // WASD / arrows: move the camera over the ground, relative to how it's turned
    let mx = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
    let my = (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('arrowup') ? 1 : 0);
    // Q/E: turn the camera
    const turnKey = (keys.has('e') ? 1 : 0) - (keys.has('q') ? 1 : 0);
    if (turnKey) { cam.yaw += turnKey * TURN_SPEED * dt; showReset(true); }
    if (mx || my) {
      const n = Math.hypot(mx, my), sp = PAN_SPEED * (keys.has('shift') ? 2 : 1) * dt / n, c = Math.cos(YAW), si = Math.sin(YAW);
      mx *= sp; my *= sp / TILT * TILT_BASE;            // screen-relative: up/down covers more ground when looking from the side
      cam.x += mx * c + my * si; cam.y += -mx * si + my * c;
      showReset(true);
    }
    if (Math.abs(cam.tilt - TILT) < 1e-4 && Math.abs(cam.yaw - YAW) < 1e-4 && Math.abs(cam.x - CAMX) < .05 && Math.abs(cam.y - CAMY) < .05) {
      // settled: let the browser repaint the text crisp at its final angle
      if (world && world.style.willChange) world.style.willChange = '';
      return;
    }
    if (world) world.style.willChange = 'transform';   // moving: smooth, possibly a bit soft until it settles
    TILT += (cam.tilt - TILT) * k; YAW += (cam.yaw - YAW) * k;
    CAMX += (cam.x - CAMX) * Math.min(1, k * .8); CAMY += (cam.y - CAMY) * Math.min(1, k * .8);
    if (Math.abs(cam.tilt - TILT) < 1e-4) TILT = cam.tilt;
    if (Math.abs(cam.yaw - YAW) < 1e-4) YAW = cam.yaw;
    if (Math.abs(cam.x - CAMX) < .05) CAMX = cam.x;
    if (Math.abs(cam.y - CAMY) < .05) CAMY = cam.y;
    UP = Math.sqrt(1 - TILT * TILT);
    applyCamera();
  };
  const showReset = on => { const b = document.querySelector('.view-reset'); if (b) b.hidden = !on; };
  const resetView = () => {
    YAW = Math.atan2(Math.sin(YAW), Math.cos(YAW));   // after spinning around: take the short way back
    cam.tilt = TILT_BASE; cam.yaw = 0; cam.x = cam.y = 0; showReset(false); if (REDUCED) stepCamera(1);
  };
  const typing = e => e.target.closest('input, textarea') || !document.querySelector('.settings')?.hidden;   // settings open: keys belong to it
  addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (['w', 'a', 's', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(k)) { keys.add(k); if (k.startsWith('arrow')) e.preventDefault(); }
  });
  addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
  addEventListener('blur', () => keys.clear());
  // (the button sits further down the page than this script, so look it up when clicked)
  addEventListener('click', e => { if (e.target.closest('.view-reset')) resetView(); });
  addEventListener('dblclick', e => { if (!e.target.closest(NOT_EMPTY)) resetView(); });
  addEventListener('pointerdown', e => {
    tiltDragged = false;
    if (e.button !== 0 || e.target.closest(NOT_EMPTY)) return;
    tiltDrag = { x: e.clientX, y: e.clientY, from: cam.tilt, fromYaw: cam.yaw, moved: false };
  });
  addEventListener('pointermove', e => {
    if (!tiltDrag) return;
    const dx = e.clientX - tiltDrag.x, dy = e.clientY - tiltDrag.y;
    if (!tiltDrag.moved && Math.hypot(dx, dy) < 4) return;    // small wobbles still count as a click
    tiltDrag.moved = true;
    cam.tilt = Math.max(TILT_MIN, Math.min(TILT_MAX, tiltDrag.from + dy * .0025));   // drag down: look more from above
    cam.yaw = tiltDrag.fromYaw + dx * .004;   // drag sideways: turn (no limit)
    showReset(true);
    if (REDUCED) stepCamera(1);
    setCursor('grabbing');
  });
  const endTilt = () => {
    if (!tiltDrag) return;
    tiltDragged = tiltDrag.moved; tiltDrag = null;
    setCursor('');
  };
  addEventListener('pointerup', endTilt);
  addEventListener('pointercancel', endTilt);
  const bikeAt = (sx, sy) => bikes.find(b => {
    const [cx, cy] = toScreen([b.x, b.y, 1.6 * SCALE + b.air]);
    return Math.hypot(sx - cx, sy - cy) < 40;
  });
  addEventListener('mousemove', e => {
    mouse = toGround(e.clientX / K, e.clientY / K);
    if (!(tiltDrag && tiltDrag.moved)) setCursor(bikeAt(e.clientX / K, e.clientY / K) ? 'pointer' : '');
  });
  addEventListener('click', e => {
    if (e.target.closest('a, .pop')) return;
    if (tiltDragged) { tiltDragged = false; return; }   // that was a camera drag, not a click
    const b = bikeAt(e.clientX / K, e.clientY / K);
    if (b) { b.following = !b.following; b.age = 0; }
  });

  let last = performance.now();
  const frame = now => {
    const dt = Math.min((now - last) / 1000, .05); last = now;
    stepCamera(dt);
    if ((textCheck -= dt) <= 0) { readText(); textCheck = .5; }
    nextSpawn -= dt;
    if (nextSpawn <= 0 && bikes.length < MAX_BIKES) { spawn(); nextSpawn = SPAWN_MIN + Math.random() * (SPAWN_MAX - SPAWN_MIN); }

    for (const b of bikes) {
      b.age += dt;
      let target = b.speed, turnWant;
      if (b.following && mouse) {
        const want = Math.atan2(mouse[1] - b.y, mouse[0] - b.x);
        const dist = Math.hypot(mouse[0] - b.x, mouse[1] - b.y);
        turnWant = Math.max(-2.6, Math.min(2.6, angleDiff(b.heading, want) * 3));
        target = Math.min(280, 110 + dist * .9);
      } else {
        // carve left and right around a line down the slope, never turning back uphill
        b.wob += dt;
        const aim = DOWN + b.line + b.carve * (Math.sin(b.wob * .8) * .8 + Math.sin(b.wob * .33) * .45);
        turnWant = Math.max(-2, Math.min(2, angleDiff(b.heading, aim) * 2.2));
      }
      const locked = b.pending || b.air > 0 || b.berm;   // lined up for a jump, in the air or in berms: no free steering, no speed change
      if (b.berm) {
        // carving the berms: follow the planned arcs exactly
        const bm = b.berm, step = bm.steps[Math.floor(bm.t * 60)];
        bm.t += dt;
        if (!step) { b.berm = null; b.turn = 0; b.nextTrick = TRICK_MIN + Math.random() * (TRICK_MAX - TRICK_MIN); }
        else { b.turn = step.turn; b.v = step.v; }
      }
      else if (locked) b.turn = 0;
      else b.turn += (turnWant - b.turn) * Math.min(1, dt * 3);
      b.heading += b.turn * dt;
      if (!b.following && !b.berm) b.heading = DOWN + Math.max(-1.35, Math.min(1.35, angleDiff(DOWN, b.heading)));
      if (!locked && !b.berm) {
        // gravity: pointing straight down the slope speeds up, riding across it doesn't, uphill slows down
        const slope = Math.sin(b.heading);
        b.v += (GRAVITY * slope - DRAG * (b.v - (b.following ? target : b.speed))) * dt;
        b.v = Math.max(40, Math.min(MAX_V, b.v));
      }
      b.x += Math.cos(b.heading) * b.v * dt; b.y += Math.sin(b.heading) * b.v * dt;

      // lean into turns, front wheel follows the turn a little, wheels and cranks turn with speed
      const maxLean = b.berm ? .8 : .5;   // berms let you lay it over
      b.lean += (Math.max(-maxLean, Math.min(maxLean, -b.turn * b.v / 380)) - b.lean) * Math.min(1, dt * 4);
      b.steerVis = -b.turn * .25;   // bars point into the turn
      b.wheelSpin -= b.v * dt / (BIKES[b.type].r * SCALE);
      if (b.air === 0 && !(b.trick && b.trick.name === 'manual')) b.crank -= b.v * dt / 45;

      if (!b.trick && !b.pending && !b.berm && !b.following && jumpText(b)) {}   // text ahead: jump it
      if (!b.trick && !b.pending && !b.berm) { b.nextTrick -= dt; if (b.nextTrick <= 0) planTrick(b); }
      updateTrick(b, dt);
      if (b.rollDown && !b.trick) {
        const r = b.rollDown, k = smooth(clamp01(r.done / r.len));
        b.air = r.h * (1 - k); b.pitch = -.8 * r.angle * (1 - k);
        r.done += b.v * dt;
        if (r.done >= r.len) b.rollDown = null;
      } else b.rollDown = null;
      if (b.pending) {
        // riding up the take-off ramp, then launch at the lip
        b.pending.dist -= b.v * dt;
        const j = b.pending.jump, up = clamp01(1 - b.pending.dist / j.ramp);
        b.air = faceY(j, up); b.pitch = .8 * Math.atan(faceSlope(j, up));   // follow the ramp's curve up to the lip
        if (b.pending.dist <= 0) { startTrick(b, b.pending.name, b.pending.dur, flight(j, b.v, b.pending.dur)); b.pending = null; }
      }
      b.roll = b.lean + b.trickRoll;

      // skid marks from the rear tire on hard turns (on the ground)
      const g = BIKES[b.type];
      const rear = toScreen(toWorld(b, [g.rear[0], 0, 0], [g.rear[0], g.rear[1]]));
      if (b.air === 0 && !b.berm && Math.abs(b.turn) > 1.3) {   // berms are carved clean: no skids
        if (b.lastRear) skids.push([...b.lastRear, ...rear, 0]); b.lastRear = rear; }
      else b.lastRear = null;

      const [sx, sy] = toScreen([b.x, b.y, 0]);
      const inside = sx > -60 && sx < W + 60 && sy > -80 && sy < H + 60;
      if (inside) b.entered = true;
      b.gone = !b.following && !inside && ((b.entered && b.age > 3) || b.age > 30);   // never while on camera
    }
    for (let i = bikes.length - 1; i >= 0; i--) if (bikes[i].gone) bikes.splice(i, 1);
    if (skids.length > 800) skids.splice(0, skids.length - 800);
    for (const list of [jumps, berms]) for (let i = list.length - 1; i >= 0; i--) {
      const o = list[i];
      o.reveal += o.revealSpeed * dt;
      if ((o.age += dt) > o.life) list.splice(i, 1);
    }

    ctx.clearRect(0, 0, W, H);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // ground grid: faint lines on the ground that tilt, turn and slide with the camera, for orientation
    {
      const corners = [[0, 0], [W, 0], [0, H], [W, H]].map(([x, y]) => toGround(x, y));
      const xs = corners.map(p => p[0]), ys = corners.map(p => p[1]);
      const x0 = Math.floor(Math.min(...xs) / GRID) * GRID, x1 = Math.max(...xs), y0 = Math.floor(Math.min(...ys) / GRID) * GRID, y1 = Math.max(...ys);
      ctx.globalAlpha = .06; ctx.strokeStyle = '#000'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = x0; x <= x1; x += GRID) { ctx.moveTo(...toScreen([x, y0, 0])); ctx.lineTo(...toScreen([x, y1, 0])); }
      for (let y = y0; y <= y1; y += GRID) { ctx.moveTo(...toScreen([x0, y, 0])); ctx.lineTo(...toScreen([x1, y, 0])); }
      ctx.stroke();
    }
    // skid marks fade over 4s
    ctx.strokeStyle = '#000'; ctx.lineWidth = 1.2;
    for (let i = skids.length - 1; i >= 0; i--) {
      const s = skids[i]; s[4] += dt;
      if (s[4] > 4) { skids.splice(i, 1); continue; }
      ctx.globalAlpha = .14 * (1 - s[4] / 4);
      ctx.beginPath(); ctx.moveTo(s[0], s[1]); ctx.lineTo(s[2], s[3]); ctx.stroke();
    }
    // dirt jumps: smooth take-off and landing mounds, fading in and out
    ctx.strokeStyle = DIRT; ctx.fillStyle = DIRT; ctx.lineWidth = 1;
    for (const j of jumps) {
      const fade = Math.min(1, j.age / .25) * Math.min(1, (j.life - j.age) / .6);
      const c = Math.cos(j.heading), s = Math.sin(j.heading);
      // a point on the jump: distance along the line from the lip, sideways offset, height (skewed a little so it's not too perfect)
      const pt = (along, side, h) => { along += side * j.skew; return toScreen([j.x + c * along - s * side, j.y + s * along + c * side, h]); };
      for (const m of jumpProfiles(j)) {
        // only the part the reveal front has reached so far
        const prof = [];
        for (let i = 0; i < m.pts.length; i++) {
          const [a, y] = m.pts[i];
          if (a <= j.reveal) { prof.push(m.pts[i]); continue; }
          if (i > 0) { const [a0, y0] = m.pts[i - 1], k = (j.reveal - a0) / (a - a0); prof.push([j.reveal, y0 + (y - y0) * k]); }
          break;
        }
        if (prof.length < 2) continue;
        // packed dirt: the top is narrower than the base, so the sides slope
        const hw = y => m.w * (1 - .45 * Math.min(1, y / m.h));
        const top = side => prof.map(([a, y]) => pt(a, side * hw(y), y));
        const L = top(-1), Rt = top(1), base = side => prof.map(([a]) => pt(a, side * m.w, 0));
        // light dirt fill on the riding surface
        ctx.globalAlpha = .1 * fade;
        ctx.beginPath(); L.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](...p)); [...Rt].reverse().forEach(p => ctx.lineTo(...p)); ctx.fill();
        // outline: both top edges and the footprint
        ctx.globalAlpha = .6 * fade;
        ctx.beginPath();
        for (const line of [L, Rt, base(-1), base(1)]) line.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](...p));
        ctx.stroke();
        // ribs across the surface and down the sides, like a contour mesh
        ctx.globalAlpha = .28 * fade;
        ctx.beginPath();
        for (let i = 2; i < prof.length - 1; i += 2) {
          const bl = base(-1)[i], br = base(1)[i];
          ctx.moveTo(...bl); ctx.lineTo(...L[i]); ctx.lineTo(...Rt[i]); ctx.lineTo(...br);
        }
        ctx.stroke();
      }
    }
    // berms: a banked wall on the outside of each turn (inner foot, crest, outer foot), drawn out along the path
    for (const bm of berms) {
      const fade = Math.min(1, (bm.life - bm.age) / .6);
      const n = Math.min(bm.pts.length, Math.floor(bm.reveal));
      const foot = [], crest = [], back = [];
      for (let i = 0; i < n; i++) {
        const p = bm.pts[i];
        if (!p.out || p.rise < .02) { foot.push(null); continue; }
        const nx = -Math.sin(p.h) * p.out, ny = Math.cos(p.h) * p.out;   // sideways, toward the outside of the turn
        const at = (o, hh) => toScreen([p.x + nx * o, p.y + ny * o, hh]);
        foot.push(at(6, 0)); crest.push(at(6 + bm.w * .7, bm.h * p.rise)); back.push(at(6 + bm.w, 0));
        crest[crest.length - 1].i = back[back.length - 1].i = i;
      }
      // the walls are separate runs (one per arc); split the lines where there's no wall
      const runs = [];
      let cur = null, ci = 0;
      foot.forEach(f => { if (!f) { cur = null; return; } if (!cur) runs.push(cur = []); cur.push([f, crest[ci], back[ci]]); ci++; });
      for (const run of runs) {
        if (run.length < 2) continue;
        ctx.globalAlpha = .1 * fade; ctx.fillStyle = DIRT;
        ctx.beginPath(); run.forEach(([f], i) => ctx[i ? 'lineTo' : 'moveTo'](...f)); [...run].reverse().forEach(([, c]) => ctx.lineTo(...c)); ctx.fill();
        ctx.globalAlpha = .6 * fade; ctx.strokeStyle = DIRT;
        ctx.beginPath();
        for (const k of [0, 1, 2]) run.forEach((q, i) => ctx[i ? 'lineTo' : 'moveTo'](...q[k]));
        ctx.stroke();
        ctx.globalAlpha = .28 * fade;
        ctx.beginPath();
        for (let i = 4; i < run.length - 2; i += 6) { ctx.moveTo(...run[i][0]); ctx.lineTo(...run[i][1]); ctx.lineTo(...run[i][2]); }
        ctx.stroke();
      }
    }
    for (const b of bikes) {
      // shadow on the ground: shows how high they are in the air
      const [shx, shy] = toScreen([b.x, b.y, 0]);
      ctx.globalAlpha = .07; ctx.fillStyle = '#000';
      ctx.beginPath(); ctx.ellipse(shx, shy, 1.5 * SCALE, 1.5 * SCALE * TILT * .5, b.heading * 0, 0, Math.PI * 2); ctx.fill();
      // bike + rider
      const g = BIKES[b.type];
      const pivot = b.trick && b.trick.name === 'manual' ? g.rear : [0, .6];
      const { segs, head } = buildSegments(b);
      ctx.globalAlpha = b.following ? 1 : .65; ctx.strokeStyle = green; ctx.lineWidth = 1;
      ctx.beginPath();
      for (const [p, q] of segs) { ctx.moveTo(...toScreen(toWorld(b, p, pivot))); ctx.lineTo(...toScreen(toWorld(b, q, pivot))); }
      ctx.stroke();
      // head (a helmet for downhill riders: a visor line)
      const hc = toScreen(toWorld(b, head, pivot));
      ctx.beginPath(); ctx.arc(hc[0], hc[1], .3 * SCALE, 0, Math.PI * 2); ctx.stroke();
      if (b.type === 'dh') {
        const v1 = toScreen(toWorld(b, add(head, [.32, -.05, .2]), pivot)), v2 = toScreen(toWorld(b, add(head, [.32, -.05, -.2]), pivot));
        ctx.beginPath(); ctx.moveTo(...v1); ctx.lineTo(...v2); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    requestAnimationFrame(frame);
  };
  if (!REDUCED) requestAnimationFrame(frame);

  // ---- bike viewer for the settings panel: draws one bike on its own canvas, turned to `angle` ----
  // tilt: camera angle for this view (0 = straight from the side .. 1 = straight down); defaults to the page's
  // zoom: size multiplier; ground: where the ground sits, as a share of the canvas height
  window.bikePreview = (cv, type, angle, { rider = false, wheel = 0, tilt = TILT, zoom = 1, ground = rider ? .88 : .74 } = {}) => {
    const dpr = devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== w * dpr || cv.height !== h * dpr) { cv.width = w * dpr; cv.height = h * dpr; }
    const c2 = cv.getContext('2d');
    c2.setTransform(dpr, 0, 0, dpr, 0, 0); c2.clearRect(0, 0, w, h);
    const g = BIKES[type], S = zoom * Math.min(w / 5.4, h / (rider ? 4.6 : 3)), mid = (g.rear[0] + g.front[0]) / 2;
    const b = { type, trick: null, wheelSpin: wheel, crank: wheel * .6, steerVis: 0, air: 0 };
    const { segs, head } = buildSegments(b, rider);
    const ca = Math.cos(angle), sa = Math.sin(angle), up = Math.sqrt(1 - tilt * tilt);
    const proj = ([x, y, z]) => {
      x -= mid;
      const X = x * ca - z * sa, Z = x * sa + z * ca;
      return [w / 2 + X * S, h * ground + Z * S * tilt - y * S * up];
    };
    c2.strokeStyle = green; c2.lineWidth = 1.2; c2.lineCap = c2.lineJoin = 'round';
    // ground shadow
    c2.globalAlpha = .08; c2.fillStyle = '#000';
    c2.beginPath(); c2.ellipse(w / 2, h * ground, 1.7 * S, Math.max(1, 1.7 * S * tilt * .45), 0, 0, Math.PI * 2); c2.fill();
    c2.globalAlpha = 1; c2.beginPath();
    for (const [p, q] of segs) { c2.moveTo(...proj(p)); c2.lineTo(...proj(q)); }
    c2.stroke();
    if (head) { const hc = proj(head); c2.beginPath(); c2.arc(hc[0], hc[1], .3 * S, 0, Math.PI * 2); c2.stroke(); }
  };
})();
