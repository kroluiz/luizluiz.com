import {view,controls} from './ride.js?v=rapier1'
import {terrain,bumps,ramps,sandbox} from './park.js?v=rapier1'

export function visuals({Scene,Group,Mesh,Geo,Attr,Mat,Light,Vec,Camera,Renderer,physics,loadBike,rig,texture,Basic}){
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
  // Unit surfaces for the missing chassis, kit and joints.
  function surface(rows,cols,point){
    const p=[],uv=[]
    for(let i=0;i<rows;i++)for(let j=0;j<cols;j++){
      for(const [x,y] of [[0,0],[1,0],[1,1],[0,0],[1,1],[0,1]]){
        const u=(j+x)/cols,v=(i+y)/rows
        p.push(...point(u*Math.PI*2,v));uv.push(u,v)
      }
    }
    const geo=new Geo()
    geo.setAttribute('position',new Attr(new Float32Array(p),3))
    geo.setAttribute('uv',new Attr(new Float32Array(uv),2))
    geo.computeVertexNormals()
    return geo
  }
  const sphere=surface(16,24,(a,t)=>[Math.sin(a)*Math.sin(t*Math.PI),-Math.cos(t*Math.PI),Math.cos(a)*Math.sin(t*Math.PI)])
  const tube=surface(1,14,(a,t)=>[Math.sin(a)*.5,t-.5,Math.cos(a)*.5])
  function piece(group,shape,color){
    if(!mats.has(color))mats.set(color,new Mat({color,roughness:.65,side:2}))
    const part=new Mesh(shape,mats.get(color))
    part.castShadow=part.receiveShadow=true
    group.add(part);return part
  }
  let inspect=false
  function model(scene){
    const root=new Group(),extras=new Group(),front=new Group()
    scene.add(root);root.add(extras,front)
    const stock=new Group(),replacement=new Group()
    front.add(stock);extras.add(replacement)
    let bike,wheel,spare,shirt,paint,failed=false
    const movements=[]
    const highlight=new Mat({color:0xff661c,roughness:.65,side:2})
    const ready=loadBike?.().then(obj=>{
      bike=obj;wheel=bike.getObjectByName('Wheel')
      spare=wheel.clone();replacement.add(spare)
      bike.traverse(m=>{
        if(!m.isMesh)return
        m.castShadow=m.receiveShadow=true
        const mat=m.material,name=mat.name
        mat.metalness=Math.min(.42,mat.metalness)
        if(mat.map)mat.map.anisotropy=8
        if(name==='Jersey')shirt=m
        if(name==='Powder coat')paint=m
        if(m.parent!==wheel)movements.push(...rig(m))
      })
      stock.add(bike)
    }).catch(e=>{failed=true;console.warn('Bike unavailable',e)})
    const drivetrain=[]
    function disc(radius,x,y,z,thickness){
      const m=piece(extras,tube,0x525b63)
      m.rotation.z=Math.PI/2;m.scale.set(radius*2,thickness,radius*2)
      m.position.set(x,y,z);drivetrain.push([m,m.material])
      return m
    }
    const ring=disc(.08,.088,.385,.02,.013)
    for(let i=0;i<6;i++)disc(.097-i*.011,.048+.005*i,.374,.55,.004)
    disc(.029,.088,.232,.49,.016)
    disc(.024,.088,.329,.592,.016)
    const parts=[],up=new Vec(0,1,0)
    let index=0
    function item(geo,color){
      const m=parts[index]??=piece(extras,geo,color)
      m.material=inspect?highlight:mats.get(color)
      index++;return m
    }
    function oval(pos,w,h,d,color){
      const m=item(sphere,color);m.position.set(...pos);m.scale.set(w,h,d)
      return m
    }
    function link(a,b,w,color,d=w){
      const m=item(tube,color),v=new Vec(...a),delta=new Vec(...b).sub(v)
      m.position.copy(v).addScaledVector(delta,.5)
      m.scale.set(w,delta.length()+w*.2,d);m.quaternion.setFromUnitVectors(up,delta.normalize())
    }
    const pivot=new Vec(0,.811,-.202),axis=new Vec(0,.875,.485).normalize()
    function update(b,r,third=true){
      index=0
      root.position.set(b.x,b.y,-b.s);root.rotation.set(b.pitch,-b.bearing,-b.bank,'YXZ')
      extras.visible=third
      const travel=b.travel||0,drop=(b.shock||0)*.45+travel*.5
      const steer=-(b.steer||0)
      front.quaternion.setFromAxisAngle(axis,steer)
      front.position.copy(pivot).applyQuaternion(front.quaternion).negate().add(pivot)
      if(!b.experimental)front.position.y-=travel*.875
      stock.position.set(0,1.404,.33)
      if(bike){
        wheel.rotation.x=-b.spin;spare.rotation.x=-(b.rearSpin??b.spin)
        wheel.position.set(0,-1.03+travel*.875,-1.06+travel*.485)
        spare.position.set(0,.374+(b.experimental?b.shock:0),.55)
        spare.traverse(m=>{
          if(!m.isMesh)return
          m.userData.base??=m.material
          m.material=inspect?highlight:m.userData.base
        })
        shirt.visible=!third
        paint.visible=!third
        for(const fn of movements)fn(b)
      }
      const crank=[0,.385-drop,.02],seat=[0,.82-drop,.13],head=[0,.81-travel*.875,-.202]
      ring.position.y=crank[1]
      for(const [part,mat] of drivetrain)part.material=inspect?highlight:mat
      link([.088,crank[1]+.08,.02],[.088,.434,.55],.011,0x3b4144)
      link([.088,.434,.55],[.088,.329,.592],.011,0x3b4144)
      link([.088,.329,.592],[.088,.232,.49],.023,ink)
      link([.088,.205,.49],[.088,crank[1]-.08,.02],.011,0x3b4144)
      for(const side of [-1,1]){
        const y=crank[1]+side*.16*Math.cos(b.crank),z=.02+side*.16*Math.sin(b.crank)
        link([side*.08,y,z],[side*.175,y,z],.026,ink)
      }
      const x=(r.lean||0)*.23,y=1.015-drop-(r.compression||0)*.15,z=.12-(r.weight||0)*.21
      const hips=[x,y,z],chest=[x*1.2,y+.405,z-.32]
      link(crank,seat,.064,orange);link(seat,head,.063,orange)
      link(head,[0,.63-drop,-.19],.085,orange);link([0,.63-drop,-.19],crank,.087,orange)
      link(seat,[0,.89-drop,.15],.03,ink)
      oval([0,.91-drop,.15],.076,.035,.145,ink)
      link([0,.51-drop,.05],[0,.7-drop,-.12],.044,ink)
      for(let j=0;j<8;j++)oval([0,.525-drop+j*.021,.04-j*.019],.036,.013,.036,0xe45926).rotation.x=-.74
      oval(hips,.181,.15,.146,ink)
      link(hips,chest,.337,0x154658,.23)
      oval(chest,.218,.13,.136,0x154658)
      link([x,y+.042,z+.09],[x*1.2,y+.37,z-.19],.219,ink,.078)
      link([x,y+.1,z+.074],[x*1.2,y+.32,z-.105],.024,lime,.024)
      const hx=x*1.2,hy=y+.59,hz=z-.435
      link(chest,[hx,hy,hz],.14,ink)
      oval([hx,hy,hz],.145,.149,.18,0xf0edda)
      oval([hx,hy-.018,hz-.015],.15,.068,.185,ink)
      oval([hx,hy-.016,hz-.149],.129,.055,.065,0x167789)
      oval([hx,hy-.097,hz-.118],.134,.045,.119,ink)
      oval([hx,hy+.082,hz-.155],.157,.018,.139,lime).rotation.x=.15
      for(const side of [-1,1]){
        const rear=[side*.065,.374+(b.experimental?b.shock:0),.55]
        link(rear,crank,.036,orange);link(rear,seat,.03,orange)
        const pedal=[side*.124,.385-drop+side*.16*Math.cos(b.crank),.02+side*.16*Math.sin(b.crank)]
        link(crank,pedal,.025,0x444a50)
        const knee=[x*.54+side*.153,y-.235,pedal[2]-.18]
        link([x+side*.09,y,z],knee,.149,ink);link(knee,pedal,.113,ink)
        oval(knee,.078,.089,.08,0x27343e)
        oval([pedal[0],pedal[1]+.025,pedal[2]-.018],.067,.057,.136,0x354454)
        oval([pedal[0],pedal[1]-.009,pedal[2]-.018],.068,.023,.14,white)
        const elbow=[x+side*.395,y+.18,z+.015]
        const hand=new Vec(side*.414,.94,-.08).applyQuaternion(front.quaternion).add(front.position).toArray()
        link([chest[0]+side*.155,chest[1],chest[2]],elbow,.124,0x154658)
        oval(elbow,.065,.069,.07,ink)
        link(elbow,hand,.094,ink)
        oval([hx+side*.067,hy+.13,hz+.017],.021,.018,.075,ink)
      }
    }
    return {root,update,ready,get status(){return failed?'Bike asset failed':bike?'':'Loading bike…'}}
  }
  function follow(camera,b){
    const a=b.bearing+view.azimuth, h=view.height, dist=inspect?3.3:4.25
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
  async function park(){
    document.body.innerHTML=`<canvas></canvas><div id="lab"><a href="./">← GENOVA (B)</a>　<b>TEST PARK</b>　<span></span><br><small>V / R3　Camera　 ·　 D-pad　Orbit　 ·　 H / Select　Data　 ·　 R / Y　Reset</small></div>`
    const lab=document.querySelector('#lab'),label=lab.querySelector('span')
    lab.style.cssText='position:fixed;top:16px;left:16px;background:#102435ed;color:white;font: bold 14px/1.7 monospace;padding:12px 17px;border-radius:8px'
    if(innerHeight<500)lab.querySelector('small').style.display='none'
    lab.querySelector('a').style.color='#c5f332'
    const params=new URLSearchParams(location.search)
    const test=params.has('experimental'),flat=test&&params.has('flat')
    const modes=document.createElement('nav')
    modes.style.cssText='display:flex;gap:6px;margin-top:6px;flex-wrap:wrap'
    for(const [name,url,active] of [
      ['Classic','?sandbox',!test],['Experimental','?sandbox&experimental',test&&!flat],
      ['Flat · 36 km/h','?sandbox&experimental&flat',flat]]){
      const a=document.createElement('a')
      a.href=url;a.textContent=name
      a.style.cssText='font:700 12px system-ui;padding:6px 10px;border-radius:5px;text-decoration:none;background:'+(active?'#c5f332;color:#102435':'#395362;color:white')
      if(active)a.setAttribute('aria-current','page')
      modes.append(a)
    }
    lab.append(modes)
    let engine
    if(test){
      label.textContent='Loading Rapier…'
      try{engine=await import('./experimental.js?v=rapier1')}
      catch(error){label.textContent='Rapier unavailable · try Classic';console.error(error);return}
    }
    const surfaceHeight=test?engine.terrain:terrain
    const tires=document.createElement('div')
    tires.style.cssText='position:fixed;right:14px;bottom:12px;background:#102435ee;color:white;padding:12px 15px;border-radius:8px;font:bold 12px/1.65 monospace;white-space:pre;pointer-events:none'
    if(test)document.body.append(tires)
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
    box(scene,road,0,-.042,-50,12,.1,125)
    for(let i=-90;i<=90;i+=5){
      box(scene,0x889693,i,.005,0,.025,.003,240)
      box(scene,0x889693,0,.005,i,180,.003,.025)
    }
    for(const k of [-1,1]){
      box(scene,white,k*5.65,.012,-50,.065,.006,125)
      for(let i=0;i<111;i+=5)box(scene,i%10?white:lime,k*5.4,.013,-i,.38,.006,.11)
      for(let i=-100;i<175;i+=6){
        box(scene,ink,k*86,1.25,-i,.4,2.5,5.95)
        box(scene,orange,k*86,2.5,-i,.44,.1,6)
      }
    }
    for(const start of [...bumps,...ramps]){
      const ramp=ramps.includes(start),h=ramp?(start===42?1:1.65):.95
      const faces=[],edges=[]
      for(let j=0;j<(ramp&&!test?1:32);j++){
        const a=ramp&&!test?start:start-h+2*h*j/32,b=ramp&&!test?start+h:start-h+2*h*(j+1)/32
        const v=(x,s)=>[x,.009+surfaceHeight(x,s),-s]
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
    const avatar=model(scene)
    scene.add(camera)
    const key=scene.children.find(c=>c.isDirectionalLight)
    key.castShadow=true;scene.add(key.target)
    key.shadow.mapSize.set(1536,1536)
    Object.assign(key.shadow.camera,{left:-10,right:10,top:10,bottom:-10,near:.1,far:45})
    key.shadow.camera.updateProjectionMatrix()
    key.shadow.bias=-.00025;key.shadow.normalBias=.012
    renderer.shadowMap.enabled=true
    const sky=new Mesh(surface(52,100,(a,t)=>[Math.sin(a)*Math.sin(t*Math.PI),-Math.cos(t*Math.PI),Math.cos(a)*Math.sin(t*Math.PI)]),new Basic({side:2,depthWrite:false}))
    sky.scale.setScalar(460);sky.visible=false;sky.renderOrder=-1
    scene.add(sky)
    texture('./assets/liguria.webp').then(map=>{
      map.colorSpace='srgb';sky.material.map=map;sky.material.needsUpdate=true;sky.visible=true
    }).catch(console.warn)
    async function detail(m,name){
      const [map,normal]=await Promise.all(['','-n'].map(ext=>texture('./assets/textures/'+name+ext+'.webp')))
      map.colorSpace='srgb'
      for(const tex of [map,normal]){
        tex.wrapS=tex.wrapT=1000;tex.anisotropy=8;tex.needsUpdate=true
      }
      m.map=map;m.normalMap=normal;m.normalScale.set(.48,.48)
      m.color.set(0xffffff);m.needsUpdate=true
    }
    const surfaces=new Map([[road,'strada'],[0x69777a,'concrete-aged'],[0xb47e52,'ramp'],[0x94a1a6,'concrete']])
    for(const [color,name] of surfaces){
      const mat=mats.get(color)
      for(const obj of scene.children){
        if(!obj.isMesh||obj.material!==mat)continue
        const pos=obj.geometry.attributes.position,uv=[]
        for(let i=0;i<pos.count;i++)uv.push((pos.getX(i)*obj.scale.x+obj.position.x)/3,(pos.getZ(i)*obj.scale.z+obj.position.z)/3)
        obj.geometry.setAttribute('uv',new Attr(new Float32Array(uv),2))
        obj.receiveShadow=true
      }
      detail(mat,name).catch(console.warn)
    }
    const guide=document.createElement('aside')
    guide.style.cssText='position:fixed;right:14px;top:16px;color:#eef4f4;background:#102435ec;border-radius:8px;padding:12px 16px;font:13px/1.55 system-ui;max-width:270px;cursor:default'
    if(innerWidth<870){
      guide.style.cssText+=';top:auto;bottom:12px;padding:8px 10px;font-size:11px;max-width:215px'
      lab.style.maxWidth='90vw'
    }
    guide.innerHTML='<button style="cursor:pointer;color:#c5f332;font-weight:bold">PARTS GUIDE　·　P</button><div hidden><hr><b>Genova assets</b><br>Front wheel, fork, bars, levers and gloves. First person also uses the sleeves and partial frame.<br><br><b style="color:#ff995f">Orange highlights · stand-ins</b><br>Duplicated front wheel at the rear, frame, shock, cranks, drivetrain, helmet and rider body.<br><br><b>Still missing</b><br>A rigged rider, detailed rear assembly and animated chain.</div>'
    document.body.append(guide)
    const toggle=()=>{
      inspect=!inspect;guide.lastChild.hidden=!inspect
      if(inspect){view.third=true;view.azimuth=-1.18;view.height=.18}
      else {view.azimuth=0;view.height=.32}
      guide.firstChild.blur()
    }
    guide.firstChild.onclick=toggle
    window.addEventListener('keydown',e=>{if(!e.repeat&&e.code==='KeyP')toggle()})
    const input=controls(), keys=new Set()
    let sim,paused=false,last=performance.now(),acc=0
    function reset(){
      sim?.dispose?.()
      sim=test?engine.experimental(physics,flat?10:0,flat?18:0):sandbox(physics)
      paused=flat;acc=0
    }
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
      if(flat&&paused&&command.pedal&&document.hasFocus())paused=false
      if(!paused)acc+=Math.min(.1,(now-last)/1000)
      last=now
      while(acc>=1/240){sim.step(command);acc-=1/240}
      if(!test){b.steer=command.steer*.21;b.brake=command.brake}
      else{
        tires.hidden=inspect&&innerWidth<870
        const row=name=>{
          const force=Math.round(b[name+'N']||0),angle=(b[name+'SlipDeg']||0).toFixed(1)
          const pct=Math.min(10,Math.round(force/100))
          return name.toUpperCase()+' '+('█'.repeat(pct)+'·'.repeat(10-pct))+' '+String(force).padStart(4)+' N  '+angle.padStart(5)+'°  '+(b[name+'Status']||'—')
        }
        tires.textContent='RAPIER    NORMAL LOAD         SLIP   CONTACT\n'+row('front')+'\n'+' '+row('rear')+'\nPitch '+(b.pitch*180/Math.PI).toFixed(1)+'°   Travel F/R '+Math.round(1000*(b.frontStroke||0))+' / '+Math.round(1000*(b.rearStroke||0))+' mm'
      }
      avatar.update(b,b.rider,view.third)
      key.position.set(b.x+6,b.y+10,-b.s+4);key.target.position.set(b.x,b.y,-b.s)
      if(view.third)follow(camera,b)
      else{
        const offset=new Vec(.13*(b.rider.lean||0),1.485-(b.rider.compression||0)*.065,.445-(b.rider.weight||0)*.048)
        camera.position.copy(offset.applyQuaternion(avatar.root.quaternion)).add(avatar.root.position)
        camera.rotation.set(b.pitch*.65-.335,-b.bearing,-b.bank*.37,'YXZ')
      }
      sky.position.copy(camera.position)
      label.textContent=avatar.status||(b.crashed?'CRASH · R / Y':flat&&paused?'ROLLING START · Esc / Start':paused?'PAUSED · Esc / Start':Math.round(b.speed*3.6)+' km/h · '+(b.air?'AIR':Math.round(b.s)+' m'))
      renderer.render(scene,camera);requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  }
  return {park,chase,draw}
}
