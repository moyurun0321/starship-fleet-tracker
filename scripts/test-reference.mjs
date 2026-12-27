import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const [model,render,globe]=await Promise.all(['model','render','globe'].map(name=>readFile(new URL('../tracker/deck/'+name+'.js',import.meta.url),'utf8')));
const src=render.split('const shaderV')[0]+model.slice(model.indexOf('let course='),model.indexOf('function compass()'));
const {basis,dot,read,reference}=new Function('$','const rad=Math.PI/180;function paint(){}'+src+';return {basis:compassBasis,dot,reference,read:()=>course}')(()=>({}));
for(const a of [0,50,90,135,-50])for(const az of [.82,.74]){
 for(const b of [0,90,180,270,101.9,359.95]){
  const {forward,right,north}=basis(b,a,az);
  assert(Math.abs(dot(north,north)-1)<1e-10);
  assert(Math.abs(dot(forward,north)-Math.cos(b*Math.PI/180))<1e-10);
  assert(Math.abs(dot(right,north)+Math.sin(b*Math.PI/180))<1e-10);
 }
}
reference({bearing:101.9,horizontal:4187},'S');assert(Math.abs(read()-101.9)<1e-9);
reference({bearing:1,horizontal:.4},'S');assert.equal(read(),null);
reference({bearing:300,speed:35,vz:0},'B');assert.equal(read(),300);
reference(null);assert.equal(read(),null);
const windowAt=Function('const pi=Math.PI,d=pi/180,V=(x,a,b)=>Math.max(a,Math.min(b,x));'+globe.slice(globe.indexOf('function regionWindow'),globe.indexOf('function regionalImage'))+';return regionWindow')();
for(const [lat,lon] of [[28.8841,-104.011],[25.9968,-97.158],[19.43,-99.13],[14.56,-92.23]]){
 for(const r of [3500,7000,15000,500000,15000000]){
  const {x,y,w,h,n,cx,cy}=windowAt(lat,lon,r,1280,600,.55);
  assert(x<cx&&y<cy&&x+w>cx&&y+h>cy);
  assert(Math.abs(Math.atan(Math.sinh(Math.PI*(1-2*cy/n)))*180/Math.PI-lat)<1e-8);
  assert(Math.abs((cx/n-.5)*360-lon)<1e-8);
 }
}
console.log('North projection, course validity and Mercator imagery checks passed.');
const math=await readFile(new URL('../tracker/deck/attitude.js',import.meta.url),'utf8');
const {iconPose,iconCamera,compassPose}=new Function(math+';return Attitude')();
const frame=new Function('const rad=Math.PI/180;'+src+';return vehicleFrame')();
for(const [axis,scale,course] of [[71,.4,101.9],[31,.46,103],[82,null,110],[51,null,110]]){
 const guess=iconPose(axis,scale,course);
 const [x,y,z]=iconCamera();
 const nose=guess.nose;
 assert(Math.abs(dot(nose,nose)-1)<1e-9);
 const projected=Math.atan2(dot(nose,x),dot(nose,y))*180/Math.PI;
 assert(Math.abs(projected-axis)<1e-8);
 const modelFrame=frame(guess.bearing,90-guess.pitch,.82);
 assert(nose.every((v,i)=>Math.abs(v-modelFrame[i][2])<1e-9));
 if(scale)assert(Math.abs(Math.hypot(dot(nose,x),dot(nose,y))-scale)<1e-9);
 assert(Math.abs(dot(z,nose))<1);
}
assert.equal(iconPose(30,null,null),null);
console.log('3D camera, independent north frame, shortened icons and reprojection passed.');
// Flight 15 T+39. The map must project the very same body axis as a
// small displacement along the local tangent, with positive screen-up.
const F=Function(globe.split('const Globe=')[0]+';return FlightView')();
const pose=Function('function paint(){}const rad=Math.PI/180;'+src+`
 const view={scope:'A'},mode=0,axis=20.7;
 reference({horizontal:80,bearing:108.4},'A');
 return attitude('A');`)($=>({}));
assert(Math.abs(pose.pitch-69.3)<1e-7);
const rad=Math.PI/180,lat=25.9944,lon=-97.1529;
const at=F.frame(lat,lon);
const body=frame(pose.bearing,90-pose.pitch,.74);
for(const angle of [0,.9,1.1])for(const rotation of [0,.6,-1.9,3.14]){
 const view=F.frame(lat,lon,angle,rotation),basis=F.modelBasis(lat,lon,view);
 const projected=view.map((_,i)=>basis.reduce((sum,v,j)=>sum+v[i]*body[j][2],0));
 const b=pose.bearing*rad,p=pose.pitch*rad;
 const enu=[Math.sin(b)*Math.cos(p),Math.cos(b)*Math.cos(p),Math.sin(p)];
 const axis=[0,1,2].map(i=>enu.reduce((s,n,j)=>s+n*at[j][i],0));
 assert(projected.every((v,i)=>Math.abs(v-F.dot(view[i],axis))<1e-10));
 if(angle===1.1&&rotation===0)assert(projected[0]>0&&projected[1]>0);
}
console.log('T+39 stack nose agrees with the local ascent vector at all tested camera angles.');
// Reproject the actual camera basis, including both sides of the hull.
const aligned=Function('Attitude','const rad=Math.PI/180;'+src+`
 return (scope,bearing,angle,side)=>{
  face=side;
  const f=alignedFrame(scope,bearing,angle);
  return Attitude.iconCamera().map(v=>toBody(f,v));
 }`)({iconCamera});
const observed=iconPose(-99,null,91.8);
for(const side of [52,-52,0]){
 const [right,up,eye]=aligned('S',observed.bearing,90-observed.pitch,side);
 assert(Math.abs(Math.atan2(right[2],up[2])/rad+99)<1e-7);
 assert(eye[1]>.5&&Math.abs(Math.atan2(eye[0],eye[1])/rad-side)<1e-7);
}
const launch=aligned('A',110,0);
for(const bearing of [0,110,290,359]){
 const tilted=aligned('A',bearing,.15);
 assert(tilted.every((v,i)=>dot(v,launch[i])>.99999),'Stack flipped near vertical');
 const original=frame(bearing,.15,.74);
 assert(tilted.every((v,i)=>Math.abs(v[2]-toBodyZ(original,iconCamera()[i]))<1e-8));
}
function toBodyZ(f,v){return dot(f.map(row=>row[2]),v)}
// Sweep the complete compass. Traveling toward screen north or south
// must not tip the 3D model upright or invert the engine end.
for(let b=0;b<360;b++){
 const axis=[Math.sin(b*rad),Math.cos(b*rad),0], [x,y]=iconCamera();
 const screen=Math.atan2(dot(axis,x),dot(axis,y))/rad;
 const guess=compassPose(screen);
 assert(guess.level&&guess.pitch===0);
 assert(dot(guess.nose,axis)>.99999999);
}
const shieldFrame=Function('Attitude','const rad=Math.PI/180;function paint(){}'+src+`
 return (bearing,pitch,track,h,side=null)=>{
  face=side;
  reference(track,'S',true,h);
  const f=alignedFrame('S',bearing,90-pitch);
  return {shield:f.map(v=>-v[1]),nose:f.map(v=>v[2])};
 }`)({iconCamera});
for(const bearing of [32,95,180,278]){
 const velocity={bearing,horizontal:4600,vz:-150};
 const flow=[4600*Math.sin(bearing*rad),4600*Math.cos(bearing*rad),-150];
 const {shield,nose}=shieldFrame(bearing-20,35,velocity,63000);
 const intoWind=flow.map((x,i)=>x-nose[i]*dot(flow,nose));
 assert(dot(shield,intoWind)/Math.hypot(...intoWind)>.99999);
 const belly=shieldFrame(bearing,0,velocity,9000);
 assert(belly.shield[2]<-.99999);
 const flip=shieldFrame(bearing,89.9,velocity,300);
 const upright=shieldFrame(bearing,90,velocity,106);
 assert(dot(flip.shield,upright.shield)>.99999);
}
// Flight 15 at T+22:26:48. A bright hull and intermittent loss of
// the optical roll cue must give the same attitude in entry.
const track26={bearing:115.5,horizontal:2601.1,vz:-76.4};
for(const side of [0,85,-85,160,null]){
 const level=shieldFrame(62.3,0,track26,42700,side);
 assert(level.shield[2]<-.99999);
 assert(dot(level.nose,level.shield)**2<1e-12);
 const nose=level.nose;
 assert(Math.abs(Math.atan2(nose[0],nose[1])/rad-62.3)<1e-7);
 const pitched=shieldFrame(62.3,35,track26,42700,side);
 const flow=[Math.sin(115.5*rad),Math.cos(115.5*rad),-76.4/2601.1];
 const wind=flow.map((x,i)=>x-pitched.nose[i]*dot(flow,pitched.nose));
 assert(dot(wind,pitched.shield)/Math.hypot(...wind)>.99999);
}
console.log('Entry airflow, belly-down approach and continuous roll through landing flip verified.');

// A diagonal axis can be level. Compare its predicted foreshortening
// against the full 3D camera for all compass bearings.
const {entryPose,levelLength}=Function(math+';return Attitude')();
const [camX,camY]=iconCamera();
for(let b=0;b<360;b++){
 const n=[Math.sin(b*rad),Math.cos(b*rad),0];
 const axis=Math.atan2(dot(n,camX),dot(n,camY))/rad;
 assert(Math.abs(levelLength(axis)-Math.hypot(dot(n,camX),dot(n,camY)))<1e-10);
}
// Measured score pairs from repeated registrations of the supplied crop.
// A steep prior must not choose the other depth if the level fit is as good.
for(const [a,len,fit,loss] of [[31,.46,.837,.002],[33,.56,.835,.023],[29,.56,.837,-.004],[31,.62,.835,-.006]]){
 const hull={solid:true,scale:len,score:fit+loss,level:{score:fit,length:levelLength(a)}};
 for(const bearing of [0,165,330,null])for(const sign of [a,a-180]){
  const p=entryPose(sign,len,bearing,40,null,hull);
  assert(p.levelFit&&!p.endsKnown);
  assert.equal(p.pitch,0);assert.equal(p.nose[2],0);
  assert(Math.abs(Math.atan2(dot(p.nose,camX),dot(p.nose,camY))/rad-sign)<1e-8);
 }
}
for(const [a,len,level] of [[71,.4,.746],[0,.95,.79]]){
 const p=entryPose(a,len,155,40,null,{solid:true,scale:len,score:.832,level:{score:level,length:levelLength(a)}});
 assert(!p.levelFit&&p.pitch>15);
}
console.log('Level compass fits retained across opposite ends, diagonal axes and variable GPS courses. Pitched entry and flip remain distinct.');
