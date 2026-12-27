// Exercise the actual frame->clock->archive->sidebar->globe flow. Only the
// browser and frame pixels are mocked. Optional grayscale frames let us test OCR.
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {webcastMapSource} from './webcast-map.mjs';
const names=['../orbit.js','console.js','forecast.js','coast.js','booster.js','fusion.js','attitude.js','hud.js','glyphs.json','cast.js','../data/flight15.json','live-sky.js'];
const [orbit,shell,plan,coast,booster,fusion,math,hud,mask,cast,archive,liveSky]=await Promise.all(names.map(f=>readFile(new URL('../tracker/deck/'+f,import.meta.url),'utf8')));
const boxes=[],dots=[];
const noop=()=>{},ctx=new Proxy({
 clearRect(){boxes.length=dots.length=0},
 strokeRect(...args){boxes.push(args)},arc(...args){dots.push(args)}
},{get:(obj,key)=>obj[key]??noop});
const els={},$=k=>els[k]??=element();
function element(){
 const listeners={};
 return {value:'',textContent:'',innerHTML:'',dataset:{},classList:ctx,style:{},hidden:false,
 getContext:()=>ctx,add:noop,setAttribute:noop,getAttribute:()=>null,replaceChildren:noop,removeAttribute:noop,pause:noop,load:noop,
 addEventListener:(k,f)=>listeners[k]=f,dispatchEvent(e){listeners[e.type]?.();return this['on'+e.type]?.()}};
}
const document={getElementById:$,querySelectorAll:()=>[],querySelector:element,createElement:element};
$('gpsSource').value='auto';$('feedStage').value='auto';$('dragBeta').value='auto';$('orbits').value='1';
$('returnFallback').checked=true;
$('watch').hidden=true;$('player').clientWidth=900;$('player').clientHeight=505;
$('still').naturalWidth=1920;$('still').naturalHeight=1080;
let point,path,cursor,blue,gold,camera;
let relayPose,matched,finished,opened=[];
const WebcastRecording={async open(flight,opts){
 assert.equal(opts.pastOnly,true);
 opened.push(flight);
 if(flight===18)await new Promise(resolve=>{finished=resolve});
 const epoch=1800000000;
 return {flight,first:5000,last:5020,epoch,rows:[],dispose(){this.disposed=true},
  at(t){return t===5010?null:{flight,t,met:t,gps:epoch+t-315964782,lat:10,lon:12,alt:261000}}};
}};
const mocks={document,WebcastRecording,Community:{connected:noop,display(p){matched=p},latest:()=>null,contribute(q){relayPose=structuredClone(q.result.pose)}},Option:class{},Window:class{},window:ctx,ResizeObserver:class{observe(){}},Model:ctx,
 Globe:{update(...args){point=args[0];blue=args[1];gold=args[5];camera=args[6];path=args[7]},paint:noop},Observer:{liveMode:()=>false,update:noop},
 fetch:async url=>{assert.equal(url,'/flight15-replay.json');return Response.json(JSON.parse(archive))}};
const worldSource=await webcastMapSource();
const app=new Function(...Object.keys(mocks),[orbit,shell,plan,coast,booster,fusion,math,liveSky,hud.replace('__DIGITS__',()=>mask),worldSource,
 cast.replace('function frame(b,input){','function frame(b,input){return raw||new Uint8Array(1920*1080);').replace('return {sync,mirror,','return {run,hold,analyze,shipDivert,close,setStream(s){stream=s},get frameData(){return last},get count(){return log.length},sync,mirror,'),
 `let chartPoints=[];chart=(a,t,pos)=>{if(pos)capture(pos);if(t==='cast')chartPoints=a.slice()};
 tab='flight';let raw,synthetic,capture;const read=HUD.read;HUD.read=()=>synthetic?structuredClone(synthetic):read(raw);
 return {Cast,recordedShip,archiveDelay,missionUnix,Plan16,chartPoints:()=>chartPoints,
  setReplay(){mode='replay'},unloadArchive(){recording=[];replay=null},
  entryGPS(t,p){
   const fix={id:'ship43',name:'Ship 43',met:t,gps:Date.now()/1000-gpsSec,lat:p.lat,lon:p.lon,alt:p.alt,spd:p.speed};
   feed=[fix];historyFeed.ship43=[fix];report='';
  },
  profile(q,memory){return Fusion.climb(q,memory,launchPad,true)},
  history:()=>historyFeed,noGPS(){
   Cast.hold('Reset');clearOptical();resetAutoPlan();$('gpsSource').value='auto';$('feedStage').value='auto';
   feed=[];historyFeed=Object.create(null);report='No vehicles reported';
 },lateGPS(t){
   const b={id:'ship43',name:'Ship 43',met:t,gps:Date.now()/1000-gpsSec,lat:5,lon:10,alt:123000,spd:4500};
   feed=[b];historyFeed.ship43=[b];report='';
 },orbitGPS(t){
   const b={id:'ship43',name:'Ship 43',met:t,gps:Date.now()/1000-gpsSec,lat:-18,lon:132,alt:261000,spd:7336};
   feed=[b];historyFeed.ship43=[{...b,gps:b.gps-10,met:t-10,lon:131.334},b];report='';
 },live(){
   clearOptical();$('gpsSource').value='auto';$('feedStage').value='S';
   const now=Date.now()/1000-gpsSec;
   const a={id:'ship43',name:'Ship 43',met:195,gps:now-10,lat:0,lon:-90.18,alt:100000};
   const b={...a,met:205,gps:now,lon:-90};feed=[b];historyFeed.ship43=[a,b];
 },reacquire(){
   for(const id of ['ship43','booster23']){
    const b={...historyFeed[id].at(-1),gps:Date.now()/1000-gpsSec,met:247,lon:id==='ship43'?-89.2:-96.2};
    historyFeed[id].push(b);feed=feed.map(p=>p.id===id?b:p);
   }
 },booster(){
   const now=Date.now()/1000-gpsSec;
   const b={id:'booster23',name:'Booster 23',lat:25,lon:-96,met:205,alt:88000,gps:now};
   feed.push(b);historyFeed.booster23=[{...b,gps:now-30,met:175,lon:-95.87},b];
 },async testSender(frame){
  const orientation=HUD.orientation;
  try{HUD.orientation=()=>-96;Cast.setStream({getTracks:()=>[]});await this.frame(frame)}
  finally{HUD.orientation=orientation;Cast.setStream(null)}
 },attach(cb){capture=cb},start(frame){synthetic=frame;Cast.run($('still'),'image')},setPixels(a){raw=a},clock,
 startTimed(q,videoFrame){synthetic=q;Cast.run(videoFrame,'timed')},
 async frame(q){synthetic=q;Cast.analyze();Cast.analyze();await new Promise(r=>setTimeout(r,0))},
 async image(a){raw=a;synthetic=null;Cast.analyze();Cast.analyze();await new Promise(r=>setTimeout(r,0))}}`].join('\n;\n'))(...Object.values(mocks));
app.attach(v=>cursor=v);
const frame=(seconds,speed=114,alt=.2)=>({seconds,speed,alt,flight:15,right:true,dual:false,fields:[null,null,{quality:.95},{quality:.94}],hasDecimal:true});
app.start(frame(10));
await new Promise(r=>setTimeout(r,10));
assert.equal($('gpsSource').value,'auto');assert.equal(app.Cast.source(),'f15');assert.equal($('linkedMode').textContent,'Flight 15 synced');assert.equal($('syncPast').hidden,false);
assert.equal(app.missionUnix(),JSON.parse(archive).liftoffUnix+10);
assert.equal(point.id,'ship42');assert.equal(point.alt,200);
assert.equal(cursor.archiveTime,7);
assert.equal(blue.at(-1).met,10);assert.equal(blue.at(-1).alt,200);
assert.equal(cursor.alt,200);
await app.frame(frame(11,133,.3));
assert.equal(blue.filter(p=>p.met===11).length,1);
assert(point.alt>200&&point.alt<300);
assert.match($('metrics').innerHTML,/Velocity estimate/);
assert.match($('technical').innerHTML,/Raw webcast altitude/);
assert.equal(app.Cast.frameData.alt,.3);
assert.equal(app.Cast.frameData.fused.A.h*1000,point.alt);
assert(point.fit.horizontal>0);
assert(point.lat<blue.at(-2).lat&&point.lon>blue.at(-2).lon);
assert.equal(blue.at(-2).met,10);assert.equal(blue.at(-1).alt,point.alt);
assert.equal(blue.at(-1).lon,point.lon);assert.equal(cursor.alt,point.alt);
await app.frame(frame(10));assert(blue.every(p=>p.met<=10));
assert.match($('technical').innerHTML,/S42 position/);
assert.match($('technical').innerHTML,/85.6°/);assert.match($('feedNote').textContent,/low confidence/);
assert.match($('metrics').innerHTML,/114/);assert.match($('timelineName').textContent,/SHIP 42/);
assert(path.impact&&path.impact.dt>0);
await app.frame(frame(136,5749,53.9));assert.equal(point.alt,53900);
assert.equal(blue.at(-1).alt,53900);assert.equal(blue.at(-1).met,136);
await app.frame({...frame(205,1800,86),dual:true,right:false,rs:7920,rh:null,fields:[{},{},{}]});
assert.equal(point.id,'ship42');assert(Math.abs(point.alt-105736)<2);assert.equal(point.speed,2200);
await app.frame({...frame(600,null,null),right:false,fields:[]});
assert(point.alt>170000);assert(path.impact&&path.impact.lon>60&&path.impact.lon<105);
const body=$('technical').innerHTML;
const before=structuredClone(blue);
app.Cast.hold('No new frames.');assert.equal($('technical').innerHTML,body);assert.deepEqual(blue,before);
await app.frame(frame(10));assert.equal(point.alt,200);assert.equal(cursor.archiveTime,7);
for(const file of process.argv.slice(2)){
 await app.image(await readFile(file));
 const q=app.Cast.frameData;
 const expected=q.fields.filter(Boolean).length+Number(!!q.clock)+Number(!!q.clock?.flightBox)+Number(!!q.globe)+Number(!!q.arms)+Number(!!q.boosterArms)+Number(!!q.boosterIcon)+Number(q.stage!=='B'&&!!q.result.pose?.measured&&!q.result.held);
 assert.equal(boxes.length,expected,'All detected regions have boxes on '+file);
 if(q.seconds===80365){
  assert.equal(q.speed,22768);assert.equal(q.alt,65.8);
  assert(q.resolvedEnds&&q.result.pose.measured);
  assert.equal(boxes.length,5);
  assert.equal(dots.length,1);
 }
 if(q.seconds===171){
  assert(q.dual&&q.boosterIcon?.known&&!q.boosterArms);
  assert.equal(q.rs,6268);assert.equal(q.speed,null);
  assert.equal(dots.length,1);assert(dots[0][0]<boxes.at(-1)[0]+boxes.at(-1)[2]/2);
  assert(!q.result.pose?.space?.boosterAxis);
  $('feedStage').value='B';
  await app.image(await readFile(file));
  const b=app.Cast.frameData;
  assert.equal(b.stage,'B');assert(b.result.pose.space.boosterAxis);
  assert(Math.abs(b.axis+95)<3);assert.equal(b.fused.S.s,6268);
  assert.equal(b.fused.B.s,null);
  assert.equal($('poseInfo').textContent,'Super Heavy · webcast axis');
  $('feedStage').value='auto';await app.image(await readFile(file));
 }
 if(q.seconds===353){
  assert(q.dual&&q.boosterArms&&!q.arms&&!q.caught&&!q.boosterCaught);
  assert(Math.abs(q.boosterArms.angle-48)<6);
  assert.equal(q.rs,13359);assert.equal(q.speed,null);
  assert.match($('broadcast').innerHTML,/Super Heavy arms/);
 }
 if(q.seconds===81094){
  // Player progress bar obscures the flight number in this frame.
  assert(q.result.pose.angle>125&&q.result.pose.angle<145);
  assert(q.result.pose.space.pitch<5);
  assert.equal(dots.length,1);
  assert(dots[0][0]>boxes.at(-1)[0]+boxes.at(-1)[2]/2);
  assert(dots[0][1]>boxes.at(-1)[1]+boxes.at(-1)[3]/2);
 }else assert.equal(q.flight,15);
 if(q.seconds===81168){
  assert(q.caught&&camera.caught);
  assert.equal(path,null);
  assert.equal($('signal').textContent,'CAUGHT');
  assert.doesNotMatch($('technical').innerHTML,/Impact without thrust/);
 }
 assert.equal(q.mission,15);assert.equal(point.id,'ship42');
 assert.equal(cursor.archiveTime,Math.max(0,q.seconds-3*Math.max(0,Math.min(1,(81100-q.seconds)/40))));
 if(q.seconds===68541){
  assert.equal(q.speed,26469);assert.equal(q.alt,250);
  assert(q.resolvedEnds&&q.result.pose.space.level);
  assert(Math.abs(q.result.pose.angle+105)<5);
  assert.equal(dots.length,1);
  const [x,y,w,h]=boxes.at(-1);
  assert(dots[0][0]<x+w/2&&dots[0][1]>y+h/2);
 }
 if(q.seconds===65239){
  assert(Math.abs(q.result.pose.angle+85)<=2);
  assert(q.result.pose.face>80&&q.result.pose.face<120);
  assert.match($('technical').innerHTML,/Heading<span>118.1°/);
 }
 if(q.seconds===499&&q.speed===26517){
  assert.equal(q.alt,164);
  assert(Math.abs(q.result.pose.angle-112)<=2);
  assert(q.result.pose.space.level);
  assert.equal(q.result.pose.space.pitch,0);
  assert.match($('technical').innerHTML,/level assumed/);
 }
 if(q.seconds===73454&&q.speed===26462){
  assert(q.resolvedEnds);
  assert(Math.abs(q.result.pose.angle+109)<3);
  assert(q.result.pose.space.level);
  assert(q.result.pose.space.bearing>230&&q.result.pose.space.bearing<275);
  assert(q.result.pose.face<0);
 }
 if(q.seconds===75203&&q.speed===26412){
  assert.equal(q.alt,260);
  assert(Math.abs(q.icon.x-1598)<5);
  assert(Math.abs(q.result.pose.angle+99)<=2);
  assert(q.result.pose.face>25&&q.result.pose.face<70);
 }
 if(q.seconds===80921||q.seconds===80974){
  assert(q.hull.solid&&q.postBurn);
  if(q.seconds===80974){
   assert(q.result.pose.space.levelFit);
   assert.equal(q.result.pose.space.pitch,0);
   assert.match($('technical').innerHTML,/Body axis/);
   assert.match($('broadcast').innerHTML,/Ship pitch/);
   assert.doesNotMatch($('technical').innerHTML,/Nose bearing/);
  }else{
   assert(!q.result.pose.space.levelFit);
   assert(q.result.pose.space.pitch>15);
  }
  assert.equal(q.result.pose.resolvedEnds,q.seconds===80921);
  assert.match($('technical').innerHTML,/Attitude source/);
  assert.match($('technical').innerHTML,/Impact without thrust/);
  assert(q.result.pose.angle>0&&q.result.pose.angle<90);
  assert(q.result.pose.space?.fromLength);assert(q.result.pose.space.length<.7);
  assert(Math.abs(q.result.pose.space.pitch-(90-q.result.pose.angle))>3);
 }
 console.log(file,q.seconds,point.alt,q.fused[q.stage].s,q.result.fit?.path,q.result.pose?.angle);

}
console.log('Linked F15 GPS panel, mission timeline, globe, gauge dropouts, pause and seek verified.');

// During one integer webcast second the map follows media time. The
// timeline and raw clock remain on the decoded second even after a hold.
await app.frame({...frame(77910,26200,223),right:false,fields:[{},{}]});
assert(app.Cast.frameData.postBurn);
assert(app.Cast.frameData.result.pose.assumed);
assert.match($('technical').innerHTML,/estimated/);
assert.equal(app.Cast.frameData.axis,null);
const timed={displayWidth:1920,displayHeight:1080,timestamp:1000000};
const returning={...frame(80921,4230,33.4),right:false,fields:[{quality:.95},{quality:.95}]};
app.startTimed(returning,timed);
await app.frame(returning);
const first=point;
timed.timestamp+=250000;
await app.frame(returning);
assert.equal(point.ascentTime,80921.25);
assert.equal(point.met,80921);
assert(point.lat<first.lat&&point.alt<first.alt);
const paused=point;
await app.frame(returning);
assert.equal(point.lat,paused.lat);
assert.equal(blue.at(-1).lat,paused.lat);
app.start(returning);
console.log('Linked Flight 15 entry advances between gauge ticks and holds on repeated video frames.');
for(const t of [81119,81140,81147,81148,81149,81166,81170,81200,82205]){
 await app.frame({...frame(t,0,.1),right:false,fields:[{},{}]});
 if(t===81147)assert(point.alt>105.1);
 if(t>=81148&&t<=81166){
  assert(Math.abs(point.alt-105.1)<.001);assert(Math.abs(point.velocity.vz)<.001);
  assert.equal(cursor.archiveTime,t);
 }
 assert.equal(!!path?.impact,point.alt>100);
 assert.equal($('technical').innerHTML.includes('Impact without thrust'),point.alt>100);
}
console.log('Without an optical catch cue, impact remains available above 100 m.');
const atTower=(seconds,circle,angle=0)=>({...frame(seconds,null,.1),right:false,
 fields:[null,{x:319,y:989,quality:1}],arms:{angle,x:155,y:1017,circle}});
await app.frame(atTower(81146,false));
assert.equal(camera.caught,false);assert.equal(camera.armAngle,0);assert(path.impact);
await app.frame(atTower(81147,true,1));
assert.equal(camera.caught,true);assert.equal(Math.round(camera.armAngle),1);assert.equal(path,null);
assert.match($('technical').innerHTML,/Caught · webcast/);
assert.equal(boxes.length,2,'holding a pose does not create another box');
await app.frame(atTower(81148,false));assert.equal(camera.caught,true);
await app.frame(atTower(81153,false));assert(camera.caught&&!path);
await app.frame(atTower(81145,false,2));assert.equal(camera.caught,false);
const split={...frame(365,null,null),dual:true,right:false,rs:13359,
 fields:[null,null,{quality:.95},null],boosterArms:{x:312,y:1027,angle:0,circle:true}};
await app.frame(split);
assert(app.Cast.caught(365,true)&&!app.Cast.caught(365));
assert(!camera.caught);
console.log('Catch circle, temporary dropouts and rewind verified.');
$('feedStage').value='B';
await app.frame({...frame(381,384,.6),dual:true,right:false,rs:15163,rh:162.5,fields:[{},{},{},{}]});
assert.equal(point.id,'booster22');assert(point.estimated&&point.offshore);
assert.equal(point.alt,600);assert.equal(point.speed,384/3.6);
assert(path.impact&&path.offshore);assert.equal(gold.at(-1).id,'ship42');
assert.match($('technical').innerHTML,/Gulf of Mexico/);
assert.match($('technical').innerHTML,/Position estimate/);
assert.doesNotMatch($('technical').innerHTML,/S42 position|S42 heading/);
assert.match($('metrics').innerHTML,/0.6/);
assert.match($('metrics').innerHTML,/384/);
assert.doesNotMatch($('metrics').innerHTML,/model|illustrat/i);
assert.equal(app.Cast.frameData.result.pose,null);
assert.equal(blue.at(-1).met,381);assert.equal(blue.at(-1).alt,600);assert(gold.at(-1).alt>150000);
console.log('Flight 15 T+6:21 shows measured HUD gauges with a separate modeled offshore track.');
await app.frame({...frame(382,null,.5),dual:true,right:false,rs:15200,rh:163,fields:[null,{},{},{}]});
assert.equal(app.Cast.frameData.fused.B.s,null);
assert.match($('metrics').innerHTML,/N\/A/);
$('feedStage').value='S';
await app.frame({...frame(383,280,.4),dual:true,right:false,rs:15200,rh:163,fields:[{},{},{},{}]});
assert.equal(blue.at(-1).met,383);assert.equal(blue.at(-1).alt,point.alt);
assert.equal(gold.at(-1).id,'booster22');assert.equal(gold.at(-1).alt,400);assert.match($('boosterGauges').textContent,/280/);
assert(blue.every((p,i)=>!i||blue[i-1].met<p.met));
console.log('Frame-level webcast trail fusion, rewind, hold and stage switching passed.');

app.live();
const f16=seconds=>({...frame(seconds,7500,100),flight:16,right:false,fields:[{},{}]});
await app.frame(f16(205));assert.equal(point.reference,'Live ship GPS');
await app.frame(f16(207));assert(point.estimated);assert.equal(point.id,'ship43');
assert(point.lon> -90&&point.lon< -89.95);assert.equal(blue.at(-1).met,207);
await app.frame(f16(215));assert.equal(blue.at(-1).met,215);
await app.frame(f16(225));await app.frame(f16(235));await app.frame(f16(245));
assert.equal(blue.at(-1).met,245);assert.equal(point.baseTime,205);
const finalLon=point.lon;
await app.frame(f16(246));assert.equal(blue.at(-1).met,245);
assert.equal(point.lon,finalLon);assert(blue.every(p=>p.id==='ship43'));
console.log('Ship 43 HUD bridge, 40-second cutoff and archive isolation verified.');

$('feedStage').value='B';
const pair16=t=>({...f16(t),dual:true,right:false,rs:7500,rh:100,speed:1600,alt:88,fields:[{},{},{},{}]});
await app.frame(pair16(205));
assert.equal(point.id,'ship43');assert.equal(path,null);
assert.equal(app.Cast.frameData.fused.B.s,1600);
app.booster();
for(const t of [205,208,215,225,235,245])await app.frame(pair16(t));
assert.equal(point.id,'booster23');assert.equal(point.met,245);
assert(point.lon< -96);assert.equal(point.alt,88000);
assert.equal(gold.at(-1).id,'ship43');assert(gold.at(-1).lon> -90);
assert.equal(gold.at(-1).met,245);
await app.frame(pair16(246));assert.equal(point.met,245);assert.equal(blue.at(-1).met,245);
console.log('Separate Ship 43 and Booster 23 GPS courses with simultaneous gauges passed.');

app.reacquire();await app.frame(pair16(247));assert.equal(point.met,247);
assert.equal(point.lon,-96.2);assert(!point.estimated);
assert.equal(gold.at(-1).lon,-89.2);
console.log('40 s cutoff, hold at 41 s, fresh GPS reacquisition verified.');

// Missing GPS at launch: S42 provides only the horizontal reference,
// while the webcast supplies the observed clock and physical gauges.
app.noGPS();
const absent=(t,speed=114,alt=.2)=>({...frame(t,speed,alt),flight:16});
app.lateGPS(-5); // a pad-only fix is not evidence of in-flight GPS
await app.frame(absent(-5,0,0));await new Promise(r=>setTimeout(r,20));
await app.frame(absent(0,0,.1));
assert.equal($('gpsSource').value,'auto','Auto must continue polling GPS');
assert.equal(point.id,'ship43');assert(point.estimated&&point.proxy);
assert.match($('mapTitle').textContent,/S42.*ESTIMATE/);
assert.match($('feedNote').textContent,/no ship GPS used/);
await app.frame(absent(20,630,1.2));
assert.equal(point.id,'ship43');assert(point.proxy);
assert.equal(app.Cast.frameData.fused.A.ss,'Webcast');
assert(Math.abs(point.alt-1200)<.1);
const beforeSplit=point;
await app.frame(absent(136,5700,54));assert(point.lon>beforeSplit.lon);
const noGPSPair=t=>({...absent(t,1600,88),dual:true,right:false,rs:7500,rh:100,fields:[{},{},{},{}]});
await app.frame(noGPSPair(205));assert.equal(point.id,'ship43');assert.equal(point.alt,100000);
assert.equal(gold.at(-1).id,'booster23');assert(gold.at(-1).estimated);assert.equal(gold.at(-1).alt,88000);
$('feedStage').value='B';await app.frame(noGPSPair(206));
assert.equal(point.id,'booster23');assert.equal(point.alt,88000);assert.equal(point.speed,1600/3.6);
assert.match($('feedNote').textContent,/No booster GPS/);
$('feedStage').value='S';await app.frame({...absent(4000,26500,250),right:false,fields:[{},{},{}]});
assert.equal(point.id,'ship43');assert(point.proxy);assert.equal(point.alt,250000);
assert.equal(point.speed,26500/3.6);assert.equal(app.Cast.frameData.fused.S.hs,'Webcast');
const orbitPoint=point;
await app.frame({...absent(4010,null,null),right:false,fields:[]});
assert(point.proxy);assert(point.lon!==orbitPoint.lon);assert.equal(app.Cast.frameData.fused.S.hs,'S42-based estimate');
assert.match($('metrics').innerHTML,/S42-based estimate/);
await app.frame({...absent(80970,1200,20),right:false,fields:[{},{}]});
assert(point.proxy);assert.equal(point.alt,20000);assert.equal(app.Cast.frameData.fused.S.ss,'Webcast');
await app.frame({...absent(81120,20,.2),right:false,fields:[{},{}]});
assert(point.proxy);assert.equal(point.alt,200);assert(!camera.caught);
app.lateGPS(81121);await app.frame({...absent(81121,16000,123),right:false,fields:[{},{}]});
assert.equal(point.reference,'Live ship GPS');assert(!point.proxy);assert(!point.estimated);
assert.equal(point.lat,5);assert.equal(point.lon,10);assert(blue.every(p=>!p.proxy));
assert.doesNotMatch($('feedNote').textContent,/no ship GPS used/);
console.log('Automatic S42 fallback without GPS, ascent/split/orbit/entry, gauge dropouts and GPS reacquisition passed.');

// An actual countdown hold is distinct from a stopped capture. Reading
// the next running clock must not require reconnecting the webcast.
app.noGPS();
const holdFrame={...absent(-1254,null,null),fields:[],clock:{small:true,paused:true}};
const priorSamples=app.Cast.count;
await app.frame(holdFrame);app.clock();
assert.equal($('mission').textContent,'HOLD · T−00:20:54');
assert.equal($('signal').textContent,'COUNTDOWN HOLD');
assert.equal($('fresh').textContent,'Hold');
assert(point.pad&&point.alt===93&&point.speed===0&&point.met===-1254);
assert.equal(path,null);assert.equal(blue.length,0);assert(app.Cast.skyPosition().pad);
await app.frame({...holdFrame,speed:180,alt:2});
await app.frame({...holdFrame,clock:null,seconds:null});app.clock();
assert.equal(app.Cast.time(),-1254);assert.equal(app.Cast.count,priorSamples);
await app.frame({...holdFrame,seconds:-1253,clock:{small:true,paused:false}});app.clock();
assert.equal($('mission').textContent,'T−00:20:53');
assert.notEqual($('fresh').textContent,'Hold');
assert.equal(app.Cast.count,priorSamples+1);
console.log('Countdown hold, noisy gauges, clock loss and automatic release passed.');

// Synthetic north-up disk with a different projection from the matcher.
// Use the real land mask and no flight archive to supply the location.
const grid=Function(worldSource.replace('return {marker,locate,tracker,setCoast};','return loadLand();')+';return WebcastGlobe')();
function globePixels(lat,lon,drawLand=true){
 const data=new Uint8Array(1920*1080),d=Math.PI/180,s=Math.sin(lat*d),c=Math.cos(lat*d);
 for(let j=-70;j<=70;j++)for(let i=-70;i<=70;i++){
  const r=Math.hypot(i,j);if(r>70)continue;
  const u=i/71,v=-j/71,w=Math.sqrt(1-u*u-v*v);
  const y=Math.floor((Math.asin(v*c+w*s)/d+90)*4);
  const x=Math.floor(((Math.atan2(u,w*c-v*s)/d+lon+540)%360)*4);
  const land=drawLand&&grid[y*1440+x];
  const level=land?64*Math.exp(-j/41):15*Math.exp(-j/26);
  data[(990+j)*1920+1766+i]=r<4?250:r>6.5&&r<8.5?140:Math.min(245,level);
 }
 return data;
}
const single=(seconds,flight=16)=>({...frame(seconds,26408,261),flight,clock:{x:850,y:989},right:false,fields:[{},{}]});
// A dark Pacific region can leave nearly no identifiable land on the
// HUD inset. Render an independent larger perspective view with its own
// central vehicle. A plain Earth image must not become a position.
function largeGlobe(lat,lon,marker=true,split=false,aligned=false,perspective=.31){
 const a=new Uint8Array(1920*1080),d=Math.PI/180,s=Math.sin(lat*d),c=Math.cos(lat*d);
 const k=aligned ? perspective : .305,r=split?222:aligned?450:449;
 const cx=split?1440:aligned?960:963,cy=aligned?540:539;
 for(let j=-r;j<=r;j++)for(let i=-r;i<=r;i++){
  const b=Math.hypot(i,j);
  if(b>r)continue;
  const rho=aligned?2*Math.atan(Math.sqrt((1-k)/(1+k))*b/(r+Math.sqrt(r*r-b*b))):
   Math.asin(b/r)-Math.asin(k*b/r);
  const x=i*Math.sin(rho)/(b||1),y=-j*Math.sin(rho)/(b||1),z=Math.cos(rho);
  const col=Math.floor(((lon+540+Math.atan2(x,z*c-y*s)/d)%360)*4);
  const row=Math.floor((Math.asin(y*c+z*s)/d+90)*4);
  const ship=marker&&Math.abs(i)<=2&&Math.abs(j)<=(split?7:15);
  a[(cy+j)*1920+cx+i]=ship?240:marker&&Math.abs(b-(split?11:21.5))<1?90:grid[row*1440+col]?67:11;
 }
 return a;
}
const globeReader=Function(worldSource+';return WebcastGlobe')();
// A change in split-camera projection must be resolved from coastlines
// alone. Do not copy the inset position to improve apparent agreement.
for(const k of [.31,.33]){
 const a=largeGlobe(-21.06,16.41,true,true,true,k);
 const fix=globeReader.tracker().read(a,single(19360));
 assert(fix?.large&&fix.center.split&&Math.hypot(fix.lat+21.06,fix.lon-16.41)<.025,JSON.stringify(fix));
}
// Use aligned geometry to isolate coordinate resolution from camera error.
// Include longitudes on both sides of the date line and off-grid latitudes.
for(const [lat,lon] of [[-30.14,-64.94],[24.12,179.96],[-25.08,-179.94]]){
 for(const split of [false,true]){
  const fix=globeReader.tracker().read(largeGlobe(lat,lon,true,split,true),single(29599));
  assert(fix?.large&&fix.center.split===split);
  assert(Math.hypot(fix.lat-lat,(fix.lon-lon+540)%360-180)<.025,JSON.stringify(fix));
 }
}
// The nearest hundredth-degree point is over 0.004 degrees away in
// these cases. Require the final solve to leave the seed grid on both axes.
for(const [lat,lon] of [[24.12378,179.9964],[-25.08413,-179.94642]]){
 for(const split of [false,true]){
  const fix=globeReader.tracker().read(largeGlobe(lat,lon,true,split,true),single(29599));
  assert(fix?.large&&fix.lon>=-180&&fix.lon<180);
  assert(Math.hypot(fix.lat-lat,(fix.lon-lon+540)%360-180)<.003,JSON.stringify(fix));
 }
}
const pacific=largeGlobe(-30.5,-149.75);
assert.equal(globeReader.tracker().read(largeGlobe(-30.5,-149.75,false),single(45515)),null);
const major=globeReader.tracker().read(pacific,single(45515));
assert(major?.large&&Math.abs(major.lat+30.5)<1&&Math.abs(major.lon+149.75)<1);
// T+08:13:19: the white body is clear, but compression against the
// land around Argentina leaves a faint halo. Both maps are present.
const argentina=largeGlobe(-30,-65),nearbyInset=globePixels(-30,-65.5);
for(let i=0;i<argentina.length;i++)if(nearbyInset[i])argentina[i]=nearbyInset[i];
function markerOnLand(background,rim,ship=true){
 const a=argentina.slice();
 for(let j=-33;j<=33;j++)for(let i=-33;i<=33;i++){
  const r=Math.hypot(i,j);
  a[(539+j)*1920+963+i]=ship&&Math.abs(i)<=3&&Math.abs(j)<=14?235:
   background+(Math.abs(r-21.5)<1.2?rim:0);
 }
 return a;
}
for(const background of [119,148,196]){
 const q=single(29599,15);
 for(const rim of [0,21]){
  const chosen=globeReader.tracker().read(markerOnLand(background,rim),q);
  assert(q.largeView&&chosen?.large&&Math.abs(chosen.lat+30)<1&&Math.abs(chosen.lon+65)<1);
 }
 assert(!globeReader.tracker().read(markerOnLand(background,21,false),q)?.large);
 assert(!q.largeView);
}
// The body can be offset from screen center. Never base geographic
// coordinates on the body alone, even when the disk is recognized.
const offset=markerOnLand(116,0,false),noClock={...single(null),clock:null};
for(let y=535;y<=563;y++)offset.fill(226,y*1920+978,y*1920+984);
assert(globeReader.tracker().read(offset,noClock)?.large);
const water=largeGlobe(-30,-65);
for(let i=0;i<water.length;i++)if(water[i]===67)water[i]=11;
const overWater=single(29599,15);
assert.equal(globeReader.tracker().read(water,overWater),null);
assert(overWater.largeView);
assert.equal(globeReader.tracker().read(pacific,single(-43)),null);
assert.equal(globeReader.tracker().read(pacific,{...single(45515),clock:{paused:true}}),null);
// Both disks are readable. The inset deliberately points elsewhere.
const both=pacific.slice(),inset=globePixels(-18,132);
for(let i=0;i<both.length;i++)if(inset[i])both[i]=inset[i];
const dualReader=globeReader.tracker();
const dualTime={...single(45515),fused:{S:{hs:'Webcast',ss:'Webcast',s:26390,h:269,dp:0}}};
const initial=dualReader.read(inset,dualTime);
assert(initial&&!initial.large);
dualReader.track(initial,dualTime);
const promoted=dualReader.read(both,dualTime);
assert(promoted?.large&&promoted.lon===major.lon);
const corrected=dualReader.track(promoted,dualTime);
assert.equal(corrected.lon,major.lon);
assert.equal(dualReader.memory.book(16).size,1);
dualReader.reset();
assert.equal(dualReader.track(dualReader.read(inset,dualTime),dualTime).lon,major.lon);
assert(globeReader.tracker().read(both,single(45516)).large);
const cut=globeReader.tracker();
assert(!cut.read(inset,single(45515))?.large);
assert(cut.read(both,single(45516))?.large);
const badLarge=inset.slice();
for(let j=510;j<570;j++)for(let i=930;i<990;i++)badLarge[j*1920+i]=pacific[j*1920+i];
const missingDisk=single(45516);
assert.equal(globeReader.tracker().read(badLarge,missingDisk)?.lon,initial.lon);
assert(!missingDisk.largeView);
assert.equal(globeReader.tracker().read(pacific,{...single(45515),dual:true}),null);
// Flight 16: ship video at left, a large globe at right, inset below.
const splitFrame=largeGlobe(-30.5,16.25,true,true);
const splitOnly=splitFrame.slice();
for(let i=0;i<inset.length;i++)if(inset[i])splitFrame[i]=inset[i];
{
 const reader=globeReader.tracker(),q=single(7934);
 assert(!reader.read(inset,q).large);
 const result=reader.read(splitFrame,q);
 assert(result.large&&result.center.split&&Math.abs(result.lat+30.5)<1&&Math.abs(result.lon-16.25)<1);
 assert(!reader.read(largeGlobe(-30.5,16.25,false,true),single(7935)));
 assert(!reader.read(splitFrame,{...single(7936),dual:true}));
 const next=globeReader.tracker();
 assert(next.read(splitOnly,q).large);
 assert(!next.read(globePixels(-30.5,16.25),single(7935)).large);
 const noLand=splitFrame.slice();
 for(let i=0;i<1920*840;i++)if(noLand[i]===67)noLand[i]=11;
 const water=single(7934);
 assert(!globeReader.tracker().read(noLand,water).large&&water.largeView.split);
}
// Run the real capture path with a native 2160p input. Draw a five-pixel
// body that falls below the contrast threshold in the normalized image.
{
 assert.match(cast,/getDisplayMedia\(\{video:.*width:\{ideal:3840\},height:\{ideal:2160\}/);
 const globe=largeGlobe(-30.5,-149.75,false);
 const rects=[];
 const canvas={
  drawImage(input,x,y,w,h,dx,dy,dw,dh){
   assert.deepEqual([dx,dy,dw,dh],[0,0,w,h]);
   rects.push([x,y,w,h]);
  },
  getImageData(left,top,w,h){
   const [x,y]=rects.at(-1),data=new Uint8ClampedArray(w*h*4);
   for(let j=0,k=0;j<h;j++)for(let i=0;i<w;i++,k+=4){
    const u=x+i,v=y+j,body=Math.abs(u-1926)<=2&&Math.abs(v-1078)<=29;
    data[k]=data[k+1]=data[k+2]=body?166:globe[(v>>1)*1920+(u>>1)];
   }
   return {data};
  }
 };
 const grab=Function('ctx','paint','manual',cast.slice(cast.indexOf('function frame('),cast.indexOf('function patch('))+';return frame')(canvas,{},false);
 const pixels=grab({p:[0,0,3840,2160]},{}),q=single(45515);
 assert.deepEqual(rects,[[0,92,620,200],[0,1784,3840,376],[1756,920,328,320],[2796,1000,168,160]]);
 assert(!globeReader.tracker().read(pixels.slice(),q));
 const result=globeReader.tracker().read(pixels,q,pixels.loadMap);
 assert.deepEqual(rects[4],[900,110,2040,1940]);
 assert(result?.large&&Math.abs(result.lat+30.5)<1&&Math.abs(result.lon+149.75)<1);
 globe.set(splitOnly);
 const splitPixels=grab({p:[0,0,3840,2160]},{});
 const splitResult=globeReader.tracker().read(splitPixels,single(7934),splitPixels.loadMap);
 assert.deepEqual(rects.at(-1),[2360,560,1040,1040]);
 assert(splitResult?.large&&splitResult.center.split&&Math.abs(splitResult.lon-16.25)<1);
 console.log('Native 2160p ship and lazy coastline capture passed.');
}
const glare=globePixels(21.4,1.2);
for(let j=-70;j<=70;j++)for(let i=-70;i<=70;i++){
 const p=(990+j)*1920+1766+i,r=Math.hypot(i,j);
 glare[p]=r<=3.5?238:r<6?127:r<8.5?122:Math.min(247,glare[p]+24*Math.min(1,Math.max(0,(j+40)/40)));
}
const minor=globeReader.tracker().read(glare,single(42233));
assert(minor?.center.blurred&&Math.abs(minor.lat-21.4)<1&&Math.abs(minor.lon-1.2)<1);
// Flight 16 engine view at T+05:54:42. Bright video raises the ocean
// floor while the land loses contrast. Glare alone must not yield a fix.
for(const light of [43,53,65,75]){
 for(const visible of [true,false]){
  const a=globePixels(30.5,132,visible);
  for(let j=-60;j<=46;j++)for(let i=-60;i<=60;i++){
   if(Math.hypot(i,j)<10)continue;
   const p=(990+j)*1920+1766+i;
   const offset=light*Math.min(1,Math.max(0,(j+40)/40));
   const land=a[p]>40*Math.exp(-j/35);
   a[p]=Math.min(250,a[p]+offset*(land?.7:1));
  }
  const result=globeReader.tracker().read(a,single(21282));
  if(!visible)assert.equal(result,null,'A blank sunlit disk must remain unmatched');
  else assert(result&&Math.abs(result.lat-30.5)<1&&Math.abs(result.lon-132)<1,JSON.stringify({light,result}));
 }
}
console.log('Low-resolution inset, high glare, blank disks and full-screen Pacific fallback passed.');
const observed=globePixels(-18,132),blank=globePixels(-18,132,false);
app.noGPS();
$('gpsSource').value='off';
app.setPixels(water);
await app.frame(single(29599,15));
assert.match($('readingNote').textContent,/Full-screen globe detected. No reliable coastline match/);
assert(!app.Cast.frameData.globe);
app.setPixels(argentina);
await app.frame(single(29600,15));
assert(app.Cast.frameData.globe?.large);
assert.match($('flightMatch').textContent,/Full-screen globe/);
assert.match($('sourceLabel').textContent,/1920 × 1080/);
app.setPixels(splitFrame);
await app.frame(single(7934));
assert(app.Cast.frameData.globe?.large&&app.Cast.frameData.largeView.split);
assert.match($('flightMatch').textContent,/Split-screen globe/);
assert.equal($('mapName').textContent,'Ship 43');
assert.equal(point.name,'Ship 43');
assert.equal(camera.title,'Ship 43');
assert.equal($('vehicle').dataset.list,'hudShip 43');
await app.testSender(single(7935));
assert.equal(relayPose.space.level,true);
assert.equal(relayPose.space.pitch,0);
assert.deepEqual(relayPose.space,app.Cast.frameData.result.pose.space);
assert(camera.webcastPose);
assert.equal($('scopeLabel').textContent,'Ship 43');
console.log('Live sender calculates the compass before relaying Ship 43.');
app.setPixels(observed);
await app.frame(single(75323,15));
assert.equal($('gpsSource').value,'off');assert.equal($('signal').textContent,'GLOBE ESTIMATE');
assert(point.globe&&point.estimated&&!point.modelCourse&&point.alt===261000);
assert(Math.hypot(point.lat+18,point.lon-132)<2);
assert.equal(path,null);assert.match($('technical').innerHTML,/Webcast globe/);
assert.doesNotMatch($('feedNote').textContent,/S42/);
await app.frame({...single(75324,15),alt:null});
assert.equal(point.alt,null);assert.match($('location').textContent,/Ground position/);
app.setPixels(blank);await app.frame(single(75325,15));
assert(!app.Cast.frameData.globe);assert.notEqual($('signal').textContent,'GLOBE ESTIMATE');
app.noGPS();
app.setPixels(observed);await app.frame(single(75329));
assert(point.globe&&point.modelCourse);
app.setPixels(blank);await app.frame(single(75330));
assert(point.proxy&&!point.globe);assert(blue.every(p=>!p.globe));
app.setPixels(observed);await app.frame(single(75331));
assert(point.globe&&blue.every(p=>p.globe));
app.setPixels(argentina);
app.orbitGPS(75332);await app.frame(single(75332));
assert.equal(point.reference,'Live ship GPS');assert(blue.every(p=>!p.globe));
assert.match($('readingNote').textContent,/Full-screen globe detected. Position from GPS/);
app.setPixels(observed);
await app.frame(single(75333));
assert.equal(point.baseTime,75332);assert(!point.globe);
await app.frame(single(75373));assert(point.globe);
// Change sources while the current frame is held. No new frame follows.
app.orbitGPS(75374);await app.frame(single(75374));
assert.equal(point.reference,'Live ship GPS');
$('gpsSource').value='off';$('gpsSource').dispatchEvent(new Event('change'));app.clock();
assert.equal(app.Cast.time(),75374);assert(point.globe&&!point.modelCourse);
assert.equal($('missionName').textContent,'Flight 16 · Webcast');
assert(blue.every(p=>p.globe));assert.equal(path,null);
app.noGPS();$('gpsSource').value='off';app.setPixels(observed);
await app.frame({...single(75380),dual:true,rs:26408,rh:261});
assert(!app.Cast.frameData.globe);
console.log('Webcast globe with sources off, weak-match rejection, plan fallback, live GPS priority and dropout passed.');

// Simulate a moving globe at the same times as the Cuba screenshots.
// Use the archive for the test fixture and scoring only. The app receives
// a rounded HUD, a clock and noisy rendered pixels with no GPS or plan.
const truth=JSON.parse(archive).rows.map(([met,alt,lat,lon])=>({met,alt,lat,lon,gps:met}));
const at=t=>app.recordedShip(truth,t,app.archiveDelay(t));
const distanceKm=(a,b)=>12742*Math.asin(Math.sqrt(Math.sin((a.lat-b.lat)*Math.PI/360)**2+
 Math.cos(a.lat*Math.PI/180)*Math.cos(b.lat*Math.PI/180)*Math.sin((a.lon-b.lon)*Math.PI/360)**2));
const median=xs=>xs.slice().sort((a,b)=>a-b)[Math.floor(xs.length/2)];
function gauges(t){
 const v=at(t),decimal=v.alt<100000;
 return {...single(t),speed:Math.round(v.speed*3.6),alt:Math.round(v.alt/(decimal?100:1000))/(decimal?10:1),hasDecimal:decimal};
}
app.noGPS();$('gpsSource').value='off';$('orbits').value='4';
const rawErrors=[],filteredErrors=[],oneMinute=[],rawSteps=[],trackSteps=[];
let priorRaw,priorPoint,firstCourse;
for(let t=490;t<=570;t++){
 const p=at(t),q=gauges(t);
 app.setPixels(globePixels(p.lat+.18*Math.sin(t*23.17),p.lon+.18*Math.cos(t*15.97)));
 await app.frame(q);
 assert(point.globe&&!point.modelCourse&&point.met===t);
 assert.equal($('gpsSource').value,'off');
 assert.equal(app.missionUnix(null),1797887636+t);
 assert.equal(app.missionUnix(),1797887636+t);
 const raw=app.Cast.frameData.globe.raw;
 rawErrors.push(distanceKm(raw,p));filteredErrors.push(distanceKm(point,p));
 if(t<502)assert.equal(path,null,'First few fixes must not invent a course');
 if(t>510){
  rawSteps.push(distanceKm(priorRaw,raw));trackSteps.push(distanceKm(priorPoint,point));
 }
 if(path){
  firstCourse??=t;
  assert.equal(path.origin,'Webcast globe');
  assert(!path.fit&&!path.banked);
  assert.equal(path.sample.dt,60);
  oneMinute.push(distanceKm(path.sample,at(t+60)));
 }
 if(t===550||t===564){
  const sky=app.Cast.skyPosition();
  assert(sky?.skyKind==='Webcast globe'&&sky.velocity&&sky.met===t&&sky.alt===point.alt);
  assert(path?.impact&&path.impact.alt===0);
  assert.equal($('future').disabled,false);
  assert(Math.abs(point.velocity.bearing-p.velocity.bearing)<4);
  assert(Math.abs(point.velocity.vz-p.velocity.vz)<12);
  assert.match($('technical').innerHTML,/Heading/);
  assert.match($('feedNote').textContent,/Low confidence/);
  assert(blue.length>45&&blue.every((p,i)=>!i||p.lon>blue[i-1].lon));
 }
 priorRaw=raw;priorPoint=point;
}
assert(firstCourse<=515&&oneMinute.length>=55);
assert(median(filteredErrors)<.7*median(rawErrors));
assert(median(oneMinute)<25);
assert(Math.max(...trackSteps)<10&&median(trackSteps)<.5*median(rawSteps));
assert.deepEqual(Object.keys(app.history()),[]);
console.log('Simulated Cuba sequence, first forecast T+'+firstCourse+', median km [raw, filtered, +60 s, raw step, filtered step]',
 [rawErrors,filteredErrors,oneMinute,rawSteps,trackSteps].map(a=>median(a).toFixed(2)));
// The globe vanishes, but gauges and clock still run. Duplicate frames
// and extrapolated positions cannot indefinitely extend the last fix.
app.setPixels(blank);
for(let t=571;t<=610;t+=3){
 await app.frame(gauges(t));
 assert.equal(point.age,t-570);
 assert(point.velocity&&point.lon>priorPoint.lon&&path?.impact);
 assert.equal($('signal').textContent,'PROJECTED');
 priorPoint=point;
}
await app.frame(gauges(611));assert.equal(path,null);assert.equal(point.met,610);
assert.equal(app.Cast.skyPosition(),null);
app.setPixels(observed);await app.frame(single(75323));
assert.equal(path,null);assert.equal(point.age,0);
for(let t=75324;t<75345;t++)await app.frame(single(t));
assert.equal(path,null,'A stationary globe cannot supply a direction');
app.noGPS();$('gpsSource').value='off';app.setPixels(null);
await app.frame({...frame(0,0,.1),flight:16});
for(let t=1;t<220;t+=2){
 const q=gauges(t);
 await app.frame(t<144?{...q,right:true,fields:[null,null,{},{}]}:
  {...q,dual:true,rs:q.speed,rh:q.alt,rhDecimal:q.hasDecimal,speed:1200,alt:75,fields:[{},{},{},{}]});
}
assert(point.fromPad&&point.met===219&&path?.impact);
assert.match($('feedNote').textContent,/assumed launch course/);
assert.equal(app.Cast.skyPosition().met,219);
assert(distanceKm(point,at(219))<10);
const ascentEnd={...point};
for(const t of [81,219]){
 const q=gauges(t);
 await app.frame(t===81?{...q,right:true,fields:[null,null,{},{}]}:
  {...q,dual:true,rs:q.speed,rh:q.alt,rhDecimal:q.hasDecimal,speed:1200,alt:75,fields:[{},{},{},{}]});
 assert(point.fromPad&&!point.late&&point.met===t);
 assert(blue.every(v=>v.met<=t));
}
assert(distanceKm(point,ascentEnd)<.01);
app.noGPS();$('gpsSource').value='off';await app.frame(gauges(500));
assert(point?.globe&&point.revisited&&!point.fromPad&&path?.origin==='Webcast globe');
assert.equal(point.met,500);assert.equal(point.age,0);
assert(distanceKm(point,at(500))<30);
await app.frame(gauges(550));assert(point?.revisited&&point.met===550&&point.velocity);
await app.frame({...gauges(550),flight:15});assert(!point&&!path,'Different flights cannot share a fit');
await app.frame(gauges(720));
assert(!point&&!path,'A midflight start without a globe must not inherit the pad track');
console.log('Webcast course, projection expiry, repeated fixes, seek and continuous ascent without GPS passed.');
// Skip from shortly after cutoff to near orbital insertion in webcast-only
// mode. The gap belongs to the same coast, not to the real-time GPS bridge.
async function seekCoast(t,visible=true,extra={}){
 const p=at(t);
 app.setPixels(visible?globePixels(p.lat,p.lon):null);
 await app.frame({...gauges(t),...extra});
}
await seekCoast(550);
const retained=app.Cast.frameData.globe.samples;
await seekCoast(1540,true,{flight:null});
assert(point.revisited&&path&&point.velocity&&!point.modelCourse);
assert.equal(app.Cast.frameData.observedFlight,16);
assert(Math.abs(point.velocity.bearing-at(1540).velocity.bearing)<1.5);
assert(Math.abs(point.velocity.vz-at(1540).velocity.vz)<35);
assert(blue.length>50&&blue.at(-1).gap&&blue.at(-1).met===1540);
assert.equal(app.Cast.frameData.globe.samples,retained+1);
assert(app.chartPoints().some(p=>p.gps===550)&&app.chartPoints().at(-1).gps===1540);
assert.match($('feedNote').textContent,/session|saved observations/);
assert(app.Cast.skyPosition()?.velocity);
await seekCoast(545);
assert(blue.every(p=>p.met<=545)&&app.chartPoints().every(p=>p.gps<=545));
await seekCoast(1540,false);
assert(point.revisited&&point.met===1540&&point.age===0&&path);
assert.equal(app.Cast.frameData.globe.samples,retained+1);
await seekCoast(545);
await seekCoast(1490,false);
assert(point.acrossSeek&&point.age>900&&path&&app.Cast.skyPosition()?.velocity);
assert.equal(app.Cast.frameData.globe.samples,retained+1);
await seekCoast(1491);
assert(!point.acrossSeek&&point.age===0&&path);
await seekCoast(545);
await seekCoast(1500,false,{alt:120});assert(!point&&!path,'Conflicting gauges cannot revive a coast');
await seekCoast(545);
await seekCoast(1595,false);assert(!point&&!path,'Never extrapolate through insertion');
await seekCoast(1596);assert(point?.globe&&!point?.velocity&&!path);
assert.deepEqual(Object.keys(app.history()),[]);
console.log('Large-globe priority, SECO to insertion seek, rewind, reacquisition and burn separation passed.');
// A directed icon can nudge a gauge-derived course. Ambiguous, held or
// inconsistent icons must not steer the vehicle. Check a late connection.
function climbWith(angle,held=false,ends=true){
 const memory=globeReader.tracker().memory;
 let p;
 for(let t=300;t<=325;t++){
  const q={seconds:t,observedFlight:16,stage:'S',right:false,fields:[{},{}],resolvedEnds:ends,
   result:{held,pose:{measured:true,angle}},fused:{S:{hs:'Webcast',ss:'Webcast',s:14400,h:120+2*(t-300),dp:1}}};
  p=app.profile(q,memory);
  if(t<308)assert.equal(p,null);
 }
 assert(p?.late&&p.fromPad);
 assert(Math.abs(p.velocity.vz-2000)<.1);
 assert(Math.abs(Math.hypot(p.velocity.horizontal,p.velocity.vz)-4000)<.1);
 return p;
}
const guided=climbWith(62),uncertain=climbWith(62,false,false);
assert(guided.cue&&!uncertain.cue&&guided.velocity.bearing>uncertain.velocity.bearing);
assert(!climbWith(-90).cue&&!climbWith(62,true).cue);
console.log('Bounded ascent cue, ambiguous icon rejection and late-start estimate passed.');

// The last readable globe is at 22:13:28. Its short projection used to
// freeze the map at 22:14:08 while the video kept counting.
app.noGPS();app.unloadArchive();$('gpsSource').value='off';
const entryHUD=t=>({...gauges(t),flight:15});
for(let t=79978;t<=80008;t++){
 const p=at(t);
 app.setPixels(globePixels(p.lat,p.lon));
 await app.frame(entryHUD(t));
}
const observedCount=app.Cast.frameData.globe.samples;
app.setPixels(null);
for(let t=80009;t<=80048;t++)await app.frame(entryHUD(t));
assert(point.globe&&point.age===40&&point.met===80048);
const projected=point;
await app.frame(entryHUD(80049));
assert(point.returnModel&&point.estimated&&point.met===80049);
assert(distanceKm(projected,point)<10&&blue.some(p=>p.met===80008));
for(let t=80054;t<80118;t+=5)await app.frame(entryHUD(t));
const sample={...entryHUD(80118),speed:25568,alt:74.5};
await app.frame(sample);
assert.equal(point.met,80118);assert.equal(point.alt,74500);assert.equal(point.speed,25568/3.6);
assert(distanceKm(point,at(80118))<1);
assert(point.returnModel&&!point.globe&&!app.Cast.frameData.archive);
assert.equal($('gpsSource').value,'off');assert.equal(app.missionUnix(null),JSON.parse(archive).liftoffUnix+80118);
assert.equal(path.origin,'Flight 15 return estimate');assert(!path.fit&&path.impact);
assert.match(app.Cast.skyPosition().skyKind,/return estimate/);
assert.match($('mapTitle').textContent,/FLIGHT 15 ESTIMATE/);
assert.match($('location').textContent,/22:15:18/);assert.doesNotMatch($('location').textContent,/held/);
assert.match($('feedNote').textContent,/Starbase/);
assert.equal(app.Cast.frameData.fused.S.ss,'Webcast');assert.equal(app.Cast.frameData.fused.S.hs,'Webcast');
assert.deepEqual(Object.keys(app.history()),[]);
$('returnFallback').checked=false;$('returnFallback').onchange();
assert(!point?.returnModel&&!path&&!app.Cast.skyPosition());
$('returnFallback').checked=true;$('returnFallback').onchange();
assert(point.returnModel&&path);
app.setPixels(globePixels(at(80119).lat,at(80119).lon));
await app.frame(entryHUD(80119));
assert(point.globe&&!point.returnModel);
assert.equal(app.Cast.frameData.globe.samples,observedCount+1,'The return model cannot write globe observations');
app.setPixels(null);
await app.frame({...entryHUD(80200),alt:205});
assert(!point&&!path,'Inconsistent gauges must not create a tower approach');
await app.frame({...entryHUD(80202),alt:null,speed:null,fields:[]});
assert(!point&&!path,'No position from the clock alone');
await app.frame(atTower(81146,false));
assert(point.returnModel&&camera.returning&&!camera.caught);
await app.frame(atTower(81147,true));
assert(point.returnModel&&camera.caught&&!path);
console.log('Starbase fallback after globe expiry, opt-out, archive isolation, conflicts, globe recovery and catch passed.');

// With a retimed Flight 16, let the HUD move the estimate along the
// archived path. Do not wait for a new webcast connection after GPS loss.
app.noGPS();
const retimed=t=>app.Plan16.mapTime(t,true);
const delayed=t=>app.recordedShip(truth,retimed(t-35),0);
const f16Entry=t=>({...single(t),alt:Math.round(delayed(t).alt/100)/10,
 speed:Math.round(delayed(t).speed*3.6),hasDecimal:true});
app.entryGPS(80100,delayed(80100));
await app.frame(f16Entry(80100));
assert.equal(point.reference,'Live ship GPS');
await app.frame(f16Entry(80141));
assert(point.returnModel&&point.returnModel.flight===16&&point.returnModel.shift<-15);
assert(distanceKm(point,delayed(80141))<distanceKm(app.recordedShip(truth,retimed(80141),0),delayed(80141)));
assert.equal($('missionName').textContent,'Flight 16 · Webcast');
assert.equal(app.history().ship43.length,1);
app.entryGPS(80142,delayed(80142));await app.frame(f16Entry(80142));
assert.equal(point.reference,'Live ship GPS');assert(!point.estimated);
assert(blue.every(p=>!p.returnModel));
console.log('Flight 16 off-schedule return, GPS outage and immediate GPS recovery passed.');

// A spoken decision invalidates the assumed Starbase route immediately.
// It is tied to the mission and playback time, and is reversible.
const decide=(at,reason='Ship divert',flight=16)=>app.Cast.shipDivert({at,reason,flight});
app.noGPS();$('gpsSource').value='off';app.setPixels(null);
await app.frame(f16Entry(80148));
assert(point?.returnModel&&path);
assert(!decide(80148,'Ship divert',15));assert(!decide(80100));assert(!decide(80149));
assert(decide(80148));assert(app.Cast.diverted());
assert(!point&&!path&&!app.Cast.skyPosition());
assert.equal($('returnFallback').checked,false);assert(!$('returnStatus').hidden);
assert.match($('feedNote').textContent,/Starbase estimate paused/);
assert.equal(app.Cast.frameData.fused.S.hs,'Webcast');
assert.equal(app.Cast.time(),80148);
await app.frame(f16Entry(80149));
assert(!point&&!path&&!app.Cast.mapFrame());
await app.frame(f16Entry(80120));
assert(!app.Cast.diverted()&&point?.returnModel&&$('returnFallback').checked);
await app.frame(f16Entry(80155));
assert(app.Cast.diverted()&&!point&&!path);
$('undoDivert').onclick();
assert(!app.Cast.diverted()&&point?.returnModel&&path&&$('returnStatus').hidden);

// Early decisions must also block Auto's plan through a forward seek.
app.noGPS();
await app.frame(gauges(5256));
assert(point?.proxy);
assert(decide(5256,'Early Hawaii'));assert(!point&&!path);
await app.frame(f16Entry(80166));
assert(!point&&!path&&!app.Cast.skyPosition());
const spot=delayed(80167);
app.setPixels(globePixels(spot.lat,spot.lon));await app.frame(f16Entry(80167));
assert(point?.globe&&!point.modelCourse&&app.Cast.diverted());
app.entryGPS(80168,delayed(80168));await app.frame(f16Entry(80168));
assert.equal(point.reference,'Live ship GPS');assert(app.Cast.diverted());
app.setPixels(null);await app.frame(f16Entry(80245));
assert(!point?.returnModel&&!point?.proxy&&!path);
$('returnFallback').checked=true;$('returnFallback').onchange();
assert(!app.Cast.diverted()&&point?.returnModel&&$('returnStatus').hidden);
assert(decide(80245,'Ship catch abort'));
app.noGPS();$('gpsSource').value='off';
await app.frame(entryHUD(80118));
assert(!app.Cast.diverted()&&point?.returnModel&&$('returnFallback').checked);
assert(decide(80118,'Ship divert',15));
app.Cast.close();
assert(!app.Cast.diverted()&&$('returnStatus').hidden&&$('returnFallback').checked);
console.log('Ship diversion, clock gating, route suspension, restore, globe, GPS and session reset passed.');

// A late Flight 16 connection anchors on the time-adjusted launch profile,
// then advances by the observed speed. It never selects the archived flight.
app.noGPS();$('gpsSource').value='off';$('launchFallback').checked=true;
app.setPixels(null);app.start(gauges(310));
for(let t=310;t<=342;t+=2)await app.frame(gauges(t));
assert(point?.fromPad&&point.late&&point.assisted);
assert(!app.Cast.frameData.archive&&app.Cast.frameData.phase.id==='launch');
assert.equal($('gpsSource').value,'off');
assert.equal(point.speed,gauges(342).speed/3.6);
assert.match($('feedNote').textContent,/Flight 15 launch profile/);
assert(distanceKm(point,at(342))<20);
assert(path&&app.Cast.skyPosition()?.skyKind.includes('launch profile'));
$('launchFallback').checked=false;$('launchFallback').onchange();
assert(point.fromPad&&!point.assisted);
assert.match($('feedNote').textContent,/linear speed ramp/);
$('launchFallback').checked=true;
for(let t=580;t<=850;t+=10)await seekCoast(t);
await seekCoast(895,false);
assert(point?.phaseFit&&point.projected&&path&&app.Cast.skyPosition()?.velocity);
assert.equal(point.met,895);
assert.equal(app.Cast.frameData.phase.id,'coast');
assert.match($('technical').innerHTML,/Initial coast data/);
assert.match($('mapTitle').textContent,/INITIAL COAST PROJECTION/);
assert.match($('feedNote').textContent,/session|saved observations/);
await seekCoast(1556,false);
assert(!point&&!path);assert.match($('technical').innerHTML,/Insertion burn/);
await seekCoast(1576,false);
assert(!point&&!path);assert.equal(app.Cast.frameData.phase.id,'orbit');
console.log('Flight 16 guided ascent, opt-out, phase display, globe training and burn isolation passed.');

// A cropped Flight 16 inset can remain visible down to terminal descent.
// A noisy marker should not yank the assumed Starbase approach away by
// a full inset pixel. Keep the unmodified observation for an opt-out.
app.noGPS();$('gpsSource').value='off';$('returnFallback').checked=true;
const terminal={...single(80972),alt:12.9,speed:592,hasDecimal:true};
app.setPixels(globePixels(25.78,-97.39));
await app.frame(terminal);
assert(app.Cast.frameData.approachReading?.raw&&point?.returnModel?.inset);
const towerGuess={lat:25.996882,lon:-97.158027};
assert(distanceKm(point,towerGuess)<8);
const actual=app.Cast.frameData.approachReading.raw;
assert(distanceKm(actual,towerGuess)>15);
$('returnFallback').checked=false;$('returnFallback').onchange();
await app.frame(terminal);
assert(point.globe&&!point.returnModel&&distanceKm(point,actual)<.01);
$('returnFallback').checked=true;$('returnFallback').onchange();
await app.frame(terminal);
assert(point.returnModel?.inset);
assert(decide(80972));
await app.frame(terminal);
assert(!point.returnModel&&point.globe);
$('undoDivert').onclick();
console.log('Coarse terminal inset, optional approach estimate, raw recovery and divert passed.');

// Manual orbital coast may use the same HUD layout on another mission.
// It must never adopt a recognized mission, its route, or its donor channel.
app.noGPS();
$('gpsSource').value='orbit';$('gpsSource').dispatchEvent(new Event('change'));
for(const t of [3900,3950,4000,4050,4100,4150,4200,4250]){
 await seekCoast(t,true,{flight:16});
 assert.equal(app.Cast.frameData.observedFlight,0);
 assert(!app.Cast.frameData.archive&&!app.Cast.frameData.returnModel);
}
assert(app.Cast.frameData.globe.filtered&&point.filtered&&point.orbitOnly);
assert(app.Cast.skyPosition()?.orbitOnly);
assert.match($('technical').innerHTML,/Kalman/);
const manualCount=app.Cast.frameData.globe.samples;
await seekCoast(4250,true,{flight:15});
assert.equal(app.Cast.frameData.globe.samples,manualCount);
await app.frame(terminal);
assert(!app.Cast.frameData.globe&&!app.Cast.frameData.returnModel);
assert(!app.Cast.skyPosition());
assert.equal($('gpsSource').value,'orbit');
console.log('Orbit-only capture, duplicate protection and isolation from flight schedules passed.');

// Future missions use the live reader without borrowing the previous
// tower, GPS archive or burn schedule. A matching label must persist.
app.noGPS();$('gpsSource').value='auto';$('gpsSource').dispatchEvent(new Event('change'));
for(const t of [3900,3950,4000,4050,4100,4150,4200,4250]){
 await seekCoast(t,true,{flight:17});
 const q=app.Cast.frameData;
 if(t>=3950)assert.equal(q.observedFlight,17);
 assert(q.adaptive&&!q.orbitOnly&&!q.returnModel&&!q.archive&&!q.mission);
}
assert(point.filtered&&point.adaptive&&app.Cast.skyPosition()?.adaptive);
assert.match($('missionName').textContent,/Flight 17/);
assert($('launchFallback').disabled&&$('returnFallback').disabled);
await seekCoast(4300,true,{flight:null});
assert.equal(app.Cast.frameData.observedFlight,17);
assert(app.Cast.frameData.globe.filtered);
await seekCoast(4350,true,{flight:18});
assert(!app.Cast.frameData.globe.filtered);
await seekCoast(4400,true,{flight:18});
assert.equal(app.Cast.frameData.observedFlight,18);
assert.equal(app.Cast.frameData.globe.samples,1);
await seekCoast(80871,true,{flight:18,speed:3574,alt:31.4});
await seekCoast(80872,true,{flight:18,speed:3534,alt:31.3});
assert.equal(app.Cast.frameData.phase.id,'entry');
assert(!app.Cast.frameData.returnModel&&!point?.returnModel);
app.setPixels(null);
await app.frame({...single(-10,18),right:true,alt:0,speed:0});
assert(!app.Cast.skyPosition()&&!point?.fromPad);
console.log('Automatic mission selection, coast, new-flight isolation and target-free entry passed.');

// An unidentified new source may start while the Flight 15 viewer is open.
app.Cast.close();app.noGPS();app.setReplay();
app.start({...single(3981),flight:null,alt:267,speed:26500});
assert.equal($('gpsSource').value,'auto');
assert(app.Cast.frameData.adaptive&&!app.Cast.frameData.archive);
assert.equal(app.Cast.frameData.observedFlight,0);
console.log('Unidentified sources stay isolated from the previous replay.');

// The generic control never forces a particular flight or feeds an
// archive back into local motion. A stale load cannot undo disconnect.
$('syncPast').onclick();
await app.frame(single(5000,null));
assert.equal($('gpsSource').value,'past');
assert.deepEqual(opened,[]);
await app.frame(single(5001,16));
assert.deepEqual(opened,[16]);
assert.equal(matched.met,5001);
assert.equal(app.missionUnix(),1800005001);
assert.equal($('linkedMode').textContent,'Flight 16 synced');
assert.equal(app.Cast.frameData.archive,null);
await app.frame(single(5002,null));
assert.equal(matched.met,5002);
await app.frame(single(5010,16));
assert.equal(app.Cast.syncedPoint(),null);
assert.match($('feedNote').textContent,/No reading/);
await app.frame(single(5005,16));
assert.equal(matched.met,5005);
await app.frame(single(5006,17));
assert.equal(app.Cast.syncedRecord(),null);
await app.frame(single(5007,17));
assert.equal(matched.flight,17);
assert.deepEqual(opened,[16,17]);
await app.frame(single(5008,18));
await app.frame(single(5009,18));
assert.equal(app.Cast.syncedRecord(),null);
assert.equal(typeof finished,'function');
$('syncPast').onclick();
finished();await new Promise(resolve=>setTimeout(resolve,0));
assert.equal($('gpsSource').value,'auto');// Restore the previous mode on unsync.
assert.equal(app.Cast.syncedRecord(),null);
assert.equal($('linkedMode').textContent,'Webcast linked');
app.Cast.close();
assert.equal($('syncPast').hidden,true);
app.start(single(5011,15));
$('syncPast').onclick();
await app.frame(single(5012,15));
assert.equal($('gpsSource').value,'past');assert.equal(app.Cast.source(),'f15');
assert.equal($('linkedMode').textContent,'Flight 15 synced');
await app.frame(single(5013,16));
assert.equal($('gpsSource').value,'past');
assert.equal(matched.flight,16);
console.log('Past-flight GPS and community matching, missing labels, gaps, rewinds and canceled loads passed.');

// Repeated frames must not turn an active flight into a pad countdown.
app.Cast.close();app.noGPS();app.start(single(29400,16));
await app.frame(single(29401,16));
const good=app.Cast.frameData,beforeJump=app.Cast.count;
app.Cast.setStream({getTracks:()=>[]});
for(const seconds of [-43200,-43200,-43199,-43198,61200,61200]){
 await app.frame(single(seconds,16));
 assert.equal(app.Cast.frameData,good);
 assert.equal(app.Cast.count,beforeJump);
}
await app.frame(single(29402,16));
assert.equal(app.Cast.time(),29402);
assert.equal(app.Cast.count,beforeJump+1);
app.Cast.setStream(null);
console.log('Rejected repeated invalid webcast clocks, retained the previous solution and recovered.');
app.Cast.hold('No new frames.');
assert.equal($('signal').textContent,'WAITING FOR VIDEO');
app.setPixels(blank);await app.image(blank);
assert.equal($('signal').textContent,'WAITING FOR TELEMETRY');
assert.match($('readingNote').textContent,/Video received/);
app.Cast.hold('No new frames.');
assert.equal($('signal').textContent,'WAITING FOR VIDEO');

// A tab rewound from flight to the compact, clock-only countdown must
// eventually leave CHECKING CLOCK without inventing a pad gauge.
{
 const guard=Function('finite',cast.slice(cast.indexOf('let clockCandidate=null;'),cast.indexOf('function analyze(input=src)'))+';return suspectClock;')(Number.isFinite);
 const prior={seconds:219,observedFlight:16};
 const timer=seconds=>({seconds,flight:16,flightQuality:.65,speed:null,alt:null,right:false,fields:[],
  clock:{value:seconds,small:true,countdownFlight:16,quality:.93}});
 assert(guard(timer(-32),prior,0));
 assert(guard(timer(-32),prior,1000));
 assert(guard(timer(-32),prior,2000));
 assert(guard(timer(-31),prior,3000));
 assert(!guard(timer(-30),prior,4000));
 for(const t of [-32,-31,-30,-29])assert(guard({...timer(t),flight:null},prior,5000+1000*(t+32)));
 for(const t of [-32,-31,-30,-29])assert(guard({...timer(t),speed:2300},prior,10000+1000*(t+32)));
 for(const t of [-43200,-43199,-43198])assert(guard(timer(t),prior,20000+1000*(t+43200)));
 const unknown={seconds:219};
 assert(guard(timer(-32),unknown,25000));
 assert(guard({...timer(-31),flight:15,flightQuality:.91},unknown,26000));
 assert(guard(timer(-30),unknown,27000));
 assert(!guard(timer(-28),unknown,29000));
 console.log('Recovered a verified clock-only countdown after a rewind. Frozen, unlabeled and airborne resets remain blocked.');
}
