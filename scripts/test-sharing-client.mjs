// Exercise the actual tab sender and a separate viewer with mocked transport.
// No production requests or browser storage.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const read=path=>readFileSync(new URL('../tracker/'+path,import.meta.url),'utf8');
const shell=read('deck/console.js');
const geo=shell.slice(shell.indexOf('function advanceTrack('),shell.indexOf('function liveStep('));
const ui=shell.split('\n').filter(line=>/^const (fmt|esc|metric|met|rows)=/.test(line)).join('\n');
const boot=Function('$','fetch','performance','Cast',[
 read('orbit.js'),read('deck/coast.js'),read('deck/attitude.js'),geo,ui,
 read('deck/mission-timeline.js'),read('deck/contribution-gate.js'),read('deck/community.js'),
 `const gpsSec=315964782,finite=Number.isFinite,mode='live',noop=()=>{},Observer={update:noop},
  twoDigits=n=>String(n).padStart(2,'0'),wrap=a=>(a+540)%360-180;
  let chartData,trail,chosen,vehicle,modelChoice,tab='flight';
  const Option=class{},Model={choose:noop,split:noop,reference:noop,align:noop},
   Globe={update:(p,rows)=>{trail=rows}},clock=noop,render=noop,
   chart=rows=>{chartData=rows},flag=noop,coastControl=noop,followCamera=noop;
  return {app:Community,trail:()=>trail,chart:()=>chartData};`
].join('\n;'));
const els=new Map();
const $=id=>{
 if(!els.has(id))els.set(id,{value:'',classList:{toggle(){}},dataset:{},replaceChildren(){}});
 return els.get(id);
};
$('gpsSource').value='auto';$('orbits').value='1';$('dragBeta').value='auto';
let now=0,reply,posts=[],postResult={accepted:true,lag:2};
const perf={now:()=>now*1000},fetch=(url,options)=>{
 assert.equal(url,options.method==='POST'&&[15,16].includes(JSON.parse(options.body).flight)?'/community?archive=1':'/community');
 if(options.method==='POST'){
  assert.equal(options.credentials,'omit');
  assert.equal(options.referrerPolicy,'no-referrer');
  posts.push(JSON.parse(options.body));
  return Response.json(postResult,{status:postResult.reason?422:200});
 }
 return Response.json(reply);
};
const {app}=boot($,fetch,perf,{linked:()=>true});
const box=$('shareTelemetry'),note=$('shareStatus');
const optIn=()=>{assert(!box.disabled);box.checked=true;box.onchange()};
function packet(t,flight,extra={},fix=null){
 now=t;
 const f={ss:'Webcast',hs:'Webcast',s:360,h:12.3};
 return app.contribute({observedFlight:flight,seconds:t,fused:{A:f,S:f},phase:{id:'launch'},...extra},fix);
}
app.connected(true);
for(const id of [0,undefined,15]){
 app.mission(id);assert(box.disabled&&!box.checked);
}
app.mission(17);
await packet(1,17);await packet(7,17);
assert.equal(posts.length,0);
optIn();
await packet(10,17,{right:true});
app.mission(17);
await packet(16,17,{right:true,fused:{A:{ss:'Webcast',hs:'Webcast',s:180,h:1.1}}});
assert.equal(posts.length,1);
assert.equal(posts[0].phase,'launch');assert.equal(posts[0].flight,17);
assert.equal(posts[0].alt,1100);
assert.equal(posts[0].speed,50);
assert(posts[0].session>512);
await packet(17,17,{dual:true,fields:[{quality:.02},{},{quality:1},{quality:1}]});
assert.equal(posts.at(-1).alt,12300);
await packet(18,17,{phase:null,learning:{count:200,span:10800,period:5400}});
assert.equal(posts.at(-1).phase,'track');
assert.equal(posts.at(-1).period,undefined);
assert.equal(posts.at(-1).fixes,undefined);
assert.match(note.textContent,/Flight 17/);
const count=posts.length;
app.mission(18);assert(!box.disabled&&!box.checked);
await packet(24,18);await packet(30,18);
assert.equal(posts.length,count);
optIn();
await packet(31,18,{archive:{id:'ship42'}});
assert(!box.checked&&box.disabled);
for(const source of ['plan','f15','orbit']){
 $('gpsSource').value=source;app.mission(18);assert(box.disabled);
}
$('gpsSource').value='auto';app.mission(18);optIn();
for(const t of [81200,81206]){
 const fix={met:t,flight:18,lat:1,lon:2,globe:true,age:0,phaseFit:true,
  planeFit:true,velocity:{bearing:60,vz:0},orbitCurve:[t-6000,12000,t,...Array(17).fill(0)]};
 await packet(t,18,{phase:{id:'orbit'},globe:{},inclination:30,
  learning:{count:200,span:12000,period:5400},acceptedGlobe:{lat:1.01,lon:2.02},
  fused:{S:{ss:'Webcast',hs:'Webcast',s:26460,h:265}}},fix);
}
assert.equal(posts.at(-1).flight,18);
assert.equal(posts.at(-1).phase,'orbit');
assert.equal(posts.at(-1).orbitCurve.length,20);
assert.deepEqual(posts.at(-1).raw,[1.01,2.02]);
postResult={reason:'unverified'};
await packet(81207,18,{phase:{id:'entry'}});
assert.match(note.textContent,/unconfirmed/);
assert.equal(posts.at(-1).phase,'entry');
app.mission(0);assert(box.disabled&&!box.checked);
assert(!$('contributeControl').hidden);
assert.match(note.textContent,/flight number and mission clock/);
$('gpsSource').value='f15';
app.mission(15,'archive');
assert(!box.checked&&!box.disabled&&!$('contributeControl').hidden);
assert.match(note.textContent,/archive only/);
postResult={accepted:true,mode:'archive'};
optIn();
const start=posts.length;
const raw={labelFlight:15,archive:{lat:15,lon:10},speed:900,alt:12.5,fields:[{quality:.9},{quality:.85}]};
await packet(-60,15,{...raw,clock:{paused:true}});
await packet(121,15,raw);
await packet(127,15,raw,{met:127,lat:15,lon:10,globe:true,age:0});
assert.equal(posts.length,start+1);
assert.equal(posts.at(-1).flight,15);
assert.equal(posts.at(-1).lat,null);
assert.equal(posts.at(-1).alt,12500);
assert.equal(posts.at(-1).speed,250);
assert.match(note.textContent,/public archive only/);
await packet(128,15,{...raw,labelFlight:16});
assert(!box.checked&&box.disabled&&!$('contributeControl').hidden);
assert.equal(posts.length,start+1);
$('gpsSource').value='auto';
app.mission(16,'archive');
assert(!box.disabled&&!box.checked&&!$('contributeControl').hidden);
optIn();
for(const t of [150,156])await packet(t,16,{...raw,labelFlight:16});
assert.equal(posts.at(-1).flight,16);
assert.equal(posts.at(-1).lat,null);
app.mission(17,'archive');optIn();app.mission(17,'live');
assert(!box.checked&&!box.disabled&&!$('contributeControl').hidden);
optIn();
for(const t of [201,207])await packet(t,17,{labelFlight:17,
 fields:[{quality:.94,value:1080},{quality:.93,value:7.8}],fused:{S:{ss:'API',hs:'API',h:7.9,s:1060}}});
assert.equal(posts.at(-1).flight,17);
assert.equal(posts.at(-1).alt,7800);
assert.equal(posts.at(-1).speed,300);
app.connected(false);
assert($('contributeControl').hidden);
const viewer=boot($,fetch,perf,{linked:()=>false});
const view=viewer.app;
const epoch=1900000000;
const coast={map:3,age:0,phase:'orbit',speed:7350,alt:265000,lat:24,lon:12,bearing:60,vz:0,inclination:30};
async function poll(flight,t,sample){
 now=t;
 reply={flight,epoch,now:epoch+t,sample:sample&&{...sample,received:epoch+t,t}};
 await view.poll();const p=view.latest();
 if(p)view.display(p,true);
 return p;
}
let state=await poll(17,81200,coast);
assert.equal(state.flight,17);assert(state.adaptive);
assert.match($('dataTitle').textContent,/17/);
assert.match($('technical').innerHTML,/Orbit/);
assert.doesNotMatch($('technical').innerHTML,/G31-3/);
assert.equal($('scopeLabel').textContent,'Starship');
assert.equal(view.frame(state,now*1000+3000).met,81203);
assert.equal(viewer.trail().length,1);
state=await poll(17,81210,null);
assert(state?.projection&&state.adaptive&&state.gap===10);
assert.equal(viewer.chart().length,1);
assert.equal(await poll(17,81240,null),null);
await poll(17,81241,coast);
assert.equal(viewer.chart().length,2);
state=await poll(18,15,{phase:'launch',alt:1120,speed:114,lat:null,lon:null,bearing:null,vz:null});
assert.equal(state.flight,18);assert.equal(state.met,15);
assert.equal(viewer.trail().length,0);assert.equal(viewer.chart().length,1);
assert.equal(viewer.chart()[0].alt,1120);
assert.equal(await poll(18,17,null),null);
await poll(18,2000,coast);
await poll(18,2001,{...coast,phase:'powered'});
assert.equal(await poll(18,2002,null),null);
await poll(18,2020,coast);
assert.equal(await poll(19,2021,null),null);
assert.equal(await poll(19,2022,{...coast,flight:18}),null);
console.log('Independent multi-flight opt-ins, stack gauges, short orbital gaps, late entry and receiver isolation passed.');
