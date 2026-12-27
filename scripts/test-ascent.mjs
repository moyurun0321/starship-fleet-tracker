import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const [fusion,math,archive,globe]=await Promise.all(['deck/fusion.js','deck/attitude.js','data/flight15.json','deck/globe.js'].map(n=>readFile(new URL('../tracker/'+n,import.meta.url),'utf8')));
const {Fusion,recordedShip}=Function('finite',math+fusion+';return {Fusion,recordedShip}')(Number.isFinite);
const rows=JSON.parse(archive).rows.map(([met,alt,lat,lon])=>({met,alt,lat,lon}));
const fix=t=>recordedShip(rows,t);
const pad=fix(0);
const e=Fusion.ascent();
const frame=(seconds,speed,alt,path=30,bearing=90)=>({right:true,seconds,hasDecimal:true,
 fused:{A:{s:speed*3.6,h:alt,hs:'Webcast',ss:'Webcast',fit:{path,bearing}}}});
// A 30 degree climb at 100 m/s adds 50 m in one second, not 100 m.
const start={lat:0,lon:179.9999,alt:100,reference:'Live ship GPS',fixMet:10};
e.update(frame(10,100,.1),start,0,'auto',pad);
let v=e.update(frame(11,100,.2),null,1,'auto',pad);
assert(Math.abs(v.alt-150)<1e-7);
assert(Math.abs(v.lat)<1e-9&&v.lon<0);
const east=(v.lon+360-start.lon)*Math.PI/180*(6371000+125);
assert(Math.abs(east-50*Math.sqrt(3))<1e-5);
assert.equal(e.update(frame(11,100,.2),null,1.25,'auto',pad),v);
assert.equal(e.update(frame(12,100,.2),{...start,fixMet:12,alt:210},2,'auto',pad),null);
assert.equal(e.update(frame(13,100,.3),null,3,'auto',pad).alt,260);
assert.equal(e.update(frame(19,100,.3),null,9,'auto',pad),null);
assert.equal(e.update(frame(11,100,.3),null,1,'auto',pad),null);
assert.equal(e.update({...frame(12,100,.3),dual:true},null,2,'auto',pad),null);
assert.equal(e.update(frame(13,100,.3),null,3,'auto',pad),null);
e.reset();
e.update(frame(8,20,.1,90),null,8,'off',pad);
const quarter=e.update(frame(8,22,.1,90),null,8.25,'off',pad);
assert.equal(quarter.alt,105.25);
assert.equal(e.update(frame(8,24,9.9,90),null,8.5,'off',pad).alt,111);
assert.equal(e.update(frame(9,25,.1,90),null,9,'f15',pad),null);
e.reset();
// Readouts sampled from the linked Flight 15 screen recording. Interpolate
// speed for a synthetic 4 Hz feed, keeping the altitude gauge quantized.
const samples=[[7,73,.1],[11,123,.2],[14,180,.3],[17,234,.4],[20,291,.6],[23,355,.8],
 [26,416,1.1],[29,481,1.4],[32,548,1.8],[35,627,2.3],[38,703,2.8],[41,782,3.3]];
const points=[];
for(let clock=7;clock<=41;clock+=.25){
 const i=Math.max(1,samples.findIndex(([t])=>t>=clock));
 const [a,s,h]=samples[i-1],[b,w,k]=samples[i];
 const f=(clock-a)/(b-a),t=Math.floor(clock);
 const q={seconds:t,hasDecimal:true,right:true,stage:'A',speed:s+(w-s)*f,
  alt:Math.round((h+(k-h)*f)*10)/10,fields:[null,null,{quality:1},{quality:1}]};
 const p=fix(t);
 q.fused={A:Fusion.select(q,'A',p)};
 const point=e.update(q,p,clock,'f15',pad,fix);
 if(!point)continue;
 const prev=points.at(-1);
 if(prev){
  assert(point.alt>prev.alt&&point.alt-prev.alt<60);
  assert(point.lon>prev.lon&&point.lat<prev.lat);
 }
 assert(Math.abs(point.alt-q.alt*1000)<125);
 assert(Math.abs(Math.hypot(point.fit.vz,point.fit.horizontal)-q.speed/3.6)<1e-6);
 points.push(point);
}
assert.equal(points.length,136);
assert(points.at(-1).fit.horizontal>60);
console.log('Integrated samples:',points.length,'end altitude',points.at(-1).alt,'at 32.5 s',points.find(p=>p.time===32.5).alt);
const wrap=x=>(x+540)%360-180;
const camera=Function('wrap',globe.slice(globe.indexOf(' function launchFrames()'),globe.indexOf(' function fly('))+';return launchFrames()')(wrap);
const a={...start,ascentTime:10},b={...a,ascentTime:10.25,lon:-179.9999,alt:120};
camera.add(a,1000);camera.add(b,1250);
assert.equal(camera.at(1375).alt,110);
assert(Math.abs(Math.abs(camera.at(1375).lon)-180)<1e-6);
assert.equal(camera.at(1800).alt,120);
camera.add(a,2100);assert.equal(camera.at(2100),a);
camera.add(null,2300);assert.equal(camera.at(2400),null);
console.log('Vertical/horizontal decomposition, sub-second timing, raw fix, bad OCR, pause, seek, source switch, separation and camera passed.');
// One sample per second transcribed from the supplied screen recording.
// The large speed changes and repeated HUD ticks must use media time.
const clip=[
 [7,61,.1],[7,73,.1],[8,91,.1],[9,109,.2],[11,123,.2],[12,141,.2],[13,160,.2],
 [14,180,.3],[15,198,.3],[16,213,.4],[17,234,.4],[18,255,.5],[19,275,.5],[20,291,.6],
 [21,312,.7],[22,333,.8],[23,355,.8],[24,372,.9],[25,394,1],[26,416,1.1],[27,439,1.2],
 [28,457,1.3],[29,481,1.4],[30,504,1.6],[31,530,1.7],[32,548,1.8],[33,574,2],[34,600,2.1],
 [35,627,2.3],[36,647,2.4],[37,675,2.6],[38,703,2.8],[39,730,3],[40,760,3.2],[41,782,3.3]
];
e.reset();
const readouts=clip.map(([seconds,speed,alt],i)=>{
 const q={seconds,speed,alt,hasDecimal:true,right:true,stage:'A',fields:[null,null,{quality:1},{quality:1}]};
 const p=fix(seconds);
 q.fused={A:Fusion.select(q,'A',p)};
 return e.update(q,p,i+.5,'f15',pad,fix);
});
assert.equal(readouts[0],null);
for(let i=1;i<clip.length;i++){
 const a=readouts[i];
 assert(a&&Math.abs(a.alt-clip[i][2]*1000)<100);
 if(i>1)assert(a.alt>readouts[i-1].alt);
}
const err=xs=>xs.slice(1).map((v,i)=>i===0?0:Math.abs(v-xs[i]-(readouts[i].fit.vz+readouts[i+1].fit.vz)*.5));
const mean=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;
const rawSteps=err(clip.map(q=>1000*q[2])).slice(1,19);
const smoothSteps=err(readouts.map(p=>p?.alt)).slice(1,19);
assert(mean(smoothSteps)<mean(rawSteps));
console.log('Clip step discrepancy against integrated vertical speed (m):',mean(rawSteps),mean(smoothSteps));
// Receive a late first fix and a correction during the animation, then
// change vehicle or seek. A visual correction must not move a raw fix.
const ship=(t,alt)=>({ascentTime:t,id:'ship43',lat:26,lon:-97,alt,speed:130});
const measured=ship(29.5,1908);
camera.add(ship(-10.6,93),5000,'live');
camera.add(measured,45000,'live');
assert.equal(camera.at(45000).alt,93);
const halfway=camera.at(45725);
assert(halfway.alt>93&&halfway.alt<1908);
camera.add(ship(30.5,2040),45725,'live');
assert.equal(camera.at(45725).alt,halfway.alt);
assert.equal(camera.at(47000).alt,2040);
assert.equal(measured.alt,1908);
camera.add(ship(31,2050),47000,'live');
camera.add({...ship(31.1,750),id:'booster23'},47030,'live');
assert.equal(camera.at(47030).alt,750);
camera.add(ship(40,3000),48000,'replay',10);
camera.add(ship(40.65,3100),48065,'replay',10);
assert.equal(camera.at(48097.5).alt,3050);
camera.add(ship(1000,250000),48100,'replay',10);
assert.equal(camera.at(48100).alt,250000);
// Entry must keep moving across repeated integer HUD seconds, irregular
// reads and a pause. Use real return fixes without changing their times.
const archiveAt=t=>({...fix(t),id:'ship42'});
let prior;
for(const ms of [0,240,485,705,967,1203,1454,1701,1956,2180]){
 const t=80921+Math.floor(ms/1000),ref=archiveAt(t);
 const frame=Fusion.entryFrame(t,ms/1000,prior,ref,{hs:'Webcast',dp:1,h:Math.round(archiveAt(80921+ms/1000).alt/100)/10},archiveAt);
 assert(Math.abs(frame.time-80921-ms/1000)<1e-7);
 if(prior)assert(frame.lat<prior.lat&&frame.alt<prior.alt);
 assert.equal(ref.met,t);
 prior=frame;
}
assert.equal(Fusion.entryFrame(80923,2.18,prior,archiveAt(80923),null,archiveAt),prior);
assert.equal(Fusion.entryFrame(80880,1,prior,archiveAt(80880),null,archiveAt).time,80880);
assert.equal(Fusion.entryFrame(80923,null,prior,archiveAt(80923),null,archiveAt),null);
for(const [mode,gaps,lag] of [['cast',[240,325,230,305],450],['live',[750,1250],1350],['replay',[65,97,57,78],135]]){
 camera.add(null,0);
 let next=0,i=0,lastAlt;
 for(let ms=0;ms<=lag*5;ms+=5){
  while(next<=ms){
   const t=80921+next/1000;
   camera.add({...ship(t,32000-next/10),frameTimed:mode==='cast'},next,mode,1,true);
   if(mode==='live')camera.add(ship(t,32000-next/10),next+50,mode,1,true);
   next+=gaps[i++%gaps.length];
  }
  const h=camera.at(ms).alt;
  if(ms>=lag+5)assert(Math.abs(lastAlt-h-.5)<1e-7,mode+' stalled at '+ms);
  lastAlt=h;
 }
 assert.equal(camera.at(next+lag).alt,camera.at(next+lag+500).alt);
 camera.add(ship(80400,48000),next,mode,1,true);
 assert.equal(camera.at(next).alt,48000);
}
console.log('Continuous entry under irregular webcast, live and replay updates, pause and seek passed.');
