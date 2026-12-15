import { generateFormations } from "./formations.js";
import { generateBoundaries, grid as boundaryGrid, methods, seeds } from "./multiscale-boundaries.js";

export { methods, seeds };
export const grid = Object.freeze({ width: 150, height: 100, unit: 0.01 });
export const versions = [
  ["macro","Macro only"], ["branch","Directional branching"], ["flow","Streamlines"], ["dla","Constrained DLA"],
  ["cells","Gray–Scott · ridges"], ["spots","Gray–Scott · spots"], ["geometry","Adaptive geometry"],
  ["bg","Branching + geometry"], ["cg","Cells + geometry"], ["bc","Branching + cells"], ["all","All three"],
];
export const parameters = Object.freeze({
  ridgeFeed: 0.031, ridgeKill: 0.058, spotFeed: 0.036, spotKill: 0.062,
  diffusionA: 0.18, diffusionB: 0.085, steps: 320, contour: 0.19,
  minClearance: 2, growthStep: 1.22, maxWalk: 155, maxWalkers: 2200,
});
const { width, height } = grid;
const count = width * height;
const around = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[-1,-1],[1,-1]];
const clamp = (x,a,b) => Math.min(b,Math.max(a,x));
const mix = (a,b,t) => a+(b-a)*t;
const norm = (x,y) => Math.hypot(x,y) || 1;
const length = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
const point = (i) => ({x:i%width+0.5,y:Math.floor(i/width)+0.5});
const index = (x,y) => x>=0&&x<width&&y>=0&&y<height ? Math.floor(y)*width+Math.floor(x) : -1;
const lerpPoint = (a,b,t) => ({x:mix(a.x,b.x,t),y:mix(a.y,b.y,t)});

function randomStream(seed, name) {
  let state=2166136261;
  for(const ch of JSON.stringify([seed,name])) state=Math.imul(state ^ ch.codePointAt(0),16777619);
  return ()=>{
    state=(state+0x6d2b79f5)|0;
    let x=Math.imul(state^(state>>>15),state|1);
    x^=x+Math.imul(x^(x>>>7),x|61);
    return ((x^(x>>>14))>>>0)/4294967296;
  };
}

function distanceTo(marked) {
  const distance = Float32Array.from(marked,(x)=>x?0:width+height);
  for (const direction of [1,-1]) {
    for(let i=direction===1?0:count-1;i>=0&&i<count;i+=direction) {
      const {x,y}=point(i);
      for (const [dx,dy] of [[-direction,0],[0,-direction],[-1,-direction],[1,-direction]]) {
        const j=index(x+dx,y+dy);
        if(j>=0) distance[i]=Math.min(distance[i],distance[j]+(dx&&dy?Math.SQRT2:1));
      }
    }
  }
  return distance;
}

function nearSegment(x,y,edge) {
  const dx=edge.b.x-edge.a.x,dy=edge.b.y-edge.a.y;
  const t=clamp(((x-edge.a.x)*dx+(y-edge.a.y)*dy)/(dx*dx+dy*dy),0,1);
  return Math.hypot(x-edge.a.x-t*dx,y-edge.a.y-t*dy);
}

function macro(seed, approach, boundary) {
  const input=generateFormations(seed);
  const study=generateBoundaries(seed,approach,{},input);
  const result=study.variants[boundary];
  return { seed, approach, boundary, result, traces:input.methods[approach].variants.retain.traces };
}

function buildFields(input) {
  const {result,traces,seed}=input;
  const random=randomStream(seed,"meso fields");
  const phase=random()*6.28, turn=random()*6.28;
  const labels=new Uint16Array(count);
  const native=new Int32Array(count);
  const regions=new Map();
  const edge=new Uint8Array(count);
  const density=new Float32Array(count), capacity=new Float32Array(count);
  const seam=new Float32Array(count), tx=new Float32Array(count), ty=new Float32Array(count);
  const widthRatio=boundaryGrid.width/width, heightRatio=boundaryGrid.height/height;
  for(let i=0;i<count;i++) {
    const {x,y}=point(i);
    const n=Math.floor(y*heightRatio)*boundaryGrid.width+Math.floor(x*widthRatio);
    native[i]=n;
    const id=result.labels[n];
    labels[i]=id;
    if(id) {
      if(!regions.has(id)) regions.set(id,{id,cells:[], neighbours:new Set(), x:0,y:0,xx:0,xy:0,yy:0});
      const r=regions.get(id);
      r.cells.push(i);
      r.x+=x; r.y+=y; r.xx+=x*x; r.xy+=x*y; r.yy+=y*y;
    }
  }
  const gates=new Map();
  for(let i=0;i<count;i++) {
    const id=labels[i];
    const p=point(i);
    if(!id) {edge[i]=1; continue;}
    for(const [dx,dy] of around.slice(0,4)) {
      const j=index(p.x+dx,p.y+dy);
      if(j<0||labels[j]!==id) edge[i]=1;
      if(j<0||!labels[j]||labels[j]===id) continue;
      const other=labels[j];
      regions.get(id).neighbours.add(other);
      const key=Math.min(id,other)+"-"+Math.max(id,other);
      if(!gates.has(key)) gates.set(key,{key,a:id,b:other,touches:[]});
      gates.get(key).touches.push(i);
    }
  }
  const distance=distanceTo(edge);
  for(const r of regions.values()) {
    const n=r.cells.length;
    r.angle=0.5*Math.atan2(2*(r.xy-r.x*r.y/n),r.xx-r.yy-(r.x*r.x-r.y*r.y)/n);
    r.eligible=r.cells.length>=110;
  }
  const seamSegments=traces.map(({a,b,formationLabel})=>({a:{x:a.x/grid.unit,y:a.y/grid.unit},b:{x:b.x/grid.unit,y:b.y/grid.unit},id:formationLabel}));
  for(let i=0;i<count;i++) {
    if(!labels[i]) continue;
    const {x,y}=point(i);
    let occupied=0, total=0;
    for(let dy=-8;dy<=8;dy+=4) for(let dx=-8;dx<=8;dx+=4) {
      const j=index(x+dx,y+dy);
      if(j>=0) {total++; occupied+=Boolean(labels[j]);}
    }
    density[i]=occupied/total;
    const r=regions.get(labels[i]);
    const warpX=x+result.dx[native[i]]/grid.unit;
    const warpY=y+result.dy[native[i]]/grid.unit;
    let inherited;
    let closest=12;
    for(const s of seamSegments) {
      if(s.id!==labels[i]) continue;
      const d=nearSegment(warpX,warpY,s);
      if(d<closest){ inherited=s; closest=d; }
    }
    seam[i]=Math.exp(-closest/3.4)*(inherited?1:0);
    const a=distance[index(x+1,y)]??0, b=distance[index(x-1,y)]??0;
    const c=distance[index(x,y+1)]??0, d=distance[index(x,y-1)]??0;
    const tangent=Math.atan2(a-b,-(c-d));
    const inheritedAngle=inherited?Math.atan2(inherited.b.y-inherited.a.y,inherited.b.x-inherited.a.x):r.angle;
    const edgeWeight=Math.hypot(a-b,c-d)>0.2 ? 0.46*Math.exp(-distance[i]/8) : 0;
    const seamWeight=0.64*seam[i];
    const angle=0.5*Math.atan2(Math.sin(2*r.angle)+edgeWeight*Math.sin(2*tangent)+seamWeight*Math.sin(2*inheritedAngle),
      Math.cos(2*r.angle)+edgeWeight*Math.cos(2*tangent)+seamWeight*Math.cos(2*inheritedAngle))
      +0.41*Math.sin(x*0.045+y*0.071+turn)*Math.sin(y*0.052+phase);
    tx[i]=Math.cos(angle); ty[i]=Math.sin(angle);
    const focus=0.56+0.44*Math.sin(x*0.040+y*0.063+phase)**2;
    capacity[i]=clamp(distance[i]/8,0,1)*density[i]*(0.38+0.62*focus)*(r.eligible?1:0.22);
  }
  for(const gate of gates.values()) {
    const n=gate.touches.length;
    gate.point=point(gate.touches[Math.floor(n*(0.25+0.5*random()))]);
    gate.enabled=n>=12&&random()<0.62;
  }
  const passage=new Float32Array(count);
  for(const gate of gates.values()) {
    if(!gate.enabled)continue;
    const p=gate.point;
    for(let dy=-8;dy<=8;dy++)for(let dx=-8;dx<=8;dx++) {
      const i=index(p.x+dx,p.y+dy);
      if(i<0||(labels[i]!==gate.a&&labels[i]!==gate.b))continue;
      passage[i]=Math.max(passage[i],0.73*clamp(1-Math.hypot(dx,dy)/9,0,1));
    }
  }
  return {labels,regions,distance,density,capacity,seam,tx,ty,gates,passage};
}

function pick(cells,random,weight,taken=[],spacing=12) {
  let winner=-1,best=-1;
  for(let attempt=0;attempt<100;attempt++) {
    const i=cells[Math.floor(random()*cells.length)];
    const p=point(i);
    const score=weight(i)*(0.25+0.75*random());
    if(score>best && score>0 && taken.every((q)=>length(p,q)>=spacing)) {best=score;winner=i;}
  }
  return winner;
}

function rasterLine(field, path, fn) {
  for(let i=1;i<path.length;i++) {
    const n=Math.ceil(length(path[i-1],path[i])*2);
    for(let j=0;j<=n;j++) {
      const p=lerpPoint(path[i-1],path[i],j/Math.max(1,n));
      const cell=index(p.x,p.y);
      if(cell>=0&&field.labels[cell]) fn(cell);
    }
  }
}

function geometry(seed,f) {
  const random=randomStream(seed,"construction");
  const paths=[], anchors=[], occupied=new Uint8Array(count);
  function ray(start,dx,dy,owner,limit) {
    let end=start;
    for(let i=1;i<=limit;i++) {
      const p={x:start.x+dx*i,y:start.y+dy*i}, c=index(p.x,p.y);
      if(c<0||f.labels[c]!==owner||f.distance[c]<1||f.capacity[c]<0.13||occupied[c]) break;
      end=p;
    }
    return end;
  }
  function add(points,kind) {
    paths.push({points,kind,weight:kind==="chord"?0.76:0.41});
    rasterLine(f,points,(i)=>{occupied[i]=1;});
  }
  for(const r of f.regions.values()) {
    if(!r.eligible||random()<0.17) continue;
    const roots=[];
    const cap=r.cells.length>3100?3:r.cells.length>850?2:1;
    for(let j=0;j<cap;j++) {
      const start=pick(r.cells,random,(i)=>f.distance[i]>=3?f.capacity[i]*(0.72+0.65*f.seam[i]):0,roots,19);
      if(start<0) continue;
      const p=point(start), base=Math.atan2(f.ty[start],f.tx[start]);
      const angle=base+(random()-0.5)*0.57+(j%2?Math.PI/2:0);
      const dx=Math.cos(angle),dy=Math.sin(angle);
      const limit=10+Math.sqrt(r.cells.length)*0.30;
      const a=ray(p,dx,dy,r.id,limit*(0.45+random()*0.7));
      const b=ray(p,-dx,-dy,r.id,limit*(0.38+random()*0.75));
      if(length(a,b)<8) continue;
      const t=0.28+random()*0.42;
      const junction=lerpPoint(a,b,t);
      const side=random()<0.5?-1:1;
      const child=ray(junction,-dy*side,dx*side,r.id,limit*0.85);
      const under=ray(p,-dy,dx,r.id,limit*0.55);
      roots.push(p); anchors.push(p,junction);
      add([a,b],"chord");
      if(length(junction,child)>5) {
        add([junction,child],"division");
        anchors.push(child);
        if(length(junction,child)>10&&random()<0.58) {
          const nested=lerpPoint(junction,child,0.42+0.25*random());
          const side=random()<0.5?-1:1;
          const end=ray(nested,dx*side,dy*side,r.id,Math.min(limit*0.44,length(junction,child)*0.84));
          if(length(nested,end)>4) add([nested,end],"division");
        }
      }
      // Curves spring from the construction and are limited by the same spatial clearance.
      if (random()<0.63 && length(p,under)>5) {
        const tip=length(a,p)>length(b,p)?a:b;
        const radius=Math.min(length(tip,p),length(under,p))*0.95;
        const ux=(tip.x-p.x)/norm(tip.x-p.x,tip.y-p.y), uy=(tip.y-p.y)/norm(tip.x-p.x,tip.y-p.y);
        const vx=(under.x-p.x)/norm(under.x-p.x,under.y-p.y),vy=(under.y-p.y)/norm(under.x-p.x,under.y-p.y);
        const curved=[];
        const arc=random()<0.54;
        for(let i=0;i<=20;i++) {
          const t=i/20;
          const a=arc?Math.cos(t*Math.PI/2):(1-t)**2;
          const b=arc?Math.sin(t*Math.PI/2):t*t;
          const q={x:p.x+radius*(ux*a+vx*b),y:p.y+radius*(uy*a+vy*b)};
          const c=index(q.x,q.y);
          if(c<0||f.labels[c]!==r.id||f.distance[c]<1||f.capacity[c]<0.14) break;
          curved.push(q);
        }
        if(curved.length>=8) add(curved,arc?"arc":"quadratic");
      }
    }
  }
  return {paths,anchors,occupied,distance:distanceTo(occupied)};
}

function grow(seed,f,{style="branch",construction,cellular,selective=false}={}) {
  const random=randomStream(seed,style==="flow"?"flow":"directed growth");
  const paths=[], anchors=[], connections=[], occupied=new Int32Array(count).fill(-1), usedGates=new Set();
  let forks=0, geometryHits=0, cellularSteering=0;
  const eligible=[...f.regions.values()].filter(r=>r.eligible);
  const capacity=(i)=>{
    const geometric=construction?Math.exp(-construction.distance[i]/6):0;
    return f.capacity[i]*(1+0.80*f.seam[i]+1.3*geometric);
  };
  for(const r of eligible) {
    if(random()<0.16) continue;
    const roots=[];
    const cap=1+Number(r.cells.length>1100)+Number(r.cells.length>3000);
    for(let j=0;j<cap;j++) {
      const root=pick(r.cells,random,(i)=>f.distance[i]>parameters.minClearance&&occupied[i]<0?capacity(i):0,roots,16);
      if(root<0) continue;
      const origin=point(root);
      roots.push(origin); anchors.push(origin);
      const angle=Math.atan2(f.ty[root],f.tx[root])+(random()-0.5)*0.85;
      const queue=[{start:origin,angle,budget:27+Math.min(50,Math.sqrt(r.cells.length)*0.73),depth:0,parent:-1,free:true},
        {start:origin,angle:angle+Math.PI,budget:17+Math.min(38,Math.sqrt(r.cells.length)*0.56),depth:0,parent:-1,free:true}];
      for(const tip of queue) {
        const id=paths.length;
        const points=[tip.start], visited=new Set();
        let p=tip.start, angle=tip.angle, joined=null;
        let owner=f.labels[index(p.x,p.y)];
        const splitAt=Math.floor(tip.budget*(0.29+0.43*random()));
        for(let step=0;step<tip.budget;step++) {
          const i=index(p.x,p.y);
          const oldX=Math.cos(angle),oldY=Math.sin(angle);
          const fieldSign=Math.sign(oldX*f.tx[i]+oldY*f.ty[i])||1;
          let best=null;
          for(const bias of [0,-0.35,0.35,-0.74,0.74,-1.16,1.16]) {
            const a=angle+bias, dx=Math.cos(a),dy=Math.sin(a);
            const q={x:p.x+dx*parameters.growthStep,y:p.y+dy*parameters.growthStep};
            const target=index(q.x,q.y);
            if(target<0||!f.labels[target]||Math.max(f.capacity[target],f.passage[target])<0.15||visited.has(target)) continue;
            const mid=index((p.x+q.x)/2,(p.y+q.y)/2);
            if(mid<0||!f.labels[mid]) continue;
            const nextOwner=f.labels[target];
            if(f.labels[mid]!==owner&&f.labels[mid]!==nextOwner) continue;
            let gate;
            if(nextOwner!==owner) {
              const key=Math.min(owner,nextOwner)+"-"+Math.max(owner,nextOwner);
              gate=f.gates.get(key);
              if(!gate?.enabled||usedGates.has(key)||length(p,gate.point)>6||tip.depth>0) continue;
            }
            const existing=occupied[target];
            if(existing===id||(!tip.free&&existing===tip.parent&&step>2)||existing>=0&&step<3) continue;
            const gd=construction?.distance[target]??15;
            const cell=cellular?.values[target]??0;
            const alignment=fieldSign*(dx*f.tx[target]+dy*f.ty[target]);
            const cellularBias=cellular?0.54*Math.min(cell/0.30,1.1):0;
            const score=0.51*alignment+0.65*Math.max(f.capacity[target],f.passage[target])+0.24*f.seam[target]
              +0.33*Math.exp(-gd/5)+cellularBias-0.56*Math.abs(bias)
              +(existing>=0?0.12:0)+(gate?0.21:0)+0.105*random()
              -(selective&&cell>0.25&&tip.depth>0?0.55:0);
            if(!best||score>best.score) best={q,target,a,score,gate,existing,gd,cell};
          }
          if(!best) break;
          p=best.q; angle=best.a; points.push(p); visited.add(best.target);
          if(best.gate) {
            usedGates.add(best.gate.key);
            owner=f.labels[best.target];
            connections.push(p);
          }
          if(best.cell>0.12) cellularSteering++;
          if(best.gd<=1&&step>4) {geometryHits++;break;}
          if(best.existing>=0 && best.existing!==tip.parent) {joined=best.existing;break;}
          if(style==="branch"&&step===splitAt&&tip.depth<2&&f.distance[best.target]>4&&f.capacity[best.target]>0.38&&queue.length<7) {
            queue.push({start:p,angle:angle+(random()<0.5?-1:1)*(0.60+random()*0.51),
              budget:Math.max(9,tip.budget*(0.43+random()*0.16)),depth:tip.depth+1,parent:id,free:false});
            forks++;
          }
        }
        if(points.length<4) continue;
        paths.push({points,kind:style,weight:tip.depth===0?0.71:tip.depth===1?0.46:0.30,parent:tip.parent,joined});
        rasterLine(f,points,(c)=>{if(occupied[c]<0) occupied[c]=id;});
      }
    }
  }
  return {paths, anchors, connections, occupied:Uint8Array.from(occupied,x=>Number(x>=0)),
    forks,geometryHits,cellularSteering};
}

function aggregate(seed,f) {
  const random=randomStream(seed,"diffusion-limited aggregation");
  const stuck=new Uint8Array(count), paths=[],anchors=[];
  let walkers=0,attachments=0;
  for(const r of f.regions.values()) {
    if(r.cells.length<200||random()<0.25)continue;
    const origin=pick(r.cells,random,(i)=>f.capacity[i]*(0.6+f.seam[i]));
    if(origin<0)continue;
    anchors.push(point(origin)); stuck[origin]=1;
    const candidates=r.cells.filter(i=>f.distance[i]>=1&&f.capacity[i]>0.20);
    if(!candidates.length)continue;
    const wanted=Math.min(340,Math.floor(r.cells.length*0.16));
    let attached=1;
    for(let w=0;w<Math.min(parameters.maxWalkers,wanted*11)&&attached<wanted;w++) {
      walkers++;
      let current=candidates[Math.floor(random()*candidates.length)];
      for(let step=0;step<parameters.maxWalk;step++) {
        const p=point(current);
        const dxdy=around[Math.floor(random()*8)];
        const next=index(p.x+dxdy[0],p.y+dxdy[1]);
        if(next<0||f.labels[next]!==r.id||f.capacity[next]<0.14) continue;
        if(stuck[next]&&!stuck[current]) {
          stuck[current]=1; attached++; attachments++;
          paths.push({points:[p,point(next)],kind:"aggregate",weight:0.42});
          break;
        }
        current=next;
      }
    }
  }
  return {paths,anchors,occupied:stuck,walkers,attachments};
}

function cellContours(f,values) {
  const segments=[];
  const level=parameters.contour;
  for(let y=0;y<height-1;y++)for(let x=0;x<width-1;x++) {
    const cell=y*width+x;
    const corners=[cell,cell+1,cell+width+1,cell+width];
    if(!f.labels[cell]||!corners.every(i=>f.labels[i]===f.labels[cell])) continue;
    const crosses=[];
    for(let k=0;k<4;k++) {
      const a=corners[k],b=corners[(k+1)%4], p=values[a],q=values[b];
      if((p>level)!==(q>level))crosses.push(lerpPoint(point(a),point(b),(level-p)/(q-p)));
    }
    const pairs=crosses.length===4?(values[cell]>level?[[3,0],[1,2]]:[[0,1],[2,3]]):[[0,1]];
    for(const [a,b] of pairs) if(crosses[b])segments.push([crosses[a],crosses[b]]);
  }
  return segments;
}

function reaction(seed,f,{spots=false,construction,network,selective=false}={}) {
  const random=randomStream(seed,"reaction and diffusion");
  const mask=new Uint8Array(count), active=[], anchors=[];
  const feed=new Float32Array(count),kill=new Float32Array(count);
  const branchDistance=network?distanceTo(network.occupied):null;
  const guide=construction?.distance;
  let linkedSeeds=0;
  let a=new Float32Array(count).fill(1),b=new Float32Array(count);
  let nextA=a.slice(),nextB=b.slice();
  for(const r of f.regions.values()) {
    if(r.cells.length<250||random()<0.14)continue;
    const centers=[];
    const cap=1+Number(r.cells.length>1800&&!selective)+Number(r.cells.length>3700&&!selective);
    for(let j=0;j<cap;j++) {
      const start=pick(r.cells,random,(i)=>{
        if(f.distance[i]<3)return 0;
        const relation=0.68*(guide?Math.exp(-Math.abs(guide[i]-4.5)/3.7):0)
          +0.58*(branchDistance?Math.exp(-Math.abs(branchDistance[i]-3.5)/4.2):0);
        return f.capacity[i]*(0.62+0.48*f.seam[i]+2.2*relation);
      },centers,19);
      if(start<0)continue;
      const p=point(start),radius=(selective?8:10)+random()*(selective?6:13)+Math.min(5,r.cells.length/800);
      centers.push({...p,radius});
      anchors.push(p);
      if((guide?.[start]??Infinity)<9||(branchDistance?.[start]??Infinity)<9)linkedSeeds++;
      for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++) {
        const i=index(p.x+dx,p.y+dy);
        if(i>=0&&f.labels[i]===r.id&&dx*dx+dy*dy<6){a[i]=0.48+random()*0.08;b[i]=0.25+random()*0.075;}
      }
    }
    for(const i of r.cells) {
      const p=point(i);
      if(!centers.some((q)=>length(p,q)<=q.radius*(0.83+0.26*f.capacity[i]))||f.distance[i]<1)continue;
      if(guide&&guide[i]<0.8)continue; // Division lines are no-flux barriers.
      if(selective&&branchDistance&&branchDistance[i]<0.9)continue;
      mask[i]=1;active.push(i);
      feed[i]=(spots?parameters.spotFeed:parameters.ridgeFeed)+0.0046*(f.capacity[i]-0.58)-0.0016*f.seam[i];
      kill[i]=(spots?parameters.spotKill:parameters.ridgeKill)+0.0029*(1-f.density[i]);
    }
  }
  const stencil=new Int32Array(active.length*8);
  for(const [row,i] of active.entries()) {
    const p=point(i);
    for(const [k,[dx,dy]] of around.entries()) {
      const j=index(p.x+dx,p.y+dy);
      stencil[row*8+k]=j>=0&&mask[j]&&f.labels[j]===f.labels[i]?j:i;
    }
  }
  for(let step=0;step<parameters.steps;step++) {
    for(const [row,i] of active.entries()) {
      let da=-a[i],db=-b[i];
      for(let k=0;k<8;k++) {
        const j=stencil[row*8+k];
        const w=k<4?0.20:0.05;
        da+=w*a[j];db+=w*b[j];
      }
      const r=a[i]*b[i]*b[i];
      nextA[i]=clamp(a[i]+parameters.diffusionA*da-r+feed[i]*(1-a[i]),0,1);
      nextB[i]=clamp(b[i]+parameters.diffusionB*db+r-(feed[i]+kill[i])*b[i],0,1);
    }
    [a,nextA]=[nextA,a];[b,nextB]=[nextB,b];
  }
  for(let i=0;i<count;i++) if(!mask[i])b[i]=0;
  return {values:b, mask, anchors, linkedSeeds, segments:cellContours(f,b)};
}

function measure(f,variant) {
  const marks=new Uint8Array(count);
  const active=new Set();
  let lengthSum=0;
  for(const part of [variant.network,variant.geometry]) {
    for(const path of part?.paths??[]) {
      for(let i=1;i<path.points.length;i++) lengthSum+=length(path.points[i-1],path.points[i])*grid.unit;
      rasterLine(f,path.points,(i)=>{marks[i]=1;active.add(f.labels[i]);});
    }
  }
  for(const path of variant.cellular?.segments??[]) rasterLine(f,path,(i)=>{marks[i]=1;active.add(f.labels[i]);});
  const occupied=f.labels.reduce((n,i)=>n+Boolean(i),0);
  let edgeMarks=0,density=0, marked=0;
  for(let i=0;i<count;i++)if(marks[i]){marked++;edgeMarks+=f.distance[i]<=3;density+=f.density[i];}
  const neighbourhoods=[];
  for(let y=0;y<height;y+=10)for(let x=0;x<width;x+=10) {
    let solid=0, detail=0;
    for(let dy=0;dy<10;dy++)for(let dx=0;dx<10;dx++) {
      const i=(y+dy)*width+x+dx;
      solid+=Boolean(f.labels[i]);detail+=marks[i];
    }
    if(solid>=20)neighbourhoods.push(detail/solid);
  }
  return {
    occupied:occupied/count, markCover:occupied?marked/occupied:0, regionCount:active.size,
    pathLength:lengthSum, edgeShare:marked?edgeMarks/marked:0, localDensity:marked?density/marked:0,
    forks:variant.network?.forks??0, joins:variant.network?.paths.filter(p=>p.joined!==null&&p.joined!==undefined).length??0,
    crossings:variant.network?.connections?.length??0, stops:variant.network?.geometryHits??0,
    cellularSteering:variant.network?.cellularSteering??0, linkedSeeds:variant.cellular?.linkedSeeds??0,
    contours:variant.cellular?.segments.length??0,
    quiet:neighbourhoods.length?neighbourhoods.filter(value=>value<=0.02).length/neighbourhoods.length:0,
    dense:neighbourhoods.length?neighbourhoods.filter(value=>value>=0.20).length/neighbourhoods.length:0,
  };
}

export function generateMeso(seed,approach="hybrid",boundary="sdfWarp") {
  const source=macro(String(seed),approach,boundary);
  const fields=buildFields(source);
  const built=geometry(source.seed,fields);
  const branch=grow(source.seed,fields);
  const cells=reaction(source.seed,fields);
  const coupledCells=reaction(source.seed,fields,{construction:built});
  const branchCells=reaction(source.seed,fields,{network:branch});
  const combinedCells=reaction(source.seed,fields,{construction:built,network:branch,selective:true});
  const variants={
    macro:{},branch:{network:branch},flow:{network:grow(source.seed,fields,{style:"flow"})},
    dla:{network:aggregate(source.seed,fields)},cells:{cellular:cells},spots:{cellular:reaction(source.seed,fields,{spots:true})},
    geometry:{geometry:built},
    bg:{geometry:built,network:grow(source.seed,fields,{construction:built})},
    cg:{geometry:built,cellular:coupledCells},
    bc:{network:grow(source.seed,fields,{cellular:branchCells}),cellular:branchCells},
    all:{geometry:built,network:grow(source.seed,fields,{construction:built,cellular:combinedCells,selective:true}),cellular:combinedCells},
  };
  for(const variant of Object.values(variants))variant.metrics=measure(fields,variant);
  return {seed:source.seed,approach,boundary,fields,outline:source.result.paths,macroLabels:source.result.labels,variants};
}
