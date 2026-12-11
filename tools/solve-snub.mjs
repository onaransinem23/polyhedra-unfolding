import { rotationAboutLine, normalize, compose, apply, dist } from '../js/geom.js';
import { convexHull } from '../js/hull.js';
const PHI=(1+Math.sqrt(5))/2;
const a5=normalize([0,1,PHI]);
const a3=normalize([PHI/3,0,(2*PHI+1)/3]);
const a2=[0,0,1];
const R5=rotationAboutLine([0,0,0],a5,2*Math.PI/5), R3=rotationAboutLine([0,0,0],a3,2*Math.PI/3), R2=rotationAboutLine([0,0,0],a2,Math.PI);
// group closure
const key=M=>M.map(x=>Math.round(x*1e6)).join(',');
let G=[[1,0,0,0,0,1,0,0,0,0,1,0]]; const seen=new Set([key(G[0])]);
for(let i=0;i<G.length;i++) for(const g of [R5,R3,R2]){const M=compose(g,G[i]);const k=key(M);if(!seen.has(k)){seen.add(k);G.push(M);}}
console.log('group order',G.length);
const res=p=>{const d2=dist(p,apply(R2,p));return [dist(p,apply(R5,p))-d2, dist(p,apply(R3,p))-d2];};
const sph=(t,f)=>[Math.sin(t)*Math.cos(f),Math.sin(t)*Math.sin(f),Math.cos(t)];
for(let trial=0;trial<200;trial++){
  let t=Math.random()*Math.PI,f=Math.random()*2*Math.PI;
  for(let it=0;it<100;it++){const r=res(sph(t,f));const h=1e-7;const rt=res(sph(t+h,f)),rf=res(sph(t,f+h));
    const J=[[(rt[0]-r[0])/h,(rf[0]-r[0])/h],[(rt[1]-r[1])/h,(rf[1]-r[1])/h]];const det=J[0][0]*J[1][1]-J[0][1]*J[1][0];if(Math.abs(det)<1e-14)break;
    t-= (J[1][1]*r[0]-J[0][1]*r[1])/det; f-= (-J[1][0]*r[0]+J[0][0]*r[1])/det;}
  const p=sph(t,f); const r=res(p); if(Math.abs(r[0])+Math.abs(r[1])>1e-12) continue;
  const pts=G.map(g=>apply(g,p)); const faces=convexHull(pts);
  const types={};faces.forEach(fc=>types[fc.length]=(types[fc.length]||0)+1);
  if(faces.length===92){
    const L=[];faces.forEach(fc=>fc.forEach((v,i)=>L.push(dist(pts[v],pts[fc[(i+1)%fc.length]]))));
    console.log('FOUND',JSON.stringify(p),JSON.stringify(types),Math.min(...L),Math.max(...L));break;}
}
