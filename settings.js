// Settings panel: opened by the "settings" button at the bottom-right.
// Bike viewer: each bike model from bikes.js turning slowly on a turntable while the panel is open.
// Click a bike to open it big: drag sideways to spin it, up/down to tilt the camera; let go and it keeps spinning.
// "edit frame": a side view of the frame where each joint can be dragged, with a live 3D view next to it.
// Edits are saved in this browser; "copy geometry" copies them as JSON.
(() => {
  const btn = document.querySelector('.settings-btn:not(.view-reset)');
  const panel = document.querySelector('.settings');
  const backdrop = document.querySelector('.settings-backdrop');
  const viewer = panel.querySelector('.viewer');
  const viewers = [...viewer.querySelectorAll('canvas[data-bike]')];
  const detail = panel.querySelector('.bike-detail');
  const big = detail.querySelector('canvas');
  const back = panel.querySelector('.settings-back');
  const hint = panel.querySelector('.detail-hint');
  const listHint = panel.querySelector('h2 .hint-text');
  const riderToggle = panel.querySelector('#viewer-rider');
  const feToggle = panel.querySelector('.fe-toggle'), feReset = panel.querySelector('.fe-reset'), feCopy = panel.querySelector('.fe-copy');
  const editor = panel.querySelector('.frame-editor'), side = editor.querySelector('.fe-side'), side3d = editor.querySelector('.fe-3d');
  const status = panel.querySelector('.fe-status');
  const closeBtn = [...panel.querySelectorAll('.settings-close')].find(b => b === panel.querySelector('.settings-foot span > .settings-close:last-child'));
  let editing = false, hover = null, dragKey = null;

  let raf = 0, last = 0, t = 0;
  // the big view's state: which bike, its spin, camera tilt, spin speed (keeps going after you let go)
  let open1 = null, yaw = .6, tilt = .6, spinV = .5, dragging = false, touched = false;

  const draw = now => {
    const dt = last ? Math.min(.05, (now - last) / 1000) : 0; last = now; t += dt;
    const opts = { rider: riderToggle.checked, wheel: -t * 3 };
    if (open1 && editing) {
      drawSide();
      window.bikePreview(side3d, open1, .6 + t * .5, { ...opts, zoom: 1.25, ground: opts.rider ? .84 : .66 });
    } else if (open1) {
      if (!dragging) {
        yaw += spinV * dt;
        // after a drag, the spin slows down toward the slow turntable speed (or stops, once you've grabbed it)
        spinV += ((touched ? 0 : .5) - spinV) * Math.min(1, dt * 1.2);
      }
      window.bikePreview(big, open1, yaw, { ...opts, tilt, zoom: .72, ground: opts.rider ? .8 : .64 });
    } else {
      for (const cv of viewers) window.bikePreview(cv, cv.dataset.bike, .6 + t * .5, opts);
    }
    raf = requestAnimationFrame(draw);
  };

  // ---- frame editor ----
  const geo = () => window.bikeGeometry;
  // side view mapping: model units <-> canvas px (x right, y up), fitted to the canvas
  const view = () => {
    const w = side.clientWidth, h = side.clientHeight, S = Math.min(w / 3.9, h / 2.7);
    return { w, h, S, ox: w / 2 - .2 * S, oy: h - .3 * S };
  };
  const toPx = ([x, y], v) => [v.ox + x * v.S, v.oy - y * v.S];
  const fromPx = (px, py, v) => [(px - v.ox) / v.S, (v.oy - py) / v.S];
  const drawSide = () => {
    const dpr = devicePixelRatio || 1, v = view();
    if (side.width !== v.w * dpr || side.height !== v.h * dpr) { side.width = v.w * dpr; side.height = v.h * dpr; }
    const c = side.getContext('2d'), G = geo().points[open1], r = geo().radius(open1);
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, v.w, v.h);
    // grid every 0.25 units, ground line
    c.strokeStyle = '#e4ead9'; c.lineWidth = 1; c.beginPath();
    for (let x = -3; x <= 3; x += .25) { const [px] = toPx([x, 0], v); c.moveTo(px, 0); c.lineTo(px, v.h); }
    for (let y = -1; y <= 4; y += .25) { const [, py] = toPx([0, y], v); c.moveTo(0, py); c.lineTo(v.w, py); }
    c.stroke();
    c.strokeStyle = '#8a6a3a'; c.beginPath(); const g0 = toPx([-3, 0], v), g1 = toPx([3, 0], v); c.moveTo(...g0); c.lineTo(...g1); c.stroke();
    // wheels, dashed, for scale
    c.setLineDash([4, 4]); c.strokeStyle = '#9db86a';
    for (const k of ['rear', 'front']) { const [px, py] = toPx(G[k], v); c.beginPath(); c.arc(px, py, r * v.S, 0, Math.PI * 2); c.stroke(); }
    c.setLineDash([]);
    // tubes
    c.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--green').trim(); c.lineWidth = 3; c.lineCap = 'round';
    c.beginPath();
    for (const [a, b] of geo().tubes[open1]) { c.moveTo(...toPx(G[a], v)); c.lineTo(...toPx(G[b], v)); }
    c.stroke();
    // joints
    for (const k of Object.keys(G)) {
      const [px, py] = toPx(G[k], v), on = k === hover || k === dragKey;
      c.beginPath(); c.arc(px, py, on ? 7 : 5, 0, Math.PI * 2);
      c.fillStyle = on ? '#2E4A00' : '#fff'; c.fill(); c.lineWidth = 2; c.strokeStyle = '#2E4A00'; c.stroke();
    }
    const k = dragKey || hover;
    status.textContent = k ? `${geo().labels[k]}: ${G[k][0].toFixed(2)}, ${G[k][1].toFixed(2)}${k === 'rear' || k === 'front' ? '  (slides back and forth)' : ''}`
                           : 'drag the dots to reshape the frame. the riders on the page use it too';
  };
  const jointAt = (e) => {
    const rect = side.getBoundingClientRect(), v = view(), G = geo().points[open1];
    let best = null, bd = 14;
    for (const k of Object.keys(G)) {
      const z = rect.width / side.clientWidth;   // page zoom (--ui-scale)
      const [px, py] = toPx(G[k], v), d = Math.hypot(px - (e.clientX - rect.left) / z, py - (e.clientY - rect.top) / z);
      if (d < bd) { bd = d; best = k; }
    }
    return best;
  };
  side.addEventListener('pointerdown', e => {
    dragKey = jointAt(e);
    if (dragKey) { side.setPointerCapture(e.pointerId); side.style.cursor = 'grabbing'; }
  });
  side.addEventListener('pointermove', e => {
    if (!dragKey) { hover = jointAt(e); side.style.cursor = hover ? 'grab' : 'crosshair'; return; }
    const rect = side.getBoundingClientRect();
    const z = rect.width / side.clientWidth;
    geo().set(open1, dragKey, fromPx((e.clientX - rect.left) / z, (e.clientY - rect.top) / z, view()));
  });
  const endDrag = () => { dragKey = null; side.style.cursor = hover ? 'grab' : 'crosshair'; };
  side.addEventListener('pointerup', endDrag);
  side.addEventListener('pointercancel', endDrag);
  side.addEventListener('pointerleave', () => { if (!dragKey) hover = null; });

  const setEditing = on => {
    editing = on;
    editor.hidden = status.hidden = feReset.hidden = feCopy.hidden = !on;
    detail.hidden = hint.hidden = on;
    feToggle.textContent = on ? 'done' : 'edit frame';
  };
  feToggle.addEventListener('click', () => setEditing(!editing));
  feReset.addEventListener('click', () => { if (confirm('Reset this frame to the original shape?')) geo().reset(open1); });
  feCopy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(geo().export()); feCopy.textContent = 'copied!'; }
    catch (e) { prompt('Copy the geometry:', geo().export()); }
    setTimeout(() => { feCopy.textContent = 'copy geometry'; }, 1500);
  });

  const showDetail = type => {
    open1 = type; yaw = .6 + t * .5; tilt = .6; spinV = .5; touched = false;
    panel.classList.add('wide');
    detail.hidden = back.hidden = hint.hidden = feToggle.hidden = false; viewer.hidden = listHint.hidden = true;
  };
  const showList = () => {
    setEditing(false);
    open1 = null;
    panel.classList.remove('wide');
    detail.hidden = back.hidden = hint.hidden = feToggle.hidden = true; viewer.hidden = listHint.hidden = false;
  };
  const open = () => {
    panel.hidden = backdrop.hidden = false;
    last = 0; raf = requestAnimationFrame(draw);
  };
  const close = () => {
    panel.hidden = backdrop.hidden = true;
    showList();
    cancelAnimationFrame(raf);
  };

  for (const cv of viewers) cv.closest('figure').addEventListener('click', () => showDetail(cv.dataset.bike));
  back.addEventListener('click', showList);

  // dragging the big bike around
  let px = 0, py = 0, pt = 0;
  big.addEventListener('pointerdown', e => {
    dragging = touched = true; spinV = 0;
    px = e.clientX; py = e.clientY; pt = performance.now();
    big.setPointerCapture(e.pointerId);
  });
  big.addEventListener('pointermove', e => {
    if (!dragging) return;
    const now = performance.now(), dx = e.clientX - px, dy = e.clientY - py;
    yaw += dx * .01;
    tilt = Math.max(.05, Math.min(.98, tilt + dy * .004));
    spinV = dx * .01 / Math.max(.008, (now - pt) / 1000);   // how fast you were spinning it when you let go
    px = e.clientX; py = e.clientY; pt = now;
  });
  const release = () => {
    if (!dragging) return;
    dragging = false;
    if (performance.now() - pt > 80) spinV = 0;               // held still before letting go: no fling
    spinV = Math.max(-12, Math.min(12, spinV));
  };
  big.addEventListener('pointerup', release);
  big.addEventListener('pointercancel', release);

  btn.addEventListener('click', () => (panel.hidden ? open() : close()));
  backdrop.addEventListener('click', close);
  closeBtn.addEventListener('click', close);
  addEventListener('keydown', e => {
    if (e.key !== 'Escape' || panel.hidden) return;
    if (editing) setEditing(false); else if (open1) showList(); else close();
  });
})();
