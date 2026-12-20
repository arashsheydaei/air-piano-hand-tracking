// Camera HUD: per-finger colours and piano finger numbers, hover/press state, framing and light guidance.
export const FINGER=[{tips:[1,2,3,4],c:'#ff9f6b',n:'1'},{tips:[5,6,7,8],c:'#caff67',n:'2'},{tips:[9,10,11,12],c:'#6be0ff',n:'3'},{tips:[13,14,15,16],c:'#c58bff',n:'4'},{tips:[17,18,19,20],c:'#ffd36b',n:'5'}];
const PALM=[[0,1],[0,5],[5,9],[9,13],[13,17],[0,17]];
// X maps a normalised image x to canvas pixels (handles mirroring).
export function drawHands(ctx,w,h,hands,X,{state=()=>null}={}){const lw=Math.max(1.5,w*.0028);
 hands.forEach((p,hi)=>{ctx.lineCap='round';ctx.lineWidth=lw;ctx.strokeStyle='#ffffff55';ctx.beginPath();for(const[a,b]of PALM){ctx.moveTo(X(p[a].x),p[a].y*h);ctx.lineTo(X(p[b].x),p[b].y*h);}ctx.stroke();
  FINGER.forEach((f,fi)=>{const chain=[fi===0?0:f.tips[0],...(fi===0?f.tips:f.tips)];ctx.strokeStyle=f.c+'cc';ctx.lineWidth=lw*1.3;ctx.beginPath();chain.forEach((k,i)=>{const x=X(p[k].x),y=p[k].y*h;i?ctx.lineTo(x,y):ctx.moveTo(x,y);});ctx.stroke();
   for(const k of f.tips.slice(0,3)){ctx.beginPath();ctx.arc(X(p[k].x),p[k].y*h,lw*1.4,0,7);ctx.fillStyle=f.c;ctx.fill();}
   const tip=p[f.tips[3]],x=X(tip.x),y=tip.y*h,st=state(hi,f.tips[3]),r=w*.014;
   if(st==='down'){ctx.beginPath();ctx.arc(x,y,r*1.9,0,7);ctx.fillStyle=f.c+'55';ctx.fill();}
   ctx.beginPath();ctx.arc(x,y,r,0,7);ctx.fillStyle=st==='off'?'#ffffff40':f.c;ctx.fill();ctx.lineWidth=lw;ctx.strokeStyle=st==='armed'?'#ffffff':'#0008';ctx.stroke();
   ctx.fillStyle='#0b1009';ctx.font=`bold ${r*1.15}px system-ui`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(f.n,x,y+1);});});ctx.textBaseline='alphabetic';}
// Framing advice from hand size / position; light from a tiny video thumbnail.
const probe=document.createElement('canvas');probe.width=32;probe.height=24;let light=1,lightAt=0;
export function lightLevel(video,now){if(now-lightAt>500&&video.readyState>=2){lightAt=now;const c=probe.getContext('2d',{willReadFrequently:true});c.drawImage(video,0,0,32,24);const d=c.getImageData(0,0,32,24).data;let s=0;for(let i=0;i<d.length;i+=4)s+=d[i]*.3+d[i+1]*.59+d[i+2]*.11;light=s/(d.length/4)/255;}return light;}
export function advice(hands,light){const out=[];if(light<.18)out.push('نور کمه؛ چراغ روشن کن یا رو به نور بشین');if(!hands.length)return out;for(const p of hands){const size=Math.hypot(p[0].x-p[9].x,p[0].y-p[9].y);if(size<.07)out.push('دست‌ها دورن؛ نزدیک‌تر بیا');else if(size>.3)out.push('دست‌ها خیلی نزدیکن؛ کمی عقب برو');if(p.some(q=>q.x<.02||q.x>.98||q.y<.02||q.y>.98))out.push('بخشی از دست بیرون از کادره');}return[...new Set(out)];}
export function drawHud(ctx,w,h,lines,warn){const fs=Math.max(11,w*.017);ctx.font=`${fs}px v`;ctx.textAlign='right';let y=h-fs*.8;for(const t of warn){const tw=ctx.measureText(t).width;ctx.fillStyle='#2a0f0fd0';ctx.fillRect(w-tw-fs*1.6,y-fs*1.15,tw+fs,fs*1.6);ctx.fillStyle='#ffb4a8';ctx.fillText('⚠ '+t,w-fs*.9,y);y-=fs*1.9;}
 ctx.textAlign='left';ctx.font=`${fs*.85}px system-ui`;const s=lines.join('  ·  '),tw=ctx.measureText(s).width;ctx.fillStyle='#000a';ctx.fillRect(fs*.6,h-fs*2.2,tw+fs,fs*1.6);ctx.fillStyle='#d8e8d0';ctx.fillText(s,fs*1.1,h-fs*1.05);}
