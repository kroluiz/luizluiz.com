import R from './rapier/rapier.js'
import {terrain as classic,ramps} from './park.js?v=flight8'
import {turnRate} from './ride.js?v=flight8'
await R.init()
export function terrain(x,s){
  for(const start of ramps){
    const h=start===42?1:1.65,t=s-start+h
    if(t>=0&&s<=start+h)return Math.min(1,Math.max(0,5-Math.abs(x)))*t*t/(4*h)
  }
  return classic(x,s)
}

// SI units. Rapier X points down the lane, Z right, Y up.
// Use a frame-fixed reference. Rider mass changes tire force moment arms
// without directly displacing the chassis, its contact probes or the camera.
const dt=1/240, mass=92, fraction=75/mass, gravity=9.81, radius=.374
const vec=(x=0,y=0,z=0)=>({x,y,z})
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z
const cross=(a,b)=>vec(a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x)
const unit=v=>{const n=Math.hypot(v.x,v.y,v.z)||1;return vec(v.x/n,v.y/n,v.z/n)}
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v))
const identity={x:0,y:0,z:0,w:1}
function frame(body){
  const {x,y,z,w}=body.rotation()
  const yaw=Math.atan2(2*(x*z-w*y),1-2*(y*y+z*z))
  const pitch=Math.asin(clamp(2*(x*y+w*z),-1,1))
  return {yaw,pitch,c:Math.cos(yaw),s:Math.sin(yaw),cp:Math.cos(pitch),sp:Math.sin(pitch),
    rotation:facing(yaw,pitch)}
}
const facing=(yaw,pitch)=>{
  const h=yaw/2,p=pitch/2
  return {x:-Math.sin(h)*Math.sin(p),y:-Math.sin(h)*Math.cos(p),z:Math.cos(h)*Math.sin(p),w:Math.cos(h)*Math.cos(p)}
}
function posture(body,f,rider){
  const pos=body.translation()
  const height=.92-.15*fraction*rider.compression
  // Rider remains partially upright above the crank as the frame pitches.
  const shift=.395*f.sp
  return vec(pos.x+shift*f.c,pos.y-height+.47*(1-f.cp),pos.z+shift*f.s)
}
// Roll a circular tire over the height field. At a lip the last contact can
// be behind the axle. Its normal comes from the tire radius to the contact.
const arc=Array.from({length:25},(_,i)=>{
  const a=(i-12)*Math.PI/32
  return {d:radius*Math.sin(a),h:radius*Math.cos(a)}
})
function patch(x,z,heading,ground){
  const c=Math.cos(heading),s=Math.sin(heading)
  let top=-Infinity,point
  for(const {d,h} of arc){
    const u=x+c*d,v=z+s*d,y=ground(v,u)
    if(y+h>top){top=y+h;point=vec(u,y,v)}
  }
  // Include the exact edge between arc samples. Otherwise the wheel repeatedly
  // loses and regains height as each discrete sample falls off the lip.
  if(ground===terrain&&Math.abs(c)>.001)for(const start of ramps){
    const end=start+(start===42?1:1.65),d=(end-x)/c
    if(Math.abs(d)>=radius)continue
    const v=z+s*d,y=terrain(v,end),height=y+Math.sqrt(radius*radius-d*d)
    if(height>top){top=height;point=vec(end,y,v)}
  }
  // Resolve the bank across the tire as well as the rolling profile.
  // Project the wheel direction onto that tangent plane for grip and scrub.
  let normal=unit(vec(x-point.x,top-point.y,z-point.z))
  if(ground!==terrain){
    const d=.075
    // Average cross-slope over a rolling contact footprint. A sharp
    // rock edge under one sample must not act like a full banked turn.
    let bank=0
    for(const along of [-.11,0,.11]){
      const x0=point.x+along*c,z0=point.z+along*s
      bank+=(ground(z0+c*d,x0-s*d)-ground(z0-c*d,x0+s*d))/(6*d)
    }
    bank=.85*Math.tanh(bank/.85)
    normal=unit(vec(normal.x+s*bank*normal.y,normal.y,normal.z-c*bank*normal.y))
  }
  const side=unit(cross(vec(c,0,s),normal))
  return {point,normal,side,forward:cross(normal,side),top}
}

function blend(value,low,high){
  const t=clamp((value-low)/(high-low),0,1)
  return t*t*(3-2*t)
}

// Integrate the unsprung wheel relative to the frame. A tire can push
// upward but cannot pull the axle down into the next hollow.
function suspension(w,compression,kg){
  const kt=70000,ks=8500,rest=w.staticLoad/ks
  const substeps=5,h=dt/substeps
  const rate=clamp((compression-w.previous)/dt,-18,18)
  let contact=0,support=0
  for(let n=1;n<=substeps;n++){
    const floor=w.previous+(compression-w.previous)*n/substeps
    const depth=floor+rest+w.staticLoad/kt-w.stroke
    const normal=depth>0?clamp(kt*depth+185*(rate-w.velocity),0,10000):0
    const spring=ks*w.stroke+45000*Math.max(0,w.stroke-.16)
    // Slower rebound packs the fork down between rocks. It never recovers
    // its ride height before the next hit.
    const damper=w.velocity*(w.velocity>0?780:700)
    const force=spring+damper
    w.velocity+=h*(normal-force)/kg
    w.stroke+=h*w.velocity
    if(w.stroke<0){w.stroke=0;w.velocity=Math.max(0,w.velocity)}
    if(w.stroke>.2){w.stroke=.2;w.velocity=Math.min(0,w.velocity)}
    contact+=normal
    support+=clamp(force,0,7500)
  }
  w.previous=compression
  w.load=contact/substeps
  // At bottom-out the rider absorbs the excess through legs and arms.
  const stop=blend(compression+rest,.16,.205)
  const bottom=clamp(1700+45000*(compression+rest-.16)+rate*(rate>0?820:1900),0,7500)
  const response=support/substeps
  return {stroke:w.stroke,support:w.load>0?response+stop*(bottom-response):0}
}

// Balance of bike and rider about the line between the tires. The rider asks
// for a lean, steers to hold it and shifts their body a little to help.
// All angles are positive to the right.
const height=.92, tipInertia=13+mass*height**2, wheelbase=1.28
function balance(){
  const T={wn:7,zeta:.92,tip:13,raise:1.1,hold:.8,grip:13,counter:.08,reach:.66,yawGain:.6,...globalThis.TUNE}
  let load=0,push=0,takeoff=0
  const s={lean:0,rate:0,target:0,steer:0}
  s.steerFor=(input,v,turn,wall,dt)=>{
    const speed=Math.max(1.6,v)
    const tilt=Math.asin(clamp(wall,-.7,.7))
    // Slowly rolling bikes cannot corner hard enough to hold a deep lean.
    const most=Math.min(T.reach,Math.atan(speed*speed*.52/wheelbase/gravity*blend(v,.4,2.5)))
    const ask=clamp(input.steer+.28*(input.lean||0),-1.15,1.15)
    // A bank supports the bike, so the same stick leans deeper into it.
    s.target=clamp(ask*most+(ask*tilt>0?Math.min(1,Math.abs(ask)*1.4)*tilt*.85:0),-1.15,1.15)
    s.want=clamp(T.wn**2*(s.target-s.lean)-2*T.zeta*T.wn*s.rate,-16,16)
    const side=gravity*Math.tan(clamp(s.lean,-1.05,1.05))-T.counter*s.want
    const slip=.0825*(side/gravity-wall)
    const bend=wheelbase*side/speed**2
    const steer=clamp(bend+slip+T.yawGain*(side/speed-turn),-.62,.62)
    const limit=.1+Math.min(.52,Math.abs(bend)+.1)
    s.steer+=(clamp(steer,-limit,limit)-s.steer)*(1-Math.exp(-dt*22))
    return s.steer
  }
  // Steering the tires back under the bike is what catches a lean. That works
  // while they grip and fades once they slide, which is when a rider goes down.
  s.ground=(up,side,v,traction,dt)=>{
    const ease=1-Math.exp(-dt/.03)
    load+=(up-load)*ease;push+=(side-push)*ease
    takeoff=s.lean
    const fall=(load*Math.sin(s.lean)-push*Math.cos(s.lean))*height/tipInertia
    // At walking pace a rider stays up with small shuffles and dabs.
    const slow=1-blend(v,1.5,5)
    const hold=T.hold+7*traction+13*slow
    const raising=s.want*s.lean<0
    const most=(raising?T.raise+T.grip*traction:T.tip)+13*slow
    s.rate+=dt*(clamp(s.want,-most,most)+fall-clamp(fall,-hold,hold))
    s.lean+=dt*s.rate
  }
  s.flight=(input,dt)=>{
    load=push=0
    const aim=clamp(takeoff*.55+.5*(input.lean||0)+.12*input.steer,-.96,.96)
    s.target=aim
    s.rate+=dt*clamp(30*(aim-s.lean)-9.5*s.rate,-8,8)
    s.lean+=dt*s.rate
  }
  return s
}

// After a fall the bike lies on its side and slides until friction stops it.
function tumble(b,body,ground,side,v,spin){
  let vx=v.x,vy=v.y,vz=v.z,x=b.x,s=b.s,y=b.y,lean=b.bank,roll=clamp(side*3+b.leanRate,-9,9)
  const lift=()=>.2*Math.abs(Math.sin(lean))
  return ()=>{
    b.down+=dt
    const was=ground(x,s),touching=y<=was+lift()+.07&&vy<1.5
    if(touching){
      const pace=Math.hypot(vx,vz),slow=Math.max(0,pace-dt*6.4)/(pace||1)
      vx*=slow;vz*=slow;spin*=Math.exp(-dt*(pace<.4?12:2.2))
    }
    vy-=gravity*dt
    s+=vx*dt;x+=vz*dt;y+=vy*dt
    // Follow the ground down a slope. Sliding over a lip can still launch.
    const now=ground(x,s)
    if(touching||y<now+lift()){y=now+lift();vy=clamp((now-was)/dt,-12,3)}
    if(ground.hit?.(x,s)){vx*=.2;vz*=.2}
    roll+=dt*(60*(side*1.42-lean)-11*roll);lean+=dt*roll
    const slope=(ground(x+.5*Math.sin(b.bearing),s+.5*Math.cos(b.bearing))-ground(x-.5*Math.sin(b.bearing),s-.5*Math.cos(b.bearing)))
    b.pitch+=(clamp(slope,-.5,.5)-b.pitch)*(1-Math.exp(-dt*5))
    b.bearing+=spin*dt;b.bank=lean;b.x=x;b.s=s;b.y=y
    b.speed=Math.hypot(vx,vz);b.turnRate=spin*180/Math.PI;b.pitchRate=0;b.air=false;b.flightTime=0
    b.cameraAnchor={x,s,y:y+.62}
    for(const name of ['front','rear']){b[name+'N']=b[name+'Load']=b[name+'Skid']=0;b[name+'Status']='AIR'}
  }
}

// real: lean comes from balance and falls are possible. Otherwise the bike
// steers directly, stays upright and draws a matching lean.
export function experimental({av,real=false,heading=0},speed=0,lane=0,ground=terrain,start=0){
  const world=new R.World(vec(0,-gravity,0));world.timestep=dt
  // Set off already lined up with the hill.
  const hill=s=>Math.atan(ground.grade?.(s)||0),tilt=hill(start),st=Math.sin(tilt),ct=Math.cos(tilt),ch=Math.cos(heading),sh=Math.sin(heading)
  const body=world.createRigidBody(R.RigidBodyDesc.dynamic().setCanSleep(false)
    .setTranslation(start-.395*st*ch,.92-.47*(1-ct)+ground(lane,start),lane-.395*st*sh).setLinvel(speed*ct*ch,speed*st,speed*ct*sh)
    .setRotation(facing(heading,tilt))
    .setAdditionalMassProperties(mass,vec(),vec(13,32,52),identity))
  body.recomputeMassPropertiesFromColliders()
  const rider={weight:0,lean:0,compression:0},velocity={...rider}
  const b={experimental:true,real,leanRate:0,down:0,x:lane,s:start,y:ground(lane,start),bearing:heading,speed,travel:0,shock:0,pitch:tilt,bank:0,spin:0,crank:0,steer:0,turnRate:0,rider}
  const wheels=[.73,-.55].map((d,i)=>{
    const staticLoad=mass*gravity*(i?.73:.55)/1.28
    return {d,staticLoad,previous:0,stroke:staticLoad/8500,velocity:0,load:staticLoad,omega:speed/radius,spin:0,brake:0}
  })
  const chain=av(240)
  let takeoffBank=0,leanForce=0,bar=0,freeTime=0,controlled=false,contactTime=0,held=0,wall=0,sliding=null,dropped=0
  const poise=real?balance():null
  function fall(cause,side,v){
    b.crashed=true;b.cause=cause;b.facing=b.bearing
    sliding=tumble(b,body,ground,side,v,clamp(b.turnRate/57.3,-3,3))
  }
  function step(input){
    if(b.crashed){sliding?.();return}
    for(const k of Object.keys(rider)){
      const freq=k==='compression'?19:12
      velocity[k]+=dt*(freq*freq*((input[k]||0)-rider[k])-2*freq*velocity[k])
      rider[k]+=dt*velocity[k]
    }
    const f=frame(body),base=posture(body,f,rider),v=body.linvel()
    const forward=v.x*f.c+v.z*f.s
    bar+=(input.steer-bar)*(1-Math.exp(-dt*13))
    // Assisted steering gives less lock at speed. Lean requests a small bar
    // correction, never a direct yaw rate or extra lateral tire force.
    b.steer=(bar+.18*rider.lean)*(.045+.45/(1+(forward/5)**2))
    // A bank holds the bike through a tighter arc than flat ground does.
    b.steer*=1+1.5*clamp(wall*Math.sign(b.steer),0,.7)
    if(real)b.steer=poise.steerFor(input,forward,-body.angvel().y,wall,dt)
    const rough=real?ground.rough?.(b.x,b.s)||0:0
    b.brake=input.brake
    body.resetForces(true);body.resetTorques(true)
    body.addForce(vec(-.24*v.x*Math.abs(v.x),0,-.24*v.z*Math.abs(v.z)),true)
    const drive=.59*mass*chain.apply(Math.max(0,forward),+input.pedal,f.sp)*(input.sprint?1.24:1)
    const offset=fraction*(rider.weight<0?.465:.30)*rider.weight
    const massShift=vec(offset*f.cp*f.c,offset*f.sp,offset*f.cp*f.s)
    let lateral=0,moment=vec()
    const touch=[]
    let banked=0,up=0
    const com=body.translation()
    for(const [i,w] of wheels.entries()){
      const name=i?'rear':'front'
      const dist=w.d*f.cp-radius*f.sp
      const p=patch(base.x+f.c*dist,base.z+f.s*dist,f.yaw+(i?0:b.steer),ground)
      const compression=p.top-(base.y+w.d*f.sp+radius*f.cp)
      const {stroke,support}=suspension(w,compression,i?3.8:3.1)
      const vel=body.velocityAtPoint(p.point)
      const along=dot(vel,p.forward),across=dot(vel,p.side)
      const slip=Math.atan2(across,Math.max(1.5,Math.abs(along)))
      const cap=w.load*1.12*Math.min(1,Math.pow(w.load/(.84*w.staticLoad),i?.5:.75))*(1-.22*rough)
      w.brake+=((input[name]||0)-w.brake)*(1-Math.exp(-dt*32))
      // Implicit rolling constraint with finite wheel inertia and brake torque.
      const inertia=i?.185:.155
      // A freehub stops driving an unloaded wheel when it outruns the crank.
      const coupling=w.load>0?1:1-blend(w.omega*radius-forward,0,1.2)
      const spin=w.omega+dt*(i?drive*radius*coupling:0)/inertia
      const stopped=Math.sign(spin)*Math.max(0,Math.abs(spin)-dt*w.brake*(i?178:285)/inertia)
      const demand=(stopped*radius-along)/(dt*(radius*radius/inertia+1/mass))
      // Rolling tires share force between cornering and driving. Only
      // heavy deliberate braking can spend the whole rear grip budget.
      const limit=i?cap*(1-.24*(1-w.brake)*Math.min(1,Math.abs(slip)*14)):cap
      // When braking locks a wheel the contact still scrubs sideways.
      // Project friction along the skid instead of dropping all lateral grip.
      const mismatch=stopped*radius-along
      const scrub=Math.max(.001,Math.hypot(mismatch,across))
      const lock=i?blend(w.brake,.32,.68)*blend(Math.abs(demand)/Math.max(1,cap),.9,1.25)
        *blend(Math.abs(mismatch),.18,.8):0
      const rolling=clamp(demand,-limit,limit)
      const longitudinal=rolling+lock*(cap*mismatch/scrub-rolling)
      w.omega=stopped-dt*radius*longitudinal/inertia
      w.spin+=dt*w.omega
      const lateralFactor=i?1.09:1
      const remaining=Math.sqrt(Math.max(0,cap**2-rolling**2))*lateralFactor
      const stiffness=(i?15.5:6.8)*w.staticLoad*Math.pow(w.load/w.staticLoad,i?.95:1.03)
      const sideDemand=-stiffness*slip
      // Beyond peak slip, lateral force falls away progressively.
      const usage=Math.abs(sideDemand)/Math.max(1,remaining)
      const rollingSide=remaining*Math.tanh(sideDemand/Math.max(1,remaining))*(1-(i?.055:.38)*clamp((usage-1)/2,0,1))
      const side=rollingSide+lock*(-cap*across/scrub-rollingSide)
      const roll=longitudinal-(.011+.05*rough)*w.load*Math.tanh(along)
      const force=vec()
      for(const k of ['x','y','z'])force[k]=p.normal[k]*support+p.forward[k]*roll+p.side[k]*side
      body.addForceAtPoint(force,p.point,true)
      // (contact - shifted COM) × F = original torque - shift × F.
      // This also transfers load under braking, but adds no force in flight.
      body.addTorque(cross(force,massShift),true)
      lateral+=force.z*f.c-force.x*f.s
      up+=force.y
      const turn=cross(vec(p.point.x-com.x-massShift.x,p.point.y-com.y-massShift.y,p.point.z-com.z-massShift.z),force)
      moment=vec(moment.x+turn.x,moment.y+turn.y,moment.z+turn.z)
      touch[i]=p.point
      if(w.load>0)banked+=(p.normal.z*f.c-p.normal.x*f.s)/2
      b[name+'Load']=w.load/w.staticLoad
      b[name+'N']=w.load
      b[name+'SlipDeg']=slip*180/Math.PI
      // Actual combined traction against this load's friction ellipse.
      // The force cap falls as the tire unloads, even at identical use.
      b[name+'Capacity']=cap
      b[name+'Skid']=cap>0?clamp(Math.hypot(longitudinal,side/lateralFactor)/cap,0,1):0
      b[name+'Status']=w.load<1?'AIR':Math.abs(demand)>cap&&Math.abs(along-w.omega*radius)>.45?'SKID':usage>1?'SLIDE':'GRIP'
      b[name+'Stroke']=stroke
      // Draw a loaded tire on the surface. Its squash is not modelled, so
      // the spring stroke alone would sink the wheel into a rock.
      b[name+'Drawn']=(w.load>0?Math.max(stroke,Math.min(.215,compression+w.staticLoad/8500)):stroke)-w.staticLoad/8500
    }
    wall+=(banked-wall)*(1-Math.exp(-dt*12))
    // The rider balances the tipping moment by leaning. Cancel it before the
    // solver runs. Removing roll afterwards lets a pitched frame turn part of
    // it into yaw, which used to tighten corners with the weight back.
    // A bike tips about the line between its tires, so this follows the slope.
    const axle=unit(vec(touch[0].x-touch[1].x,touch[0].y-touch[1].y,touch[0].z-touch[1].z))
    const tipping=-dot(moment,axle)
    body.addTorque(vec(axle.x*tipping,axle.y*tipping,axle.z*tipping),true)
    const omega0=body.angvel()
    const resist=(omega0.z*f.c-omega0.x*f.s)*Math.min(1,(b.frontN+b.rearN)/550)*(real&&!b.rearN?45:170)
    body.addTorque(vec(f.s*resist,0,-f.c*resist),true)
    // Ride hands-off with takeoff assistance, or take direct control of
    // pitch rate. Never re-enable leveling on release during the same jump.
    const airborne=b.frontN+b.rearN<2
    contactTime=airborne?0:contactTime+dt
    if(contactTime>.085){freeTime=0;controlled=false}
    // Moving the body rotates the bike in flight. Holding the stance carried
    // off the lip does not, it only trims the attitude assistance aims for.
    // Easing toward center gives that range back without pitching the bike.
    if(!airborne)held=input.weight
    else held=Math.sign(held)*clamp(input.weight*Math.sign(held),0,Math.abs(held))
    if(airborne){
      if(!b.air)takeoffBank=b.bank
      freeTime+=dt
      const rate=omega0.z*f.c-omega0.x*f.s
      const axis=held-input.weight
      if(Math.abs(axis)>.035)controlled=true
      // Judge attitude against the hill below, so landings match its slope.
      const pitch=f.pitch-hill(base.x)*Math.cos(f.yaw)
      let accel
      if(controlled){
        // Limit authority toward extreme angles without blocking recovery.
        const room=1-blend(pitch*Math.sign(axis),.18,.62)
        const target=axis*1.25*room
        accel=clamp((target-rate)*14,-5,5)
      }else{
        const desired=clamp(-3.5*(pitch+.14*held),-1.18,1.18)
        accel=blend(freeTime,.015,.22)*4.8*Math.tanh((desired-rate)*1.6)
      }
      // Small yaw corrections rotate the bike, never its flight path.
      const yawAccel=blend(freeTime,.02,.115)*clamp((-bar*.65-omega0.y)*5,-3.5,3.5)
      body.addTorque(vec(-f.s*52*accel,32*yawAccel,f.c*52*accel),true)
    }
    world.step()
    const next=frame(body),omega=body.angvel()
    // Suppress only rotation around the bicycle's longitudinal axis.
    const pitchRate=omega.z*next.c-omega.x*next.s
    b.pitchRate=pitchRate
    b.airControl=airborne&&controlled
    b.flightTime=airborne?freeTime:0
    body.setRotation(next.rotation,true)
    body.setAngvel(vec(-next.s*pitchRate,omega.y,next.c*pitchRate),true)
    const pos=posture(body,next,rider),vel=body.linvel()
    chain.advance(Math.max(0,forward)*dt,f.sp)
    b.s=pos.x;b.y=pos.y;b.x=pos.z;b.pitch=next.pitch
    b.bearing=next.yaw;b.turnRate=turnRate(f.yaw,next.yaw,dt)
    b.speed=Math.hypot(vel.x,vel.z);b.air=airborne
    b.cameraAnchor={x:body.translation().z,s:body.translation().x,y:body.translation().y}
    b.spin=wheels[0].spin;b.rearSpin=wheels[1].spin;b.crank=chain.chain.crank
    // Filter only the displayed stroke, never what drives tire forces.
    const visualResponse=1-Math.exp(-dt/.019)
    b.travel+=visualResponse*(b.frontStroke-wheels[0].staticLoad/8500-b.travel)
    b.shock+=visualResponse*(b.rearStroke-wheels[1].staticLoad/8500-b.shock)
    // Lean follows sustained cornering, not short lateral impact peaks.
    leanForce+=dt*10*(clamp(lateral,-1250,1250)-leanForce)
    const bankTarget=airborne?clamp(takeoffBank+.42*rider.lean,-.96,.96):Math.atan2(leanForce,mass*gravity)
    b.bank+=clamp(bankTarget-b.bank,-.35,.35)*dt*7
    const buried=b.y<ground(b.x,b.s)-.55
    if(!real){b.crashed=Math.abs(b.pitch)>1.23||buried;return}
    if(airborne)poise.flight(input,dt)
    else{
      const sliding=Math.max(blend(Math.abs(b.frontSlipDeg),9,16)*(b.frontN>0?1:.5),blend(Math.abs(b.rearSlipDeg),16,42))
      poise.ground(up,lateral,Math.max(0,forward),1-sliding,dt)
    }
    b.bank=poise.lean;b.leanRate=poise.rate;b.leanTarget=poise.target
    // How fast the ground is coming up when the wheels meet it.
    const along=(ground(b.x,b.s+.6)-ground(b.x,b.s-.6))/1.2
    const closing=-(v.y-along*v.x)/Math.hypot(1,along)
    if(airborne)dropped=closing
    else if(dropped){if(dropped>8.2)fall('HARD LANDING',Math.sign(b.bank)||1,vel);dropped=0}
    if(b.crashed)return
    const side=Math.sign(b.bank)||1
    const over=b.bank-Math.asin(clamp(wall,-.7,.7))*(airborne?0:1)
    const tip=b.pitch-hill(b.s)
    if(tip<-1.02&&b.frontN>0||tip<-1.23)fall('OVER THE BARS',side,vel)
    else if(tip>1.2)fall('LOOPED OUT',side,vel)
    else if(!airborne&&Math.abs(over)>1.08)fall(b.bank*b.leanTarget<0||Math.abs(b.rearSlipDeg)>25?'HIGH SIDE':Math.abs(b.frontSlipDeg)>Math.abs(b.rearSlipDeg)?'FRONT WASHED OUT':'REAR SLID OUT',side,vel)
    else if(!airborne&&b.speed>3.5&&Math.abs(b.rearSlipDeg)>62)fall('SPUN OUT',side,vel)
    else if(b.speed>2.5&&ground.hit?.(b.x,b.s))fall('HIT A TREE',side,{x:vel.x*-.15,y:1,z:vel.z*-.15})
    else if(buried)fall('CRASHED',side,vel)
  }
  wheels.forEach((w,i)=>{
    const name=i?'rear':'front'
    b[name+'N']=w.staticLoad;b[name+'Load']=1;b[name+'Stroke']=w.staticLoad/8500;b[name+'Drawn']=0
    b[name+'Status']='GRIP';b[name+'Skid']=0;b[name+'Capacity']=w.staticLoad*1.12
  })
  return {bike:b,step,dispose:()=>world.free()}
}
