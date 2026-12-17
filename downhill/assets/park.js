import {riderStep,turnRate} from './ride.js?v=handling2'
export const bumps=[14,18,22,25,28,31]
export const ramps=[42,75]
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x))
export function terrain(x,s){
  const lane=clamp(5-Math.abs(x),0,1)
  for(const center of bumps){
    const t=(s-center)/.95
    if(Math.abs(t)<1)return lane*(center<22?.105:.175)*(1+Math.cos(Math.PI*t))*.5
  }
  for(const start of ramps){
    const h=start===42?1:1.65
    const t=s-start
    if(t>=0&&t<=h)return lane*t
  }
  return 0
}
export function sandbox({em,rm,Iv,av}){
  const springs=em(240), tires=rm(240),front=Iv(0),rear=Iv(0),chain=av(240)
  const dt=1/240,rider={},b={x:0,s:0,y:0,vy:0,speed:0,bearing:0,bank:0,pitch:0,spin:0,turnRate:0,frontLoad:1,rearLoad:1,air:false,rider}
  let bar=0, lastSlope=0
  const ground=d=>terrain(b.x+d*Math.sin(b.bearing),b.s+d*Math.cos(b.bearing))
  function step(input){
    riderStep(rider,input,dt)
    bar+=(input.steer-bar)*(1-Math.exp(-dt*(input.steer?17:21)))
    const speed=b.speed, slope=(ground(.73)-ground(-.55))/1.28
    const drive=chain.apply(speed,+input.pedal,slope)*(input.sprint?1.24:1)
    const grip=tires(speed,bar*7.9+rider.lean*1.65,10.2,drive,b.frontLoad,b.rearLoad,0,b.air,0,0,input.front,input.rear)
    b.frontSkid=grip.frontSkid;b.rearSkid=grip.rearSkid
    const a=b.air?0:grip.driveForce-grip.brakeForce-.095-.00178*speed**2-9.81*slope/Math.hypot(1,slope)
    b.speed=Math.max(0,speed+dt*a)
    const prior=b.bearing
    if(!b.air)b.bearing+=dt*speed*grip.force/Math.max(12,speed**2)
    b.turnRate=turnRate(prior,b.bearing,dt)
    b.bank+=(Math.atan2(grip.force,9.81)-b.bank)*dt*7
    const ds=b.speed*dt/(b.air?1:Math.hypot(1,slope))
    chain.advance(ds,slope)
    b.crank=chain.chain.crank;b.spin+=ds/.365
    b.x+=Math.sin(b.bearing)*ds;b.s+=Math.cos(b.bearing)*ds
    const floor=ground(0)
    if(!b.air && floor<b.y-.15 && lastSlope>.25){
      b.air=true
      const angle=Math.atan(lastSlope)
      b.vy=b.speed*Math.sin(angle);b.speed*=Math.cos(angle)
    }
    if(b.air){
      b.vy-=9.81*dt;b.y+=b.vy*dt
      if(b.y<=floor){b.y=floor;b.air=false;b.vy=0}
    }else{
      lastSlope=ds>1e-6?(floor-b.y)/ds:0
      b.y=floor
    }
    b.pitch+=((b.air?Math.atan2(b.vy,b.speed)*.55:Math.atan(slope))-b.pitch)*dt*14
    const loads=springs(front(Math.max(ground(.73),b.y+.73*Math.sin(b.pitch))),rear(Math.max(ground(-.55),b.y-.55*Math.sin(b.pitch))),
      {decel:clamp(-a,-4.5,9),weight:2.6*rider.weight,push:rider.push,unloaded:+b.air})
    Object.assign(b,loads)
  }
  return {bike:b,step}
}
