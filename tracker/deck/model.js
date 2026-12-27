const Model=(()=>{
const cn=$('craft'),rad=Math.PI/180;
let data,view={scope:'A'},cam={target:[0,0,62.2]},eye,up,rt,ppm,px=0,py=0;
const pose={sep:0,aft:0,forward:0,fin:0};
__RENDER__
let az=.79,el=-.22,roll=0,zoom=1,mode=0,spin=false,axis=null,frame=0,previous=0;
const presets=[null,['S',114.7,26,144,11],['S',80.3,22.5,161,-9],['S',73.4,13.3,178,-66],['A',70.15,19,43,17],['B',65.5,19.6,41,32],['B',1.31,13.1,124,-63],['S',107.64,15.5,183,7]];
// The camera basis is in model coordinates. The reference plane uses
// the course over ground, independent of any assumption about actual yaw.
let course=null,courseStage=null,courseEstimate=false,space=null,local=null,face=null;
let entry=null,flipMotion=null;
function reference(motion,scope,estimated=false,height=null,postBurn=false){
 const h=motion?.horizontal??Math.sqrt(Math.max(0,motion?.speed**2-motion?.vz**2));
 const a=Number.isFinite(motion?.bearing)&&h>=3?(360+motion.bearing%360)%360:null;
 // Use Earth-relative velocity as the airflow proxy. Altitude is
 // supplied only for a returning ship, never for a booster or ascent.
 const inbound=scope==='S'&&Number.isFinite(height)&&height>=0&&(height<100000||postBurn);
 const path=Number.isFinite(motion?.vz)&&Number.isFinite(h)?Math.atan2(motion.vz,h):null;
 const bearing=a??entry?.bearing;
 if(a===course&&scope===courseStage&&estimated===courseEstimate&&
    (inbound?entry?.height===height&&entry?.path===path:!entry))return;
 entry=inbound?{height,path,bearing}:null;
 course=a;courseStage=scope;courseEstimate=estimated;
 if(a===null)$('northGuide').hidden=true;
 paint();
}
function compassBasis(bearing,angle,refAz){
 const a=angle*rad,b=bearing*rad;
 const forward=[-Math.sin(refAz)*Math.cos(a),Math.cos(refAz)*Math.cos(a),Math.sin(a)];
 const right=[Math.cos(refAz),Math.sin(refAz),0];
 const north=add(mul(forward,Math.cos(b)),mul(right,-Math.sin(b)));
 return {forward,right,north};
}
// Build the East, North, Up axes in model coordinates. The body axis
// is +Z. Body roll is a visual convention, never inferred from velocity.
function vehicleFrame(bearing,angle,refAz){
 const {forward,right,north}=compassBasis(bearing,angle,refAz);
 const east=add(mul(forward,Math.sin(bearing*rad)),mul(right,Math.cos(bearing*rad)));
 return [east,north,cross(east,north)];
}
// Project the model's +Y (steel side) into the original icon camera.
// Apply a rotation around body Z only. Preserve the nose, geographic
// track, and the user's independent view rotation on both canvases.
function alignedFrame(scope,bearing,angle){
 const ref=scope==='S'?.82:.74;
 // At vertical, even tiny changes in horizontal motion can flip the
 // bearing by 180 degrees. Transport the pad frame with the tilt so
 // this change of coordinates never rolls the stack onto its other side.
 if(scope==='A')return vehicleFrame(bearing,angle,ref+(110-bearing)*rad);
 // Carry the tiled side through vertical without a half-turn in roll.
 // When smoothing the map nose, select the matching signed branch.
 if(scope==='S'&&space?.landing){
  const reverse=Math.cos((bearing-space.plane)*rad)<0;
  return vehicleFrame(reverse?bearing+180:bearing,reverse?-angle:angle,Math.PI);
 }
 const frame=vehicleFrame(bearing,angle,ref);
 if(scope==='S'&&entry){
  // -Y is the tiled hemisphere. Project flight direction normal to
  // the nose, then roll around +Z only. Blend toward local down on
  // final approach. The limiting rotation at vertical avoids a flip.
  // The HUD's lit band is not a roll sensor. In particular a full
  // bright band must not force the steel side toward the camera.
  // When the body levels out, the lateral track component alone
  // would otherwise bank the ship nearly 90 degrees. Reduce its
  // influence smoothly, independently of the optical source label.
  const ease=x=>{x=clamp(x,0,1);return x*x*(3-2*x)};
  const windWeight=ease((entry.height-20000)/20000)*ease((Math.abs(90-angle)-3)/27);
  if(!windWeight)return vehicleFrame(bearing,angle,Math.PI);
  if(Number.isFinite(entry.path)&&Number.isFinite(entry.bearing)){
   const b=entry.bearing*rad,c=Math.cos(entry.path);
   const v=toBody(frame,[c*Math.sin(b),c*Math.cos(b),Math.sin(entry.path)]);
   if(Math.hypot(v[0],v[1])>.04){
    const rotation=ref+Math.atan2(v[0],v[1])-Math.PI;
    const diff=Math.atan2(Math.sin(rotation-Math.PI),Math.cos(rotation-Math.PI));
    return vehicleFrame(bearing,angle,Math.PI+windWeight*ease((Math.hypot(v[0],v[1])-.04)/.12)*diff);
   }
  }
  // Along the nose axis airflow alone cannot resolve roll.
  return vehicleFrame(bearing,angle,Math.PI);
 }
 if(scope!=='S'||!Number.isFinite(face))return frame;
 const eye0=toBody(frame,Attitude.iconCamera()[2]);
 if(Math.hypot(eye0[0],eye0[1])<.25)return frame;
 const twist=Math.atan2(eye0[0],eye0[1])-face*rad;
 return vehicleFrame(bearing,angle,ref+twist);
}
function toBody(frame,v){
 return [0,1,2].map(i=>v[0]*frame[0][i]+v[1]*frame[1][i]+v[2]*frame[2][i]);
}
// The model and map use the same body axis. The two cameras can
// project it differently without changing the local elevation or bearing.
function attitude(scope){
 if(scope!==view.scope||mode||axis==null)return null;
 if(space){
  let visual=space;
  if(space.landing&&flipMotion){
   const k=Math.min(1,(performance.now()-flipMotion.start)/flipMotion.duration);
   visual=Attitude.landingPose(flipMotion.from+(space.angle-flipMotion.from)*k);
   if(k<1)paint();else flipMotion=null;
  }
  return {bearing:visual.bearing,pitch:visual.pitch,source:space.landing?'Landing':space.levelFit?'Level':space.level?'Compass':'Icon'};
 }
 if(courseStage!==scope)return null;
 const bearing=scope==='B'&&course>180?course-180:course??entry?.bearing;
 if(!Number.isFinite(bearing))return null;
 const a=axis*rad;
 return {bearing:(bearing+(Math.sin(a)<0?180:0))%360,
  pitch:Math.asin(Math.cos(a))/rad,source:'Est.'};
}
function compass(){
 const box=$('northGuide');
 box.hidden=course===null||courseStage!==view.scope||!!mode;
 if(box.hidden)return;
 const {north,forward,right}=local?{north:local[1],forward:toBody(local,[Math.sin(course*rad),Math.cos(course*rad),0]),right:toBody(local,[Math.cos(course*rad),-Math.sin(course*rad),0])}:compassBasis(course,axis??0,view.scope==='S'?.82:.74);
 const xy=(v,r=27)=>[dot(v,rt)*r,-dot(v,up)*r];
 const pt=v=>xy(v).map(n=>n.toFixed(2)).join(' ');
 let path='';
 for(let i=0;i<48;i++){
  const a=i*Math.PI/24;
  path+=(i?'L':'M')+pt(add(mul(forward,Math.cos(a)),mul(right,Math.sin(a))));
 }
 $('groundRing').setAttribute('d',path+'Z');
 $('trackVector').setAttribute('d','M0 0L'+pt(forward));
 const pin=$('northPin');
 pin.setAttribute('transform','translate('+xy(north).join(' ')+')');
 pin.setAttribute('opacity',dot(north,eye)<0?'.84':'1');
 const label=(Math.round(course*10)%3600/10).toFixed(1)+'°';
 $('trackText').textContent=(courseEstimate?'EST ':'TRK ')+label;
 box.setAttribute('aria-label','True north and '+(courseEstimate?'estimated ':'')+'ground track '+label);
}
// Draw the local horizon behind the actual mesh with exactly the same
// camera basis. Its white point marks nose azimuth, not the GPS course.
function hullCompass(gutter,hud){
 const ring=$('hullCompass');
 const show=local&&(space?.level||space?.landing)&&!mode&&tab!=='vehicle'&&
   (hud?W>=110&&H>=82:W>=200&&H>=130);
 ring.style.display=show?'block':'none';
 if(!show)return;
 const center=(W+gutter)/2,h=H/2;
 const project=v=>[dot(v,rt),-dot(v,up)];
 const [east,north]=local.map(project);
 const ry=Math.hypot(east[1],north[1]);
 const radius=hud?Math.min((W-gutter-18)/2,(H-62)/2/Math.max(.1,ry)):
  Math.min((W-gutter-40)/2,(H-96)/2/Math.max(.1,ry));
 // Leave a little air between the nose and the compass. The wheel
 // remains fixed while the user inspects the mesh with pinch zoom.
 if(!hud)ppm=Math.min(ppm,zoom*radius/31);
 const transform=[...east,...north].map(x=>x*radius);
 $('hullPlane').setAttribute('transform','matrix('+[...transform,center,h].join(' ')+')');
 const labels=$('cardinals').children;
 for(const [i,[x,y]] of [north,east,north.map(x=>-x),east.map(x=>-x)].entries()){
  const k=radius+10/Math.max(.2,Math.hypot(x,y));
  labels[i].setAttribute('x',center+k*x);
  labels[i].setAttribute('y',h+k*y);
 }
 const [x,y]=project([0,0,1]);
 $('noseBearing').style.display=space.levelFit&&!space.endsKnown?'none':'';
 $('noseBearing').setAttribute('cx',center+radius*x);
 $('noseBearing').setAttribute('cy',h+radius*y);
}
let lastModelKey='';
// The HUD uses the same axis as the vehicle and map.
function hudAttitude(){
 const pose=attitude(view.scope),screen=axis!=null&&!mode;
 const pitch=pose?.pitch??(screen?Math.asin(Math.cos(axis*rad))/rad:null);
 const available=Number.isFinite(pitch)&&!$('poseInfo').textContent.toLowerCase().includes('unavailable');
 const text=pose?.source==='Level'?'Pitch ≈ 0°':pose?.source==='Compass'?'Az ≈ '+pose.bearing.toFixed(1)+'°':available?'Nose ≈ '+pitch.toFixed(1)+'°':'';
 if($('hudPitch').textContent!==text)$('hudPitch').textContent=text;

}
function paint(){
 if(!frame&&(ready||document.documentElement.classList.contains('globeFull')))frame=requestAnimationFrame(redraw)
}
function redraw(time){
 frame=0;
 if(document.documentElement.classList.contains('globeFull'))hudAttitude();
 if(!ready)return;
 if(cn.clientWidth<2||cn.clientHeight<2)return;
 if(W!==cn.clientWidth||H!==cn.clientHeight)sizeCanvas();
 if(spin){az+=.00029*Math.min(time-previous,70);paint()}previous=time;
 const d=presets[mode],scope=view.scope;
 const full=scope==='A',ship=scope==='S';
 const len=d?d[2]:full?124.4+pose.sep:ship?52.1:72.3;
 cam.target=[0,0,(d?d[1]:full?62.2:ship?98.35:36.15)+(ship?pose.sep:!d&&full?pose.sep/2:0)];
 roll=axis!==null?axis*rad:d?rad*13:Math.atan2(W*.72,Math.max(44,H*.6));
 const k=Math.cos(el);
 eye=[Math.cos(az)*k,Math.sin(az)*k,Math.sin(el)];
 let r=[-Math.sin(az),Math.cos(az),0],u=cross(eye,r);
 rt=add(mul(r,Math.cos(roll)),mul(u,Math.sin(roll)));
 up=add(mul(r,-Math.sin(roll)),mul(u,Math.cos(roll)));
 const ref=ship?.82:.74;
 const pose3=attitude(scope);
 local=null;
 if(!d&&pose3){
  local=alignedFrame(scope,pose3.bearing,90-pose3.pitch);
  const camera=Attitude.iconCamera(az-ref,clamp(el+.23,-1.85,1.16));
  [rt,up,eye]=camera.map(v=>toBody(local,v));
  roll=Math.atan2(rt[2],up[2]);
 }else if(!d&&ship&&Number.isFinite(face)){
  // Screen-only tracking without a GPS course still has a visible side.
  [rt,up,eye]=[rt,up,eye].map(v=>rotate(v,[0,0,1],Math.PI/2-face*rad-ref));
 }
 const c=Math.abs(Math.cos(roll)),s=Math.abs(Math.sin(roll));
 compass();
 // Keep the reference outside the hull at the normal zoom. Only shift
 // the DOM display so the globe can reuse the centered WebGL canvas.
 const hud=document.documentElement.classList.contains('globeFull');
 const guide=!$('northGuide').hidden&&tab!=='vehicle'&&(!hud||W>=184);
 if(hud){
  // Quantized heights avoid continually reallocating the GPU framebuffer.
  const card=$('viewer'),slope=Math.abs(up[2]);
  const tall=card.classList.contains('upright');
  card.classList.toggle('upright',slope>(tall?.53:.63));
 }

 const gutter=guide?(hud?Math.min(W*.28,65):Math.min(W*.29,102))*(space?.level&&!hud?1:Math.min(1,s*1.4)):0;
 cn.style.transform=gutter?'translateX('+gutter*.5+'px)':'';
 if(hud){
  // Fit using the actual camera axes, including out-of-plane foreshortening.
  const bounds=t=>len*Math.abs(t)+16*Math.sqrt(Math.max(0,1-t*t));
  ppm=zoom*Math.min((W-17-gutter)/bounds(rt[2]),(H-49)/bounds(up[2]),(H-47)/17);
 }else ppm=zoom*(d?Math.min(W*.97,H*.94)/len:Math.min((W-30-gutter)/(len*s+15*c),(H-56)/(len*c+15*s)));
 hullCompass(gutter,hud);
 // Avoid re-submitting the complete geometry for identical views and
 // subpixel direction changes while the telemetry clock is ticking.
 const key=[scope,W,H,hud,Math.round(ppm*len),mode,pose.sep,pose.aft,pose.fin,pose.forward,zoom,...rt,...up].map(v=>typeof v==='number'?Math.round(v*1500):v).join('/');
 if(key!==lastModelKey){draw();lastModelKey=key}
 if(tab==='flight')Globe.paint()
}
function reset(){mode=0;zoom=1;if(typeof tab!=='undefined'&&tab==='vehicle'){axis=null;space=null;face=null}az=view.scope==='S'?.82:.74;el=-.23;spin=false;$('turn').classList.remove('active');$('detail').value='0';paint()}
function choose(s){
 const old=view.scope;
 if(old!==s){az+=(s==='S'?.82:.74)-(old==='S'?.82:.74);axis=null;space=null;face=null}
 view.scope=s;
 if(mode){mode=0;$('detail').value='0';az=s==='S'?.82:.74;el=-.23}
 paint();$('scopeLabel').textContent=({S:'Starship',B:'Super Heavy',A:'Full stack'})[s];for(const b of document.querySelectorAll('[data-stage]'))b.classList.toggle('active',s===b.dataset.stage)}
function inspect(i){if(!i)return reset();let p=presets[i];choose(p[0]);mode=i;$('detail').value=String(i);az=(p[3]-90)*rad;el=p[4]*rad;paint()}
for(let b of document.querySelectorAll('[data-stage]'))b.onclick=()=>choose(b.dataset.stage);
$('detail').onchange=e=>inspect(+e.target.value);
$('scopeLabel').onclick=()=>choose(({A:'S',S:'B',B:'A'})[view.scope]);
$('home').onclick=reset;
$('turn').onclick=()=>{spin=!spin;$('turn').classList.toggle('active',spin);paint()};
for(const [key,title,min,max] of [['sep','Stage gap',0,35],['fin','Grid fins',-45,45],['forward','Forward flaps',0,56],['aft','Aft flaps',0,68]]){
 let l=document.createElement('label'),unit=key==='sep'?' m':'°';
 l.innerHTML=title+'<output>0'+unit+'</output><input type="range" min="'+min+'" max="'+max+'" step="1" value="0">';
 l.querySelector('input').oninput=e=>{
  if(key==='sep'&&(mode||view.scope!=='A'))choose('A');
  if(key==='fin'&&view.scope==='S')choose('B');if(['aft','forward'].includes(key)&&view.scope==='B')choose('S');
  pose[key]=+e.target.value;l.querySelector('output').textContent=e.target.value+unit;paint()
 };$('poseRanges').append(l)
}
// Rebase each contact on lift so a pinch can continue as a one-finger orbit.
const contacts=new Map();
function separation(){
 const [a,b]=contacts.values();
 return Math.max(4,Math.hypot(a.x-b.x,a.y-b.y));
}
cn.onpointerdown=e=>{
 if(contacts.size>=2||e.button!==0)return;
 cn.setPointerCapture(e.pointerId);
 contacts.set(e.pointerId,{x:e.clientX,y:e.clientY});
};
cn.onpointermove=e=>{
 const p=contacts.get(e.pointerId);if(!p)return;
 const start=contacts.size===2?separation():0;
 const dx=e.clientX-p.x,dy=e.clientY-p.y;
 p.x=e.clientX;p.y=e.clientY;
 if(start)zoom=clamp(zoom*separation()/start,.5,22);
 else{az-=dx*.012;el=clamp(el+dy*.009,-1.565,1.565)}
 paint()
};
cn.onpointerup=cn.onpointercancel=cn.onlostpointercapture=e=>contacts.delete(e.pointerId);
cn.addEventListener('wheel',e=>{e.preventDefault();zoom=clamp(zoom*Math.exp(-.0014*e.deltaY),.5,22);paint()},{passive:false});
cn.ondblclick=reset;
function moveKeys(x,y){
 if(spin){spin=false;$('turn').classList.remove('active')}
 az+=x*1.9;el=clamp(el-y*1.4,-1.565,1.565);paint()
}
new ResizeObserver(paint).observe(cn);
function unpack(bytes){
 const raw=new ArrayBuffer(data.size),dst=new Uint8Array(raw);
 let pos=0;
 for(let g of data.geo){
  let p=g.start;
  for(const [n,w,b] of [[g.n,3,2],[g.n,3,1],[g.nt*3,1,g.n>=65535?4:2]]){
   let bs=w*b;
   for(let k=0;k<bs;k++)for(let j=0,idx=p+k;j<n;j++,idx+=bs)dst[idx]=bytes[pos++];
   let C=b===4?Uint32Array:b===2?Uint16Array:Uint8Array,v=new C(raw,p,n*w);
   for(let j=w;j<v.length;j++)v[j]+=v[j-w];
   p+=(n*bs+3)&~3;
  }
 }
 if(pos!==bytes.length)throw Error('Invalid geometry');
 return raw
}
async function load(){
 try{

 const payload=await fetch('/vehicle-v3.bin?v=2');if(!payload.ok)throw Error('Model');
 data=__MODEL__;
 const bytes=new Uint8Array(await new Response(payload.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
 const raw=unpack(bytes);if(gl)gpuGeometry(raw);else cpuGeometry(raw);sizeCanvas();ready=true;$('loading').hidden=true;paint()
 }catch(error){console.error(error);$('loading').textContent='3D model unavailable. Use a browser with WebGL 2.'}
}
choose('A');reset();load();
// Flight tracking changes stage scope directly. Manual separation is
// available in the model inspector only.
function split(){
 if(tab==='flight'&&pose.sep!==0){pose.sep=0;paint()}
}
// Render a separate map projection. Spinning or zooming the inspection
// camera must not turn the on-map vehicle or change its physical attitude.
const mapCanvas=document.createElement('canvas');
let mapKey='',mapAngle=0,mapScope='';
function sprite(basis,scope,bearing,angle,moving=false){
 if(!ready||!W||!H||!ppm)return null;
 const frame=alignedFrame(scope,bearing,angle);
 const axes=[0,1,2].map(i=>toBody(frame,basis.map(v=>v[i])));
 const length=scope==='S'?52.1:scope==='B'?72.3:124.4;
 const mapPpm=Math.min(W,H)/(length+20);
 const angleOnMap=Math.atan2(axes[0][2],axes[1][2]);
 // During a gesture use the most recent 3D view for this stage, keeping
 // the displayed axis aligned. Reproject the mesh when the gesture ends.
 if(moving&&mapKey&&mapScope===scope)
  return {canvas:mapCanvas,size:length+20,turn:angleOnMap-mapAngle};
 const key=[W,H,scope,pose.aft,pose.forward,pose.fin,...axes.flat().map(v=>Math.round(v*65))].join('/');
 if(key!==mapKey){
  const old=[rt,up,eye,ppm,cam.target];
  try{
   // A map marker owns its stage. The inspector can be looking at
   // another vehicle, including during a webcast stage transition.
   cam.target=[0,0,scope==='S'?98.35:scope==='B'?36.15:62.2];
   [rt,up,eye]=axes;ppm=mapPpm;draw(scope,0);
   const side=Math.min(cn.width,cn.height);
   if(mapCanvas.width!==side||mapCanvas.height!==side)mapCanvas.width=mapCanvas.height=side;
   const ctx=mapCanvas.getContext('2d');
   ctx.globalCompositeOperation='copy';
   ctx.drawImage(cn,(cn.width-side)/2,(cn.height-side)/2,side,side,0,0,side,side);
   mapKey=key;mapScope=scope;mapAngle=angleOnMap;
  }finally{[rt,up,eye,ppm,cam.target]=old;draw()}
 }
 return {canvas:mapCanvas,size:length+20,turn:angleOnMap-mapAngle};
}
// Interpolate the signed axis between optical frames. Never blend a
// seek, a different stage or a switch between illustration and video.
function align(angle,scope,estimate=null,side=null){
 if(angle!=null&&(scope!==view.scope||mode))choose(scope);
 if(estimate!==space){
  const dt=estimate?.time-space?.time;
  const delta=estimate?.angle-space?.angle;
  flipMotion=estimate?.landing&&space?.landing&&estimate.video===space.video&&
   dt>=0&&dt<=1&&Math.abs(delta)>.1&&Math.abs(delta)<30?
   {start:performance.now(),from:space.angle,duration:estimate.video?180:55}:null;
 }
 axis=angle;space=estimate;face=scope==='S'&&angle!=null?side:null;paint()
}
return {choose,reset,paint,moveKeys,split,reference,attitude,sprite,align,follow(s){if(view.scope!==s)choose(s)}}
})();
