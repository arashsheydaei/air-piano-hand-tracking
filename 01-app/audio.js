// Sampled grand piano (Salamander Grand Piano V3, CC-BY 3.0, Alexander Holm) with
// velocity-dependent brightness, damper release, sustain pedal and a room reverb.
// A small additive synth stands in until the samples finish loading or if they fail.
const SAMPLE_NOTES=[];for(let o=1;o<=7;o++)for(const[n,s]of [['C',0],['Ds',3],['Fs',6],['A',9]])SAMPLE_NOTES.push({file:n+o,midi:12*(o+1)+s});SAMPLE_NOTES.push({file:'C8',midi:108},{file:'A0',midi:21});

export function voiceSamples(midi,rate=44100,duration=5,velocity=.75){const len=Math.ceil(rate*duration),a=new Float32Array(len),f=440*2**((midi-69)/12);let seed=midi*1997+13;const phases=Array.from({length:10},()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296*.04;});for(let i=0;i<len;i++){const t=i/rate,attack=1-Math.exp(-t*900);let v=0;for(let h=1;h<=10;h++){const amp=(h===1?1:.48/h**1.2)*Math.exp(-t*(.7+h*.32)*(f/260)**.25);v+=amp*Math.sin(2*Math.PI*f*h*Math.sqrt(1+.00011*h*h)*t+phases[h-1]);}const hammer=Math.sin(t*2*Math.PI*4300)*Math.exp(-t*95)*.045;a[i]=Math.tanh((v*attack+hammer)*velocity*.45)*Math.min(1,(duration-t)/.2);}return a;}
export function nearestSample(midi,available=SAMPLE_NOTES.map(s=>s.midi)){let best=available[0];for(const m of available)if(Math.abs(m-midi)<Math.abs(best-midi))best=m;return best;}

export function roomImpulse(ctx,seconds=2.4){const sr=ctx.sampleRate,len=sr*seconds|0,b=ctx.createBuffer(2,len,sr);let seed=7;const rnd=()=>(seed=(seed*1664525+1013904223)>>>0)/2147483648-1;for(let c=0;c<2;c++){const d=b.getChannelData(c);let lp=0;for(let i=0;i<len;i++){const t=i/sr,early=i<sr*.08&&rnd()>.985?rnd()*.6:0;lp+=(rnd()-lp)*(.55-.4*t/seconds);d[i]=(lp*Math.exp(-t*2.6)+early)*Math.min(1,t/.012);}}return b;}

export class PianoAudio{
 constructor({base='samples/'}={}){this.base=base;this.voices=new Map();this.live=new Set();this.buffers=new Map();this.synth=new Map();this.sustain=false;this.loaded=0;this.total=SAMPLE_NOTES.length;this.ready=false;this.onprogress=null;}
 async init(){if(!this.ctx){const C=window.AudioContext||window.webkitAudioContext;this.ctx=new C({latencyHint:'interactive'});const c=this.ctx;
  this.master=c.createGain();this.master.gain.value=.9;
  this.dry=c.createGain();this.wet=c.createGain();this.wet.gain.value=.22;this.reverb=c.createConvolver();this.reverb.buffer=roomImpulse(c);
  const lowcut=c.createBiquadFilter();lowcut.type='highpass';lowcut.frequency.value=28;
  const comp=c.createDynamicsCompressor();comp.threshold.value=-12;comp.knee.value=8;comp.ratio.value=4;comp.attack.value=.004;comp.release.value=.2;
  const limit=c.createDynamicsCompressor();limit.threshold.value=-2;limit.knee.value=0;limit.ratio.value=20;limit.attack.value=.001;limit.release.value=.08;
  this.master.connect(this.dry);this.master.connect(this.reverb);this.reverb.connect(this.wet);this.dry.connect(lowcut);this.wet.connect(lowcut);lowcut.connect(comp);comp.connect(limit);limit.connect(c.destination);
  this.recordDestination=c.createMediaStreamDestination();limit.connect(this.recordDestination);
  this.loading=this.loadSamples();}
  if(this.ctx.state!=='running')await this.ctx.resume();}
 async loadSamples(){await Promise.all(SAMPLE_NOTES.map(async s=>{try{const r=await fetch(this.base+s.file+'.mp3');if(!r.ok)throw Error(r.status);this.buffers.set(s.midi,await this.ctx.decodeAudioData(await r.arrayBuffer()));}catch(e){}finally{this.loaded++;this.onprogress?.(this.loaded,this.total);}}));this.ready=this.buffers.size>0;return this.ready;}
 synthBuffer(midi){let b=this.synth.get(midi);if(!b){const sr=this.ctx.sampleRate;b=this.ctx.createBuffer(1,sr*4,sr);b.copyToChannel(voiceSamples(midi,sr,4),0);this.synth.set(midi,b);}return b;}
 voice(midi,velocity,t){const c=this.ctx,v=Math.min(1,Math.max(.05,velocity)),s=c.createBufferSource(),tone=c.createBiquadFilter(),g=c.createGain(),pan=c.createStereoPanner?c.createStereoPanner():null;
  let rate=1;if(this.buffers.size){const root=nearestSample(midi,[...this.buffers.keys()]);s.buffer=this.buffers.get(root);rate=2**((midi-root)/12);}else s.buffer=this.synthBuffer(midi);
  s.playbackRate.value=rate;
  // Soft notes are darker on a real piano; hard notes open the full spectrum.
  tone.type='lowpass';tone.Q.value=.4;tone.frequency.value=Math.min(18000,(900+17000*v**1.7)*(midi>84?1.6:1));
  const peak=.12+.88*v**1.5;g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(peak,t+.002);
  s.connect(tone);tone.connect(g);if(pan){pan.pan.value=Math.max(-.6,Math.min(.6,(midi-64)/40));g.connect(pan);pan.connect(this.master);}else g.connect(this.master);
  s.start(t);const voice={s,g,tone,held:true,peak};this.live.add(voice);s.onended=()=>{for(const n of [s,tone,g,pan])n?.disconnect();this.live.delete(voice);if(this.voices.get(midi)===voice)this.voices.delete(midi);};return voice;}
 release(v,t,tau){v.g.gain.cancelScheduledValues(t);v.g.gain.setTargetAtTime(0,t,tau);try{v.s.stop(t+tau*8);}catch{}}
 on(midi,velocity=.8){if(!this.ctx||this.ctx.state!=='running')return;const t=this.ctx.currentTime;this.off(midi,true);
  if(this.voices.size>=40){const [m]=this.voices.keys();this.off(m,true);}
  this.voices.set(midi,this.voice(midi,velocity,t));}
 // Fire-and-forget note on the audio clock (used by the demo for sample-accurate timing).
 schedule(midi,velocity,start,duration){if(!this.ctx)return;const v=this.voice(midi,velocity,start);this.release(v,start+duration,midi<48?.2:.12);}
 off(midi,force=false,when=0){const v=this.voices.get(midi);if(!v)return;v.held=false;if(this.sustain&&!force)return;const t=Math.max(this.ctx.currentTime,when||0);
  // Strings above ~G6 have no dampers: let them ring naturally unless forced.
  if(midi>=91&&!force)return;
  this.release(v,t,force?.015:(midi<48?.16:.09));this.voices.delete(midi);}
 pedal(value){this.sustain=value;if(!value)for(const [m,v]of [...this.voices])if(!v.held)this.off(m);}
 setVolume(x){if(this.master)this.master.gain.setTargetAtTime(x,this.ctx.currentTime,.03);}
 setReverb(x){if(this.wet)this.wet.gain.setTargetAtTime(x,this.ctx.currentTime,.05);}
 panic(){const t=this.ctx?.currentTime||0;for(const v of [...this.live])this.release(v,t,.015);this.voices.clear();}
}
