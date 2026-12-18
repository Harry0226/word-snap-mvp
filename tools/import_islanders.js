// Run with the extracted asset directory. This pack has one extruded outline per GLB.
// Only keep its front UV loop: the original rear cap duplicates the face.
const fs = require("node:fs");
const path = require("node:path");
const dir = process.argv[2];
const dest = path.resolve(__dirname, "../docs/assets/islanders");
const ids = ["01-hourglass-horn-boy","02-cat-hoodie-girl","03-curly-horn-boy","04-archer-kid",
  "05-driver-man","06-superhero-boy","07-bread-girl","08-black-hoodie-girl","09-alpha-muscle-man"];
function read(name) {
  for (const entry of fs.readdirSync(dir,{recursive:true})) {
    if (path.basename(entry) === name) return fs.readFileSync(path.join(dir, entry));
  }
  throw Error("Missing " + name);
}
fs.mkdirSync(dest, {recursive:true});
const bodies = ids.map(id=>{
  const glb = read(id + ".glb");
  if (glb.toString("ascii",0,4)!=="glTF" || glb.readUInt32LE(4)!==2) throw Error(id);
  const end = 20 + glb.readUInt32LE(12);
  const data = JSON.parse(glb.toString("utf8",20,end));
  const attr = data.meshes[0].primitives[0].attributes;
  const uv = data.accessors[attr.TEXCOORD_0];
  const view = data.bufferViews[uv.bufferView];
  const base = end + 8 + view.byteOffset + (uv.byteOffset || 0);
  if (uv.componentType!==5126 || uv.type!=="VEC2" || uv.count%2 || view.byteStride) throw Error(id);
  const loop = Array.from({length:uv.count},(_,i)=>{
    const n = glb.readFloatLE(base + 4*i);
    if (n !== glb.readFloatLE(base + 4*(i+uv.count)) || !(n>=0 && n<=1)) throw Error(id);
    return Math.round(n*10000);
  });
  const png = read(id+".png");
  const tex = data.bufferViews[data.images[0].bufferView];
  if (!glb.subarray(end+8+tex.byteOffset+16,end+8+tex.byteOffset+24).equals(png.subarray(16,24))) throw Error(id);
  fs.writeFileSync(path.join(dest,id+".png"),png);
  return {id,loop};
});
fs.writeFileSync(path.join(dest,"outlines.js"),"// Generated from the nine GLBs by tools/import_islanders.js\nwindow.IslanderOutlines = [\n"+
  bodies.map(b=>"  "+JSON.stringify(b)).join(",\n")+"\n];\n");
console.log("Imported", bodies.length, "single characters");
