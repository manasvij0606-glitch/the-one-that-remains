import { generateMeso, grid, methods, parameters, seeds, versions } from "./meso-structures.js";

const $ = (id)=>document.getElementById(id);
const labels=new Map(versions);
const alternate=new Set(["flow","dla","spots"]);
const cache=new Map();
const tiles=new Map();
const baseline={bg:"branch",cg:"cells",bc:"branch",all:"bg"};
const paper="#f9f8f3";
const raster=document.createElement("canvas");
raster.width=grid.width; raster.height=grid.height;
const rasterContext=raster.getContext("2d");
const pixels=rasterContext.createImageData(grid.width,grid.height);
let current, focus={x:75,y:50}, request=0;

const details={
  macro:"The Composition 03 merged formations use the chosen Composition 04 boundary. Their outlines stay fixed across the internal comparisons.",
  branch:"Tips evaluate seven possible headings at each step. They score alignment, available space, inherited seam proximity and turn cost. Forks spend shorter budgets and stop at existing paths. Major paths can cross only at eligible shared-edge passages.",
  flow:"Streamlines use the same scored stepping rule with branching switched off. They show the continuous direction field without recursive forks.",
  dla:"Bounded random walkers start in eligible portions of a formation. If a walker reaches the aggregate, it attaches to that neighbour. The diagram draws attachment edges. Confinement and maximum walk length affect the resulting clusters.",
  cells:"Gray–Scott updates A and B on the meso grid. The reaction is AB², feed is F(1−A), and removal is (F+k)B. Lower feed and kill favour connected ridges. The feed and kill vary slightly with clearance, inherited seams and local density. Formation edges use no-flux conditions.",
  spots:"A higher Gray–Scott feed and kill test whether discrete cell islands add a different structure. Seed placement, spatial response and the contour level match the ridged test.",
  geometry:"Chords follow local orientation and stop at low clearance or a previous construction. Some admit a shorter perpendicular cut and a nested cut. Quadratic Bézier curves and quarter-circle arcs use those coordinates, with their lengths limited by space.",
  bg:"Construction raises the chance of a nearby branch origin, steers paths and can stop them at a measured division. Compare against free branching to see how the geometry changes the network.",
  cg:"Construction attracts reaction seeds toward a nearby band and blocks diffusion across marked cells. Compare against free reaction–diffusion to see whether the resulting edges register that division.",
  bc:"An initial branch network guides reaction seed placement. The resulting concentration field then influences the final tip directions. Compare against free branching to see whether the link is visually legible.",
  all:"Geometry and an initial branch network guide local reaction patches. Final branches read the concentration field and construction. Smaller reaction patches and a penalty on fine branches in dense cellular areas reserve quieter space.",
};
const notes={
  composition:"The starting outline is identical on both sides. At 2× or 4×, click either panel to centre both crops there.",
  space:"Darker areas have greater growth capacity, based on local occupied density, edge clearance and regional eligibility.",
  direction:"Short lines show the orientation field. Dashed circles locate permitted passages. Solid dots show actual crossings.",
  origins:"Dashes trace the warped influence of inherited seams, discs mark origins, and rings mark construction anchors.",
  reaction:"Dark values show the final B concentration inside the simulation domain. Pale areas were excluded from that simulation.",
};
const pct=(v)=>`${(v*100).toFixed(1)}%`;

function backdrop(canvas, zoom, at) {
  const ctx=canvas.getContext("2d");
  ctx.setTransform(1,0,0,1,0,0);
  ctx.fillStyle=paper;ctx.fillRect(0,0,canvas.width,canvas.height);
  const x=zoom===1?75:Math.max(75/zoom,Math.min(150-75/zoom,at.x));
  const y=zoom===1?50:Math.max(50/zoom,Math.min(100-50/zoom,at.y));
  const sx=canvas.width/150*zoom,sy=canvas.height/100*zoom;
  ctx.setTransform(sx,0,0,sy,canvas.width/2-x*sx,canvas.height/2-y*sy);
  return ctx;
}

function outline(ctx, study) {
  ctx.beginPath();
  for(const ring of study.outline){
    ctx.moveTo(ring[0].x/grid.unit,ring[0].y/grid.unit);
    for(const p of ring.slice(1))ctx.lineTo(p.x/grid.unit,p.y/grid.unit);
    ctx.closePath();
  }
}

function lines(ctx, paths, color, scale) {
  ctx.strokeStyle=color;
  ctx.lineJoin="round";ctx.lineCap="round";
  const groups=new Map();
  for(const path of paths) {
    if(!groups.has(path.weight)) groups.set(path.weight,[]);
    groups.get(path.weight).push(path.points);
  }
  for(const [weight,group] of groups) {
    ctx.lineWidth=weight*scale;
    ctx.beginPath();
    for(const points of group){
      ctx.moveTo(points[0].x,points[0].y);
      for(const p of points.slice(1))ctx.lineTo(p.x,p.y);
    }
    ctx.stroke();
  }
}

function field(ctx,sample) {
  const data=pixels.data;
  for(let i=0;i<grid.width*grid.height;i++){
    const tone=sample(i);
    data[4*i]=tone;data[4*i+1]=tone;data[4*i+2]=tone-4;data[4*i+3]=255;
  }
  rasterContext.putImageData(pixels,0,0);
  ctx.imageSmoothingEnabled=true;
  ctx.drawImage(raster,0,0);
}

function discs(ctx,points,r,fill=true) {
  ctx.beginPath();
  for(const p of points){ctx.moveTo(p.x+r,p.y);ctx.arc(p.x,p.y,r,0,Math.PI*2);}
  if(fill){ctx.fillStyle="#303128";ctx.fill();}
  else {ctx.strokeStyle="#303128";ctx.lineWidth=0.28;ctx.stroke();}
}

function draw(canvas,study,id,view="composition",zoom=1,at=focus) {
  const ctx=backdrop(canvas,zoom,at);
  const f=study.fields,v=study.variants[id];
  if(view==="space")field(ctx,i=>f.labels[i]?244-130*f.capacity[i]:249);
  else if(view==="reaction")field(ctx,i=>v.cellular?.mask[i]?239-170*Math.min(1,v.cellular.values[i]/0.37):249);
  else if(view==="origins")field(ctx,i=>f.labels[i]?236-75*f.seam[i]:249);
  else {
    outline(ctx,study);
    ctx.fillStyle="#d8d7cf";
    ctx.fill("evenodd");
  }
  outline(ctx,study);
  ctx.lineWidth=canvas.width<300?0.52:0.28;
  ctx.strokeStyle="#918f83";
  ctx.stroke();
  if(view==="direction"){
    ctx.lineWidth=0.24;ctx.strokeStyle="#6b6e63";ctx.beginPath();
    for(let y=4;y<grid.height;y+=7)for(let x=4;x<grid.width;x+=7){
      const i=y*grid.width+x;
      if(f.capacity[i]<0.23)continue;
      ctx.moveTo(x-f.tx[i]*1.8,y-f.ty[i]*1.8);ctx.lineTo(x+f.tx[i]*1.8,y+f.ty[i]*1.8);
    }
    ctx.stroke();
    ctx.setLineDash([0.6,0.6]);
    discs(ctx,[...f.gates.values()].filter(g=>g.enabled).map(g=>g.point),1.85,false);
    ctx.setLineDash([]);
    discs(ctx,v.network?.connections??[],0.72);
  }
  if(view==="origins"){
    discs(ctx,v.cellular?.anchors??[],0.86);
    discs(ctx,v.network?.anchors??[],0.63);
    discs(ctx,v.geometry?.anchors??[],0.81,false);
  }
  const show=view==="composition"||view==="space"||view==="origins"||view==="direction";
  if(show){
    ctx.save();
    outline(ctx,study);
    ctx.clip("evenodd");
    const emphasis=canvas.width<300?1.30:1;
    if(v.cellular){
      ctx.lineWidth=0.34*emphasis;
      ctx.strokeStyle="#5b5d52";
      ctx.beginPath();
      for(const [a,b] of v.cellular.segments){ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);}
      ctx.stroke();
    }
    if(v.geometry)lines(ctx,v.geometry.paths,"#282a25",emphasis);
    if(v.network)lines(ctx,v.network.paths,"#3a3d34",emphasis);
    ctx.restore();
  }
}

function key(seed,approach,boundary) { return JSON.stringify([seed,approach,boundary]); }
function studyFor(seed, approach=$("approach").value,boundary=$("boundary").value) {
  const id=key(seed,approach,boundary);
  if(cache.has(id)) return cache.get(id);
  const study=generateMeso(seed,approach,boundary);
  if(seeds.includes(seed))cache.set(id,study);
  return study;
}

function inspector() {
  if(!current)return;
  const id=$("comparison").value, previous=baseline[id]??"macro";
  const view=$("view").value, zoom=Number($("zoom").value);
  $("left-label").textContent=labels.get(previous);
  $("right-label").textContent=labels.get(id);
  $("explanation").textContent=details[id];
  $("note").textContent=notes[view];
  draw($("left"),current,previous,view,zoom);
  draw($("right"),current,id,view,zoom);
  const m=current.variants[id].metrics;
  $("readout").textContent=m.occupied
    ? `${current.seed} · ${pct(m.markCover)} marked · ${pct(m.quiet)} quiet neighbourhoods · ${m.crossings} crossings · ${m.stops} guided stops`
    : `${current.seed} · This starting partition has no occupied macro formations.`;
  for(const [seed,row] of tiles)for(const tile of row)tile.button.setAttribute("aria-pressed",String(seed===current.seed&&tile.id===id));
}

function inspect(seed) {
  current=studyFor(seed);
  $("seed").value=seed;
  focus={x:75,y:50};
  inspector();stats();
}

function addTiles() {
  for(const seed of seeds){
    const row=document.createElement("article");
    row.className="meso-row";
    const heading=document.createElement("h3");
    heading.textContent=seed;
    row.append(heading);
    const items=[];
    for(const [id,label] of versions){
      const button=document.createElement("button");
      button.type="button";button.className="tile";button.disabled=true;
      button.setAttribute("aria-label",`Inspect ${seed} · ${label}`);
      const title=document.createElement("span");title.textContent=label;
      const canvas=document.createElement("canvas");canvas.width=252;canvas.height=168;
      canvas.setAttribute("aria-hidden","true");
      button.append(title,canvas);
      button.addEventListener("click",()=>{
        $("comparison").value=id;
        inspect(seed);
        $("inspect-title").scrollIntoView({block:"start"});
      });
      row.append(button);items.push({id,button,canvas});
    }
    tiles.set(seed,items);$("sheet").append(row);
  }
}

function updateColumns() {
  const scope=$("sheet-scope").value;
  $("sheet").dataset.scope=scope;
  for(const row of tiles.values())for(const tile of row)tile.button.hidden=scope==="core"&&alternate.has(tile.id);
}

async function contactSheet() {
  const job=++request, approach=$("approach").value,boundary=$("boundary").value;
  $("sheet").setAttribute("aria-busy","true");
  for(const row of tiles.values())for(const tile of row){
    tile.button.disabled=true;
    backdrop(tile.canvas,1,focus);
  }
  for(const [i,seed] of seeds.entries()){
    $("progress").textContent=`Preparing studies · ${i} of 12`;
    await new Promise((resolve)=>setTimeout(resolve,0));
    if(job!==request)return;
    const study=studyFor(seed,approach,boundary);
    for(const tile of tiles.get(seed)){
      draw(tile.canvas,study,tile.id);
      tile.button.disabled=false;
    }
  }
  $("progress").textContent="";
  $("sheet").setAttribute("aria-busy","false");
  stats();
}

function row(title,m) {
  const tr=$("stats").insertRow();
  const th=document.createElement("th");
  th.scope="row";th.textContent=title;tr.append(th);
  for(const value of [pct(m.occupied),pct(m.markCover),m.regionCount,`${pct(m.quiet)} / ${pct(m.dense)}`,pct(m.edgeShare),
    `${m.forks} / ${m.joins}`,m.crossings,m.stops,m.contours,m.linkedSeeds]){
    tr.insertCell().textContent=value;
  }
}

function stats() {
  if(!current)return;
  $("stats").replaceChildren();
  if($("stats-scope").value==="seed"){
    for(const [id,label] of versions)row(label,current.variants[id].metrics);
  }else {
    const id=$("comparison").value,approach=$("approach").value,boundary=$("boundary").value;
    for(const seed of seeds){
      const study=cache.get(key(seed,approach,boundary));
      if(study)row(seed,study.variants[id].metrics);
    }
  }
}

for(const {id,label} of methods)$("approach").add(new Option(label,id));
for(const [id,label] of versions){
  $("comparison").add(new Option(label,id));
  const article=document.createElement("article");
  const title=document.createElement("h3");title.textContent=label;
  const copy=document.createElement("p");copy.textContent=details[id];
  article.append(title,copy);$("methods").append(article);
}
$("settings").textContent=JSON.stringify(parameters,null,2);
$("approach").value="hybrid";
$("comparison").value="all";
for(const id of ["approach","boundary"]){$(id).addEventListener("change",()=>{inspect(current.seed);contactSheet();});}
for(const id of ["comparison","view","zoom"]){$(id).addEventListener("change",()=>{inspector();stats();});}
for(const id of ["left","right"])$(id).addEventListener("click",(event)=>{
  const zoom=Number($("zoom").value);
  if(zoom===1)return;
  const bounds=event.target.getBoundingClientRect();
  const x=Math.max(75/zoom,Math.min(150-75/zoom,focus.x));
  const y=Math.max(50/zoom,Math.min(100-50/zoom,focus.y));
  focus={x:x+((event.clientX-bounds.left)/bounds.width-0.5)*150/zoom,
    y:y+((event.clientY-bounds.top)/bounds.height-0.5)*100/zoom};
  inspector();
});
$("stats-scope").addEventListener("change",stats);
$("sheet-scope").addEventListener("change",updateColumns);
$("seed-form").addEventListener("submit",(event)=>{
  event.preventDefault();
  const seed=$("seed").value.trim();
  if(seed) inspect(seed);
});
addTiles();
updateColumns();
inspect("bay");
contactSheet();
