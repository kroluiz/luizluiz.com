import R from './rapier/rapier.js'
import {terrain as classic,ramps} from './park.js?v=trail4'
import {turnRate} from './ride.js?v=trail4'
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
  const h=yaw/2,p=pitch/2
  return {yaw,pitch,c:Math.cos(yaw),s:Math.sin(yaw),cp:Math.cos(pitch),sp:Math.sin(pitch),
    rotation:{x:-Math.sin(h)*Math.sin(p),y:-Math.sin(h)*Math.cos(p),z:Math.cos(h)*Math.sin(p),w:Math.cos(h)*Math.cos(p)}}
}
function posture(body,f,rider){
  const pos=body.translation()
  const height=.92-.15*fraction*rider.compression
  // Rider remains partially upright above the crank as the frame pitches.
  const shift=.47*f.sp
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
    const bank=(ground(point.z+c*d,point.x-s*d)-ground(point.z-c*d,point.x+s*d))/(2*d)
    normal=unit(vec(normal.x+s*bank*normal.y,normal.y,normal.z-c*bank*normal.y))
  }
  const side=unit(cross(vec(c,0,s),normal))
  return {point,normal,side,forward:cross(normal,side),top}
}

function blend(value,low,high){
  const t=clamp((value-low)/(high-low),0,1)
  return t*t*(3-2*t)
}

export function experimental({av},speed=0,lane=0,ground=terrain,start=0){
  const world=new R.World(vec(0,-gravity,0));world.timestep=dt
  const body=world.createRigidBody(R.RigidBodyDesc.dynamic().setCanSleep(false)
    .setTranslation(start,.92+ground(lane,start),lane).setLinvel(speed,0,0)
    .setAdditionalMassProperties(mass,vec(),vec(13,32,52),identity))
  body.recomputeMassPropertiesFromColliders()
  const rider={weight:0,lean:0,compression:0},velocity={...rider}
  const b={experimental:true,x:lane,s:start,y:ground(lane,start),bearing:0,speed,pitch:0,bank:0,spin:0,crank:0,steer:0,turnRate:0,rider}
  const wheels=[.73,-.55].map((d,i)=>{
    const staticLoad=mass*gravity*(i?.73:.55)/1.28
    return {d,staticLoad,previous:0,load:staticLoad,omega:speed/radius,spin:0,brake:0}
  })
  const chain=av(240)
  let bar=0,freeTime=0,trim=0
  function step(input){
    if(b.crashed)return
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
    b.brake=input.brake
    body.resetForces(true);body.resetTorques(true)
    body.addForce(vec(-.24*v.x*Math.abs(v.x),0,-.24*v.z*Math.abs(v.z)),true)
    const drive=.59*mass*chain.apply(Math.max(0,forward),+input.pedal,f.sp)*(input.sprint?1.24:1)
    const offset=fraction*(rider.weight<0?.465:.30)*rider.weight
    const massShift=vec(offset*f.cp*f.c,offset*f.sp,offset*f.cp*f.s)
    let lateral=0
    for(const [i,w] of wheels.entries()){
      const name=i?'rear':'front'
      const dist=w.d*f.cp-radius*f.sp
      const p=patch(base.x+f.c*dist,base.z+f.s*dist,f.yaw+(i?0:b.steer),ground)
      const compression=p.top-(base.y+w.d*f.sp+radius*f.cp)
      const rate=(compression-w.previous)/dt
      w.previous=compression
      const sag=w.staticLoad/8500
      // Wheel travel is 200 mm including static sag. Progressive bump stop.
      const stroke=clamp(compression+sag,0,.2)
      const spring=8500*stroke+45000*Math.max(0,compression+sag-.16)
      const damping=clamp(rate,-6,6)*(rate>0?750:1700)
      w.load=stroke>0?clamp(spring+damping,0,7500):0
      const vel=body.velocityAtPoint(p.point)
      const along=dot(vel,p.forward),across=dot(vel,p.side)
      const slip=Math.atan2(across,Math.max(1.5,Math.abs(along)))
      const cap=w.load*1.12*Math.min(1,Math.pow(w.load/(.84*w.staticLoad),.75))
      w.brake+=((input[name]||0)-w.brake)*(1-Math.exp(-dt*32))
      // Implicit rolling constraint with finite wheel inertia and brake torque.
      const inertia=i?.185:.155
      const spin=w.omega+dt*(i?drive*radius:0)/inertia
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
      const roll=longitudinal-.011*w.load*Math.tanh(along)
      const force=vec()
      for(const k of ['x','y','z'])force[k]=p.normal[k]*w.load+p.forward[k]*roll+p.side[k]*side
      body.addForceAtPoint(force,p.point,true)
      // (contact - shifted COM) × F = original torque - shift × F.
      // This also transfers load under braking, but adds no force in flight.
      body.addTorque(cross(force,massShift),true)
      lateral+=force.z*f.c-force.x*f.s
      b[name+'Load']=w.load/w.staticLoad
      b[name+'N']=w.load
      b[name+'SlipDeg']=slip*180/Math.PI
      // Actual combined traction against this load's friction ellipse.
      // The force cap falls as the tire unloads, even at identical use.
      b[name+'Capacity']=cap
      b[name+'Skid']=cap>0?clamp(Math.hypot(longitudinal,side/lateralFactor)/cap,0,1):0
      b[name+'Status']=w.load<1?'AIR':Math.abs(demand)>cap&&Math.abs(along-w.omega*radius)>.45?'SKID':usage>1?'SLIDE':'GRIP'
      b[name+'Stroke']=stroke
    }
    const omega0=body.angvel()
    const resist=(omega0.z*f.c-omega0.x*f.s)*Math.min(1,(b.frontN+b.rearN)/550)*170
    body.addTorque(vec(f.s*resist,0,-f.c*resist),true)
    // Preserve takeoff momentum, then gradually blend in a bounded rider
    // correction. The stick trims pitch without snapping to a fixed angle.
    const airborne=b.frontN+b.rearN<2
    freeTime=airborne?freeTime+dt:0
    trim+=(-.135*rider.weight-trim)*(1-Math.exp(-dt*5))
    if(airborne){
      const rate=omega0.z*f.c-omega0.x*f.s
      const correction=blend(freeTime,.015,.22)
      const desired=clamp(3.5*(trim-f.pitch),-1.18,1.18)
      const assist=correction*52*4.8*Math.tanh((desired-rate)*1.6)
      body.addTorque(vec(-f.s*assist,0,f.c*assist),true)
    }
    world.step()
    const next=frame(body),omega=body.angvel()
    // Suppress only rotation around the bicycle's longitudinal axis.
    const pitchRate=omega.z*next.c-omega.x*next.s
    body.setRotation(next.rotation,true)
    body.setAngvel(vec(-next.s*pitchRate,omega.y,next.c*pitchRate),true)
    const pos=posture(body,next,rider),vel=body.linvel()
    chain.advance(Math.max(0,forward)*dt,f.sp)
    b.s=pos.x;b.y=pos.y;b.x=pos.z;b.pitch=next.pitch
    b.bearing=next.yaw;b.turnRate=turnRate(f.yaw,next.yaw,dt)
    b.speed=Math.hypot(vel.x,vel.z);b.air=airborne
    b.cameraAnchor={x:body.translation().z,s:body.translation().x,y:body.translation().y}
    b.spin=wheels[0].spin;b.rearSpin=wheels[1].spin;b.crank=chain.chain.crank
    b.travel=b.frontStroke-wheels[0].staticLoad/8500
    b.shock=b.rearStroke-wheels[1].staticLoad/8500
    b.bank+=(Math.atan2(lateral,mass*gravity)-b.bank)*dt*7
    b.crashed=Math.abs(b.pitch)>1.23||b.y<ground(b.x,b.s)-.55
  }
  wheels.forEach((w,i)=>{
    const name=i?'rear':'front'
    b[name+'N']=w.staticLoad;b[name+'Load']=1;b[name+'Stroke']=w.staticLoad/8500
    b[name+'Status']='GRIP';b[name+'Skid']=0;b[name+'Capacity']=w.staticLoad*1.12
  })
  return {bike:b,step,dispose:()=>world.free()}
}
