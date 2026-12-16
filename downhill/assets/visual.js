import {view,controls} from './ride.js?v=park1'
import {terrain,bumps,ramps,sandbox} from './park.js?v=park1'

export function visuals({Scene,Group,Mesh,Geo,Attr,Mat,Light,Vec,Camera,Renderer,physics}){
  function lights(scene){
    for(const [x,y,z,p,color] of [[6,10,4,3.1,0xfff1ce],[-6,4,-5,1.7,0xd9edff],[1,-4,2,1,0xffdfcd]]){
      const l=new Light(color,p);l.position.set(x,y,z);scene.add(l)
    }
  }
  const mats=new Map()
  function mesh(parent,points,color){
    const geo=new Geo()
    geo.setAttribute('position',new Attr(new Float32Array(points),3))
    geo.computeVertexNormals()
    if(!mats.has(color))mats.set(color,new Mat({color,roughness:.83,side:2}))
    const m=new Mesh(geo,mats.get(color));parent.add(m);return m
  }
  function quad(p,a,b,c,d){p.push(...a,...b,...c,...a,...c,...d)}
  const cube=[]
  for(let i=0;i<3;i++)for(let h of [-.5,.5]){
    const v=(x,y)=>{const a=[x,y];a.splice(i,0,h);return a}
    quad(cube,v(-.5,-.5),v(.5,-.5),v(.5,.5),v(-.5,.5))
  }
  function box(parent,color,x,y,z,w,h,d){
    const m=mesh(parent,cube,color);m.position.set(x,y,z);m.scale.set(w,h,d);return m
  }
  const ink=0x182632, lime=0xc5f332, white=0xf7f3df, orange=0xff612e
  function model(scene){
    const root=new Group();scene.add(root)
    const wheels=[]
    for(const z of [-.73,.55]){
      const wheel=new Group();root.add(wheel);wheel.position.set(0,.365,z)
      const ring=[]
      for(let i=0;i<40;i++)for(let j=0;j<8;j++){
        const v=(k,l)=>{const a=k*Math.PI/20,b=l*Math.PI/4,r=.326+.039*Math.cos(b);return [.039*Math.sin(b),r*Math.sin(a),r*Math.cos(a)]}
        quad(ring,v(i,j),v(i+1,j),v(i+1,j+1),v(i,j+1))
      }
      mesh(wheel,ring,0x172028)
      for(let i=0;i<10;i++)box(wheel,0x75808a,0,0,0,.008,.65,.007).rotation.x=i*Math.PI/10
      wheels.push(wheel)
    }
    const bars=[],up=new Vec(0,1,0)
    let index=0
    function link(a,b,w,color,d=w){
      const m=bars[index]??=box(root,color,0,0,0,1,1,1)
      index++
      const v=new Vec(...a),delta=new Vec(...b).sub(v)
      m.position.copy(v).addScaledVector(delta,.5)
      m.scale.set(w,delta.length()+w*.25,d);m.quaternion.setFromUnitVectors(up,delta.normalize())
    }
    const helmet=box(root,lime,0,0,0,.255,.24,.31)
    const visor=box(root,ink,0,0,0,.27,.065,.21)
    const saddle=box(root,ink,0,.855,.13,.15,.062,.28)
    function update(b,r){
      index=0
      root.position.set(b.x,b.y,-b.s);root.rotation.set(b.pitch,-b.bearing,-b.bank,'YXZ')
      const drop=(b.shock||0)*.5+(b.travel||0)*.45
      const crank=[0,.385-drop,.02],seat=[0,.82-drop,.13],head=[0,.91-drop,-.48]
      saddle.position.y=.855-drop
      for(const w of wheels)w.rotation.x=-b.spin
      link(crank,seat,.063,orange);link(seat,head,.058,orange);link(head,crank,.083,orange)
      link([-.39,.99-drop,-.54],[.39,.99-drop,-.54],.035,ink)
      const x=(r.lean||0)*.23,y=1.02-drop-(r.compression||0)*.15,z=.12-(r.weight||0)*.21
      const hips=[x,y,z],chest=[x*1.2,y+.405,z-.32]
      link(hips,chest,.337,0x156487,.215)
      link([x,y+.01,z+.08],[x*1.2,y+.37,z-.19],.21,ink,.078)
      helmet.position.set(x*1.2,y+.57,z-.436);visor.position.copy(helmet.position);visor.position.z-=.151
      for(const side of [-1,1]){
        const rear=[side*.065,.365,.55]
        link(rear,crank,.034,orange);link(rear,seat,.028,orange)
        link([side*.065,.365,-.73],[side*.065,.99-drop,-.54],.045,ink)
        const pedal=[side*.124,.385-drop+side*.16*Math.cos(b.crank),.02+side*.16*Math.sin(b.crank)]
        const knee=[x*.54+side*.153,y-.235,pedal[2]-.18]
        link([x+side*.09,y,z],knee,.149,ink);link(knee,pedal,.103,ink)
        link(pedal,[pedal[0],pedal[1],pedal[2]-.16],.09,white)
        const elbow=[x+side*.355,y+.195,z-.335]
        link([chest[0]+side*.155,chest[1],chest[2]],elbow,.115,0x156487)
        link(elbow,[side*.35,.99-drop,-.54],.081,ink)
      }
    }
    return {root,update}
  }
  function follow(camera,b){
    const a=b.bearing+view.azimuth, h=view.height, dist=4.25
    camera.position.set(b.x-dist*Math.sin(a)*Math.cos(h),b.y+1+dist*Math.sin(h),-b.s+dist*Math.cos(a)*Math.cos(h))
    camera.lookAt(b.x+.65*Math.sin(b.bearing),b.y+.88,-b.s-.65*Math.cos(b.bearing))
    camera.updateMatrixWorld()
  }
  let overlay,avatar
  function chase(world,race,active){
    world.bike.visible=!active
    if(!active)return
    if(!overlay){overlay=new Scene();lights(overlay);avatar=model(overlay)}
    const p=race.p
    const b={...p,x:p.cross,y:p.foot,s:-p.along}
    avatar.update(b,{...race.state,lean:race.state.balance})
    follow(world.camera,b)
    world.sky.position.copy(world.camera.position)
  }
  function draw(renderer,camera){
    const auto=renderer.autoClear
    renderer.autoClear=false;renderer.setRenderTarget(null);renderer.clearDepth()
    renderer.render(overlay,camera);renderer.autoClear=auto
  }
  function park(){
    document.body.innerHTML=`<canvas></canvas><div id="lab"><a href="./">← GENOVA (B)</a>　<b>TEST PARK</b>　<span></span><br><small>V / R3　Camera　 ·　 D-pad　Orbit　 ·　 H / Select　Data　 ·　 R / Y　Reset</small></div>`
    const lab=document.querySelector('#lab'),label=lab.querySelector('span')
    lab.style.cssText='position:fixed;top:16px;left:16px;background:#102435ed;color:white;font: bold 14px/1.7 monospace;padding:12px 17px;border-radius:8px'
    if(innerHeight<500)lab.querySelector('small').style.display='none'
    lab.querySelector('a').style.color='#c5f332'
    const scene=new Scene(),camera=new Camera(64,1,.035,550)
    const renderer=new Renderer({canvas:document.querySelector('canvas'),antialias:true})
    renderer.setClearColor(0xaad6ea);lights(scene)
    function resize(){
      camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix()
      renderer.setPixelRatio(Math.min(1.75,devicePixelRatio));renderer.setSize(innerWidth,innerHeight)
    }
    resize();window.addEventListener('resize',resize)
    box(scene,0x69777a,0,-.1,0,700,.2,700)
    const road=0x465361
    box(scene,road,0,-.045,-50,12,.1,125)
    for(let i=-150;i<=150;i+=5){
      box(scene,0x889693,i,.002,0,.025,.003,300)
      box(scene,0x889693,0,.002,i,300,.003,.025)
    }
    for(const k of [-1,1]){
      box(scene,white,k*5.65,.008,-50,.065,.006,125)
      for(let i=0;i<111;i+=5)box(scene,i%10?white:lime,k*5.4,.01,-i,.38,.006,.11)
      for(let i=-100;i<175;i+=6){
        box(scene,ink,k*86,1.25,-i,.4,2.5,5.95)
        box(scene,orange,k*86,2.5,-i,.44,.1,6)
        box(scene,0x64808c,k*130,0,-i,44,15+12*Math.sin(i*.3),20).rotation.z=.7
      }
    }
    for(const s of [-110,110]){
      for(let i=-180;i<180;i+=13){
        const peak=30+17*Math.cos(i*.085)+9*Math.sin(i*.61)
        box(scene,0x809fad,i,0,-s*2-50,peak,peak,40).rotation.z=.74
        box(scene,0x567778,i,0,-s*1.64-40,peak*.58,peak*.5,22).rotation.z=.67
      }
    }
    for(const start of [...bumps,...ramps]){
      const ramp=ramps.includes(start),h=ramp?(start===42?1:1.65):.95
      const faces=[],edges=[]
      for(let j=0;j<(ramp?1:32);j++){
        const a=ramp?start:start-h+2*h*j/32,b=ramp?start+h:a+2*h/32
        const v=(x,s)=>[x,.007+terrain(x,s),-s]
        for(const [x,y] of [[-5,-4],[-4,4],[4,5]])quad(x===-4?faces:edges,v(x,a),v(y,a),v(y,b),v(x,b))
      }
      if(ramp){
        const end=start+h
        quad(edges,[-4,0,-end],[4,0,-end],[4,h,-end],[-4,h,-end])
        box(scene,lime,0,h+.017,-end,8,.026,.065)
        for(const k of [-1,1])for(let j=0;j<3;j++)box(scene,lime,k*.53,.012,-start+2+j*1.2,.17,.004,1.5).rotation.y=k*.78
      }
      mesh(scene,faces,ramp?0xb47e52:0x94a1a6);mesh(scene,edges,orange)
    }
    const shade=[]
    for(let i=0;i<40;i++){
      const point=j=>[.355*Math.cos(j*Math.PI/20),0,1.03*Math.sin(j*Math.PI/20)]
      shade.push(0,0,0,...point(i),...point(i+1))
    }
    const avatar=model(scene),shadow=mesh(scene,shade,0x253340)
    const cockpit=new Group()
    camera.add(cockpit);scene.add(camera)
    box(cockpit,ink,0,-.34,-.69,.76,.027,.035)
    box(cockpit,orange,0,-.43,-.69,.062,.19,.057)
    for(const k of [-1,1]){
      box(cockpit,ink,.32*k,-.34,-.69,.15,.06,.058)
      box(cockpit,lime,.275*k,-.34,-.69,.024,.061,.059)
    }
    const input=controls(), keys=new Set()
    let sim,paused=false,last=performance.now(),acc=0
    function reset(){sim=sandbox(physics);paused=false;acc=0}
    function pause(lost){paused=lost||!paused;keys.clear()}
    reset();view.third=true
    window.addEventListener('keydown',e=>{
      keys.add(e.code)
      if(e.repeat)return
      if(e.code==='KeyR')reset()
      if(e.code==='Escape')pause(false)
    })
    window.addEventListener('keyup',e=>keys.delete(e.code))
    window.addEventListener('blur',()=>pause(true))
    function frame(now){
      const command=input.poll(keys,sim.bike,true,()=>{paused=false},pause,reset)
      const b=sim.bike
      if(!paused)acc+=Math.min(.1,(now-last)/1000)
      last=now
      while(acc>=1/240){sim.step(command);acc-=1/240}
      avatar.update(b,b.rider)
      shadow.position.set(b.x,terrain(b.x,b.s)+.013,-b.s);shadow.rotation.set(b.air?0:b.pitch,-b.bearing,0,'YXZ')
      if(view.third)follow(camera,b)
      else{
        camera.position.set(b.x+.42*Math.sin(b.bearing),b.y+1.54-(b.rider.compression||0)*.12,-b.s-.42*Math.cos(b.bearing))
        camera.rotation.set(b.pitch*.55-.19,-b.bearing,-b.bank*.28,'YXZ')
      }
      avatar.root.visible=view.third
      cockpit.visible=!view.third
      cockpit.rotation.y=-command.steer*.19
      cockpit.position.y=(b.travel||0)*.34
      label.textContent=paused?'PAUSED · Esc / Start':Math.round(b.speed*3.6)+' km/h · '+(b.air?'AIR':Math.round(b.s)+' m')
      renderer.render(scene,camera);requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  }
  return {park,chase,draw}
}
