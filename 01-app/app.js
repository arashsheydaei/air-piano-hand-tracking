import {keyAt,makeLayout,makeRange,PIANO_LO,PIANO_HI,noteName,SOLFEGE,AirTrigger,HandTracker,FingerSmoother} from './core.js?v=__V__';
import {PianoAudio} from './audio.js?v=__V__';
import {PianoScene} from './engine.js?v=__V__';
import {SONG,SONG_DURATION} from './music.js?v=__V__';
import {TableMode} from './table.js?v=__V__';
import {drawHands,lightLevel,advice,drawHud} from './hud.js?v=__V__';
const $=s=>document.querySelector(s),fa=n=>new Intl.NumberFormat('fa').format(n);
const audio=new PianoAudio(),trigger=new AirTrigger(),tracker=new HandTracker(),smoother=new FingerSmoother();
const keys=new Map(),owners=new Map(),lastNotes=new Map(),timers=new Set(),pointerOwners=new Map(),pressed=new Set(),roll=[];
let demoPlaying=false,worker=null,stream=null,workerReady=false,busy=false,cameraActive=false,lastFrame=-1,lastResult=0,handData=[],cameraEpoch=0,modelTimeout,layout,lastVel=0;
let mode='air',midiOut=null;const table=new TableMode({audio,onNote:(m,id,v)=>noteOn(m,id,v),offNote:id=>noteOff(id)});
let renderer;try{renderer=new PianoScene($('#scene'),{quality:Math.min(devicePixelRatio,1.6)});}catch(e){$('#audio-status').textContent='نمایش سه‌بعدی در این مرورگر در دسترس نیست؛ پیانوی لمسی و صدا همچنان کار می‌کنن.';}

// Physical key positions (independent of the user's keyboard language): two rows, two octaves.
const LOWER=['KeyZ','KeyS','KeyX','KeyD','KeyC','KeyV','KeyG','KeyB','KeyH','KeyN','KeyJ','KeyM','Comma'];
const UPPER=['KeyQ','Digit2','KeyW','Digit3','KeyE','KeyR','Digit5','KeyT','Digit6','KeyY','Digit7','KeyU','KeyI'];
const codeLabel=c=>c==='Comma'?',':c.replace(/^Key|^Digit/,'');
function codeFor(midi){const i=midi-layout.base;if(i>=0&&i<12)return LOWER[i];if(i===12)return layout.octaves>1?UPPER[0]:LOWER[12];if(i>12&&i<=24)return UPPER[i-12];return null;}
function midiFor(code){let i=LOWER.indexOf(code);if(i>=0)return layout.base+i;i=UPPER.indexOf(code);return i>=0?layout.base+12+i:undefined;}

const settingsKey='air-piano-v2';let prefs={octave:matchMedia('(max-width:640px)').matches?4:3,span:matchMedia('(max-width:640px)').matches?1:2};
try{Object.assign(prefs,JSON.parse(localStorage.getItem(settingsKey)||'{}').prefs||{});}catch{}
const FULL=makeRange(PIANO_LO,PIANO_HI);
function placeBand(scroll){ const first=keys.get(layout.lo),last=keys.get(layout.hi),sc=$('#kb-scroll');if(first&&last){const band=$('#range-band'),kr=$('#keyboard').getBoundingClientRect(),a=first.getBoundingClientRect(),z=last.getBoundingClientRect();band.style.left=(a.left-kr.left)+'px';band.style.width=(z.right-a.left)+'px';if(scroll)sc.scrollTo({left:(a.left-kr.left)-(sc.clientWidth-(z.right-a.left))/2,behavior:'smooth'});}}
// The on-screen instrument is a full 88-key grand; the highlighted "play range" is what the camera, table and computer keyboard reach.
function buildKeyboard(){const kb=$('#keyboard'),band=$('#range-band');kb.replaceChildren(band);keys.clear();const n=FULL.white.length;
 for(const m of FULL.white){const b=document.createElement('button');b.className='key white';b.dataset.midi=m;b.setAttribute('aria-label',noteName(m));b.innerHTML='<span></span><b>'+(m%12===0?noteName(m):'')+'</b>';kb.append(b);keys.set(m,b);}
 for(const {midi:m,x} of FULL.black){const b=document.createElement('button');b.className='key black';b.dataset.midi=m;b.setAttribute('aria-label',noteName(m));b.innerHTML='<span></span>';b.style.left=`calc(${x/n*100}% - ${30/n}%)`;b.style.width=`${60/n}%`;kb.append(b);keys.set(m,b);}}
function buildLayout(){releaseAll();layout=makeLayout(12*(prefs.octave+1),prefs.span);trigger.layout=layout;table.layout=layout;renderer?.setLayout(layout);
 for(const[m,b]of keys){const inR=m>=layout.lo&&m<=layout.hi;b.classList.toggle('out',!inR);const c=inR?codeFor(m):null;b.querySelector('span').textContent=c?codeLabel(c):'';}
 placeBand(true);
 $('#oct-label').textContent=noteName(layout.lo)+' – '+noteName(layout.hi);$('#span').value=prefs.span;$('#oct-down').disabled=prefs.octave<=1;$('#oct-up').disabled=prefs.octave+prefs.span>=7;save();}

audio.onprogress=(a,t)=>{$('#load').hidden=a>=t;$('#load-bar').style.width=a/t*100+'%';$('#audio-status').textContent=a>=t?(audio.buffers.size?'پیانوی گرند آماده‌ست · سریع‌تر بزنی، بلندتر می‌شه.':'نمونه‌های پیانو بارگذاری نشدن؛ صدای جایگزین فعاله.'):'در حال آماده‌کردن پیانوی گرند… '+fa(a)+' از '+fa(t);};
async function readyAudio(){await audio.init();applyMix();$('#audio').textContent='صدا فعاله ♫';$('#audio').classList.remove('primary');}
function applyMix(){audio.setVolume(+$('#volume').value/100);audio.setReverb(+$('#room').value/100);}

function setNow(midi,velocity){$('#note-name').textContent=SOLFEGE[midi%12]+' · '+noteName(midi);$('#note-help').textContent='دست‌هات دارن موسیقی می‌سازن';lastVel=velocity;}
function sendMidi(msg){try{midiOut?.send(msg);}catch{}}
function noteOn(midi_,id,velocity=.75,{silent=false}={}){const midi=midi_;if(owners.has(id))noteOff(id);owners.set(id,midi);if(!silent){audio.on(midi,velocity);sendMidi([0x90,midi,Math.max(1,Math.round(velocity*127))]);}const now=performance.now()/1000;lastNotes.set(midi,now);keys.get(midi)?.classList.add('active');roll.push({midi,start:now,end:null,id,v:velocity});if(roll.length>200)roll.shift();setNow(midi,velocity);}
function noteOff(id){const m=owners.get(id);if(m===undefined)return;owners.delete(id);const now=performance.now()/1000;for(let i=roll.length-1;i>=0;i--)if(roll[i].id===id&&roll[i].end===null){roll[i].end=now;break;}if(![...owners.values()].includes(m)){audio.off(m);sendMidi([0x80,m,0]);keys.get(m)?.classList.remove('active');}}
function events(es){for(const e of es)e.type==='on'?noteOn(e.midi,'hand:'+e.id,e.velocity):noteOff('hand:'+e.id);}
function releaseAll(){for(const id of [...owners.keys()])noteOff(id);}
function panic(){releaseAll();audio.panic();events(trigger.reset());}
function stopDemo(){for(const t of timers)clearTimeout(t);timers.clear();for(const id of [...owners.keys()])if(id.startsWith('demo:'))noteOff(id);if(demoPlaying)audio.panic();demoPlaying=false;$('#demo').textContent='اجرای نمونه';}
function later(fn,ms){const t=setTimeout(()=>{timers.delete(t);fn();},ms);timers.add(t);}

$('#audio').onclick=()=>readyAudio().catch(showError);
// Demo audio is scheduled on the audio clock for exact timing; visuals follow with timers.
$('#demo').onclick=async()=>{if(demoPlaying){stopDemo();return;}try{await readyAudio();await audio.loading;demoPlaying=true;$('#demo').textContent='توقف نمونه';const t0=audio.ctx.currentTime+.15;SONG.forEach((n,i)=>{const id='demo:'+i;audio.schedule(n.midi,n.velocity,t0+n.time,n.duration);later(()=>noteOn(n.midi,id,n.velocity,{silent:true}),150+n.time*1000);later(()=>{owners.delete(id);const now=performance.now()/1000;for(const r of roll)if(r.id===id&&r.end===null)r.end=now;if(![...owners.values()].includes(n.midi))keys.get(n.midi)?.classList.remove('active');},150+(n.time+n.duration)*1000-20);});later(stopDemo,(SONG_DURATION+.4)*1000);}catch(e){showError(e);}};
function setPedal(v){audio.pedal(v);sendMidi([0xB0,64,v?127:0]);$('#sustain').setAttribute('aria-pressed',v);}
$('#sustain').onclick=()=>setPedal(!audio.sustain);
$('#oct-down').onclick=()=>{prefs.octave=Math.max(1,prefs.octave-1);buildLayout();};
$('#oct-up').onclick=()=>{prefs.octave=Math.min(7-prefs.span,prefs.octave+1);buildLayout();};
new ResizeObserver(()=>layout&&placeBand(false)).observe($('#kb-scroll'));
$('#span').onchange=()=>{prefs.span=+$('#span').value;prefs.octave=Math.min(prefs.octave,7-prefs.span);buildLayout();};
$('#volume').oninput=$('#room').oninput=()=>{applyMix();save();};

// Pointer: velocity from where on the key you press (near the front edge = louder), glissando by sliding.
const kb=$('#keyboard');
function keyFromPoint(x,y){return document.elementFromPoint(x,y)?.closest?.('#keyboard [data-midi]');}
function pointerVel(key,e){const r=key.getBoundingClientRect();return Math.min(1,.35+.65*(e.clientY-r.top)/r.height);}
kb.addEventListener('pointerdown',async e=>{const key=e.target.closest('[data-midi]');if(!key)return;e.preventDefault();const id='pointer:'+e.pointerId;pointerOwners.set(e.pointerId,+key.dataset.midi);try{kb.setPointerCapture(e.pointerId);}catch{}const v=pointerVel(key,e);try{await readyAudio();if(!pointerOwners.has(e.pointerId))return;noteOn(+key.dataset.midi,id,v);}catch(err){showError(err);}});
kb.addEventListener('pointermove',e=>{if(!pointerOwners.has(e.pointerId))return;const key=keyFromPoint(e.clientX,e.clientY);if(!key)return;const m=+key.dataset.midi;if(m!==pointerOwners.get(e.pointerId)){pointerOwners.set(e.pointerId,m);noteOn(m,'pointer:'+e.pointerId,pointerVel(key,e)*.85);}});
for(const ev of ['pointerup','pointercancel','lostpointercapture'])kb.addEventListener(ev,e=>{noteOff('pointer:'+e.pointerId);pointerOwners.delete(e.pointerId);});

window.addEventListener('keydown',async e=>{if(/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)||e.ctrlKey||e.metaKey||e.altKey)return;
 if(e.code==='Space'){e.preventDefault();if(!e.repeat)setPedal(true);return;}
 if(e.code==='ArrowLeft'||e.code==='ArrowRight'){e.preventDefault();(e.code==='ArrowLeft'?$('#oct-down'):$('#oct-up')).click();return;}
 const m=midiFor(e.code);if(m===undefined||e.repeat)return;e.preventDefault();pressed.add(e.code);try{await readyAudio();if(pressed.has(e.code))noteOn(m,'key:'+e.code,.78);}catch(err){showError(err);}});
window.addEventListener('keyup',e=>{if(e.code==='Space'){setPedal(false);return;}pressed.delete(e.code);noteOff('key:'+e.code);});

function resize(){if(renderer){const r=$('#scene').getBoundingClientRect();renderer.resize(r.width,r.height);}for(const c of [$('#overlay'),$('#roll')]){const r=c.getBoundingClientRect();c.width=Math.round(r.width*devicePixelRatio);c.height=Math.round(r.height*devicePixelRatio);}}
new ResizeObserver(resize).observe($('.workspace'));
function showError(e){$('#instruction').textContent=typeof e==='string'?e:'خطا: '+e.message;}

async function listDevices(){const list=await navigator.mediaDevices.enumerateDevices(),selected=$('#device').value;$('#device').replaceChildren(new Option('دوربین پیش‌فرض',''));for(const d of list.filter(d=>d.kind==='videoinput'))$('#device').add(new Option(d.label||'دوربین '+fa($('#device').options.length),d.deviceId));$('#device').value=selected;}
function stopCamera(){cameraEpoch++;cameraActive=false;clearTimeout(modelTimeout);workerReady=false;busy=false;worker?.terminate();worker=null;stream?.getTracks().forEach(t=>t.stop());stream=null;$('#video').srcObject=null;handData=[];events(trigger.reset());tracker.reset();smoother.reset();table.stopMic();$('#camera-empty').style.display='flex';$('#camera').textContent='روشن‌کردن دوربین';$('#camera').disabled=false;$('#camera-status').textContent='خاموش';$('#camera-status').classList.remove('live');$('#mode-label').textContent='لمس و کیبورد';setCalibrating(false);}
async function startCamera(){if(cameraActive||stream){stopCamera();return;}if(!navigator.mediaDevices?.getUserMedia){showError('برای دوربین، صفحه رو با HTTPS باز کن.');return;}const epoch=++cameraEpoch;$('#camera').disabled=true;$('#camera-status').textContent='دریافت اجازه';
 try{await readyAudio();const id=$('#device').value;const media=await navigator.mediaDevices.getUserMedia({audio:false,video:{width:{ideal:mode==='table'?1280:960},height:{ideal:720},frameRate:{ideal:60},...(id?{deviceId:{exact:id}}:{facingMode:'user'})}});if(epoch!==cameraEpoch){media.getTracks().forEach(t=>t.stop());return;}stream=media;$('#video').srcObject=stream;await $('#video').play();await listDevices();if(epoch!==cameraEpoch)return;$('#camera-empty').style.display='none';if(mode==='table'&&table.detect==='fusion'){$('#camera-status').textContent='اجازهٔ میکروفون';try{await table.startMic();listMics();}catch(e){stopCamera();showError('حالت میز به میکروفون نیاز داره تا لحظهٔ ضربه رو بشنوه. اجازهٔ میکروفون رو بده.');return;}if(epoch!==cameraEpoch)return;}$('#camera-status').textContent='آماده‌سازی تشخیص دست';
 worker=new Worker('worker.js?v=__V__');worker.onmessage=({data:d})=>{if(epoch!==cameraEpoch)return;
  if(d.type==='ready'){clearTimeout(modelTimeout);delegate=d.delegate||'';workerReady=true;cameraActive=true;lastFrame=-1;lastResult=performance.now();$('#camera').disabled=false;$('#camera').textContent='خاموش‌کردن دوربین';$('#camera-status').textContent='دنبال دست‌هات می‌گردم';$('#camera-status').classList.add('live');$('#mode-label').textContent=mode==='table'?'نوازندگی روی میز':'نوازندگی در هوا';if(mode==='table'){$('#camera-status').textContent='آماده · '+(d.delegate==='GPU'?'GPU':'CPU');setCalibrating(!localStorage.getItem('air-piano-table'));}if(!table.calibrating)$('#instruction').textContent=mode==='table'?'آماده‌ست. انگشت‌هات رو روی کیبورد میز بذار و مثل پیانو بزن؛ هر ضربه با صداش روی میز تشخیص داده می‌شه.':'انگشت رو روی کلید ببر و سریع و کوتاه پایین بیار، مثل ضربه روی میز. فاصلهٔ ۵۰ تا ۸۰ سانتی از دوربین بهتره.';}
  if(d.type==='result'){busy=false;lastResult=performance.now();handData=d.hands;inferMs=inferMs*.8+(d.ms||0)*.2;const tracked=tracker.update(d.hands,d.timestamp);if(mode==='table'){table.onHands(tracked,d.timestamp);fps.push(performance.now());$('#camera-status').textContent=d.hands.length?fa(d.hands.length)+' دست · '+fa(fpsNow())+' فریم/ثانیه':'دست دیده نمی‌شه';return;}const tips=$('#all-fingers').checked?[4,8,12,16,20]:[8],raw=[];for(const h of tracked)for(const i of tips)raw.push({id:h.id+':'+i,x:1-h.points[i].x,y:h.points[i].y});events(trigger.update(smoother.apply(raw,d.timestamp),d.timestamp));fps.push(performance.now());$('#camera-status').textContent=d.hands.length?fa(d.hands.length)+' دست · تشخیص فعاله':'دست دیده نمی‌شه';}
  if(d.type==='error'){stopCamera();showError('تشخیص دست متوقف شد: '+d.message+'؛ صفحه رو دوباره باز کن یا پیانوی لمسی رو امتحان کن.');}};
 worker.onerror=()=>{stopCamera();showError('خطا در بارگذاری مدل تشخیص دست. صفحه رو دوباره باز کن.');};worker.postMessage({type:'init'});modelTimeout=setTimeout(()=>{stopCamera();showError('بارگذاری مدل طول کشید. اینترنت رو بررسی کن و دوباره امتحان کن.');},60000);}
 catch(e){stopCamera();const msgs={NotAllowedError:'اجازه دوربین داده نشد. از تنظیمات مرورگر اجازه بده و دوباره امتحان کن.',NotFoundError:'دوربینی پیدا نشد؛ می‌تونی با لمس یا کیبورد بنوازی.',NotReadableError:'دوربین در برنامه دیگه‌ای استفاده می‌شه؛ اون برنامه رو ببند.'};showError(msgs[e.name]||e);}}
$('#camera').onclick=startCamera;$('#device').onchange=()=>{if(stream){stopCamera();startCamera();}};
if(navigator.mediaDevices)listDevices().catch(()=>{});

function settings(){events(trigger.reset());const width=+$('#width').value/100,top=+$('#height').value/100;trigger.region={left:(1-width)/2,right:(1+width)/2,top,bottom:Math.min(.97,top+.28)};trigger.dwell=+$('#dwell').value;$('#dwell-value').textContent=fa(trigger.dwell)+' میلی‌ثانیه';save();}
function save(){try{localStorage.setItem(settingsKey,JSON.stringify({prefs,width:$('#width').value,height:$('#height').value,dwell:$('#dwell').value,volume:$('#volume').value,room:$('#room').value}));}catch{}}
try{const saved=JSON.parse(localStorage.getItem(settingsKey)||'null');if(saved)for(const id of ['height','width','dwell','volume','room'])if(Number.isFinite(+saved[id])){const input=$('#'+id);input.value=Math.max(+input.min,Math.min(+input.max,+saved[id]));}}catch{}
for(const id of ['height','width','dwell','all-fingers'])$('#'+id).oninput=settings;
$('#reset').onclick=()=>{$('#height').value=58;$('#width').value=88;$('#dwell').value=28;$('#all-fingers').checked=false;settings();};

const EDGES=[[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[0,17],[17,18],[18,19],[19,20]];
function drawOverlay(){const c=$('#overlay'),ctx=c.getContext('2d'),w=c.width,h=c.height;ctx.clearRect(0,0,w,h);if(!stream)return;if(mode==='table'){table.draw(ctx,w,h,new Set(owners.values()),handData);hudOverlay(ctx,w,h);return;}const r=trigger.region,n=layout.white.length,x=r.left*w,y=r.top*h,kw=(r.right-r.left)*w/n,kh=(r.bottom-r.top)*h,held=new Set(owners.values());
 const g=ctx.createLinearGradient(0,y-w*.08,0,y);g.addColorStop(0,'#caff6700');g.addColorStop(1,'#caff6722');ctx.fillStyle=g;ctx.fillRect(x,y-w*.08,kw*n,w*.08);ctx.strokeStyle='#caff6799';ctx.setLineDash([w*.01,w*.008]);ctx.beginPath();ctx.moveTo(x,y-trigger.releaseGap*h);ctx.lineTo(x+kw*n,y-trigger.releaseGap*h);ctx.stroke();ctx.setLineDash([]);
 const hover=new Set();for(const[hi,p]of handData.entries())for(const tip of ($('#all-fingers').checked?[4,8,12,16,20]:[8])){const k=keyAt(1-p[tip].x,p[tip].y,r,layout);if(k!==null)hover.add(k);}
 ctx.font=`${w*.02}px v`;ctx.textAlign='center';ctx.fillStyle='#caff67';ctx.fillText('↓ با ضربهٔ کوتاه به پایین بزن',w/2,y-trigger.releaseGap*h-w*.018);
 for(let i=0;i<n;i++){const m=layout.white[i],on=held.has(m);ctx.fillStyle=on?'#caff67d0':hover.has(m)?'#f5f9ed70':'#f5f9ed30';ctx.beginPath();ctx.roundRect(x+i*kw+1,y,kw-2,kh,[0,0,w*.006,w*.006]);ctx.fill();ctx.strokeStyle='#e9f5d650';ctx.stroke();ctx.fillStyle=on?'#14200b':'#f1f6edcc';ctx.font=`${Math.min(kw*.32,w*.022)}px v`;ctx.fillText(SOLFEGE[m%12],x+(i+.5)*kw,y+kh*.88);}
 for(const b of layout.black){ctx.fillStyle=held.has(b.midi)?'#a8ea4f':hover.has(b.midi)?'#3d5a2ae8':'#0c171ce0';ctx.fillRect(x+(b.x-.3)*kw,y,kw*.6,kh*.53);}
 const tipsOn=new Set($('#all-fingers').checked?[4,8,12,16,20]:[8]);
 drawHands(ctx,w,h,handData,x=>(1-x)*w,{state:(hi,tip)=>{if(!tipsOn.has(tip))return'off';const st=trigger.states.get(tracker.tracks[hi]?.id+':'+tip);return st?.note!=null?'down':st?.armed?'armed':null;}});
 hudOverlay(ctx,w,h);}

// Note trail: each played note rises from its key, length = how long it was held.
function drawRoll(now){const c=$('#roll'),ctx=c.getContext('2d'),w=c.width,h=c.height;ctx.clearRect(0,0,w,h);const kr=kb.getBoundingClientRect(),cr=c.getBoundingClientRect(),sx=w/cr.width,speed=h/2.4;
 for(let i=roll.length-1;i>=0;i--){const n=roll[i],end=n.end??now,top=h-(now-n.start)*speed,bottom=h-(now-end)*speed;if(bottom<0){if(n.end!==null)roll.splice(i,1);continue;}const k=keys.get(n.midi);if(!k)continue;const r=k.getBoundingClientRect(),black=k.classList.contains('black'),x=(r.left-cr.left)*sx+(black?0:r.width*sx*.18),bw=r.width*sx*(black?1:.64);const a=.35+.65*n.v;ctx.fillStyle=black?`rgba(150,215,70,${a})`:`rgba(202,255,103,${a})`;ctx.shadowColor='#caff67';ctx.shadowBlur=n.end===null?14*devicePixelRatio:0;ctx.beginPath();ctx.roundRect(x,Math.max(0,top),bw,Math.max(3,bottom-Math.max(0,top)),4*devicePixelRatio);ctx.fill();}ctx.shadowBlur=0;}

async function infer(t){const v=$('#video');if(workerReady&&!busy&&stream&&v.readyState>=2&&v.currentTime!==lastFrame){busy=true;lastFrame=v.currentTime;try{const bitmap=await createImageBitmap(v);if(worker&&workerReady)worker.postMessage({type:'frame',bitmap,timestamp:t},[bitmap]);else{bitmap.close();busy=false;}}catch(e){busy=false;}}if(cameraActive&&t-lastResult>700){events(trigger.reset());table.reset();smoother.reset();handData=[];if(t-lastResult>6000){stopCamera();showError('تشخیص دست پاسخ نداد؛ دوربین رو دوباره روشن کن.');}}}

let recording=null,recordingTimer,recordUrl;
$('#record').onclick=async()=>{if(recording?.state==='recording'){recording.stop();return;}try{await readyAudio();if(!renderer||!window.MediaRecorder)throw Error('ضبط در این مرورگر پشتیبانی نمی‌شه.');const videoStream=$('#scene').captureStream(30),combined=new MediaStream([...videoStream.getVideoTracks(),...audio.recordDestination.stream.getAudioTracks()]);const mime=['video/mp4;codecs=avc1,mp4a.40.2','video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/mp4'].find(t=>MediaRecorder.isTypeSupported(t));if(!mime)throw Error('فرمت ضبط پشتیبانی نمی‌شه.');const chunks=[];recording=new MediaRecorder(combined,{mimeType:mime,videoBitsPerSecond:5000000,audioBitsPerSecond:192000});recording.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};recording.onstop=()=>{clearTimeout(recordingTimer);videoStream.getTracks().forEach(t=>t.stop());if(recordUrl)URL.revokeObjectURL(recordUrl);const blob=new Blob(chunks,{type:mime});recordUrl=URL.createObjectURL(blob);$('#download').href=recordUrl;$('#download').download='air-piano.'+(mime.includes('mp4')?'mp4':'webm');$('#download').hidden=false;$('#record').textContent='ضبط اجرا ●';document.body.classList.remove('recording');};recording.start(1000);$('#record').textContent='پایان ضبط ■';document.body.classList.add('recording');$('#audio-status').textContent='نمای سه‌بعدی و صدای ساز ضبط می‌شه · حداکثر ۳ دقیقه';recordingTimer=setTimeout(()=>{if(recording?.state==='recording')recording.stop();},180000);}catch(e){showError(e);}};

window.addEventListener('blur',()=>{pressed.clear();setPedal(false);stopDemo();panic();});document.addEventListener('visibilitychange',()=>{if(document.hidden){stopDemo();panic();if(stream)stopCamera();if(recording?.state==='recording')recording.stop();}});window.addEventListener('pagehide',()=>{stopCamera();stopDemo();panic();if(recordUrl)URL.revokeObjectURL(recordUrl);});

function loop(t){const now=t/1000;renderer?.render(now,{notes:lastNotes,held:new Set(owners.values()),orbit:Math.sin(t/14000)*.18});drawOverlay();drawRoll(now);lastVel*=.94;$('#vel').style.transform=`scaleX(${lastVel.toFixed(3)})`;infer(t);requestAnimationFrame(loop);}
let inferMs=0,delegate='';
function hudOverlay(ctx,w,h){const L=lightLevel($('#video'),performance.now()),warn=advice(handData,L);if(mode==='table'&&table.noisy&&table.detect==='fusion')warn.push('محیط پرسروصداست؛ «یادگیری نویز» یا میکروفون تماسی');drawHud(ctx,w,h,[fa(fpsNow())+' fps',fa(Math.round(inferMs))+' ms',delegate,'نور '+fa(Math.round(L*100))+'٪'],warn);}
const fps=[];function fpsNow(){const n=performance.now();while(fps.length&&n-fps[0]>1000)fps.shift();return fps.length;}
function setMode(m){if(m===mode)return;const wasOn=!!stream;if(wasOn)stopCamera();mode=m;document.body.classList.toggle('table-mode',m==='table');$('#mode-air').setAttribute('aria-pressed',m==='air');$('#mode-table').setAttribute('aria-pressed',m==='table');$('#table-panel').hidden=m!=='table';$('#air-panel').hidden=m!=='air';applyMirror();$('#instruction').textContent=m==='table'?'دوربین رو جلو و بالای میز (زاویهٔ حدود ۴۵ درجه) بذار، کیبورد چاپی یا یه محدوده روی میز رو مشخص کن، بعد مثل پیانو روی میز بزن.':'انگشت اشاره رو روی کلید ببر و سریع و کوتاه پایین بیار.';try{localStorage.setItem('air-piano-mode',m);}catch{}if(wasOn)startCamera();}
function applyMirror(){$('#camera-view').classList.toggle('nomirror',mode==='table'&&!table.mirror);$('#mirror').checked=table.mirror;}
function setCalibrating(v){table.calibrating=v&&mode==='table';$('#overlay').style.pointerEvents=table.calibrating?'auto':'none';$('#calib-corners').setAttribute('aria-pressed',table.calibrating);$('#calib-corners').textContent=table.calibrating?'تموم شد ✓':'جابه‌جایی گوشه‌های کیبورد';if(table.calibrating)$('#instruction').textContent='۴ نقطهٔ سبز رو بکش روی ۴ گوشهٔ کیبورد روی میز: ۱ و ۴ سمت نت‌های بم (چپ)، ۱ و ۲ لبهٔ دور، ۳ و ۴ لبهٔ نزدیک به تو.';}
$('#mode-air').onclick=()=>setMode('air');$('#mode-table').onclick=()=>setMode('table');
$('#calib-corners').onclick=()=>setCalibrating(!table.calibrating);
$('#reset-corners').onclick=()=>{table.resetCorners();setCalibrating(true);};
$('#mirror').onchange=()=>{table.mirror=$('#mirror').checked;table.save();applyMirror();};
$('#sens').value=16-table.sens;$('#sens').oninput=()=>{table.sens=16-+$('#sens').value;table.applySens();table.save();};
$('#calib-vel').onclick=async()=>{if(!table.node){showError('اول دوربین رو در حالت میز روشن کن.');return;}$('#calib-vel').disabled=true;await table.calibrateVelocity(t=>$('#instruction').textContent=t);$('#calib-vel').disabled=false;$('#instruction').textContent='قدرت ضربه تنظیم شد. حالا بزن!';};
const ov=$('#overlay');const ovPos=e=>{const r=ov.getBoundingClientRect();return[(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height];};
ov.addEventListener('pointerdown',e=>{if(!table.calibrating)return;if(table.pointer('down',...ovPos(e))){ov.setPointerCapture(e.pointerId);e.preventDefault();}});ov.addEventListener('pointermove',e=>{if(table.calibrating)table.pointer('move',...ovPos(e));});ov.addEventListener('pointerup',()=>table.pointer('up'));
setInterval(()=>{if(mode==='table'&&stream){const s=table.stats;$('#table-stats').textContent=`ضربه‌های شنیده‌شده: ${fa(s.onsets)} · نت‌ها: ${fa(s.notes)} · بی‌انگشت (رد شد): ${fa(s.rejected)}`;}},500);
async function listMics(){try{const l=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='audioinput'),sel=$('#mic-device');sel.replaceChildren(new Option('پیش‌فرض',''));for(const d of l)sel.add(new Option(d.label||'میکروفون '+fa(sel.options.length),d.deviceId));sel.value=table.input.deviceId;}catch{}}
async function restartMic(){table.save();if(mode!=='table'||!stream)return;table.stopMic();if(table.detect==='fusion'){try{await table.startMic();}catch(e){showError('میکروفون انتخاب‌شده باز نشد.');}}}
$('#detect').value=table.detect;$('#mic-kind').value=table.input.kind;
$('#detect').onchange=()=>{table.detect=$('#detect').value;restartMic();$('#instruction').textContent=table.detect==='vision'?'حالت فقط تصویر: انگشت رو سریع پایین بیار و روی میز متوقف کن. دقتش از حالت صدا+تصویر کمتره.':'حالت صدا+تصویر: میکروفون لحظهٔ ضربه رو می‌شنوه، دوربین انگشت رو پیدا می‌کنه.';};
$('#mic-kind').onchange=()=>{table.input.kind=$('#mic-kind').value;restartMic();};
$('#mic-device').onchange=()=>{table.input.deviceId=$('#mic-device').value;restartMic();};
$('#mic-device').onfocus=listMics;
$('#learn-noise').onclick=async()=>{if(!table.node){showError('اول دوربین رو در حالت میز (صدا + تصویر) روشن کن.');return;}$('#learn-noise').disabled=true;$('#instruction').textContent='۳ ثانیه به میز دست نزن تا صدای محیط رو یاد بگیرم…';const r=await table.measureNoise(3000);$('#learn-noise').disabled=false;$('#instruction').textContent=r.noisy?'محیط پرنوسانه؛ آستانه بالا رفت. برای نتیجهٔ بهتر میکروفون تماسی یا حالت «فقط تصویر» رو امتحان کن.':'نویز محیط یاد گرفته شد. حالا بزن!';};
$('#midi-out').onfocus=async()=>{if(!navigator.requestMIDIAccess||$('#midi-out').options.length>1)return;try{const m=await navigator.requestMIDIAccess();for(const o of m.outputs.values())$('#midi-out').add(new Option(o.name,o.id));$('#midi-out').midi=m;}catch{}};
$('#midi-out').onchange=()=>{const m=$('#midi-out').midi;midiOut=m&&$('#midi-out').value?m.outputs.get($('#midi-out').value):null;};
buildKeyboard();buildLayout();settings();resize();requestAnimationFrame(loop);
try{if(localStorage.getItem('air-piano-mode')==='table')setMode('table');}catch{}
// Hooks for automated tests and scripted capture.
window.airPiano={audio,trigger,tracker,keys,owners,noteOn,noteOff,panic,stopCamera,get layout(){return layout;},get cameraActive(){return cameraActive;},get worker(){return worker;},table,get workerReady(){return workerReady;}};
