import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source = name => readFile(new URL('../tracker/deck/'+name, import.meta.url), 'utf8');
const [math,reader,masks]=await Promise.all(['attitude.js','hud.js','glyphs.json'].map(source));
const {Attitude,HUD}=new Function(math+reader.replace('__DIGITS__',()=>masks)+';return {Attitude,HUD}')();

const q=Attitude.tracker();
assert.equal(q.update({seconds:1},'A',null).pose.angle,0);
assert.equal(q.update({seconds:12},'A',12,'Webcast icon').pose.angle,12);
const held=q.update({seconds:13,dual:true},'S',null);
assert.equal(held.pose.angle,12);
assert.equal(held.held,true);
q.clear();
let r;
const sample=t=>({seconds:t,dual:true,speed:3600,alt:t*.5,rs:7200,rh:79-t*.5,hasDecimal:true,rhDecimal:true});
for(let t=30;t<=46;t++)r=q.update(sample(t),'B',null);
assert(Math.abs(r.fit.path-30)<1e-6);
assert(Math.abs(r.fit.horizontal-Math.sqrt(750000))<1e-6);
const ship=q.update(sample(46),'S',null);
assert(Math.abs(ship.fit.path+14.477512)<1e-5);
assert.equal(ship.pose,null,'Do not point the nose down from descent speed alone');
assert.equal(q.update({seconds:47},'S',-87,'Webcast icon').pose.angle,-87);
const after=q.update({seconds:111},'S',null);
assert.equal(after.fit,null);
assert.equal(after.held,true);
assert.equal(after.pose.angle,-87);
assert.equal(q.previous('B').angle,60);
const impossible=Array.from({length:8},(_,t)=>({t,v:500,h:1000*t,res:100}));
assert.equal(Attitude.estimate(impossible),null);
const a=new Uint8Array(1920*1080);
assert.equal(HUD.read(a),null);
assert.equal(HUD.orientation(a,{icon:{x:1598,y:988}}),null);
assert.equal(HUD.orientation(a,{icon:null}),null);
// Synthetic tiny flight number masks at the reference label location.
const glyphs=JSON.parse(masks);
// Both clock layouts must read the held time directly, even on the
// first frame. A bright disk alone never counts as a pause symbol.
for(const small of [true,false]){
 const buf=new Uint8Array(a.length),cx=small?44:850,cy=small?81:988,r=small?13:18;
 const offsets=small?[35,56,90,111,145,166]:[41,70,117,146,192,221];
 offsets.forEach((offset,i)=>{
  const glyph=glyphs.clock[+'002054'[i]],step=small?1.42:2;
  for(let j=0;j<19;j++)for(let k=0;k<14;k++){
   const p=Math.floor(cy+(j-9)*step)*1920+Math.floor(cx+offset+(k-6.5)*step);
   buf[p]=buf[p+1]=buf[p+1920]=buf[p+1921]=parseInt(glyph[j*14+k],16)*17;
  }
 });
 for(const paused of [false,true]){
  for(let y=-r;y<=r;y++)for(let x=-r;x<=r;x++){
   const bar=Math.abs(x)>=r*.12&&Math.abs(x)<r*.4&&Math.abs(y)<r*.48;
   if(x*x+y*y<r*r)buf[(cy+y)*1920+cx+x]=paused&&bar?0:248;
  }
  const result=HUD.read(buf);
  if(paused){
   assert.equal(result.seconds,-1254);assert(result.clock.paused);
  }else assert(!result?.clock?.paused);
 }
}
function drawMask(a,hex,w,x,y){
 const h=hex.length/w,left=x-(w-1),top=y-(h-1);
 for(let j=0;j<h;j++)for(let i=0;i<w;i++){
  const p=(top+j*2)*1920+left+i*2,v=parseInt(hex[j*w+i],16)*17;
  a[p]=a[p+1]=a[p+1920]=a[p+1921]=v;
 }
}
for(const glyph of [...glyphs.flightSix,glyphs.flightFive]){
 const b=new Uint8Array(1920*1080),clock={x:850,y:988};
 drawMask(b,glyphs.flightLabel,76,948,1021);
 drawMask(b,glyphs.flightOne,5,1025,1021);
 drawMask(b,glyph,6,1035,1021);
 assert.equal(HUD.flightNumber(b,clock),glyph===glyphs.flightFive?15:16);
}
console.log('Flight-path calculation, direction, signal loss, recovery and stage isolation passed.');

const {recordedShip,boosterTrack}=new Function(math+';return {recordedShip,boosterTrack}')();
const rows=JSON.parse(await source('../data/flight15.json')).rows.map(([met,alt,lat,lon])=>({met,alt,lat,lon}));
const track=boosterTrack(),flight=Attitude.tracker();
assert.equal(flight.update({seconds:-7,right:true},'A',-178,'Webcast icon').pose.angle,0);
assert.equal(Attitude.tracker().update({seconds:138,right:true},'A',-130,'Webcast icon').pose.angle,50);
assert.equal(Attitude.tracker().update({seconds:138,right:true},'A',-130,'Marked axis').pose.angle,-130);
assert.equal(recordedShip(rows,0).speed,0);
for(let t=0;t<=142;t++){
 const anchor=recordedShip(rows,t);
 const z={seconds:t,right:true,anchor,speed:anchor.speed*3.6,alt:Math.round(anchor.alt/100)/10,hasDecimal:true};
 z.result=flight.update(z,'A',t%2?Math.min(50,t*.4):Math.min(50,t*.4)-180,'Webcast icon');
 assert(Math.abs(z.result.pose.angle)<=90);
 const point=track.push(z);
 assert.equal(point.lat,anchor.lat);
 if(t===19)assert.equal(z.result.fit,null);
 if(t===138)assert(Math.abs(anchor.alt-55100)<500);
}
const base=track.points.at(-1);
for(let t=143;t<190;t++)track.push({seconds:t,dual:true,speed:null,alt:null,result:{}});
assert.equal(track.forecast().length,0);
assert.equal(track.points.at(-1),base);
for(let t=190;t<=207;t++){
 const z={seconds:t,dual:true,speed:1800,alt:89+.1*(t-190),hasDecimal:true,rs:7200,rh:null};
 z.result=flight.update(z,'S',null);
 track.push(z);
}
const booster=track.points.at(-1);
assert(booster.dual&&booster.bridged&&booster.alt===90700);
assert(booster.lon<recordedShip(rows,207).lon);
assert.equal(track.forecast().length,11);
assert.equal(track.points.find(p=>p.met===142).alt,base.alt);
assert(Math.abs(track.forecast()[0].lat-booster.lat)<1e-10);
console.log('Pad, reversal, recorded ascent, separation, independent booster reacquisition and forecast passed.');

const shell=await source('console.js');
const flow=shell.slice(shell.indexOf('function positionSource('),shell.indexOf('function boosterReadout('))+shell.slice(shell.indexOf('let optical,'),shell.indexOf('function setMode('));
const elements={},get=id=>elements[id]??={dataset:{},replaceChildren(){}};
get('gpsSource').value='f15';
const integration=new Function('recording','$',math+`
 const Cutoff={estimate:()=>null},finite=Number.isFinite,Model={split(){},follow(){},align(){}},Cast={linked:()=>false,stackPose(){}},
 Globe={update(v,a,route,others){if(!v)throw Error('Missing position');this.others=others}},
 chart=()=>{},clock=()=>{},rows=JSON.stringify,metric=()=>'',met=String,fmt=String,Option=class{};
 let chosen,trail,activeRoute,tab='flight',mode='live',state;
 function flag(x){state=x}
 function setMode(m){mode=m;renderCast()}
 function render(){renderCast()}
 `+flow+`
 return q=>{stageFrame(q);acceptOptical(q);return [state,separation,Globe.others?.length,chosen?.met]}
`)(rows,get);
for(let t=0;t<=160;t++){
 const dual=t>=143;
 const state=integration({seconds:t,dual,right:!dual,fields:[null,null,{}],speed:dual?null:0,alt:dual?null:0,result:{}});
 if(t===138)assert.deepEqual(state,['Estimated',null,0,138]);
 if(t===146)assert.deepEqual(state,['Ship track',143,0,146]);
 if(t===160)assert.deepEqual(state,['Ship track',143,0,160]);
}
console.log('Separation without booster GPS keeps ship positions and drops the projected stack.');

const cast=await source('cast.js');
const syncTest=new Function('$','last','tab',`
 const resolvedSource=()=>$('gpsSource').value;
 let lock=true,signalLost=false,angle,lastTime=687,separation=null;
 const latestShip={met:687,velocity:{bearing:101.9,horizontal:7323}},latestBooster=null,matchedRecord=null;
 const Model={reference(v,key){$("testTrack").value=[v?.bearing,key]},split(){},align(a){angle=a}},motion={previous(){return null}};
 const selected=()=>last.stage,finite=Number.isFinite,fmt=(n,p=0)=>n?.toFixed(p),metric=(k,v)=>k+' '+v+' ',met=String,rows=JSON.stringify,Option=class{},chart=()=>{},flag=()=>{};
 ${cast.slice(cast.indexOf('function syncedRecord()'),cast.indexOf('function renderMatched('))}
 ${cast.slice(cast.indexOf('function mirror()'),cast.indexOf('function values('))}
 recordFrame(last);sync();return angle;
`);
const ui={};
const getUI=id=>ui[id]??={dataset:{},replaceChildren(){}};
getUI('gpsSource').value='auto';
const testFrame={seconds:687,stage:'S',right:false,speed:26373,alt:197,result:{pose:{angle:83,source:'Webcast icon'},fit:{path:1.4,vz:178.3,horizontal:7323}}};
for(const tab of ['webcast','flight','vehicle']){
 const angle=syncTest(getUI,testFrame,tab);
 assert.deepEqual(ui.testTrack.value,[101.9,"S"]);
 if(tab!=='vehicle')assert.equal(angle,83);
 assert.equal(ui.mission.textContent,'687');
 assert.equal(ui.timeCode.textContent,'687');
 assert.equal(ui.play.hidden,true);
}
assert.match(ui.metrics.innerHTML,/Altitude 197 Speed 26373/);
assert.match(ui.technical.innerHTML,/7° right/);
assert.match(ui.technical.innerHTML,/1.4°/);
assert.match(ui.technical.innerHTML,/"Heading":"101.9°"/);
assert.equal(ui.mission.textContent,'687');
console.log('T+11:27 model and webcast sidebar synchronization passed.');

const cameraFor=new Function('Attitude','finite','V',shell.slice(shell.indexOf('const launchPad='),shell.indexOf('let shipTrail='))+';return followCamera')(Attitude,Number.isFinite,(x,l,h)=>Math.max(l,Math.min(h,x)));
const globe=await source('globe.js');
const cameraScale=new Function('chase','d','const W=1180,H=788;'+globe.slice(globe.indexOf(' function viewFor'),globe.indexOf(' function fly('))+';return viewFor(chase.target,chase.t)') ;
for(const t of [81136.8,81148,81166.8,81170,81226.8]){
 const p=recordedShip(rows,t,0),camera=cameraFor(t,p,144,-88,'');
 assert(camera.returning&&camera.pitch>=70&&camera.pitch<=90);
 if(t>=81166.8)assert.equal(camera.pitch,90);
 assert(cameraScale(camera,Math.PI/180).span<900);
 if(t===81166.8)assert(Math.abs(p.alt-105.1)<1e-6);
}
assert(!cameraFor(1000,recordedShip(rows,1000,0),144,0,'').returning);
console.log('Ship 42 return framing, upright catch and stationary pose passed.');
// Reject an isolated half-turn without permanently locking out a real turn.
const continuity=Attitude.tracker();
const orbital=t=>({seconds:t,alt:251,right:false,face:-72});
const readAxis=(t,angle)=>continuity.update(orbital(t),'S',angle,'Webcast icon');
assert.equal(readAxis(73454,-109).pose.angle,-109);
assert.equal(readAxis(73454,71).held,true);
assert.equal(readAxis(73455,-109).pose.angle,-109);
assert.equal(readAxis(73455,71).held,true);
assert.equal(readAxis(73456,70).pose.angle,70);
assert.equal(readAxis(73457,null).pose.angle,70);

// An oblique screen axis may point below the horizon even with a positive
// physical pitch. Keep the resolved direction across the screen horizon.
const entry=Attitude.tracker();
const sampleEntry=(t,angle,resolved=true,method='Webcast icon')=>entry.update({
 seconds:t,postBurn:true,projectedAxis:true,axisScale:.55,alt:155,right:false,
 resolvedEnds:resolved,face:32},'S',angle,method);
const directed=sampleEntry(77800,112);
assert.equal(directed.pose.angle,112);
assert.equal(directed.pose.face,32);
assert.match(directed.pose.source,/hull/);
assert.equal(sampleEntry(77801,-68,false).pose.angle,112);
assert(sampleEntry(77801,-68).held);
assert(sampleEntry(77801,-68).held);
assert.equal(sampleEntry(77802,-68).pose.angle,-68);
assert.equal(sampleEntry(77803,133,false,'Marked axis').pose.angle,133);
assert.equal(sampleEntry(77807,null).pose,null);
const {entryPitch,entryPose,iconCamera}=Attitude;
assert.equal(entryPitch(170000,0),0);
assert.equal(entryPitch(105000,180),40);
assert.equal(entryPitch(15000,300),0);
assert.equal(entryPitch(1200,300)<5,true);assert.equal(entryPitch(105,300),90);
for(const a of [-151,-38,0,65,112]){
 const p=entryPose(a,.57,118,22,null);
 const [x,y]=iconCamera(),dot=v=>p.nose.reduce((sum,k,i)=>sum+k*v[i],0);
 assert(Math.abs(Math.atan2(dot(x),dot(y))*180/Math.PI-a)<1e-7);
 assert(Math.abs(Math.hypot(dot(x),dot(y))-.57)<1e-7);
}
console.log('Directed entry profile, ambiguous axis, duplicate read, manual override and 3D reprojection passed.');

// Split layout: the white booster icon is independent of the right-hand
// ship speed. Rotate the wider aft section through both screen hemispheres.
{
 const a=new Uint8Array(1920*1080);
 const q={dual:true,seconds:171,clock:{y:990},fields:[null,null,{x:1601},null]};
 function sampleAxis(deg,wide=true){
  const s=Math.sin(deg*Math.PI/180),c=Math.cos(deg*Math.PI/180);
  a.fill(25);
  for(let j=-54;j<=54;j++)for(let i=-54;i<=54;i++){
   const u=i*s-j*c,v=i*c+j*s;
   if(Math.abs(u)<47&&Math.abs(v)<(wide&&u<-12?8:6))a[(990+j)*1920+319+i]=220;
  }
  return HUD.boosterAxis(a,q);
 }
 for(const deg of [-165,-96,-55,0,42,83,160]){
  const b=sampleAxis(deg);
  assert(b?.known&&Math.abs(b.angle-deg)<2,JSON.stringify({deg,b}));
 }
 assert(!sampleAxis(90,false)?.known);
 assert.equal(HUD.boosterAxis(a,{...q,boosterArms:{angle:48}}),null);
 assert.equal(HUD.boosterAxis(a,{...q,dual:false}),null);
 a.fill(0);
 assert.equal(HUD.boosterAxis(a,q),null);
}

// A slight horizontal resize pushes the last clock pair outside the
// nominal template search. Keep the sign strong and decode all six digits.
for(const scale of [1,.98,1.02]){
 const b=new Uint8Array(1920*1080),x=861,y=985;
 drawMask(b,glyphs.sign,20,x,y);
 [40,69,116,145,191,220].forEach((dx,i)=>drawMask(b,glyphs.clock[+'222932'[i]],14,x+Math.round(scale*dx),y-1));
 const r=HUD.read(b);
 assert.equal(Math.abs(r?.seconds),80972);
}
console.log('Resized clock digits recovered without changing acceptance thresholds.');
