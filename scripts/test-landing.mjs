import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
const [math,hud,masks,model,render,consoleJS,raw,plan]=await Promise.all([
 'attitude.js','hud.js','glyphs.json','model.js','render.js','console.js','../data/flight15.json','forecast.js',
].map(file=>readFile(new URL('../tracker/deck/'+file,import.meta.url),'utf8')));
const {Attitude:A,HUD}=Function(math+hud.replace('__DIGITS__',()=>masks)+';return {Attitude,HUD}')();
const frame=Function('Attitude','const rad=Math.PI/180;'+render.split('const shaderV')[0]+
 model.slice(model.indexOf('let course='),model.indexOf('function compass()'))+
 `return p=>{space=p;return alignedFrame('S',p.bearing,90-p.pitch)}`)(A);
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const [right,up]=A.iconCamera();
let previous=null,opening=90;
for(let i=0;i<=630;i++){
 const t=81129+i/30,fall=A.landing(500,t),p=fall.space;
 const basis=frame(p),nose=basis.map(v=>v[2]);
 const projected=Math.atan2(dot(nose,right),dot(nose,up))*180/Math.PI;
 assert(Math.abs(projected-p.angle)<1e-6,'Projection at '+t);
 assert(fall.arms>=0&&fall.arms<=opening+1e-8);opening=fall.arms;
 if(previous)for(let k=0;k<3;k++)
  assert(dot(basis[k],previous[k])>.995,'Discontinuous roll through vertical at '+t);
 previous=basis;
}
assert.equal(A.landing(5200,81129),null);
assert(A.landing(1000,81130).space.pitch<4);
assert(A.landing(680,81134).space.pitch>45);
assert(A.landing(480,81137).space.lean<0);
assert(A.landing(180,81144).space.lean>0);
assert.equal(A.landing(145,81146).arms,0);
assert.equal(A.landing(105,81148).space.pitch,90);
assert.equal(A.catchTime,81147.2);
assert(A.landing(1000).space.pitch<4);
assert(A.landing(420).space.lean<0);
assert(A.landing(200).arms<40);
const q={clock:{small:false},seconds:81139,alt:.3,fields:[null,{x:319,y:989}]};
const a=new Uint8Array(1920*1080);
assert.equal(HUD.tower(a,q),null);
function arms(deg,both=true){
 a.fill(15);
 const s=Math.sin(deg*Math.PI/180),c=Math.cos(deg*Math.PI/180);
 for(let y=930;y<=1050;y++)for(let x=75;x<=235;x++){
  if(!both&&x<155)continue;
  const u=Math.abs(x-155)-10,v=1018-y,d=u*s+v*c;
  if(Math.abs(u*c-v*s-19)<7&&d>11&&d<67)a[y*1920+x]=85;
 }
}
for(const deg of [0,6,12,25,33,48]){
 arms(deg);const reading=HUD.tower(a,q);
 assert(reading&&Math.abs(reading.angle-deg)<=4,JSON.stringify({deg,reading}));
}
arms(0);assert(!HUD.tower(a,q).circle);
const mark=(dx,dy)=>{a[(976+dy)*1920+155+dx]=125};
for(const sign of [-1,1])for(let y=-20;y<=20;y++)mark(17*sign,y);
assert(!HUD.tower(a,q).circle,'Bright rails alone are not a catch');
for(let i=0;i<20;i++){
 const r=i*Math.PI/10;mark(Math.round(16*Math.cos(r)),Math.round(16*Math.sin(r)));
}
assert(HUD.tower(a,q).circle);
// A dim, slightly misregistered inner ring still counts.
arms(1);
for(let i=0;i<20;i++){
 const r=i*Math.PI/10;
 for(let j=-1;j<=1;j++)for(let k=-1;k<=1;k++)a[(979+j+Math.round(16*Math.sin(r)))*1920+153+k+Math.round(16*Math.cos(r))]=38;
}
assert(HUD.tower(a,q).circle);
arms(36,false);assert.equal(HUD.tower(a,q),null);
arms(36);
for(const change of [{seconds:125},{dual:true},{right:true},{alt:80},{fields:[{},q.fields[1]]}]){
 assert.equal(HUD.tower(a,{...q,...change}),null);
}
// A low-contrast cylindrical highlight with a dark interior. Vary the
// actual input independently of the clock, altitude and arm positions.
for(const tilt of [-17,-4,0,6,18]){
 a.fill(24);
 const rad=tilt*Math.PI/180;
 for(let y=-53;y<=53;y++)for(let x=-50;x<=50;x++){
  const u=x*Math.cos(rad)+y*Math.sin(rad);
  if(Math.abs(u-5)<7)a[(989+y)*1920+1599+x]=76-Math.round(4*Math.abs(u-5));
 }
 const sample={...q,icon:{x:1599,y:989}};
 const angle=HUD.orientation(a,sample);
 assert(Number.isFinite(angle)&&Math.abs(angle-tilt)<4);
 const measured=A.tracker().update(sample,'S',angle,'Webcast icon').pose;
 assert(measured.measured&&measured.space.landing);
}
a.fill(0);
assert.equal(HUD.orientation(a,{...q,icon:{x:1599,y:989}}),null);
// A bright, shortened diagonal silhouette above the flip, partially
// overlaid by the player controls. It must not clip to -32 degrees.
a.fill(12);
for(let y=-35;y<=35;y++)for(let x=-70;x<=70;x++){
 if(Math.abs(x-y)<11&&Math.abs(x+y)<35||y===32)a[(989+y)*1920+1599+x]=210;
}
const diagonal={...q,seconds:81094,alt:4.8,icon:{x:1599,y:989}};
const angle=HUD.orientation(a,diagonal);
assert(angle>125&&angle<145);
assert(A.landingPose(angle).pitch<5);
const original=JSON.parse(raw);
const load=Function('fetch','Attitude','plan','launchPad','gpsSec',math.slice(math.indexOf('function recordedShip('))+
 consoleJS.slice(consoleJS.indexOf('async function loadRecording('),consoleJS.indexOf("async function replayStart()"))+
 `let recording=[],replay;return async()=>{await loadRecording();return [recording,plan.build(recording,plan.nominal),recordedShip]}`);
const Plan=Function('launchPad','gpsSec',plan.split('let forecastRows')[0]+';return Plan16')({lat:26,lon:-97,alt:93},0);
const [replay,prediction,sample]=await load(async()=>({json:async()=>original}),A,Plan,null,0)();
assert.deepEqual(original,JSON.parse(raw));
assert(Math.abs(A.towerCenter(sample(replay,81144,0).alt)-149)<1);
assert(Math.abs(A.towerCenter(105.1)+38.917-52.1/2-A.railHeight)<.01);
for(let h=106;h<=302;h++)assert(A.towerCenter(h)>=A.towerCenter(h-1));
for(const [data,end] of [[replay,A.catchTime],[prediction,81129]]){
 for(let t=end-55;t<=end;t+=.125){
  const p=sample(data,t,0);
  assert(p&&p.alt>=105.09&&p.velocity.vz<=.001,'Descent at '+t);
 }
 assert.equal(sample(data,end+.5,0).alt,105.1);
 assert(sample(data,end-1,0).alt>105.1);
}
console.log('Ship flip, lean, arm angles, sensor rejection, 3D continuity and replay timing passed.');

// Optional local recording check. No video or screen content is bundled.
if(process.argv[2]){
 const ff=spawn('ffmpeg',['-v','error','-i',process.argv[2],'-t','67.5','-vf',
  'fps=4,crop=910:512:99:0:exact=1,scale=1920:1080:flags=bilinear,crop=1920:188:0:892',
  '-f','rawvideo','-pix_fmt','gray','-'],{stdio:['ignore','pipe','inherit']});
 const done=once(ff,'close'),start=892*1920,tracker=A.tracker();
 let cursor=start,count=0,prev=null;
 for await(const chunk of ff.stdout){
  for(let i=0;i<chunk.length;){
   const n=chunk.copy(a,cursor,i);i+=n;cursor+=n;
   if(cursor!==a.length)continue;
   cursor=start;
   const q=HUD.read(a);
   assert(q?.arms&&q.seconds>81099,'No tower at '+count);
   const angle=HUD.orientation(a,q);
   const {pose,held}=tracker.update(q,'S',angle,'Webcast icon');
   assert(pose?.measured&&pose.space?.landing&&!held,'Missed pose at '+count);
   if(prev!=null)assert(Math.abs(angle-prev)<20,'Axis flipped at '+count);
   assert.equal(q.arms.circle,count>=179,'White ring at clip time '+count/4);
   if(q.seconds<=81138)assert(q.arms.angle>=43);
   if(q.seconds>=81146)assert(q.arms.angle<=2);
   prev=angle;count++;
  }
 }
 assert.equal((await done)[0],0);
 assert.equal(count,270);
 console.log('Motion and arms matched on all '+count+' samples of the Flight 15 clip.');
}

// Use the actual tower asset. The arm in front of the ship must change
// with the camera heading and the indicated opening.
const [tower,globe,mesh]=await Promise.all(['tower.js','globe.js','pad2.gz'].map(file=>
 readFile(new URL('../tracker/deck/'+file,import.meta.url),file.endsWith('.gz')?null:'utf8')));
const F=Function(globe.split('const Globe=')[0]+';return FlightView')();
const raster=Function(tower.slice(tower.indexOf(' function raster('),tower.indexOf(' let data,worker'))+';return raster')();
const bytes=(await import('node:zlib')).gunzipSync(mesh);
const buffer=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
const sampleArm=(angle,heading)=>{
 const basis=F.modelBasis(26,-97,F.frame(26,-97,66*Math.PI/180,heading));
 const result=raster(buffer,{basis,ppm:2,open:angle*Math.PI/180,level:A.railHeight-10-.57,service:-1.5,coarse:false,splitArms:true});
 assert(result.front);
 const {x,y,width,height,rgba}=result.front;
 let pixels=0;
 for(let j=0;j<height;j++)for(let i=0;i<width;i++){
  const p=(j*width+i)*4;
  if(!rgba[p+3])continue;
  const k=((y+j)*result.width+x+i)*4;
  assert.equal(rgba[p],result.rgba[k]);
  if(Math.abs(x+i-result.width/2)<=9)pixels++;
 }
 return {pixels,rgba};
};
const closed=sampleArm(0,0),open=sampleArm(48,0),reverse=sampleArm(0,Math.PI);
assert(closed.pixels>0&&reverse.pixels>0);
assert.notDeepEqual(closed.rgba,open.rgba);assert.notDeepEqual(closed.rgba,reverse.rgba);
console.log('Open, closed and reversed views of the actual tower mesh verified.');

// Inspect each arm in isolation from above, with the vehicle at the origin.
for(const group of [4,5]){
 const triangles=[Buffer.alloc(4)];
 let pos=0;
 for(let batch=0;batch<2;batch++){
  const count=bytes.readUInt32LE(pos);pos+=4;
  for(let i=0;i<count;i++,pos+=22)if(bytes[pos+21]===group)triangles.push(bytes.subarray(pos,pos+22));
 }
 const arm=Buffer.concat(triangles);
 arm.writeUInt32LE(triangles.length-1);
 const c=Math.cos(-1.04),s=Math.sin(-1.04),basis=[[c,-s,0],[s,c,0],[0,0,1]];
 for(let angle=0;angle<=48;angle+=4){
  const {rgba,width,height}=raster(arm.buffer.slice(arm.byteOffset,arm.byteOffset+arm.length),
   {basis,ppm:4,open:angle*Math.PI/180,level:124,service:0,coarse:true});
  const hit=(x,y)=>rgba[4*((height/2-y)*width+width/2+x)+3];
  assert(hit(0,-58)||hit(-1,-58)||hit(1,-58)||hit(0,-57)||hit(0,-59),'shared pivot within one pixel at '+angle);
  if(!angle)for(const y of [0,40])assert(hit(group===4?-27:27,y),'parallel rails');
  for(let x=-18;x<=18;x++)for(let y=-18;y<=18;y++)
   if(x*x+y*y<18*18)assert(!hit(x,y),'vehicle clearance at '+angle);
 }
}
