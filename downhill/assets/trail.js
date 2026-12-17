// The physics sampler and track mesh share the same features in metres.
export const sections=[
  ['Flow berms',0],['Tight berms',61],['Tabletops',110],['Rock gardens',162],
  ['Root webs',196],['Ruts',226]
]
const pi=Math.PI,clamp=x=>Math.min(1,Math.max(0,x))
const smooth=x=>clamp(x)**2*(3-2*clamp(x))
const fades=(x,a,b,r)=>smooth((x-a)/r)*smooth((b-x)/r)
// The hill under the features. Each entry eases into a new grade over w metres.
const grades=[[-5,8,-.13],[57,8,-.10],[104,8,-.11],[161,6,-.17],[195,6,-.15],[224,6,-.12],[258,16,0]]
const ease=t=>t<=0?0:t>=1?t-.5:t*t*t-t**4/2
export function elevation(s){
  let y=0,last=0
  for(const [at,w,g] of grades){y+=(g-last)*w*ease((s-at)/w);last=g}
  return y
}
export function grade(s){
  let sum=0,last=0
  for(const [at,w,g] of grades){sum+=(g-last)*smooth((s-at)/w);last=g}
  return sum
}
const curves=[[10,47,7.5,.55],[66,32,-5,.88]]
export function line(s){
  for(const [start,length,offset] of curves){
    const t=(s-start)/length
    if(t>0&&t<1)return offset*Math.sin(pi*t)**2
  }
  return 0
}
function bank(d,s){
  for(const [start,length,offset,height] of curves){
    const t=(s-start)/length
    if(t<=0||t>=1)continue
    const bend=Math.cos(t*2*pi)*Math.sign(offset)
    const outside=-Math.sign(bend)*d
    const wall=smooth((outside+.55)/3.7)
    return height*fades(t,0,1,.105)*Math.abs(bend)**.68*wall*1.7
  }
  return 0
}
// Lip, run-up, height, table, landing. Long landings and a clear gap between
// jumps, because the hill carries much more speed than the old flat trail.
const jumps=[[120,3.3,.64,5,9],[148,4.3,1.1,6,10]]
function jump(d,s){
  for(const [lip,run,height,table,landing] of jumps){
    const t=s-lip
    if(t< -run||t>table+landing)continue
    const profile=t<0?(1+t/run)**2:1-smooth((t-table)/landing)
    return height*profile*smooth((3.8-Math.abs(d))/1.25)
  }
  return 0
}
let seed=12731
function random(){seed=seed*16807%2147483647;return seed/2147483647}
const rows=new Map()
for(const [start,end,n,size] of [[169,179,105,.125],[184,195,137,.205]]){
  for(let i=0;i<n;i++){
    const x=(random()-.5)*6.7,s=start+random()*(end-start)
    const rock={x,s,w:.14+random()*.31,l:.17+random()*.34,h:size*(.42+.58*random()),skew:random()-.5}
    for(let j=Math.floor(s-1);j<=Math.floor(s+1);j++){
      if(!rows.has(j))rows.set(j,[])
      rows.get(j).push(rock)
    }
  }
}
function stones(d,s){
  let y=0
  for(const r of rows.get(Math.floor(s))||[]){
    const a=(d-r.x)/r.w,b=(s-r.s)/r.l+a*r.skew
    const profile=1-Math.max(Math.abs(a)*.86,Math.abs(b)*.9,(Math.abs(a)+Math.abs(b))*.64)**2
    y=Math.max(y,r.h*profile)
  }
  return y
}
const roots=[[202,.16,.068],[203.2,-.24,.085],[206,.09,.055],[210,-.34,.085],[211.1,-.26,.072],[212,.32,.064],[216,.2,.1],[217.8,-.15,.064],[221,.42,.083]]
function wood(d,s){
  let y=0
  for(const [at,k,h] of roots){
    const path=at+k*d+.16*Math.sin(d*2.4+at)+.045*Math.sin(d*5)
    const t=(s-path)/(.055+h)
    if(Math.abs(t)<1)y=Math.max(y,h*(1-t*t)**.64)
  }
  return y*smooth((3.6-Math.abs(d))/.7)
}
function rut(d,s){
  const a=d-.42*Math.sin((s-233)*.43)
  let groove=0
  for(const [x,w,h] of [[-1.45,.42,.09],[0,.32,.145],[1.5,.38,.175]]){
    const q=Math.abs(a-x)/w
    if(q<1.6)groove-=h*(1-smooth(q))-.04*Math.max(0,1-Math.abs(q-1.07)*2.4)
  }
  return groove*fades(s,232,259,3)
}
function feature(d,s){
  if(s<110)return bank(d,s)
  if(s<165)return jump(d,s)
  if(s<198)return stones(d,s)
  if(s<226)return wood(d,s)
  return rut(d,s)
}
export function trailHeight(x,s){
  const d=x-line(s),w=Math.abs(d),base=elevation(s)
  if(w>=7)return base
  return base+(.23+feature(d,s)+.095*(1-smooth(Math.abs(w-3.7)/.73)))*smooth((7-w)/2.6)*fades(s,-12,276,8)
}
trailHeight.grade=grade
// Loose ground past the edge of the trail. 0 on the dirt, 1 in the grass.
trailHeight.rough=(x,s)=>smooth((Math.abs(x-line(s))-3.9)/.9)
// Trees are placed up front so the physics and the picture share them.
const forest=[]
{
  let n=4177
  const pick=()=>(n=n*16807%2147483647)/2147483647
  for(const side of [-1,1])for(let i=0;i<260;i++){
    const s=pick()*295-12,x=line(s)+side*(7+pick()**1.6*21)
    forest.push({side,s,x,h:3+8*pick()})
  }
}
const woods=new Map()
for(const tree of forest)for(let j=Math.floor(tree.s-1);j<=Math.floor(tree.s+1);j++){
  if(!woods.has(j))woods.set(j,[])
  woods.get(j).push(tree)
}
trailHeight.hit=(x,s)=>(woods.get(Math.floor(s))||[]).some(t=>Math.hypot(t.x-x,t.s-s)<.42)
export function buildTrail({scene,Geo,Mesh,Mat,Attr,Group,box,texture}){
  const group=new Group();scene.add(group)
  const material=new Mat({vertexColors:true,roughness:.98})
  const hash=(x,s)=>Math.sin(x*13.43+s*71.1)*.5+.5
  const tiles=[]
  function tile(start,end,cols,count){
    const size=(count+1)*(cols+1)
    const pos=new Float32Array(size*3),colors=new Float32Array(size*3),uv=new Float32Array(size*2),indices=[]
    for(let j=0;j<=count;j++){
      const s=start+(end-start)*j/count,c=line(s)
      for(let i=0;i<=cols;i++){
        const d=14*i/cols-7,x=d+c,h=trailHeight(x,s),w=Math.abs(d),rise=h-elevation(s)
        const n=j*(cols+1)+i
        pos.set([x,h,-s],3*n);uv.set([x/3,s/3],2*n)
        let rgb=[.63,.36,.164]
        const noise=hash(x,s)
        if(w>3.5+noise*.23)rgb=[.17,.233,.085]
        else if(w>3.26)rgb=[.84,.61,.28]
        else if(s>=165&&s<198&&rise>.236)rgb=[.37,.385,.36]
        else if(s>=198&&s<226&&rise>.235)rgb=[.245,.101,.044]
        else if(s>226&&rise<.22)rgb=[.29,.13,.062]
        const shade=(.85+.18*noise+.085*Math.sin(9*d+s*.25))*(w<1.5?1.09:1)
        colors.set(rgb.map(v=>v*shade),3*n)
        if(i&&j)indices.push(n-cols-2,n-cols-1,n,n-cols-2,n,n-1)
      }
    }
    const geo=new Geo()
    for(const [name,array,width] of [['position',pos,3],['color',colors,3],['uv',uv,2]])geo.setAttribute(name,new Attr(array,width))
    geo.setIndex(indices);geo.computeVertexNormals()
    const mesh=new Mesh(geo,material);mesh.receiveShadow=true;mesh.castShadow=true;group.add(mesh);return mesh
  }
  for(let s=-12;s<276;s+=12){
    const fine=s>=156&&s<264
    tiles.push({mid:s+6,near:tile(s,s+12,fine?180:90,fine?270:80),far:tile(s,s+12,45,24)})
  }
  // Open hillside around the trail, tucked under the detailed strip.
  {
    const pos=[],colors=[],uv=[],indices=[]
    const across=[-340,-120,-60,-32,-18,-10,-7.05,-6.6,6.6,7.05,10,18,32,60,120,340]
    const rows=[-340,-120,-40]
    for(let s=-12.5;s<=277;s+=2.5)rows.push(s)
    rows.push(300,340,420,620)
    rows.forEach((s,j)=>across.forEach((d,i)=>{
      const x=d+line(s),covered=Math.abs(d)<7&&s>-12&&s<276
      pos.push(x,elevation(s)-(covered?.15:0),-s);uv.push(x/3,s/3)
      const shade=.82+.3*hash(x*.7,s*.31)
      colors.push(.17*shade,.233*shade,.085*shade)
      const w=across.length,n=j*w+i
      if(i&&j)indices.push(n-w-1,n-w,n,n-w-1,n,n-1)
    }))
    const geo=new Geo()
    for(const [name,array,width] of [['position',pos,3],['color',colors,3],['uv',uv,2]])geo.setAttribute(name,new Attr(new Float32Array(array),width))
    geo.setIndex(indices);geo.computeVertexNormals()
    const mesh=new Mesh(geo,material);mesh.receiveShadow=true;group.add(mesh)
  }
  texture('./assets/textures/concrete-aged.webp').then(tex=>{
    tex.wrapS=tex.wrapT=1000;tex.anisotropy=8;tex.colorSpace='srgb';tex.needsUpdate=true
    material.map=tex;material.needsUpdate=true
  }).catch(console.warn)
  // Trail markers and a single batched tree mesh for each verge.
  for(const side of [-1,1]){
    const points=[],colors=[]
    function cone(x,y,z,r,h,rgb){
      const count=8
      for(let j=0;j<count;j++){
        const t=j*pi*2/count,u=t+pi*2/count
        points.push(x+r*Math.cos(t),y,z+r*Math.sin(t),x,y+h,z,x+r*Math.cos(u),y,z+r*Math.sin(u))
        const shade=.8+.25*random()
        for(let i=0;i<3;i++)colors.push(...rgb.map(v=>v*shade))
      }
    }
    for(const tree of forest){
      if(tree.side!==side)continue
      const {s,x,h}=tree,foot=elevation(s)-.1
      cone(x,foot,-s,.16,h*.68,[.19,.092,.045])
      for(let j=0;j<4;j++)cone(x,foot+h*(.13+j*.163),-s,h*(.225-.031*j),h*.4,[.043+.012*j,.117+.029*j,.073+.009*j])
    }
    const trees=new Geo()
    trees.setAttribute('position',new Attr(new Float32Array(points),3))
    trees.setAttribute('color',new Attr(new Float32Array(colors),3));trees.computeVertexNormals()
    const mesh=new Mesh(trees,material.clone());mesh.castShadow=true;group.add(mesh)
    for(let s=0;s<=265;s+=5){
      const x=line(s)+side*3.72,h=trailHeight(x,s)
      box(group,0x392a23,x,h+.31,-s,.085,.63,.085)
      box(group,s<110?0xff6e2d:0xd1ff56,x,h+.62,-s,.097,.19,.097)
    }
  }
  group.userData.update=s=>{
    for(const {mid,near,far} of tiles){
      near.visible=Math.abs(mid-s)<25
      far.visible=!near.visible
    }
  }
  return group
}
