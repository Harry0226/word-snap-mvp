// Front-facing partners. All positions are in island space, Y up.
window.WordSnapIsland = async function createIsland(host, onTouch) {
  const T = window.THREE;
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  const canvas = renderer.domElement;
  canvas.setAttribute("aria-label", "学习伙伴");
  canvas.setAttribute("role", "img");
  host.replaceChildren(canvas);
  const scene = new T.Scene(), camera = new T.OrthographicCamera(-3, 3, 3, -3, .01, 60);
  const PI = Math.PI, sin = Math.sin, cos = Math.cos;
  const geos = new Map(), mats = new Map();
  const white = 0xfff9eb, gold = 0xffbd37, green = 0x49ae62;
  const suits = {
    jacket: [0x2574c6, 0x163a74, 0xffb936],
    rain: [0xffc630, 0xe47820, 0xfafced],
    berry: [0xf76c83, 0xa62d56, 0xfff2dc],
    night: [0x514292, 0x2a215a, 0xffd75e],
    camp: [0x6b9d5e, 0x355a4b, 0xffb64d]
  };
  function place(p, o, x, y, z) {
    p.add(o);
    o.position.set(x, y, z);
    return o;
  }
  const group = (p, x = 0, y = 0, z = 0) => place(p, new T.Group(), x, y, z);
  function geom(key, make) {
    if (!geos.has(key)) geos.set(key, make());
    return geos.get(key);
  }
  function material(color, shine = false) {
    if (color?.isMaterial) return color;
    const key = color + ":" + shine;
    if (!mats.has(key)) mats.set(key, new T.MeshPhongMaterial({
      color, shininess: shine ? 42 : 12, specular: shine ? 0x535057 : 0x15121b
    }));
    return mats.get(key);
  }
  function mesh(p, geo, c, x, y, z, shine) {
    return place(p, new T.Mesh(geo, material(c, shine)), x, y, z);
  }
  function ball(p, c, x, y, z, w, h = w, d = w, tilt = 0, shine = false) {
    const high = w >= .5 || h >= .5;
    const geo = geom(high ? "round" : "small", () => new T.SphereGeometry(1, high ? 36 : 18, high ? 24 : 12));
    const obj = mesh(p, geo, c, x, y, z, shine);
    obj.scale.set(w, h, d);
    obj.rotation.z = tilt;
    return obj;
  }
  function cyl(p, c, x, y, z, top, bottom, height, n = 32) {
    return mesh(p, geom([top,bottom,height,n].join(), () =>
      new T.CylinderGeometry(top, bottom, height, n)), c, x, y, z);
  }
  function ring(p, c, x, y, z, r, width, flat = false) {
    const obj = mesh(p, geom("r"+[r,width], () => new T.TorusGeometry(r, width, 10, 36)), c, x, y, z);
    if (flat) obj.rotation.x = PI/2;
    return obj;
  }
  function star(p, x, y, z, r, c = gold) {
    const shape = geom("star", () => {
      const s = new T.Shape();
      for (let i = 0; i < 10; i++) {
        const a = i * PI / 5, k = i%2 ? .56 : 1;
        s[i ? "lineTo" : "moveTo"](sin(a) * k, cos(a) * k);
      }
      s.closePath();
      return new T.ExtrudeGeometry(s, { depth: .22, bevelThickness: .12, bevelSize: .1, bevelSegments: 3 });
    });
    const obj = mesh(p, shape, c, x, y, z, true);
    obj.scale.setScalar(r);
    return obj;
  }
  function flower(p, x, y, z, r, c = white) {
    const f = group(p,x,y,z);
    for (let i=0; i<5; i++) {
      const a = i * PI * .4;
      ball(f, c, sin(a)*r*.6, cos(a)*r*.6, 0, r*.38, r*.52, r*.27, -a);
    }
    ball(f, gold, 0, 0, r*.18, r*.44, r*.44, r*.3);
    return f;
  }
  function leaf(p, c, x, y, z, r, tilt) {
    const l = ball(p, c, x,y,z, r*.42,r,r*.26,tilt);
    l.rotation.x = -.25;
    return l;
  }

  function treat(p,id) {
    const m=group(p);
    if(id==="apple") {
      for(const side of [-1,1]) ball(m,0xee3934,side*.118,0,0,.293,.34,.343,-side*.13,true);
      cyl(m,0x703923,0,.377,0,.03,.038,.255).rotation.z=-.19;
      leaf(m,green,.134,.448,0,.167,-1.02);
    } else if (id==="rice") {
      const geo=geom("rice",()=>{
        const s=new T.Shape();
        s.moveTo(-.32,-.22);s.lineTo(.32,-.22);s.lineTo(0,.307);s.closePath();
        return new T.ExtrudeGeometry(s,{depth:.16,bevelThickness:.14,bevelSize:.152,bevelSegments:7});
      });
      mesh(m,geo,white,0,0,-.08);
      mesh(m,geom("nori",()=>new T.BoxGeometry(.326,.326,.488)),0x223934,0,-.206,0);
      for(let j=-1;j<=1;j++)ball(m,0x473123,j*.112,.12-j*j*.058,.228,.014,.035,.021,j*.7);
    } else if(id==="cake") {
      cyl(m,0xf5bc74,0,-.099,0,.411,.411,.401);
      cyl(m,0xf66a87,0,-.106,0,.413,.413,.096);
      cyl(m,white,0,.124,0,.43,.434,.108);
      for(let j=0;j<9;j++)ball(m,white,cos(j*.698)*.33,.171,sin(j*.698)*.33,.104,.115,.104);
      ball(m,0xeb323a,0,.261,0,.172,.216,.165,.35);
      leaf(m,green,.084,.402,0,.127,-.93);
    } else {
      cyl(m,0x37caa3,0,-.041,0,.346,.236,.756);
      cyl(m,white,0,.351,0,.372,.372,.103);
      cyl(m,0xff7551,.107,.508,0,.033,.033,.356).rotation.z=-.34;
      ball(m,0xe5e933,-.061,0,.301,.158,.158,.03);
      ring(m,white,-.061,0,.319,.142,.016);
      star(m,.105,-.077,.287,.048);
    }
    return m;
  }
  function lights(world) {
    world.add(new T.HemisphereLight(0xfff5f0, 0xffdfd2, 1.84));
    place(world,new T.DirectionalLight(0xfff0d8,1.86),-4,7,5);
    place(world,new T.DirectionalLight(0xe5f6ff,1.32),4,3,-5);
  }
  lights(scene);

  // Batch the fixed landscape to avoid one draw call for each petal on phones.
  function batch(root) {
    root.updateMatrixWorld(true);
    const sets = new Map();
    const inv = root.matrixWorld.clone().invert();
    root.traverse(o => {
      if (!o.isMesh) return;
      const key = o.geometry.id + ":" + o.material.id;
      if(!sets.has(key)) sets.set(key,[]);
      sets.get(key).push(o);
    });
    for(const parts of sets.values()) {
      if(parts.length < 3) continue;
      const merged = new T.InstancedMesh(parts[0].geometry,parts[0].material,parts.length);
      parts.forEach((o,j) => {
        merged.setMatrixAt(j, new T.Matrix4().multiplyMatrices(inv,o.matrixWorld));
        o.removeFromParent();
      });
      root.add(merged);
    }
  }
  const earth = group(scene);
  const shadow = (x,y,z,w,d,color) => ball(earth,color,x,y,z,w,.02,d);
  ball(earth,0x69b472,0,-1.16,.06,3.54,1.018,2.87);
  ball(earth,0x9bdd73,0,-.92,-.08,3.38,.883,2.93);
  ball(earth,0xc7eb86,0,-.307,.03,1.98,.29,1.54);
  shadow(0,-.008,.035,1.18,.664,0xaacc71);
  shadow(.04,.012,.059,.754,.423,0x88ae62);
  for(let j=0;j<9;j++) {
    const a=j*.54;
    ball(earth,0xffecac,-.14+sin(a)*.42,-.14-j*.055,.878+j*.188,.205,.05,.134);
  }
  for (const side of [-1,1]) {
    for (let j=0;j<3;j++) {
      const x=side*(1.28+j*.51);
      cyl(earth,0xcd9660,x,.087,-.963,.075,.092,.96,10);
      ball(earth,0xf9dfa1,x,.565,-.963,.094,.065,.092);
    }
    for (const y of [.188,.417]) cyl(earth,0xebbd81,side*1.78,y,-.984,.064,.064,1.32,9).rotation.z=PI/2;
    for(let j=0;j<5;j++) {
      const x=side*(1.86+.247*j);
      ball(earth,[0x4da976,0x62bf70,0x8bc952][j%3],x,.087+sin(j*1.54)*.11,-.33+j%2*.51,.387,.416,.41);
    }
    for(let j=0;j<7;j++) {
      const x=side*(1.11+.225*j);
      const z=.23+(j*3%5)*.276;
      const y=.047-Math.pow(x,2)*.028-z*z*.037;
      const f=flower(earth,x,y+.119,z,.093+(j%3)*.026,[white,0xffb539,0xff827a,white][(j+(side>0?1:0))%4]);
      f.rotation.x=-.5;
      leaf(earth,0x5aac4d,x+.107,y+.03,z,.124,-1.05);
      leaf(earth,0x4aaf61,x-.12,y+.024,z,.112,1.19);
    }
    for(let j=0;j<4;j++) {
      const x=side*(1.7+j*.27);
      leaf(earth,j%2 ? 0x397f57 : 0x479c73,x,.222,.32,.46,(1.1-j)*.47);
    }
    for (let j=0; j<4;j++){
      const x = side*(1.7+j*1.4);
      ball(earth,j%2?0x8fdad0:0xbbe8cc,x,-1.356,-6,1.891,1.66+cos(j*5+side)*.55,1.108,side*.13);
    }
    for(let j=0;j<3;j++) {
      const x=side*(.534+j*.437);
      ball(earth,0x70b556,x,-.249,1.987+j*.15,.228,.157,.197);
      flower(earth,x,-.114,2+j*.15,.104,j%2?0xffbb4a:white).rotation.x=-.56;
    }
  }
  function tree(x, y, z, h) {
    const t=group(earth,x,y,z);
    t.scale.setScalar(h);
    cyl(t,0xaa6744,0,.479,0,.066,.12,1.21,11);
    ball(t,0x43a675,0,1.146,0,.538,.74,.524);
    ball(t,0x78c75a,-.077,1.469,.068,.482,.671,.467);
    for(let j=0;j<5;j++)ball(t,0xffb944,sin(j*1.22)*.325,1.34+.345*cos(j*1.22),.412,.076);
  }
  tree(-2.3,-.33,-1.19,1.033);
  tree(-1.77,-.35,-1.487,.658);
  tree(2.52,-.473,-1.152,.925);
  function mill() {
    const m=group(earth,1.727,.07,-1.51);
    cyl(m,white,0,.468,0,.234,.391,1.278,16);
    cyl(m,0xeb6847,0,1.268,0,0,.429,.495,16);
    ball(m,0x6b4836,0,.128,.356,.127,.23,.027);
    const wheel=group(scene,1.72,1.015,-1.101);
    for(let j=0;j<4;j++) {
      const arm=group(wheel);
      arm.rotation.z=PI/2*j;
      cyl(arm,0x87411f,0,.272,0,.017,.027,.556);
      ball(arm,0xffcd5c,.04,.39,0,.083,.225,.026,-.16);
    }
    ball(wheel,0x9d4a33,0,0,.04,.075);
    return wheel;
  }
  const blades=mill();
  batch(earth);
  const clouds=[];
  for(let j=0;j<8;j++) {
    const x=(j%2===0?-1:1)*(1.863+Math.floor(j/2)*1.19);
    const cloud=group(scene,x,2.55+sin(j*2.79+.534)*.788,-4);
    const color=new T.MeshBasicMaterial({color:0xf8fffc});
    ball(cloud,color,0,0,0,.73,.177,.18);
    ball(cloud,color,-.12,.14,0,.285,.287,.21);
    ball(cloud,color,.241,.083,0,.237,.231,.16);
    cloud.scale.setScalar(.62+j%3*.19);
    clouds.push({cloud,x});
  }
  function balloon() {
    const b=group(scene,-1.797,2.429,-2.291);
    ball(b,0xff7650,0,0,0,.261,.299,.261);
    for(let j=0;j<3;j++){
      const patch=ball(b,0xffedc0,0,0,0,.103,.306,.275);
      patch.rotation.y=PI*j/3;
    }
    for (const side of [-1,1])cyl(b,0x804721,.096*side,-.33,0,.01,.01,.273).rotation.z=-.229*side;
    cyl(b,0xbc7341,0,-.47,0,.122,.098,.142,10);
    return b;
  }
  const air=balloon();
  const islanders=await window.createIslanders({T,group,suits});
  const cast=group(scene);
  let model, key, snack, lastPerson;
  const sparks = Array.from({length:9},(_,j)=>star(scene,0,0,0,.088,j%2?gold:0xff6c87));
  const heartShape=new T.Shape();
  heartShape.moveTo(0,-.85);
  heartShape.bezierCurveTo(-1.92,.35,-.67,1.42,0,.61);
  heartShape.bezierCurveTo(.67,1.42,1.92,.35,0,-.85);
  const heart=mesh(scene,new T.ExtrudeGeometry(heartShape,{depth:.15,bevelSize:.055,bevelThickness:.05,bevelSegments:3}),0xff5077,0,0,1,true);
  const reduced=matchMedia("(prefers-reduced-motion: reduce)");
  let time=0, frame=0, last=0, action="", since=0, pointer;
  let live=false;
  function show(i, look) {
    if (key===i+look) return;
    if(model) { model.base.removeFromParent(); model.dispose?.(); }
    model=islanders.build(cast,i,look);
    lastPerson=i;
    key=i+look;
    pointer=null;
    action="";
    if(snack) snack.removeFromParent();
    snack=null;
    tick();
  }
  const poseLengths={love:2.08, pat:1.42, wave:1.75, pose:1.28, jump:1.3, dance:3.2, eat:2.24};
  function play(name, id) {
    if(!model) return;
    if(snack) snack.removeFromParent();
    snack=null;
    if(name==="eat") snack=treat(cast,id);
    action=name;
    since=time;
    tick();
  }
  function tick() {
    if(!model) return;
    const {base,pose}=model;
    const t=time, a=action, v=a?Math.min(1,(t-since)/poseLengths[a]):0;
    const fade=sin(v*PI), wave=sin(v*PI*6), bounce=sin(t*2.19), idle=reduced.matches?0:1;
    if(v===1) action="";
    const happy=a==="love" || a==="pat" || a==="eat" || a==="jump" || a==="dance";
    const jumping=a==="jump" ? .41*Math.abs(sin(2*PI*v)) : a==="dance"?.135*Math.abs(wave):0;
    const tilt=a==="pat"?.117*fade*wave:a==="wave"?fade*.09 : a==="dance" ? wave*.15 : a==="pose" ? -.137*fade:0;
    base.position.y=jumping;
    base.scale.y=1+.008*idle*bounce;
    base.rotation.z=tilt*.39;
    base.rotation.x=-.155;
    const nod=a==="pat" || a==="eat" ? (.15+.135*wave)*fade : .02*idle*sin(t*1.91);
    const lift=a==="wave" ? (.28+.17*wave)*fade : (a==="dance" ? wave*.21 : 0);
    pose.set(tilt+.019*idle*sin(t*1.56),nod,lift);
    heart.visible=a==="love" && v<1;
    if(heart.visible) {
      heart.position.y=model.pivot-.43+v*.31;
      heart.scale.setScalar(fade*(.32+.035*wave));
    }
    if(snack) {
      snack.position.set(model.mouthX||0,1.24+fade*((model.mouthY||1.862)-1.24),.91);
      snack.scale.setScalar(.695*(1-v*v)*Math.min(1,v*9));
      snack.rotation.z=wave*.17;
      if(v>=1 || !a){snack.removeFromParent();snack=null;}
    }
    for(let j=0;j<sparks.length;j++){
      const part=sparks[j];
      part.visible=happy && v>.08 && v<.98;
      if(part.visible) {
        const angle=j*2.399;
        const r=1.035+v*.591;
        part.position.set(cos(angle)*r,1.7+sin(angle)*r+.36*v,.65);
        part.scale.setScalar(fade*(.074+j%3*.017));
        part.rotation.z=t+j;
      }
    }
    air.position.y=2.42+idle*sin(t*.98)*.129;
    air.rotation.z=idle*.106*sin(t*.8);
    blades.rotation.z=.52+idle*t*.55;
    clouds.forEach(({cloud,x},i)=>{cloud.position.x=x+idle*.23*sin(.194*t+i);});
    renderer.render(scene,camera);
  }
  function animate(now) {
    if(!live) return;
    frame=requestAnimationFrame(animate);
    if(now-last<31 || (reduced.matches && !action))return;
    time+=Math.min(.08,(now-last)/1000);
    last=now;
    tick();
  }
  function resize() {
    if (!host.clientWidth || !host.clientHeight) return;
    const w=host.clientWidth,h=host.clientHeight;
    renderer.setPixelRatio(Math.min(2,window.devicePixelRatio||1));
    renderer.setSize(w,h,false);
    const span=Math.max(5.61,3.88*h/w);
    camera.top=span/2;camera.bottom=-span/2;
    camera.right=span*w/h/2;camera.left=-camera.right;
    camera.position.set(0,3.453,10);
    camera.lookAt(0,h<460 ? 1.386 : 1.549,0);
    camera.updateProjectionMatrix();
    tick();
  }
  new ResizeObserver(resize).observe(host);
  function resume() {
    if(live) return;
    live=true;
    resize();
    last=performance.now();
    frame=requestAnimationFrame(animate);
  }
  function pause() {live=false;cancelAnimationFrame(frame);}
  const ray=new T.Raycaster();
  canvas.addEventListener("pointerdown",e=>{
    if(e.isPrimary && model && e.button===0) pointer={x:e.clientX,y:e.clientY};
  });
  canvas.addEventListener("pointerup",e=>{
    if(!pointer || !e.isPrimary)return;
    const tap=Math.hypot(e.clientX-pointer.x,e.clientY-pointer.y)<9;
    pointer=null;
    if(!tap)return;
    const rect=canvas.getBoundingClientRect();
    ray.setFromCamera({x:(e.clientX-rect.left)*2/rect.width-1,y:1-(e.clientY-rect.top)*2/rect.height},camera);
    const hit=ray.intersectObject(model.base,true)[0];
    if(!hit)return;
    const y=model.base.worldToLocal(hit.point).y;
    onTouch(y>model.pivot ? "pat" : y>.65 ? "jump" : "wave");
  });
  canvas.addEventListener("pointercancel",()=>{pointer=null;});
  canvas.addEventListener("webglcontextrestored",resize);
  // Small catalogue previews are rendered from the same meshes, with a single WebGL context.
  const thumbs=new Map();
  function thumb(type,id) {
    const token=type+id+(type==="look"?lastPerson:"");
    if(thumbs.has(token)) return thumbs.get(token);
    if(type==="person") {
      const src=islanders.portrait(id);
      thumbs.set(token,src);
      return src;
    }
    const world=new T.Scene();
    lights(world);
    const look=type==="look";
    const size=look?1.74:.659;
    const cam=new T.OrthographicCamera(-size,size,size,-size,.01,30);
    cam.position.set(look?0:1.66,look?1.71:1.67,8);
    cam.lookAt(0,look?1.71:0,0);
    const preview=look ? islanders.build(world,lastPerson,id) : null;
    if(!look) treat(world,id);
    renderer.setPixelRatio(1);
    renderer.setSize(232,232,false);
    renderer.render(world,cam);
    const data=canvas.toDataURL("image/png");
    preview?.dispose();
    thumbs.set(token,data);
    resize();
    return data;
  }
  return { resume,pause,play,show,thumb,motion:()=>action||"idle" };
};
