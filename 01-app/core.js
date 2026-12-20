// Browser-independent geometry, fingertip filtering, hand identity tracking and gesture state machine.
const WHITE_STEPS=[0,2,4,5,7,9,11],BLACK_AFTER={0:1,2:3,5:6,7:8,9:10};
export const NAMES=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
export const SOLFEGE=['دو','دو♯','ر','ر♯','می','فا','فا♯','سل','سل♯','لا','لا♯','سی'];
export const noteName=m=>NAMES[((m%12)+12)%12]+(Math.floor(m/12)-1);

// Keyboard layout from `base` (a C) spanning `octaves` octaves plus the closing C.
const IS_BLACK=[0,1,0,1,0,0,1,0,1,0,1,0];
export const isBlack=m=>IS_BLACK[((m%12)+12)%12]===1;
// Any key range (inclusive). Black keys carry x = number of white keys to their left.
export function makeRange(lo,hi){const white=[],black=[];for(let m=lo;m<=hi;m++){if(isBlack(m))black.push({midi:m,x:white.length});else white.push(m);}return{lo,hi,base:lo,octaves:Math.round((hi-lo)/12),white,black,notes:Array.from({length:hi-lo+1},(_,i)=>lo+i)};}
// From `base` (a C) spanning `octaves` octaves plus the closing C.
export function makeLayout(base=60,octaves=1){return makeRange(base,base+octaves*12);}
export const PIANO_LO=21,PIANO_HI=108; // A0 … C8, the 88 keys of a concert grand
export const DEFAULT_LAYOUT=makeLayout(60,1);
export const WHITE=DEFAULT_LAYOUT.white,BLACK=DEFAULT_LAYOUT.black,NOTES=DEFAULT_LAYOUT.notes;
export const names=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B','C'];
export const DEFAULT_REGION={left:.08,right:.92,top:.58,bottom:.86};

export function keyAt(x,y,region=DEFAULT_REGION,layout=DEFAULT_LAYOUT){const n=layout.white.length,u=(x-region.left)/(region.right-region.left),v=(y-region.top)/(region.bottom-region.top);if(u<0||u>=1||v<0||v>1)return null;if(v<.53){const b=layout.black.find(k=>Math.abs(u-k.x/n)<.3/n);if(b)return b.midi;}return layout.white[Math.min(n-1,Math.floor(u*n))];}
export function keyX(midi,layout=DEFAULT_LAYOUT){const b=layout.black.find(k=>k.midi===midi);return b?b.x:(layout.white.indexOf(midi)+.5);}

// One Euro filter: heavy smoothing when the finger is still, little lag when it moves fast.
export class OneEuro{
 constructor(minCutoff=1.4,beta=16,dCutoff=1.2){this.minCutoff=minCutoff;this.beta=beta;this.dCutoff=dCutoff;this.x=null;this.dx=0;this.t=0;}
 static alpha(cutoff,dt){const r=2*Math.PI*cutoff*dt;return r/(r+1);}
 filter(x,t){if(this.x===null||t<=this.t||t-this.t>250){this.x=x;this.t=t;this.dx=0;return x;}const dt=(t-this.t)/1000;this.t=t;this.dx+=OneEuro.alpha(this.dCutoff,dt)*((x-this.x)/dt-this.dx);this.x+=OneEuro.alpha(this.minCutoff+this.beta*Math.abs(this.dx),dt)*(x-this.x);return this.x;}
}
export class FingerSmoother{
 constructor(){this.f=new Map();}
 apply(fingers,t){const out=[],seen=new Set();for(const p of fingers){seen.add(p.id);let s=this.f.get(p.id);if(!s){s={x:new OneEuro(),y:new OneEuro(1.4,24)};this.f.set(p.id,s);}out.push({...p,x:s.x.filter(p.x,t),y:s.y.filter(p.y,t)});}for(const id of [...this.f.keys()])if(!seen.has(id))this.f.delete(id);return out;}
 reset(){this.f.clear();}
}

export class HandTracker{
 constructor(){this.tracks=[];this.nextId=0;}
 update(hands,t){const old=this.tracks.filter(h=>t-h.t<450),assigned=new Set(),matches=[];const candidates=[];for(let i=0;i<hands.length;i++)for(let j=0;j<old.length;j++){const a=hands[i][0],b=old[j].wrist;candidates.push({i,j,d:Math.hypot(a.x-b.x,a.y-b.y)});}candidates.sort((a,b)=>a.d-b.d);const used=new Set();for(const c of candidates)if(c.d<.32&&!assigned.has(c.i)&&!used.has(c.j)){matches[c.i]=old[c.j].id;assigned.add(c.i);used.add(c.j);}this.tracks=hands.map((points,i)=>({id:matches[i]??this.nextId++,wrist:points[0],points,t}));return this.tracks;}
 reset(){this.tracks=[];}
}

// Arm above the keys, strike by entering a key. A fast downward stroke triggers at once
// (no dwell) and its speed sets the velocity; slow entries need a short stable dwell.
export class AirTrigger{
 constructor(){this.region={...DEFAULT_REGION};this.layout=DEFAULT_LAYOUT;this.states=new Map();this.lastTime=-Infinity;this.dwell=28;this.releaseGap=.035;this.tapSpeed=.55;this.travel=.025;this.lift=.03;}
 reset(){const out=[];for(const[id,s]of this.states)if(s.note!==null)out.push({type:'off',midi:s.note,id});this.states.clear();this.lastTime=-Infinity;return out;}
 update(fingers,t){if(t<=this.lastTime)return [];const gap=t-this.lastTime;this.lastTime=t;const out=[];if(gap>250&&Number.isFinite(gap)){out.push(...this.reset());this.lastTime=t;}const seen=new Set();
 for(const f of fingers){if(!Number.isFinite(f.x)||!Number.isFinite(f.y))continue;seen.add(f.id);const s=this.states.get(f.id)||{note:null,armed:false,candidate:null,since:0,prevY:f.y,prevT:t,lastOn:-Infinity,speed:0,high:f.y,strikeY:f.y};const r=this.region,inside=f.x>=r.left&&f.x<r.right,above=f.y<r.top-this.releaseGap;
 const dt=Math.max(8,t-s.prevT);s.speed=s.speed*.4+(f.y-s.prevY)/dt*1000*.6;
 const lifted=s.note!==null&&f.y<s.strikeY-this.lift;
 if(s.note!==null&&(above||lifted||!inside||f.y>r.bottom+.06)){out.push({type:'off',midi:s.note,id:f.id});s.note=null;s.armed=above&&inside;s.candidate=null;s.high=f.y;}
 if(s.note===null)s.high=Math.min(s.high,f.y);
 if(above&&inside&&s.note===null){s.armed=true;s.candidate=null;}
 const note=keyAt(f.x,f.y,r,this.layout);
 // Tap anywhere: a quick downward stroke of at least `travel` after lifting plays the key under the finger.
 const tap=s.note===null&&note!==null&&s.speed>this.tapSpeed&&f.y-s.high>this.travel&&t-s.lastOn>=110;
 if(tap){s.note=note;s.armed=false;s.lastOn=t;s.candidate=null;s.strikeY=f.y;s.high=f.y;out.push({type:'on',midi:note,id:f.id,velocity:Math.min(1,Math.max(.3,.25+s.speed*.45))});}
 else if(s.note===null&&s.armed&&note!==null){if(s.candidate!==note){s.candidate=note;s.since=t;s.velocity=Math.min(1,Math.max(.3,.28+Math.max(0,s.speed)*.5));}if((s.speed>1.2||t-s.since>=this.dwell)&&t-s.lastOn>=110){s.note=note;s.armed=false;s.lastOn=t;s.candidate=null;s.strikeY=f.y;s.high=f.y;out.push({type:'on',midi:note,id:f.id,velocity:s.velocity});}}
 else if(note===null)s.candidate=null;s.prevY=f.y;s.prevT=t;this.states.set(f.id,s);}
 for(const[id,s]of this.states)if(!seen.has(id)){if(s.note!==null)out.push({type:'off',midi:s.note,id});this.states.delete(id);}return out;}
}

// ---------- Table mode ----------
// Perspective map from 4 image points to the unit square (u: low→high notes, v: far edge→near edge).
export function homography(src,dst=[[0,0],[1,0],[1,1],[0,1]]){const A=[],b=[];for(let i=0;i<4;i++){const[x,y]=src[i],[u,v]=dst[i];A.push([x,y,1,0,0,0,-u*x,-u*y]);b.push(u);A.push([0,0,0,x,y,1,-v*x,-v*y]);b.push(v);}
 for(let c=0;c<8;c++){let p=c;for(let r=c+1;r<8;r++)if(Math.abs(A[r][c])>Math.abs(A[p][c]))p=r;[A[c],A[p]]=[A[p],A[c]];[b[c],b[p]]=[b[p],b[c]];if(Math.abs(A[c][c])<1e-12)return null;for(let r=0;r<8;r++)if(r!==c){const f=A[r][c]/A[c][c];for(let k=c;k<8;k++)A[r][k]-=f*A[c][k];b[r]-=f*b[c];}}
 const h=b.map((v,i)=>v/A[i][i]);return[...h,1];}
export function applyH(H,x,y){const w=H[6]*x+H[7]*y+H[8];return[(H[0]*x+H[1]*y+H[2])/w,(H[3]*x+H[4]*y+H[5])/w];}
export function invertH(H){const[a,b,c,d,e,f,g,h,i]=H,A=e*i-f*h,B=-(d*i-f*g),C=d*h-e*g,det=a*A+b*B+c*C;if(Math.abs(det)<1e-12)return null;return[A,-(b*i-c*h),b*f-c*e,B,a*i-c*g,-(a*f-c*d),C,-(a*h-b*g),a*e-b*d].map(v=>v/det);}
// Key under a point of the keyboard plane. Black keys occupy the far 62% of the depth.
export function keyAtPlane(u,v,layout=DEFAULT_LAYOUT){if(u<0||u>=1||v<-.05||v>1.08)return null;const n=layout.white.length;if(v<.62){const b=layout.black.find(k=>Math.abs(u-k.x/n)<.29/n);if(b)return b.midi;}return layout.white[Math.min(n-1,Math.max(0,Math.floor(u*n)))];}

// Fuses microphone tap onsets with fingertip motion.
// The microphone says WHEN a finger hit the table (and how hard); vision says WHICH finger/key.
export const TIPS=[4,8,12,16,20];
export class TableFusion{
 constructor(){this.H=null;this.layout=DEFAULT_LAYOUT;this.hist=new Map();this.held=new Map();this.window=140;this.chordRatio=.62;this.minScore=.35;this.liftFrac=.09;this.visionSpeed=1.6;}
 setCorners(c){this.H=homography(c);}
 // hands: tracked hands [{id,points}] in raw normalised image coords, t = frame capture time (ms).
 observe(hands,t){const out=[],seen=new Set();for(const h of hands){const p=h.points,size=Math.hypot(p[0].x-p[9].x,p[0].y-p[9].y)||.1;
  for(const i of TIPS){const id=h.id+':'+i,tip=p[i],dip=p[i-1];seen.add(id);let a=this.hist.get(id);if(!a){a=[];this.hist.set(id,a);}
   // Depth cue: tip relative to the finger's own middle joint, normalised by hand size (camera independent).
   const mcp=p[i===4?2:i-3],z=(tip.z-p[i-2].z)/size,[u,v]=this.H?applyH(this.H,tip.x,tip.y):[NaN,NaN];
   // ry: tip height relative to its own knuckle, so moving the whole hand is not a key press.
   a.push({t,x:tip.x,y:tip.y,ry:(tip.y-mcp.y)/size,hy:p[9].y/size,z,u,v,size});while(a.length&&t-a[0].t>400)a.shift();
   const held=this.held.get(id);if(held){const low=held.y;if(tip.y<low-this.liftFrac*size||!(keyAtPlane(u,v,this.layout)===held.midi||Math.abs(u-held.u)<.6/this.layout.white.length)){out.push({type:'off',id,midi:held.midi});this.held.delete(id);}else held.y=Math.max(held.y,tip.y);}}}
  for(const id of [...this.hist.keys()])if(!seen.has(id)){const last=this.hist.get(id).at(-1);if(t-last.t>300){this.hist.delete(id);const held=this.held.get(id);if(held){out.push({type:'off',id,midi:held.midi});this.held.delete(id);}}}return out;}
 // Score each fingertip for "just struck the surface" at time t.
 candidates(t){const res=[];for(const[id,a]of this.hist){if(this.held.has(id)||!a.length)continue;const last=a.at(-1);if(t-last.t>180)continue;const note=keyAtPlane(last.u,last.v,this.layout);if(note===null)continue;
  const w=a.filter(s=>s.t>=t-this.window-60);if(w.length<2)continue;let peak=0,top=Infinity,handTop=Infinity;for(let k=1;k<w.length;k++){const dt=Math.max(8,w[k].t-w[k-1].t)/1000;peak=Math.max(peak,(w[k].ry-w[k-1].ry)/dt);top=Math.min(top,w[k-1].ry);handTop=Math.min(handTop,w[k-1].hy);}
  // Finger travel relative to its knuckle dominates; a little whole-hand drop (wrist strikes) also counts.
  const travel=last.ry-top,handDrop=Math.max(0,last.hy-handTop),zMove=last.z-w[0].z;
  const score=Math.max(0,travel)*5+Math.max(0,peak)*.1+handDrop*1.2+Math.max(0,zMove)*2;res.push({id,midi:note,score,u:last.u,y:last.y,peak});}
  return res.sort((a,b)=>b.score-a.score);}
 strike(t){const c=this.candidates(t);if(!c.length||c[0].score<this.minScore)return[];const best=c[0].score,picked=[],used=new Set();for(const x of c){if(x.score<best*this.chordRatio||x.score<this.minScore||used.has(x.midi))continue;used.add(x.midi);picked.push(x);}for(const x of picked)this.held.set(x.id,{midi:x.midi,y:x.y,u:x.u});return picked;}
 // Camera-only strikes: a fast downward finger stroke that stops abruptly (impact).
 visionStrikes(t){const hits=[];for(const[id,a]of this.hist){if(this.held.has(id)||a.length<4)continue;const last=a.at(-1);if(t-last.t>120)continue;const note=keyAtPlane(last.u,last.v,this.layout);if(note===null)continue;const sp=[];for(let k=Math.max(1,a.length-6);k<a.length;k++)sp.push((a[k].ry-a[k-1].ry+(a[k].hy-a[k-1].hy)*.5)/Math.max(8,a[k].t-a[k-1].t)*1000);const now=sp.at(-1),peak=Math.max(...sp.slice(0,-1));if(peak>this.visionSpeed&&now<peak*.3){hits.push({id,midi:note,y:last.y,u:last.u,v:Math.min(1,Math.max(.25,.2+peak/(this.visionSpeed*4)))});}}const used=new Set();return hits.filter(h=>!used.has(h.midi)&&used.add(h.midi)).map(h=>{this.held.set(h.id,{midi:h.midi,y:h.y,u:h.u});return h;});}
 reset(){const out=[...this.held].map(([id,h])=>({type:'off',id,midi:h.midi}));this.held.clear();this.hist.clear();return out;}
}
