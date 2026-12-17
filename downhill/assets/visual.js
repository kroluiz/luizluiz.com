import {view,controls,snapshot,between} from './ride.js?v=flight8'
import {terrain,bumps,ramps,sandbox} from './park.js?v=flight8'

// Local -Z points toward the front. A forward pedal stroke rises behind
// the crank, moves toward the bars across the top, and pushes down in front.
export function pedalPosition(crank,phase,side){
  return [side*.126,crank[1]+side*.165*Math.sin(phase),crank[2]+side*.165*Math.cos(phase)]
}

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
  // Cross sections in longitudinal order. Weld the seams for smooth normals.
  function profile(rows,roundness=1){
    const vertices=[],triangles=[],n=24
    const curve=x=>Math.sign(x)*Math.abs(x)**roundness
    rows.forEach(([h,w,d=w,z=0],i)=>{
      for(let j=0;j<n;j++){
        const a=j*2*Math.PI/n
        vertices.push(w*curve(Math.sin(a)),h,d*curve(Math.cos(a))+z)
        if(i){
          const k=(i-1)*n+j,l=(i-1)*n+(j+1)%n
          triangles.push(k,l,k+n,l,l+n,k+n)
        }
      }
    })
    const g=new Geo()
    g.setAttribute('position',new Attr(new Float32Array(vertices),3))
    g.setIndex(triangles);g.computeVertexNormals()
    return g
  }
  const sphere=profile(Array.from({length:19},(_,i)=>[-Math.cos(i*Math.PI/18),Math.sin(i*Math.PI/18)]))
  const tube=profile([[-.5,0],[-.5,.46],[-.46,.5],[.46,.5],[.5,.46],[.5,0]])
  const beam=profile([[0,.36],[.08,.46],[.38,.43],[.75,.51],[.96,.52],[1,.4]],.64)
  const jersey=profile([[-.09,.1,.065],[0,.162,.117],[.1,.16,.124],[.25,.151,.12],[.46,.158,.119],[.65,.185,.125],[.82,.207,.118],[.94,.196,.112],[1,.14,.094],[1.04,.075,.073]],.84)
  const thigh=profile([[-.14,.03],[-.045,.088],[.08,.099],[.21,.096],[.57,.086],[.81,.078],[.98,.072],[1.07,.046],[1.1,.01]])
  const calf=profile([[-.09,.021],[0,.065],[.13,.068],[.29,.064],[.56,.049],[.8,.041],[.94,.048],[1,.045]])
  const sleeve=profile([[-.16,.01],[-.1,.055],[.04,.082],[.26,.078],[.56,.066],[.92,.061],[1.07,.04],[1.1,.01]])
  const lower=profile([[-.09,.038],[.14,.063],[.35,.058],[.72,.041],[.95,.038],[1,.035]])
  const shell=profile([[-.085,.103,.135],[-.036,.138,.168],[.018,.142,.177],[.076,.132,.157],[.123,.104,.124],[.149,.054,.067],[.154,0,0]],.83)
  const chin=profile([[-.127,.095,.088,-.119],[-.116,.114,.108,-.109],[-.07,.123,.123,-.102],[-.045,.117,.114,-.091]],.72)
  const boot=profile([[-.027,.055,.13],[-.016,.062,.142],[.016,.062,.139],[.042,.061,.114,.018],[.078,.055,.079,.05],[.098,.044,.064,.058]],.66)
  const yoke=profile([[.745,.205,.126],[.82,.214,.123],[.95,.201,.118],[1.02,.13,.093],[1.05,.075,.074]],.84)
  const stripe=profile([[.675,.195,.129],[.736,.205,.128]],.84)
  const waist=profile([[.02,.166,.124],[.13,.163,.128]],.84)
  const armBand=profile([[.26,.08],[.44,.074]])
  // Two-segment reach with an outward bend pole for each knee and elbow.
  function hinge(a,b,first,second,pole){
    const start=new Vec(...a),axis=new Vec(...b).sub(start)
    const distance=Math.max(.001,axis.length())
    axis.normalize()
    const bend=new Vec(...pole)
    bend.addScaledVector(axis,-bend.dot(axis)).normalize()
    const along=(first**2-second**2+distance**2)/(2*distance)
    return start.addScaledVector(axis,along).addScaledVector(bend,Math.sqrt(Math.max(0,first**2-along**2))).toArray()
  }
  function piece(group,shape,color){
    if(!mats.has(color))mats.set(color,new Mat({color,roughness:.65,side:2}))
    const part=new Mesh(shape,mats.get(color))
    part.castShadow=part.receiveShadow=true
    group.add(part);return part
  }
  let inspect=false
  // The physics frame pitches around the cranks under the rider's mass. Slide
  // the rider along the frame to stay there. Rigidly attached, they swung up to
  // half a metre behind the pivot. Reach limits how far they can follow.
  const upright=b=>b.experimental?Math.max(-.16,Math.min(.16,.42*Math.sin(b.pitch))):0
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
      m.position.set(x,y,z);m.userData.rest=y;drivetrain.push([m,m.material])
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
    function segment(shape,a,b,color,width=1,depth=1){
      const m=item(shape,color),v=new Vec(...a),delta=new Vec(...b).sub(v)
      m.position.copy(v);m.scale.set(width,delta.length(),depth)
      m.quaternion.setFromUnitVectors(up,delta.normalize())
      return m
    }
    const pivot=new Vec(),axis=new Vec()
    function update(b,r,third=true){
      index=0
      root.position.set(b.x,b.y,-b.s);root.rotation.set(b.pitch,-b.bearing,-b.bank,'YXZ')
      extras.visible=third
      const travel=b.travel||0,drop=b.experimental?0:(b.shock||0)*.45+travel*.5
      const steer=-(b.steer||0)
      pivot.set(0,third?.82:.811,third?-.366:-.202)
      axis.set(0,.875,.485).normalize()
      front.quaternion.setFromAxisAngle(axis,steer)
      front.position.copy(pivot).applyQuaternion(front.quaternion).negate().add(pivot)
      if(!b.experimental)front.position.y-=travel*.875
      // Re-angle the first-person cockpit about the axle for a longer reach.
      stock.rotation.x=third?-.31:0
      stock.position.set(0,1.03,1.06).applyQuaternion(stock.quaternion)
      stock.position.y+=.374;stock.position.z-=.73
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
      const crank=[0,.365-drop,.055],seat=[0,.72-drop,.162],head=[0,.909,-.348]
      const rearY=.374+(b.experimental?b.shock:0)
      ring.position.y=crank[1];ring.position.z=crank[2]
      for(const [part,mat] of drivetrain){
        part.material=inspect?highlight:mat
        if(part!==ring)part.position.y=part.userData.rest+rearY-.374
      }
      const steel=0x88959c,black=0x10171d,carbon=0x25313a,paintwork=0x0b7378,cloth=0x144654
      link([.088,crank[1]+.08,.055],[.088,rearY+.06,.55],.009,steel)
      link([.088,rearY+.06,.55],[.088,rearY-.045,.592],.009,steel)
      link([.088,rearY-.045,.592],[.088,rearY-.142,.49],.021,black)
      link([.088,rearY-.169,.49],[.088,crank[1]-.08,.055],.009,steel)
      const joint=[0,.76,-.395],bend=[0,.411-drop,-.048]
      segment(beam,seat,head,paintwork,.058,.045)
      segment(beam,joint,head,paintwork,.085,.092)
      segment(beam,joint,bend,paintwork,.079,.102)
      segment(beam,bend,crank,paintwork,.089,.095)
      segment(beam,crank,seat,paintwork,.055,.065)
      link([0,.68-drop,.15],[0,.816-drop,.189],.031,black)
      oval([0,.822-drop,.175],.076,.028,.15,black).rotation.x=-.08
      const anchor=[0,.505-drop,.076],mount=[0,.742,-.173]
      link(anchor,mount,.047,black)
      for(let j=0;j<10;j++){
        const t=.13+j*.066
        oval([0,anchor[1]+t*(mount[1]-anchor[1]),anchor[2]+t*(mount[2]-anchor[2])],.039,.008,.039,orange).rotation.x=-.8
      }
      const x=(r.lean||0)*.205,y=1.016-drop-(r.compression||0)*.137,z=.166-(r.weight||0)*.205-upright(b)
      const hips=[x,y,z],chest=[x*1.1,y+.337+(r.compression||0)*.016,z*.58-.246-.2*upright(b)]
      oval(hips,.168,.124,.126,black)
      const torso=segment(jersey,hips,chest,cloth)
      // Shoulder yoke, race stripe and waist panel follow the spine.
      for(const [shape,color] of [[yoke,white],[stripe,orange],[waist,black]]){
        const part=item(shape,color)
        part.position.copy(torso.position);part.quaternion.copy(torso.quaternion);part.scale.copy(torso.scale)
      }
      const hx=chest[0],hy=chest[1]+.174,hz=chest[2]-.136
      link(chest,[hx,hy,hz],.139,black)
      const helmet=item(shell,white)
      helmet.position.set(hx,hy,hz)
      const guard=item(chin,black);guard.position.copy(helmet.position)
      oval([hx,hy-.008,hz],.148,.049,.184,black)
      oval([hx,hy-.015,hz-.14],.126,.054,.058,0xf37827)
      oval([hx,hy+.082,hz-.145],.157,.016,.157,carbon).rotation.x=.14
      oval([hx,hy+.092,hz-.15],.15,.009,.15,white).rotation.x=.14
      for(const side of [-1,1]){
        for(const dz of [-.09,.064])oval([hx+side*.057,hy+.126,hz+dz],.014,.012,.048,black).rotation.x=dz*4.5
        oval([hx+side*.13,hy-.038,hz-.034],.016,.055,.052,carbon)
        oval([hx+side*.144,hy-.026,hz-.045],.006,.012,.012,orange)
        const rear=[side*.07,rearY,.55],pivot=[side*.053,.465-drop,.085]
        const rocker=[side*.054,.648-drop+(rearY-.374)*.36,.235]
        segment(beam,rear,pivot,carbon,.027,.052)
        segment(beam,rear,rocker,paintwork,.022,.032)
        link(rocker,[side*.036,.611-drop,.077],.036,carbon)
        for(const q of [pivot,rocker,rear])oval(q,.019,.025,.025,steel)
        const pedal=pedalPosition(crank,b.crank,side)
        link([side*.09,crank[1],crank[2]],[side*.09,pedal[1],pedal[2]],.029,black,.039)
        link([side*.08,pedal[1],pedal[2]],[side*.18,pedal[1],pedal[2]],.021,orange)
        const ankle=[pedal[0],pedal[1]+.082,pedal[2]+.06],hip=[x+side*.085,y,z]
        const knee=hinge(hip,ankle,.422,.438,[side*.21,.12,-1])
        segment(thigh,hip,knee,black)
        segment(calf,knee,ankle,carbon)
        oval([knee[0],knee[1],knee[2]-.027],.073,.087,.062,black)
        const shoe=item(boot,ink);shoe.position.set(pedal[0],pedal[1]+.035,pedal[2])
        oval([pedal[0],pedal[1]+.012,pedal[2]],.064,.018,.144,white)
        const shoulder=[chest[0]+side*.158,chest[1]-.052,chest[2]+.028]
        const hand=new Vec(side*.414,-.464,-.45).applyQuaternion(stock.quaternion).add(stock.position).applyQuaternion(front.quaternion).add(front.position)
        const elbow=hinge(shoulder,hand.toArray(),.305,.29,[side*.38,-.39,.79])
        segment(sleeve,shoulder,elbow,cloth)
        segment(lower,elbow,hand.toArray(),black)
        segment(armBand,shoulder,elbow,white)
        oval(elbow,.061,.065,.064,black)
      }
    }
    return {root,update,ready,get status(){return failed?'Bike asset failed':bike?'':'Loading bike…'}}
  }
  // Tip the chase view slightly with the hill. Following it fully hides the drop.
  function follow(camera,b,slope=0){
    // Hold the view still while a fallen bike spins.
    const a=(b.facing??b.bearing)+view.azimuth, h=view.height-.25*slope*Math.cos(a), dist=inspect?3.3:3.93
    const focus=b.cameraAnchor||{x:b.x,y:b.y+.92,s:b.s}
    camera.position.set(focus.x-dist*Math.sin(a)*Math.cos(h),focus.y+.08+dist*Math.sin(h),-focus.s+dist*Math.cos(a)*Math.cos(h))
    camera.lookAt(focus.x+.65*Math.sin(b.bearing),focus.y-.04,-focus.s-.65*Math.cos(b.bearing))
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
    if(location.search!=='?sandbox')history.replaceState(null,'','?sandbox')
    const trailModule=await import('./trail.js?v=flight8')
    const modes=document.createElement('nav')
    modes.style.cssText='display:flex;gap:6px;margin-top:6px;flex-wrap:wrap'
    lab.append(modes)
    label.textContent='Loading Rapier…'
    let engine
    try{engine=await import('./experimental.js?v=flight8')}
    catch(error){console.error(error)}
    let test=!!engine,flat=false,onTrail=false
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
    const ground=scene.children.at(-1)
    const startPark=scene.children.length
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
    const rampSets=[]
    for(const start of [...bumps,...ramps]){
      const ramp=ramps.includes(start),h=ramp?(start===42?1:1.65):.95
      for(const curved of ramp&&engine?[true,false]:[false]){
      const surfaceHeight=curved?engine.terrain:terrain
      const faces=[],edges=[]
      for(let j=0;j<(ramp&&!curved?1:32);j++){
        const a=ramp&&!curved?start:start-h+2*h*j/32,b=ramp&&!curved?start+h:start-h+2*h*(j+1)/32
        const v=(x,s)=>[x,.009+surfaceHeight(x,s),-s]
        for(const [x,y] of [[-5,-4],[-4,4],[4,5]])quad(x===-4?faces:edges,v(x,a),v(y,a),v(y,b),v(x,b))
      }
      if(ramp&&!curved){
        const end=start+h
        quad(edges,[-4,0,-end],[4,0,-end],[4,h,-end],[-4,h,-end])
        box(scene,lime,0,h+.017,-end,8,.026,.065)
        for(const k of [-1,1])for(let j=0;j<3;j++)box(scene,lime,k*.53,.012,-start+2+j*1.2,.17,.004,1.5).rotation.y=k*.78
      }
      const panels=[mesh(scene,faces,ramp?0xb47e52:0x94a1a6),mesh(scene,edges,orange)]
      if(ramp)rampSets.push({curved,panels})
      }
    }
    const parkMeshes=scene.children.slice(startPark)
    const trail=trailModule.buildTrail({scene,Geo,Mesh,Mat,Attr,Group,box,texture})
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
      m.color.set(onTrail&&m===ground.material?0x839461:0xffffff);m.needsUpdate=true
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
    guide.innerHTML='<button style="cursor:pointer;color:#c5f332;font-weight:bold">PARTS GUIDE　·　P</button><div hidden><hr><b>Genova assets</b><br>Front wheel, fork, bars, levers and gloves. First person also uses the sleeves and partial frame.<br><br><b style="color:#ff995f">Orange highlights · stand-ins</b><br>Duplicated front wheel at the rear, frame, shock, cranks, drivetrain, helmet and rider body.<br><br><b>Still missing</b><br>A scanned rider, detailed rear hub and moving chain links.</div>'
    document.body.append(guide)
    const toggle=()=>{
      inspect=!inspect;guide.lastChild.hidden=!inspect
      if(inspect){view.third=true;view.azimuth=-1.36;view.height=.15}
      else {view.azimuth=0;view.height=.32}
      guide.firstChild.blur()
    }
    guide.firstChild.onclick=toggle
    window.addEventListener('keydown',e=>{if(!e.repeat&&e.code==='KeyP')toggle()})
    const input=controls(), keys=new Set()
    let sim,before=null,paused=false,last=performance.now(),acc=0
    let letGo=false
    // Get up a few metres back, on the line and already rolling.
    function getUp(){
      const old=sim.bike,s=Math.max(onTrail?0:-20,old.s-5)
      const at=onTrail?trailModule.line(s):Math.max(-30,Math.min(30,flat?old.x:0))
      const heading=onTrail?Math.atan(trailModule.line(s+.5)-trailModule.line(s-.5)):0
      sim.dispose();before=null;acc=0
      sim=engine.experimental({...physics,real:true,heading},2.2,at,onTrail?trailModule.trailHeight:engine.terrain,s)
    }
    function reset(){
      sim?.dispose?.();before=null
      const mode={...physics,real:handling.value==='real'}
      if(onTrail)sim=engine.experimental(mode,Number(entry.value)/3.6,0,trailModule.trailHeight,Number(station.value))
      else sim=test?engine.experimental(mode,flat?10:0,flat?18:0):sandbox(physics)
      paused=flat||(onTrail&&Number(entry.value)>0);acc=0
    }
    function pause(lost){paused=lost||!paused;keys.clear()}
    const station=document.createElement('select')
    station.setAttribute('aria-label','Trail start')
    station.style.cssText='font:700 13px system-ui;background:#18384b;color:white;border:1px solid #809492;border-radius:5px;padding:5px;cursor:pointer'
    for(const [name,start] of trailModule.sections)station.add(new Option(name+' · '+start+' m',start))
    const entry=document.createElement('select')
    entry.setAttribute('aria-label','Entry speed')
    entry.style.cssText=station.style.cssText
    for(const speed of [0,22,36,50,65])entry.add(new Option(speed?speed+' km/h':'Standing start',speed))
    const handling=document.createElement('select')
    handling.setAttribute('aria-label','Steering')
    handling.style.cssText=station.style.cssText
    handling.add(new Option('Real lean','real'));handling.add(new Option('Old steering','old'))
    const hint=document.createElement('div')
    hint.style.cssText='font:13px system-ui;margin-top:8px;display:flex;flex-wrap:wrap;gap:8px;align-items:center'
    const info=document.createElement('span')
    hint.append(info,station,entry,handling);lab.append(hint)
    station.onchange=()=>{station.blur();keys.clear();reset()}
    entry.onchange=()=>{entry.blur();keys.clear();reset()}
    handling.onchange=()=>{handling.blur();keys.clear();reset()}
    function changeSection(delta){
      if(!onTrail)return
      station.selectedIndex=(station.selectedIndex+delta+station.length)%station.length
      station.onchange()
    }
    function choose(mode){
      onTrail=mode==='trail';trail.visible=onTrail
      for(const m of parkMeshes)m.visible=!onTrail
      ground.visible=!onTrail
      if(onTrail)ground.material.color.set(0x839461)
      else ground.material.color.set(0xffffff)
      station.style.display=entry.style.display=onTrail?'block':'none'
      info.textContent={trail:'Start at',park:'Straight lane with six bumps and two launch ramps.',flat:'Coast from 36 km/h on level ground. Press Start or Esc.',classic:'Original handling on the straight ramp lane.'}[mode]
      test=mode!=='classic';flat=mode==='flat'
      for(const {curved,panels} of rampSets)for(const mesh of panels)mesh.visible=!onTrail&&curved===test
      for(const button of modes.children){
        const active=button.value===mode
        button.setAttribute('aria-pressed',String(active))
        button.style.background=active?'#c5f332':'#395362'
        button.style.color=active?'#102435':'white'
      }
      tires.hidden=!test;handling.style.display=test?'block':'none';keys.clear();reset()
    }
    for(const [mode,name] of [['trail','Trail'],['park','Bumps & ramps'],['flat','Rolling start'],['classic','Old physics']]){
      const button=document.createElement('button')
      button.value=mode;button.textContent=name
      button.disabled=!engine&&mode!=='classic'
      button.style.cssText='font:700 12px system-ui;padding:6px 10px;border-radius:5px;cursor:pointer'
      button.onclick=()=>{button.blur();choose(mode)}
      modes.append(button)
    }
    choose(engine?'trail':'classic');view.third=true
    window.addEventListener('keydown',e=>{
      keys.add(e.code)
      if(e.repeat)return
      if(e.code==='KeyR')reset()
      if(e.code==='KeyN')changeSection(e.shiftKey?-1:1)
      if(e.code==='Escape')pause(false)
    })
    window.addEventListener('keyup',e=>keys.delete(e.code))
    window.addEventListener('blur',()=>pause(true))
    function frame(now){
      const command=input.poll(keys,sim.bike,true,()=>{paused=false},pause,reset,changeSection)
      if(sim.bike.real&&sim.bike.crashed){
        // Wait for a fresh press, so pedalling into a crash shows the crash.
        if(!command.pedal)letGo=true
        else if(letGo&&!paused&&sim.bike.down>.5&&sim.bike.speed<1.2)getUp()
      }else letGo=false
      const b=sim.bike
      if((flat||(onTrail&&Number(entry.value)))&&paused&&command.pedal&&document.hasFocus())paused=false
      if(!paused)acc+=Math.min(.1,(now-last)/1000)
      last=now
      while(acc>=1/240){
        acc-=1/240
        if(acc<1/240)before=snapshot(b)
        sim.step(command)
      }
      if(!test){b.steer=command.steer*.21;b.brake=command.brake}
      else{
        tires.hidden=inspect&&innerWidth<870
        const row=name=>{
          const force=Math.round(b[name+'N']||0),angle=(b[name+'SlipDeg']||0).toFixed(1)
          const contact=b[name+'Status']!=='AIR'
          const used=Math.round(100*b[name+'Skid'])
          const fill=contact?Math.round(used/10):0
          const bar='█'.repeat(fill)+'·'.repeat(10-fill)
          const percent=contact?String(used).padStart(3)+'%':'  — '
          return name.toUpperCase().padEnd(5)+' '+String(force).padStart(4)+' N  '+bar+' '+percent+' '+angle.padStart(5)+'° '+b[name+'Status']
        }
        tires.textContent='TIRE    LOAD     GRIP USED         SLIP\n'+row('front')+'\n'+row('rear')+'\nPitch '+(b.pitch*180/Math.PI).toFixed(1)+'°   Travel F/R '+Math.round(1000*(b.frontStroke||0))+' / '+Math.round(1000*(b.rearStroke||0))+' mm'
        if(b.real)tires.textContent+='\nLean  '+Math.abs(b.bank*180/Math.PI).toFixed(0).padStart(2)+'° '+(b.bank>.02?'right':b.bank<-.02?'left':'')
        if(b.flightTime>.065)tires.textContent+='\n'+(b.airControl?'PITCH CONTROL':'TAKEOFF ASSIST')+'   '+Math.round(b.pitchRate*180/Math.PI)+'°/s'
      }
      // Everything below places objects. Readouts above use the latest tick.
      const pose=between(before,b,acc*240)
      if(test){
        // The fork slides at an angle, so it moves further than the axle rises.
        pose.travel=b.frontDrawn===undefined?pose.travel:pose.frontDrawn/.875
        pose.shock=pose.rearDrawn??pose.shock
      }
      avatar.update(pose,pose.rider,view.third)
      if(onTrail){
        trail.userData.update(b.s)
        const zone=trailModule.sections.filter(([,s])=>s<=b.s+.1).at(-1)
        info.textContent=(b.s>265?'Finish':zone?.[0]||'Run-up')+'　·　LB / RB or N'
      }
      key.position.set(pose.x+6,pose.y+10,-pose.s+4);key.target.position.set(pose.x,pose.y,-pose.s)
      if(view.third)follow(camera,pose,onTrail&&!inspect?Math.atan(trailModule.grade(pose.s)):0)
      else{
        const offset=new Vec(.13*(pose.rider.lean||0),1.485-(pose.rider.compression||0)*.065,.445-(pose.rider.weight||0)*.048-upright(pose))
        camera.position.copy(offset.applyQuaternion(avatar.root.quaternion)).add(avatar.root.position)
        camera.rotation.set(pose.pitch*.65-.335,-pose.bearing,-pose.bank*.37,'YXZ')
      }
      sky.position.copy(camera.position)
      label.textContent=avatar.status||(b.crashed?(b.cause?b.cause+' · A / W get up · Y / R restart':'CRASH · R / Y'):(flat||(onTrail&&Number(entry.value)))&&paused?'ROLLING START · Esc / Start':paused?'PAUSED · Esc / Start':Math.round(b.speed*3.6)+' km/h · '+((test?b.flightTime>.065:b.air)?'AIR':Math.round(b.s)+' m'))
      renderer.render(scene,camera);requestAnimationFrame(frame)
    }
    avatar.ready.finally(()=>{last=performance.now();requestAnimationFrame(frame)})
  }
  return {park,chase,draw}
}
