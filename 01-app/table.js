// Table mode: a keyboard lying on the desk. Vision locates fingers on the (perspective-corrected)
// keyboard plane; the microphone detects the exact moment and force of each tap.
import {TableFusion,applyH,invertH,SOLFEGE,keyAtPlane} from './core.js?v=__V__';
import {drawHands} from './hud.js?v=__V__';
const KEY='air-piano-table';
const DEFAULT_CORNERS=[[.12,.5],[.88,.5],[.95,.9],[.05,.9]]; // low-far, high-far, high-near, low-near
export class TableMode{
 constructor({audio,onNote,offNote,status}){this.audio=audio;this.onNote=onNote;this.offNote=offNote;this.status=status;this.fusion=new TableFusion();this.mirror=false;this.calibrating=false;this.drag=-1;this.pending=[];this.peaks=[];this.vel={lo:null,hi:null};this.lastOnset=0;this.level=0;this.handsSeen=0;this.stats={onsets:0,notes:0,rejected:0};
  try{const s=JSON.parse(localStorage.getItem(KEY)||'null');if(s?.corners?.length===4)this.corners=s.corners;if(s?.vel)this.vel=s.vel;if(typeof s?.mirror==='boolean')this.mirror=s.mirror;if(s?.sens)this.sens=s.sens;if(s?.input)this.input=s.input;if(s?.detect)this.detect=s.detect;}catch{}
  this.corners??=DEFAULT_CORNERS.map(p=>[...p]);this.sens??=6;this.input??={deviceId:'',kind:'air'};this.detect??='fusion';this.fusion.setCorners(this.corners);}
 save(){try{localStorage.setItem(KEY,JSON.stringify({corners:this.corners,vel:this.vel,mirror:this.mirror,sens:this.sens,input:this.input,detect:this.detect}));}catch{}}
 set layout(l){this.fusion.layout=l;}
 async startMic(){const c=this.audio.ctx;if(this.mic)return;
  // Echo cancellation removes our own piano from the mic; no noise suppression/AGC so taps stay sharp.
  // A contact/piezo pickup hears the table itself, not the room: no echo cancellation, low band only.
  const contact=this.input.kind==='contact';
  this.micStream=await navigator.mediaDevices.getUserMedia({audio:{...(this.input.deviceId?{deviceId:{exact:this.input.deviceId}}:{}),echoCancellation:!contact,noiseSuppression:false,autoGainControl:false,channelCount:1,latency:0}});
  await c.audioWorklet.addModule('onset-worklet.js?v=__V__');this.mic=c.createMediaStreamSource(this.micStream);this.node=new AudioWorkletNode(c,'onset');const mute=c.createGain();mute.gain.value=0;
  // Air mic: keep only the sharp click (>1.8 kHz) where speech and music are weaker. Contact: the knock band.
  const f1=c.createBiquadFilter(),f2=c.createBiquadFilter();if(contact){f1.type='highpass';f1.frequency.value=60;f2.type='lowpass';f2.frequency.value=1800;}else{f1.type='highpass';f1.frequency.value=1800;f2.type='lowpass';f2.frequency.value=12000;}
  this.mic.connect(f1);f1.connect(f2);f2.connect(this.node);this.node.port.postMessage({diff:!contact});this.node.connect(mute);mute.connect(c.destination);
  this.node.port.onmessage=({data:d})=>{if(d.type==='level')this.level=d.fast;else if(d.type==='onset')this.onset(d);};
  this.applySens();await this.measureNoise();}
 applySens(){this.node?.port.postMessage({ratio:this.sens});}
 // Learn the room: the loudest 5% of background energy sets the floor taps must exceed.
 async measureNoise(ms=900){if(!this.node)return;const v=[];const h=e=>{if(e.data.type==='level')v.push(e.data.fast);};this.node.port.addEventListener('message',h);await new Promise(r=>setTimeout(r,ms));this.node.port.removeEventListener('message',h);v.sort((a,b)=>a-b);const p95=v[Math.floor(v.length*.95)]||1e-6,med=v[v.length>>1]||1e-6;const floor=Math.max(2e-7,p95*2.5,med*6);this.node.port.postMessage({floor});this.noiseFloor=floor;this.noisy=p95/Math.max(1e-9,med)>8;return{floor,noisy:this.noisy};}
 stopMic(){this.micStream?.getTracks().forEach(t=>t.stop());this.mic?.disconnect();this.node?.disconnect();this.mic=this.node=this.micStream=null;for(const e of this.fusion.reset())this.offNote(e.id);this.pending=[];}
 velocity(peak){const lp=Math.log(Math.max(1e-5,peak));if(this.calibStep){this.calibStep(lp);return null;}
  this.peaks.push(lp);if(this.peaks.length>80)this.peaks.shift();let lo=this.vel.lo,hi=this.vel.hi;
  if(lo===null||hi===null){const s=[...this.peaks].sort((a,b)=>a-b);if(s.length<6)return .7;lo=s[Math.floor(s.length*.08)];hi=s[Math.floor(s.length*.95)];}
  const x=(lp-lo)/Math.max(.4,hi-lo);return Math.min(1,Math.max(.12,.18+.8*x));}
 onset(d){const now=performance.now();this.stats.onsets++;this.lastOnset=now;const v=this.velocity(d.peak);if(v===null)return;
  // Try immediately with the newest frames; otherwise wait briefly for the frame that shows the strike.
  const p={t:now,v};if(!this.resolve(p))this.pending.push(p);}
 resolve(p){const hits=this.fusion.strike(p.t);if(!hits.length)return false;for(const h of hits){this.onNote(h.midi,'table:'+h.id,p.v);this.stats.notes++;}return true;}
 onHands(tracked,t){this.trackIds=tracked.map(h=>h.id);for(const e of this.fusion.observe(tracked,t))this.offNote('table:'+e.id);if(this.detect==='vision'){for(const h of this.fusion.visionStrikes(t)){this.onNote(h.midi,'table:'+h.id,h.v);this.stats.notes++;}}this.handsSeen=tracked.length;const now=performance.now();this.pending=this.pending.filter(p=>{if(this.resolve(p))return false;if(now-p.t>110){this.stats.rejected++;return false;}return true;});}
 reset(){for(const e of this.fusion.reset())this.offNote('table:'+e.id);this.pending=[];}
 // --- calibration of loudness: 3 soft then 3 hard taps
 calibrateVelocity(update){return new Promise(res=>{const soft=[],hard=[];update('۳ بار آروم‌ترین ضربه‌ای که می‌خوای بزنی رو روی میز بزن…');this.calibStep=lp=>{if(soft.length<3){soft.push(lp);update(soft.length<3?`آروم: ${soft.length} از ۳`:'حالا ۳ بار محکم‌ترین ضربه‌ات رو بزن…');}else{hard.push(lp);update(`محکم: ${hard.length} از ۳`);if(hard.length===3){this.calibStep=null;const avg=a=>a.reduce((x,y)=>x+y)/a.length;this.vel={lo:avg(soft),hi:Math.max(avg(hard),avg(soft)+.5)};this.save();res(this.vel);}}};});}
 // --- corner handles
 toImage(x){return this.mirror?1-x:x;}
 pointer(type,px,py){const x=this.toImage(px),y=py;if(type==='down'){let best=-1,bd=.05;this.corners.forEach(([cx,cy],i)=>{const d=Math.hypot(cx-x,cy-y);if(d<bd){bd=d;best=i;}});this.drag=best;return best>=0;}if(type==='move'&&this.drag>=0){this.corners[this.drag]=[Math.min(1,Math.max(0,x)),Math.min(1,Math.max(0,y))];this.fusion.setCorners(this.corners);return true;}if(type==='up'){if(this.drag>=0)this.save();this.drag=-1;}return false;}
 resetCorners(){this.corners=DEFAULT_CORNERS.map(p=>[...p]);this.fusion.setCorners(this.corners);this.save();}
 draw(ctx,w,h,held,handData){const H=this.fusion.H;if(!H)return;const I=invertH(H);if(!I)return;const L=this.fusion.layout,n=L.white.length,X=x=>this.toImage(x)*w;
  const P=(u,v)=>{const[x,y]=applyH(I,u,v);return[X(x),y*h];};const poly=(pts,fill,stroke)=>{ctx.beginPath();pts.forEach(([u,v],i)=>{const[x,y]=P(u,v);i?ctx.lineTo(x,y):ctx.moveTo(x,y);});ctx.closePath();if(fill){ctx.fillStyle=fill;ctx.fill();}if(stroke){ctx.strokeStyle=stroke;ctx.stroke();}};
  const hover=new Set();for(const[id,a]of this.fusion.hist){const l=a.at(-1);if(l){const k=keyAtPlane(l.u,l.v,L);if(k!==null)hover.add(k);}}
  ctx.lineWidth=Math.max(1,w*.0015);
  for(let i=0;i<n;i++){const on=held.has(L.white[i]);poly([[i/n,0],[(i+1)/n,0],[(i+1)/n,1],[i/n,1]],on?'#caff67b0':hover.has(L.white[i])?'#ffffff40':(this.calibrating?'#ffffff26':'#ffffff10'),'#e9f5d670');const[x,y]=P((i+.5)/n,.86);ctx.fillStyle=on?'#14200b':'#f1f6edd0';ctx.font=`${Math.max(9,w*.016)}px v`;ctx.textAlign='center';ctx.fillText(SOLFEGE[L.white[i]%12],x,y);}
  for(const b of L.black){const c=b.x/n,hw=.29/n;poly([[c-hw,0],[c+hw,0],[c+hw,.62],[c-hw,.62]],held.has(b.midi)?'#a8ea4f':hover.has(b.midi)?'#3d5a2ad0':(this.calibrating?'#0c171cc0':'#0c171c80'),null);}
  if(this.calibrating){const labels=['شروع کلیدها · دور','پایان کلیدها · دور','پایان کلیدها · نزدیک','شروع کلیدها · نزدیک'];this.corners.forEach(([cx,cy],i)=>{const x=X(cx),y=cy*h;ctx.beginPath();ctx.arc(x,y,w*.018,0,Math.PI*2);ctx.fillStyle=i===this.drag?'#ffffff':'#caff67';ctx.fill();ctx.fillStyle='#0b1009';ctx.font=`bold ${w*.016}px v`;ctx.textAlign='center';ctx.fillText(String(i+1),x,y+w*.006);ctx.fillStyle='#caff67';ctx.font=`${w*.014}px v`;ctx.fillText(labels[i],x,y+(i<2?-w*.03:w*.04));});}
  drawHands(ctx,w,h,handData,X,{state:(hi,tip)=>this.fusion.held.has(this.trackIds?.[hi]+':'+tip)?'down':null});
  // mic meter
  const m=Math.min(1,Math.sqrt(this.level/(this.noiseFloor||1e-5))/12),flash=performance.now()-this.lastOnset<120;ctx.fillStyle='#00000080';ctx.fillRect(w*.02,h*.03,w*.2,h*.025);ctx.fillStyle=flash?'#ffffff':'#caff67';ctx.fillRect(w*.02,h*.03,w*.2*m,h*.025);ctx.fillStyle='#e8f2e2';ctx.font=`${w*.014}px v`;ctx.textAlign='left';ctx.fillText(flash?'● ضربه':'میکروفون',w*.23,h*.05);}
}
