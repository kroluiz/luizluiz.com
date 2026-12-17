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
    weight: key('KeyI') - key('KeyK') || -stick(3),
    lean: key('KeyL') - key('KeyJ') || stick(2),
    compression: key('KeyU') - key('KeyO') || stick(1),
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
  const draw=instruments(hud)
  let last=performance.now(), rate=0
  const arrows=new Set()
  const directions=['Numpad4','Numpad6','Numpad8','Numpad2']
  window.addEventListener('keyup',e=>arrows.delete(e.code))
  window.addEventListener('blur',()=>arrows.clear())
  hud.style.transformOrigin='left bottom'
  const resizeHud=()=>hud.style.transform='scale('+Math.min(1,innerHeight/530,innerWidth/800)+')'
  resizeHud();window.addEventListener('resize',resizeHud)
  hud.hidden = true
  document.body.append(hud)
  window.addEventListener('keydown', e => {
    if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.target.closest?.('input,textarea,dialog')) return
    if(e.code==='KeyV') view.third=!view.third
    if(directions.includes(e.code)) arrows.add(e.code)
    if (e.code === 'KeyH') hud.hidden = !(visible = !visible)
    if (visible && ['BracketLeft','BracketRight'].includes(e.code))
      zone = Math.min(.35, Math.max(.02, zone + (e.code === 'BracketRight' ? .01 : -.01)))
  })
  return {clear(){}, poll(keys, bike, enabled, menu, pause, reset, section) {
    let devices = []
    try { devices = navigator.getGamepads?.() || [] } catch { /* Keyboard-only browser context */ }
    const pads = Array.from(devices).filter(p => p?.connected && p.mapping === 'standard')
    const pad = pads.find(p => p.index === index) || pads[0]
    const input = sample(keys, pad, zone)
    const pressed = pad?.buttons.map(b => b.pressed) || []
    const edge = i => pressed[i] && !previous[i]
    const now=performance.now(), dt=Math.min(.1,(now-last)/1000)
    last=now
    if(enabled && edge(8)) hud.hidden=!(visible=!visible)
    if(enabled && edge(1)){
      if(document.querySelector('#race[data-state="title"]'))location.search='?sandbox'
      else if(document.querySelector('#lab'))location.href='./'
    }
    if(enabled && edge(11))view.third=!view.third
    if(enabled && view.third){
      const dir=(i,j)=>Number(!!pressed[i]||arrows.has(directions[j]))
      orbit(dir(15,1)-dir(14,0),dir(12,2)-dir(13,3),dt)
    }
    rate+=((bike?.turnRate||0)-rate)*(1-Math.exp(-dt*16))
    if (enabled) {
      if (index !== null && pad?.index !== index) pause(true)
      else if (edge(9)) pause(false)
      else if (edge(3)) reset()
      else if (section && (edge(4)||edge(5))) section(edge(5)?1:-1)
      else if (edge(0)) menu()
    }
    previous = pressed
    index = pad?.index ?? null
    if (visible) {
      const pct = x => String(Math.round((x || 0)*100)).padStart(4)
      draw(input,rate,[
        (pad ? 'GAMEPAD' : 'KEYBOARD') + '   [ ] deadzone '+pct(zone)+'%   H hide',
        'Steer '+pct(input.steer)+'   Compress'+pct(input.compression),
        'Lean  '+pct(input.lean)+'   Forward '+pct(input.weight),
        'Brake F/R '+pct(input.front)+' / '+pct(input.rear)+' %',
        'Load  F/R '+pct(bike?.frontLoad)+' / '+pct(bike?.rearLoad)+' %',
        (bike?.experimental?'Grip use  ':'Skid  F/R ')+pct(bike?.frontSkid)+' / '+pct(bike?.rearSkid)+' %',
        input.brake ? 'BRAKING' : input.sprint ? 'SPRINT' : input.pedal ? 'PEDAL' : 'COAST'
      ].join('\n'))
    }
    return input
  }}
}

export const view = {third:false, azimuth:0, height:.32}
export function orbit(x,y,dt) {
  view.azimuth += x*dt*1.95
  view.height = Math.max(.1,Math.min(1.28,view.height+y*dt))
}
export function turnRate(before,after,dt){
  const delta=after-before
  return Math.atan2(Math.sin(delta),Math.cos(delta))*180/Math.PI/dt
}
function instruments(hud){
  const canvas=document.createElement('canvas')
  canvas.width=600;canvas.height=222
  canvas.style.cssText='position:static;display:block;width:300px;height:111px;background:transparent'
  const readout=document.createElement('div')
  hud.append(canvas,readout)
  const c=canvas.getContext('2d')
  c.scale(2,2)
  return (input,rate,text)=>{
    readout.textContent=text
    c.clearRect(0,0,300,111)
    c.textAlign='center'
    function dial(x,label,h,v,color,value){
      c.fillStyle=color;c.font='bold 11px monospace';c.fillText(label,x,11)
      c.strokeStyle='#799398';c.beginPath();c.arc(x,54,34,0,Math.PI*2);c.stroke()
      c.strokeStyle='#41595e';c.beginPath();c.moveTo(x-34,54);c.lineTo(x+34,54)
      c.moveTo(x,20);c.lineTo(x,88);c.stroke()
      const scale=33/Math.max(1,Math.hypot(h,v))
      c.strokeStyle=color;c.beginPath();c.moveTo(x,54);c.lineTo(x+h*scale,54+v*scale);c.stroke()
      c.beginPath();c.arc(x+h*scale,54+v*scale,4.5,0,Math.PI*2);c.fill()
      c.fillText(value,x,104)
    }
    dial(48,'STEER',input.steer,input.compression,'#8ee7ff',Math.round(input.steer*100)+'%')
    dial(150,'LEAN',input.lean,-input.weight,'#ffbf72',Math.round(input.lean*100)+'%')
    dial(252,'TURN',rate/90,0,'#caff66',Math.round(rate/90*100)+'% '+Math.round(rate)+'°/s')
  }
}

// The display rarely lines up with the 240 Hz physics ticks. Drawing the
// latest tick makes the ground scroll 3, 4 or 5 ticks per frame, which reads
// as flicker at speed. Draw a point between the last two ticks instead.
const angles=new Set(['bearing','crank'])
export function snapshot(bike) {
  const pose={...bike}
  if(bike.rider)pose.rider={...bike.rider}
  if(bike.cameraAnchor)pose.cameraAnchor={...bike.cameraAnchor}
  return pose
}
export function between(from, to, t) {
  if(!from)return snapshot(to)
  const pose={...to}
  for(const key in to){
    const a=from[key],b=to[key]
    if(typeof b==='number'&&typeof a==='number'){
      let change=b-a
      if(angles.has(key))change-=2*Math.PI*Math.round(change/(2*Math.PI))
      pose[key]=a+change*t
    }else if(b&&a&&typeof b==='object'&&typeof a==='object')pose[key]=between(a,b,t)
  }
  return pose
}
