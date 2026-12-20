// Original short melody composed for this project, 108 BPM.
export const BPM=108;
const beat=60/BPM;
const melody=[ [0,64,.7],[1,67,.7],[2,72,1.5],[4,71,.7],[5,67,.7],[6,69,1.5], [8,67,.7],[9,64,.7],[10,65,.7],[11,69,.7],[12,67,2.8], [16,64,.7],[17,67,.7],[18,72,.7],[19,71,.7],[20,69,1.5],[22,67,1.5], [24,65,.7],[25,64,.7],[26,62,1.5],[28,60,3.5] ];
const bass=[[0,60,2.8],[4,65,2.8],[8,62,2.8],[12,60,2.8],[16,60,2.8],[20,65,2.8],[24,67,2.8],[28,60,3.5]];
export const SONG=[...melody.map(([b,m,d],i)=>({time:b*beat,midi:m,duration:d*beat,velocity:.78+(i%3)*.06})),...bass.flatMap(([b,m,d])=>[{time:b*beat,midi:m-12,duration:d*beat,velocity:.5},{time:(b+1)*beat,midi:m-5,duration:(d-1)*beat,velocity:.34}])].sort((a,b)=>a.time-b.time);
export const SONG_DURATION=32*beat;
export function songNotes(t,offset=0){const notes=new Map();for(const n of SONG){const at=n.time+offset;if(t>=at&&t<at+1.2)notes.set(n.midi,Math.max(notes.get(n.midi)??-Infinity,at));}return notes;}
