// Wireframe low-poly cars that drift across the background now and then.
// Click a car to make it chase your cursor (it does drifty donuts around it); click it again to let it go.
// No libraries: a tiny 3D model, rotated and projected onto a 2D canvas by hand.
(() => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const TILT = 0.6;            // how much the "ground" is squashed vertically: fakes a camera looking down at an angle
  const SCALE = 16;            // pixels per model unit (a car is ~4.4 units long, so ~70px)
  const MAX_CARS = 3;
  const SPAWN_MIN = 5, SPAWN_MAX = 12;   // seconds between new cars
  const SOLID_CHANCE = .5;     // share of cars drawn solid (lines behind the body hidden); the rest are see-through wireframe

  const green = getComputedStyle(document.documentElement).getPropertyValue('--green').trim() || '#6FA300';
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:-1;pointer-events:none';
  document.body.prepend(canvas);
  const ctx = canvas.getContext('2d');
  let W, H;
  const resize = () => {
    const dpr = devicePixelRatio || 1;
    W = innerWidth; H = innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  addEventListener('resize', resize); resize();

  // ---- the car model: points are [x forward, y up, z sideways]; edges join points by index ----
  const P = [], E = [];
  const pt = (x, y, z) => P.push([x, y, z]) - 1;
  const quad = (a, b, c, d) => E.push([a, b], [b, c], [c, d], [d, a]);
  const line = (a, b) => E.push([a, b]);
  // lower body: bottom outline and beltline (hood slopes down to the nose)
  const b = [pt(2.2, .3, .9), pt(2.2, .3, -.9), pt(-2.2, .3, -.9), pt(-2.2, .3, .9)];
  const t = [pt(2.05, .8, .88), pt(2.05, .8, -.88), pt(-2.15, .95, -.9), pt(-2.15, .95, .9)];
  quad(...b); quad(...t); for (let i = 0; i < 4; i++) line(b[i], t[i]);
  // cabin: roof plus windshield and rear-window pillars down to the beltline
  const r = [pt(.35, 1.45, .7), pt(.35, 1.45, -.7), pt(-1.05, 1.47, -.7), pt(-1.05, 1.47, .7)];
  const w = [pt(.95, .86, .86), pt(.95, .86, -.86), pt(-1.65, .95, -.88), pt(-1.65, .95, .88)];
  quad(...r); for (let i = 0; i < 4; i++) line(r[i], w[i]); line(w[0], w[1]); line(w[2], w[3]);
  // rear wing: two posts and a flat blade
  const wp = [pt(-2.0, .95, .55), pt(-2.0, .95, -.55)];
  const wb = [pt(-1.9, 1.25, .95), pt(-1.9, 1.25, -.95), pt(-2.3, 1.25, -.95), pt(-2.3, 1.25, .95)];
  line(wp[0], wb[0]); line(wp[1], wb[1]); quad(...wb);
  // wheels: octagons on each corner
  const wheels = [];
  for (const [wx, wz] of [[1.35, .92], [1.35, -.92], [-1.35, .92], [-1.35, -.92]]) {
    const ring = [];
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2;
      ring.push(pt(wx + Math.cos(a) * .36, .36 + Math.sin(a) * .36, wz));
    }
    for (let i = 0; i < 8; i++) line(ring[i], ring[(i + 1) % 8]);
    wheels.push({ ring, side: Math.sign(wz) });
  }
  const rearWheels = [[-1.35, .92], [-1.35, -.92]];

  // the same model as solid faces (lists of point indices), used for solid cars.
  // the lower body and the cabin are each convex, so any of their faces turned away from the camera is hidden.
  const BODY_LEFT = [b[3], b[0], t[0], t[3]], BODY_RIGHT = [b[1], b[2], t[2], t[1]];
  const BODY = [[b[0], b[1], t[1], t[0]], [b[2], b[3], t[3], t[2]], BODY_LEFT, BODY_RIGHT, [...t], [...b]];
  const CABIN = [[...r], [w[0], w[1], r[1], r[0]], [w[2], w[3], r[3], r[2]], [w[3], w[0], r[0], r[3]], [w[1], w[2], r[2], r[1]]];
  const WING = [...wb];

  // ground coordinates (gx, gy) are screen x and "unsquashed" screen y
  const toScreen = (gx, gy) => [gx, gy * TILT];
  const UP = Math.sqrt(1 - TILT * TILT);   // how much model height shows on screen at this camera angle
  // model point -> world [gx, gy, height in px]
  const world = (car, x, y, z) => {
    // body roll: lean around the car's long axis
    const cr = Math.cos(car.roll), sr = Math.sin(car.roll);
    const z2 = z * cr - y * sr, y2 = z * sr + y * cr;
    const c = Math.cos(car.heading), s = Math.sin(car.heading);
    return [car.x + (x * c - z2 * s) * SCALE, car.y + (x * s + z2 * c) * SCALE, y2 * SCALE];
  };
  const toScreen3 = ([gx, gy, h]) => [gx, gy * TILT - h * UP];
  const project = (car, x, y, z) => toScreen3(world(car, x, y, z));

  // ---- hidden lines: which way the camera is, and whether a face points toward it ----
  const TO_CAMERA = [0, UP, TILT];                       // camera sits "below" the screen and above the ground
  const nearness = p => p[1] * UP + p[2] * TILT;         // bigger = closer to the camera
  const centerOf = (Wd, idx) => {
    const c = [0, 0, 0];
    for (const i of idx) for (let k = 0; k < 3; k++) c[k] += Wd[i][k] / idx.length;
    return c;
  };
  const facesCamera = (Wd, face, partCenter) => {
    const [a, b2, c] = face.map(i => Wd[i]);
    const u = [b2[0] - a[0], b2[1] - a[1], b2[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const fc = centerOf(Wd, face);
    // make the normal point out of the part, then check it points at the camera
    if (n[0] * (fc[0] - partCenter[0]) + n[1] * (fc[1] - partCenter[1]) + n[2] * (fc[2] - partCenter[2]) < 0) n = n.map(x => -x);
    return n[0] * TO_CAMERA[0] + n[1] * TO_CAMERA[1] + n[2] * TO_CAMERA[2] > 0;
  };
  const BODY_PTS = [...b, ...t], CABIN_PTS = [...r, ...w];
  const drawFace = (S, face, alpha) => {
    ctx.beginPath(); ctx.moveTo(...S[face[0]]);
    for (let i = 1; i < face.length; i++) ctx.lineTo(...S[face[i]]);
    ctx.closePath();
    ctx.globalAlpha = 1; ctx.fill();          // solid paper-white fill covers whatever is behind
    ctx.globalAlpha = alpha; ctx.stroke();
  };
  // painter's order: far wheels, lower body, near wheels, then cabin and wing (whichever is farther first)
  const drawSolid = (Wd, S, alpha) => {
    const bc = centerOf(Wd, BODY_PTS), cc = centerOf(Wd, CABIN_PTS);
    const nearSide = facesCamera(Wd, BODY_LEFT, bc) ? 1 : -1;
    const drawWheels = side => { for (const wh of wheels) if (wh.side === side) drawFace(S, wh.ring, alpha); };
    drawWheels(-nearSide);
    for (const f of BODY) if (facesCamera(Wd, f, bc)) drawFace(S, f, alpha);
    drawWheels(nearSide);
    const cabin = () => { for (const f of CABIN) if (facesCamera(Wd, f, cc)) drawFace(S, f, alpha); };
    const wing = () => {
      ctx.globalAlpha = alpha; ctx.beginPath();
      for (let i = 0; i < 2; i++) { ctx.moveTo(...S[wp[i]]); ctx.lineTo(...S[wb[i]]); }
      ctx.stroke();
      drawFace(S, WING, alpha);
    };
    if (nearness(centerOf(Wd, WING)) < nearness(cc)) { wing(); cabin(); } else { cabin(); wing(); }
  };

  // ---- cars ----
  const cars = [];
  const skids = [];   // tire-mark segments: [x1, y1, x2, y2, age]
  const smoke = [];   // tire smoke puffs: {x, y, vx, vy, age}
  const spawn = () => {
    const gH = H / TILT, side = Math.floor(Math.random() * 4), m = 80;
    let x, y, dir;
    if (side === 0) { x = -m;    y = gH * (.2 + Math.random() * .6); dir = 0; }
    if (side === 1) { x = W + m; y = gH * (.2 + Math.random() * .6); dir = Math.PI; }
    if (side === 2) { x = W * (.2 + Math.random() * .6); y = -m;     dir = Math.PI / 2; }
    if (side === 3) { x = W * (.2 + Math.random() * .6); y = gH + m; dir = -Math.PI / 2; }
    dir += (Math.random() - .5) * .5;
    const speed = 230 + Math.random() * 70;
    cars.push({ x, y, heading: dir, vx: Math.cos(dir) * speed, vy: Math.sin(dir) * speed, speed,
                yaw: 0, roll: 0, steer: 0, side: Math.random() < .5 ? 1 : -1, timer: .5 + Math.random() * .5,
                age: 0, following: false, entered: false, wheels: null, solid: Math.random() < SOLID_CHANCE });
  };
  let nextSpawn = 1.5;

  // cruising cars chain drift maneuvers: swing one way, then usually flick the other way, sometimes a short straight
  const nextManeuver = c => {
    if (c.age > 12) { c.steer = 0; c.timer = 99; return; }        // done showing off: straighten out and leave
    if (c.steer !== 0 && Math.random() < .7) {
      c.side = -c.side;                                           // transition: flick into the opposite drift
      c.steer = c.side * (1.3 + Math.random() * 1.0); c.timer = .7 + Math.random() * 1.0;
    } else if (c.steer !== 0) {
      c.steer = 0; c.timer = .25 + Math.random() * .5;            // brief straight
    } else {
      c.side = Math.random() < .5 ? 1 : -1;
      c.steer = c.side * (1.3 + Math.random() * 1.0); c.timer = .8 + Math.random() * 1.0;
    }
  };

  let mouse = null;
  addEventListener('mousemove', e => {
    mouse = [e.clientX, e.clientY / TILT];
    document.documentElement.style.cursor = carAt(e.clientX, e.clientY) ? 'pointer' : '';
  });
  const carAt = (sx, sy) => cars.find(c => {
    const [cx, cy] = toScreen(c.x, c.y);
    return Math.hypot(sx - cx, sy - (cy - 10)) < 45;
  });
  addEventListener('click', e => {
    if (e.target.closest('a, .pop')) return;
    const car = carAt(e.clientX, e.clientY);
    if (car) { car.following = !car.following; if (!car.following) { car.age = 0; car.timer = 0; } }
  });

  const angleDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
  const clamp = (v, m) => Math.max(-m, Math.min(m, v));

  let last = performance.now();
  const frame = now => {
    const dt = Math.min((now - last) / 1000, .05); last = now;

    nextSpawn -= dt;
    if (nextSpawn <= 0 && cars.length < MAX_CARS) { spawn(); nextSpawn = SPAWN_MIN + Math.random() * (SPAWN_MAX - SPAWN_MIN); }

    for (const c of cars) {
      c.age += dt;
      let targetSpeed = c.speed, grip;
      if (c.following && mouse) {
        // steer toward the cursor; close up it keeps turning, which makes it circle (donuts)
        const want = Math.atan2(mouse[1] - c.y, mouse[0] - c.x);
        const dist = Math.hypot(mouse[0] - c.x, mouse[1] - c.y);
        c.steer = clamp(angleDiff(c.heading, want) * 3.5, 3.2);
        targetSpeed = Math.min(340, 170 + dist * 1.1);
        grip = 1.2;
      } else {
        c.timer -= dt;
        if (c.timer <= 0) nextManeuver(c);
        grip = c.steer === 0 ? 2.2 : 1.0;    // low grip mid-drift: momentum carries the car sideways
      }
      // the car doesn't rotate instantly: its spin builds up and dies down (yaw inertia)
      c.yaw += (c.steer - c.yaw) * Math.min(1, dt * 3);
      c.heading += c.yaw * dt;
      // the direction of travel slowly swings toward where the car points: the lag between the two is the drift.
      // speed is kept separately, so sliding doesn't bleed it off and the car carries its momentum through the arc
      let dir = Math.atan2(c.vy, c.vx);
      dir += angleDiff(dir, c.heading) * Math.min(1, grip * dt);
      // counter-steer: never let the nose swing more than MAX_SLIP away from the direction of travel (no spin-outs)
      const MAX_SLIP = c.following ? 1.0 : .8;
      const a = angleDiff(dir, c.heading);
      if (Math.abs(a) > MAX_SLIP) { c.heading = dir + Math.sign(a) * MAX_SLIP; c.yaw *= .9; }
      const v = Math.hypot(c.vx, c.vy);
      const sp = v + (targetSpeed - v) * Math.min(1, dt * 1.2);
      c.vx = Math.cos(dir) * sp; c.vy = Math.sin(dir) * sp;
      c.x += c.vx * dt; c.y += c.vy * dt;

      // sideways speed: drives the body lean, smoke and tire marks
      const lat = -c.vx * Math.sin(c.heading) + c.vy * Math.cos(c.heading);
      c.roll += (clamp(-lat / 900, .14) - c.roll) * Math.min(1, dt * 5);
      const slip = Math.abs(lat) / (v || 1);
      if (slip > .3) {
        const now2 = rearWheels.map(([wx, wz]) => project(c, wx, 0, wz));
        if (c.wheels) for (let i = 0; i < 2; i++) skids.push([...c.wheels[i], ...now2[i], 0]);
        c.wheels = now2;
        for (const [sx, sy] of now2) if (Math.random() < slip * .7)
          smoke.push({ x: sx, y: sy, vx: -c.vx * .08 + (Math.random() - .5) * 20, vy: -c.vy * .08 * TILT - 10, age: 0 });
      } else c.wheels = null;

      const [sx, sy] = toScreen(c.x, c.y);
      const inside = sx > -60 && sx < W + 60 && sy > -60 && sy < H + 60;
      if (inside) c.entered = true;
      c.gone = !c.following && ((c.entered && !inside && c.age > 3) || c.age > 30);
    }
    for (let i = cars.length - 1; i >= 0; i--) if (cars[i].gone) cars.splice(i, 1);
    if (smoke.length > 400) smoke.splice(0, smoke.length - 400);
    if (skids.length > 1500) skids.splice(0, skids.length - 1500);

    ctx.clearRect(0, 0, W, H);
    // tire marks fade over 4s
    ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
    for (let i = skids.length - 1; i >= 0; i--) {
      const s = skids[i]; s[4] += dt;
      if (s[4] > 4) { skids.splice(i, 1); continue; }
      ctx.globalAlpha = .14 * (1 - s[4] / 4);
      ctx.beginPath(); ctx.moveTo(s[0], s[1]); ctx.lineTo(s[2], s[3]); ctx.stroke();
    }
    // smoke puffs grow and fade over 1.2s
    ctx.fillStyle = '#9a9a9a';
    for (let i = smoke.length - 1; i >= 0; i--) {
      const p = smoke[i]; p.age += dt;
      if (p.age > 1.2) { smoke.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      ctx.globalAlpha = .1 * (1 - p.age / 1.2);
      ctx.beginPath(); ctx.arc(p.x, p.y, 4 + p.age * 22, 0, Math.PI * 2); ctx.fill();
    }
    // cars
    ctx.strokeStyle = green; ctx.fillStyle = '#fff'; ctx.lineWidth = 1; ctx.lineJoin = 'round';
    for (const c of cars) {
      const alpha = c.following ? 1 : .6;
      const Wd = P.map(([x, y, z]) => world(c, x, y, z));
      const S = Wd.map(toScreen3);
      if (c.solid) { drawSolid(Wd, S, alpha); continue; }
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      for (const [a, b] of E) { ctx.moveTo(...S[a]); ctx.lineTo(...S[b]); }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
})();
