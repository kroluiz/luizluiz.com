// Standard Gamepad layout. Positive weight moves the hips forward.
export function axis(value, deadzone = .12) {
  const amount = Math.min(1, Math.max(0, (Math.abs(value) - deadzone)/(1-deadzone)))
  return Math.sign(value) * amount * (.65 + .35 * amount)
}

export function sample(keys, pad, deadzone) {
  const key = (...codes) => codes.some(code => keys.has(code))
  const stick = i => axis(pad?.axes[i] || 0, deadzone)
  const button = i => !!pad?.buttons[i]?.pressed
  const pressure = i => Math.max(0, ((pad?.buttons[i]?.value || 0) - .025)/.975)
  const both = key('KeyS','ArrowDown','Space')
  const front = both || key('KeyQ') ? 1 : pressure(6)
  const rear = both || key('KeyE') ? 1 : pressure(7)
  const brake = Math.max(front,rear)
  const sprint = button(2) || key('ShiftLeft','ShiftRight')
  return {
    steer: key('KeyD','ArrowRight') - key('KeyA','ArrowLeft') || stick(0),
    weight: key('KeyI') - key('KeyK') || -stick(1),
    lean: key('KeyL') - key('KeyJ') || stick(2),
    compression: key('KeyU') - key('KeyO') || stick(3),
    front, rear, brake, sprint,
    pedal: !brake && (sprint || button(0) || key('KeyW','ArrowUp'))
  }
}

export function riderStep(state, input, dt) {
  const response = 1 - Math.exp(-dt * 9)
  for (const axis of ['weight','lean','compression']) {
    const before = state[axis] ?? 0
    state[axis] = before + response * ((input[axis] || 0) - before)
    if (axis === 'compression') {
      // A moving rider unloads then reloads the suspension. Holding still adds no force.
      const velocity = (state[axis] - before)/dt
      state.push = Math.max(-3, Math.min(3, -.14*(velocity-(state.velocity || 0))/dt))
      state.velocity = velocity
    }
  }
}

export function controls() {
  let previous = [], index = null, visible = false, zone = .12
  const hud = document.createElement('div')
  hud.style.cssText = 'position:fixed;bottom:12px;left:12px;z-index:9999;background:#081419ed;color:white;padding:12px;border-radius:6px;font:13px/1.55 monospace;white-space:pre;pointer-events:none'
  hud.hidden = true
  document.body.append(hud)
  window.addEventListener('keydown', e => {
    if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.target.closest?.('input,textarea,dialog')) return
    if (e.code === 'KeyH') hud.hidden = !(visible = !visible)
    if (visible && ['BracketLeft','BracketRight'].includes(e.code))
      zone = Math.min(.35, Math.max(.02, zone + (e.code === 'BracketRight' ? .01 : -.01)))
  })
  return {clear(){}, poll(keys, bike, enabled, menu, pause, reset) {
    let devices = []
    try { devices = navigator.getGamepads?.() || [] } catch { /* Keyboard-only browser context */ }
    const pads = Array.from(devices).filter(p => p?.connected && p.mapping === 'standard')
    const pad = pads.find(p => p.index === index) || pads[0]
    const input = sample(keys, pad, zone)
    const pressed = pad?.buttons.map(b => b.pressed) || []
    const edge = i => pressed[i] && !previous[i]
    if (enabled) {
      if (index !== null && pad?.index !== index) pause(true)
      else if (edge(9)) pause(false)
      else if (edge(3)) reset()
      else if (edge(0)) menu()
    }
    previous = pressed
    index = pad?.index ?? null
    if (visible) {
      const pct = x => String(Math.round((x || 0)*100)).padStart(4)
      hud.textContent = [
        (pad ? 'GAMEPAD' : 'KEYBOARD') + '   [ ] deadzone '+pct(zone)+'%   H hide',
        'Steer '+pct(input.steer)+'   Forward '+pct(input.weight),
        'Lean  '+pct(input.lean)+'   Compress'+pct(input.compression),
        'Brake F/R '+pct(input.front)+' / '+pct(input.rear)+' %',
        'Load  F/R '+pct(bike?.frontLoad)+' / '+pct(bike?.rearLoad)+' %',
        'Skid  F/R '+pct(bike?.frontSkid)+' / '+pct(bike?.rearSkid)+' %',
        input.brake ? 'BRAKING' : input.sprint ? 'SPRINT' : input.pedal ? 'PEDAL' : 'COAST'
      ].join('\n')
    }
    return input
  }}
}
