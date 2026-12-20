import * as T from './vendor/three.module.js';
import {DEFAULT_LAYOUT} from './core.js?v=__V__';
const LIME=0xcbff63,KW=1.32;
export class PianoScene{
 constructor(canvas,{alpha=false,quality=1}={}){
 this.canvas=canvas;this.renderer=new T.WebGLRenderer({canvas,antialias:true,alpha,preserveDrawingBuffer:true});this.renderer.setPixelRatio(quality);this.renderer.setClearColor(0x080b0b,alpha?0:1);this.renderer.outputColorSpace=T.SRGBColorSpace;this.renderer.toneMapping=T.ACESFilmicToneMapping;this.renderer.toneMappingExposure=1.25;
 this.scene=new T.Scene();this.scene.fog=new T.Fog(0x080b0b,26,60);this.camera=new T.PerspectiveCamera(35,1,.1,100);this.group=new T.Group();this.scene.add(this.group);this.keys=new Map();this.flashes=[];this.lastNotes=new Map();
 this.scene.add(new T.HemisphereLight(0xd8f9ff,0x121814,2.6));const key=new T.DirectionalLight(0xfff0d6,4.5);key.position.set(-5,10,6);this.scene.add(key);const rim=new T.DirectionalLight(LIME,1.6);rim.position.set(8,5,-7);this.scene.add(rim);
 this.keyLight=new T.PointLight(LIME,0,6,2);this.keyLight.position.set(0,1.6,1.5);this.group.add(this.keyLight);
 const floor=new T.Mesh(new T.CircleGeometry(30,64),new T.MeshStandardMaterial({color:0x0a0f0e,metalness:.1,roughness:.85}));floor.rotation.x=-Math.PI/2;floor.position.y=-1.25;this.scene.add(floor);
 const ringmat=new T.MeshBasicMaterial({color:LIME,transparent:true,opacity:.1,side:T.DoubleSide});for(let i=0;i<3;i++){const ring=new T.Mesh(new T.RingGeometry(9+i*1.6,9.02+i*1.6,160),ringmat.clone());ring.rotation.x=-Math.PI/2;ring.position.y=-1.2-i*.02;this.scene.add(ring);}
 const positions=new Float32Array(220*3);for(let i=0;i<220;i++){positions[i*3]=Math.sin(i*127.1)*18;positions[i*3+1]=(Math.cos(i*47.7)+1)*5-1.5;positions[i*3+2]=Math.sin(i*31.1)*12;}const geo=new T.BufferGeometry();geo.setAttribute('position',new T.BufferAttribute(positions,3));this.dust=new T.Points(geo,new T.PointsMaterial({color:LIME,size:.03,transparent:true,opacity:.45}));this.scene.add(this.dust);
 this.keyGroup=new T.Group();this.group.add(this.keyGroup);this.setLayout(DEFAULT_LAYOUT);
 }
 setLayout(layout){this.layout=layout;for(const o of [...this.keyGroup.children]){this.keyGroup.remove(o);o.traverse(n=>{n.geometry?.dispose();n.material?.dispose?.();});}this.keys.clear();
 const n=layout.white.length,width=n*KW,box=(w,h,d,color,metal=0,rough=.3)=>new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshStandardMaterial({color,metalness:metal,roughness:rough}));
 const base=box(width+.9,.4,5.3,0x111a18,.65,.24);base.position.set(0,-.32,-.15);this.keyGroup.add(base);const rimBox=box(width+.95,.035,5.32,LIME,.4,.2);rimBox.position.set(0,-.52,-.15);this.keyGroup.add(rimBox);
 const back=box(width+.9,.9,.6,0x0d1413,.55,.22);back.position.set(0,.22,-2.5);this.keyGroup.add(back);const felt=box(width,.05,.12,0x6b1f24,0,.9);felt.position.set(0,.16,-2.16);this.keyGroup.add(felt);
 const cheekL=box(.45,.75,5.3,0x101817,.6,.22),cheekR=cheekL.clone();cheekL.position.set(-width/2-.22,0,-.15);cheekR.position.set(width/2+.22,0,-.15);this.keyGroup.add(cheekL,cheekR);
 layout.white.forEach((m,i)=>{const pivot=new T.Group();pivot.position.set((i-(n-1)/2)*KW,.03,-1.95);const k=box(KW-.05,.24,4.1,0xf6f2e4,.05,.2);k.position.set(0,0,2.05);pivot.add(k);const edge=box(KW-.2,.012,.08,LIME,.1,.25);edge.position.set(0,.131,3.9);edge.visible=false;pivot.add(edge);this.keyGroup.add(pivot);this.keys.set(m,{pivot,k,edge,black:false,x:pivot.position.x});});
 for(const b of layout.black){const pivot=new T.Group();pivot.position.set((b.x-n/2)*KW,.34,-1.95);const k=box(.76,.38,2.6,0x111617,.4,.16);k.position.set(0,0,1.3);pivot.add(k);this.keyGroup.add(pivot);this.keys.set(b.midi,{pivot,k,black:true,x:pivot.position.x});}
 this.span=width;}
 resize(w,h){this.renderer.setSize(w,h,false);this.camera.aspect=w/h;this.camera.updateProjectionMatrix();}
 render(t,{notes=new Map(),held=new Set(),orbit=0}={}){
 // Frame the whole keyboard regardless of its width and the canvas aspect.
 const fit=(this.span+2)/2/Math.tan(T.MathUtils.degToRad(this.camera.fov/2))/this.camera.aspect;const z=Math.max(9,fit*1.08);
 this.camera.position.set(Math.sin(orbit)*z*.4,z*.55,z*.95+Math.cos(orbit)*1.2);this.camera.lookAt(0,-.2,.6);this.group.rotation.y=Math.sin(orbit)*.08;
 let glow=0,glowX=0;
 for(const[m,k]of this.keys){const hit=notes.get(m),age=hit===undefined?100:Math.max(0,t-hit),down=held.has(m),power=down?Math.max(.55,Math.exp(-age*5)):age<.8?Math.exp(-age*6):0;k.pivot.rotation.x+=((down?.07:power*.05)-k.pivot.rotation.x)*.45;k.k.material.emissive.setHex(k.black?0x4e771d:0x80b631);k.k.material.emissiveIntensity=power*.75;if(k.edge)k.edge.visible=power>.1;if(power>glow){glow=power;glowX=k.x;}
 if(hit!==undefined&&this.lastNotes.get(m)!==hit&&age<.12){this.lastNotes.set(m,hit);const mesh=new T.Mesh(new T.RingGeometry(.12,.17,40),new T.MeshBasicMaterial({color:LIME,transparent:true,opacity:.8,side:T.DoubleSide,depthWrite:false}));mesh.rotation.x=-Math.PI/2;mesh.position.set(k.x,.34,1.6);this.keyGroup.add(mesh);this.flashes.push({mesh,start:hit});}}
 this.keyLight.intensity=glow*6;this.keyLight.position.x+=(glowX-this.keyLight.position.x)*.4;
 for(let i=this.flashes.length-1;i>=0;i--){const f=this.flashes[i],a=t-f.start;if(a>1||a<0){this.keyGroup.remove(f.mesh);f.mesh.geometry.dispose();f.mesh.material.dispose();this.flashes.splice(i,1);}else{f.mesh.scale.setScalar(1+a*6);f.mesh.position.y=.3+a*3;f.mesh.material.opacity=(1-a)*.6;}}
 this.dust.rotation.y=t*.02;this.dust.position.y=Math.sin(t*.3)*.2;
 this.renderer.render(this.scene,this.camera);
 }
 dispose(){this.scene.traverse(o=>{o.geometry?.dispose();if(o.material)for(const m of Array.isArray(o.material)?o.material:[o.material])m.dispose();});this.renderer.dispose();}
}
