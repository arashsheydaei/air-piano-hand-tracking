// Detects finger taps on a table from the microphone: sharp broadband transients.
// Runs on the audio thread for ~1.5 ms resolution.
class Onset extends AudioWorkletProcessor{
 constructor(){super();this.prev=0;this.hp=0;this.fast=0;this.slow=1e-6;this.floor=2e-5;this.ratio=6;this.last=-1;this.peak=0;this.peakUntil=-1;this.hold=0.03;this.block=0;this.calib=false;
  this.port.onmessage=({data:d})=>{if('ratio' in d)this.ratio=d.ratio;if('floor' in d)this.floor=d.floor;if('hold' in d)this.hold=d.hold;if('diff' in d)this.diff=d.diff;};this.diff=true;}
 process(inputs){const x=inputs[0]?.[0];if(!x)return true;let e=0,m=0;for(let i=0;i<x.length;i++){// first difference = high-pass, emphasises the click of a fingertip
  const d=this.diff?x[i]-this.prev:x[i];this.prev=x[i];e+=d*d;const a=Math.abs(x[i]);if(a>m)m=a;}e/=x.length;
  this.fast+=(e-this.fast)*.6;this.slow+=(e-this.slow)*.02;const t=currentTime;
  if(this.peakUntil>0){this.peak=Math.max(this.peak,m,Math.sqrt(this.fast));if(t>=this.peakUntil){this.port.postMessage({type:'onset',time:this.onTime,peak:this.peak,energy:this.onE});this.peakUntil=-1;}}
  else if(this.fast>this.slow*this.ratio&&this.fast>this.floor&&t-this.last>this.hold){this.last=t;this.onTime=t;this.onE=this.fast;this.peak=m;this.peakUntil=t+.006;}
  if(++this.block%32===0)this.port.postMessage({type:'level',fast:this.fast,slow:this.slow});
  return true;}
}
registerProcessor('onset',Onset);
