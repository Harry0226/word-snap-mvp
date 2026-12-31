// The supplied GLBs are thin extrusions. Retain the UV outline, then loft
// only the rounded front surface. Y in the profiles is top-down.
window.createIslanders = async function ({ T, group, suits }) {
  const profiles = [
    // collar, hem, mouth x/y, head depth, body depth
    [.27,.82,.63,.205,.135,.181],
    [.48,.80,.40,.35,.215,.116],
    [.36,.72,.50,.28,.163,.134],
    [.41,.89,.43,.34,.19,.134],
    [.50,.78,.50,.42,.208,.197],
    [.465,.91,.51,.38,.196,.121],
    [.34,.88,.56,.19,.157,.185],
    [.39,.88,.65,.26,.187,.139],
    [.36,.83,.48,.24,.174,.194]
  ];
  const entries = await Promise.all(window.IslanderOutlines.map(async ({id, loop}) => {
    const img = new Image();
    img.src = "./assets/islanders/" + id + ".png";
    await img.decode();
    return {img,loop};
  }));
  const size = 3.46;
  const clamp = x => Math.min(1, Math.max(0,x));
  const smooth = x => clamp(x)**2*(3-2*clamp(x));
  // Per-character garment masks keep skin, hair and held items in their original colours.
  function garment(n,x,y,r,g,b) {
    const blue = b > r+3 && g > r;
    switch(n) {
      case 0: return y>.25 && blue && !(x>.58 && x<.77 && y<.55 && b-r<25);
      case 1: return blue;
      case 2: return y>.36 && y<.725 && g>=r-8 && g>b;
      case 3: return y>.40 && y<.9 && g>r-7 && b<g+7;
      case 4: return y>.49 && y<.94 && blue;
      case 5: return y>.47 && y<.91 && (blue || r>g*1.8);
      case 6: return y>.34 && y<.89 && (blue || (y>.61 && x>.31 && x<.74 && g>86));
      case 7: return b>=r && r<120 && y<.88;
      case 8: return (y>.72 && y<.85 && blue) || (y>.62 && y<.73 && g>85 && r>g);
    }
  }

  function clothTexture(n, look) {
    const {img} = entries[n];
    const hem = profiles[n][1];
    const canvas = document.createElement("canvas");
    const w = canvas.width = Math.round(img.width*640/img.height), h = canvas.height = 640;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img,0,0,w,h);
    const pixels = ctx.getImageData(0,0,w,h);
    const d = pixels.data, palette = suits[look];
    const rgb = (c,k) => (c >> (16-8*k)) & 255;
    for(let j=0;j<h;j++) {
      const y = j/h;
      for(let i=0; i<w; i++) {
        const x = i/w, p = (j*w+i)*4;
        if(!d[p+3]) continue;
        const r=d[p],g=d[p+1],b=d[p+2];
        // Repair the small area obscured by the other figure in the source pair.
        if(n===8 && x<.165 && y>.32 && y<.664) {
          const q = (j*w+w-i-1)*4;
          if(d[q+3]) for(let k=0;k<3;k++) d[p+k]=d[q+k];
        }
        if(!palette || !garment(n,x,y,r,g,b)) continue;
        let tint = palette[0];
        const hemline = hem-y;
        if ((n===5 && r>g*1.8) || y>hem || hemline<.046 && hemline>0) tint=palette[1];
        const stripe=look==="jacket" && hemline>.014 && hemline<.025;
        const spots=look==="berry" && Math.hypot(Math.sin((x*w+j*.3)*.084),Math.sin(j*.08))<.305;
        const stitch=look==="night" && Math.cos(i*.24)+Math.sin(j*.19)>1.93;
        if(stripe || spots || stitch) tint=palette[2];
        const lum=(r*.24+g*.57+b*.19);
        const light=Math.min(1.12,(lum+9)/[161,166,136,126,137,148,171,65,165][n]);
        for(let k=0;k<3;k++) d[p+k]=rgb(tint,k)*(.22+light*.92)+Math.max(0,lum-155)*.47;
      }
    }
    ctx.putImageData(pixels,0,0);
    return canvas;
  }

  // Rasterise the GLB boundary. Distance to the nearest contour gives each
  // thin object (horns, feet, bat) a smaller radius than the head and torso.
  function sculpt(n) {
    const {img,loop}=entries[n];
    const h=180, w=Math.round(img.width*h/img.height);
    const canvas=document.createElement("canvas");
    canvas.width=w; canvas.height=h;
    const ctx=canvas.getContext("2d");
    ctx.beginPath();
    for(let k=0;k<loop.length;k+=2)ctx.lineTo(loop[k]*w/10000,loop[k+1]*h/10000);
    ctx.closePath(); ctx.fill();
    ctx.globalCompositeOperation="destination-in";
    ctx.drawImage(img,0,0,w,h);
    const data=ctx.getImageData(0,0,w,h).data;
    const dist=new Float32Array(w*h);
    for(let i=0;i<dist.length;i++) if(data[i*4+3]>72) dist[i]=200;
    for(const step of [1,-1]) {
      for(let j=0;j<dist.length;j++) {
        const k=step===1?j:dist.length-1-j;
        const p=k-step, q=k-step*w;
        dist[k]=Math.min(dist[k],1+(dist[p]||0),1+(dist[q]||0),1.414+(dist[q-step]||0),1.414+(dist[q+step]||0));
      }
    }
    const [neck,,,,head,body]=profiles[n];
    const depth=Float32Array.from(dist,(d,i)=>{
      const y=(Math.floor(i/w)+.5)/h;
      const radius=head+(body-head)*smooth((y-neck+.06)/.12);
      const u=clamp((d-.45)/h/radius);
      return radius*Math.sqrt(u*(2-u));
    });
    // Smooth out the medial ridges where adjacent rounded volumes meet.
    for(let j=0;j<10;j++) {
      const prev=depth.slice();
      for(let i=0;i<depth.length;i++) if(dist[i]>1) {
        depth[i]=(prev[i]*2+prev[i-1]+prev[i+1]+(prev[i-w]||0)+(prev[i+w]||0))/6;
      }
    }
    const position=[], uv=[], front=[], ids=new Int32Array(w*h).fill(-1);
    function vertex(i) {
      if(ids[i]!==-1) return ids[i];
      const u=(i%w+.5)/w, v=(Math.floor(i/w)+.5)/h;
      const z=depth[i]*size;
      ids[i]=position.length/3;
      position.push((u-.5)*size*w/h,(1-v)*size,z);
      uv.push(u,1-v);
      return ids[i];
    }
    function face(i,j,k) {
      if(!dist[i] || !dist[j] || !dist[k]) return;
      front.push(vertex(i),vertex(j),vertex(k));
    }
    for(let y=0;y<h-1;y++) for(let x=0;x<w-1;x++) {
      const i=y*w+x;
      if(!dist[i] || !dist[i+w+1]) {
        face(i,i+w,i+1);face(i+1,i+w,i+w+1);
      } else {
        face(i,i+w,i+w+1);face(i,i+w+1,i+1);
      }
    }
    const geo=new T.BufferGeometry();
    geo.setAttribute("position",new T.Float32BufferAttribute(position,3));
    geo.setAttribute("uv",new T.Float32BufferAttribute(uv,2));
    geo.setIndex(front);
    return geo;
  }
  function surface(canvas, pose, pivot) {
    const map=new T.CanvasTexture(canvas);
    map.colorSpace=T.SRGBColorSpace;
    const mat=new T.MeshBasicMaterial({map});
    mat.onBeforeCompile=shader=>{
      shader.uniforms.gesture=pose;
      shader.uniforms.neck={value:pivot};
      shader.vertexShader="uniform vec3 gesture; uniform float neck;\n"+shader.vertexShader.replace("#include <begin_vertex>",`
        vec3 transformed = position;
        float head = smoothstep(neck - .28, neck + .22, position.y);
        float lean = gesture.x * head;
        float nod = gesture.y * head;
        float arm = smoothstep(.2,.82,position.x) * (1. - head) * smoothstep(.68,1.25,position.y);
        transformed.y += gesture.z * arm;
        transformed.xy = mat2(cos(lean),sin(lean),-sin(lean),cos(lean)) *
          (transformed.xy-vec2(0.,neck))+vec2(0.,neck);
        transformed.yz = mat2(cos(nod),sin(nod),-sin(nod),cos(nod)) *
          (transformed.yz-vec2(neck,0.))+vec2(neck,0.);
      `);
    };
    return mat;
  }
  // Keep one mesh per shape and dispose textures after each outfit change.
  function build(parent,n,look) {
    const item=entries[n];
    const [collar,,mx,my]=profiles[n];
    const pivot=(1-collar)*size;
    const base=group(parent);
    const pose={value:new T.Vector3()};
    const material=surface(clothTexture(n,look),pose,pivot);
    item.geo ||= sculpt(n);
    const body=new T.Mesh(item.geo,material);
    base.add(body);
    return {
      base, pose:pose.value, pivot, mouthX:(mx-.5)*size*item.img.width/item.img.height,
      mouthY:(1-my)*size, dispose(){material.map.dispose();material.dispose();}
    };
  }

  function portrait(n) {
    const {img,loop}=entries[n];
    const c=document.createElement("canvas");
    c.width=c.height=192;
    const ctx=c.getContext("2d");
    const span=img.height*Math.max(.52,profiles[n][0]+.083);
    ctx.scale(192/span,192/span);
    ctx.translate((span-img.width)/2,0);
    ctx.beginPath();
    for(let i=0;i<loop.length;i+=2)ctx.lineTo(loop[i]*img.width/10000,loop[i+1]*img.height/10000);
    ctx.clip();ctx.drawImage(img,0,0);
    return c.toDataURL();
  }
  return { build, portrait };
};
