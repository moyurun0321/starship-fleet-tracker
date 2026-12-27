// Run the real linked webcast, mission plans and console with synthetic HUD
// readings. An isolated browser per test keeps the source caches independent.
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {webcastMapSource} from './webcast-map.mjs';
const names=['../orbit.js','console.js','forecast.js','coast.js','booster.js','fusion.js','attitude.js',
 'live-sky.js','mission-timeline.js','flight-model.js','launch-pads.js','launch-corridor.js','mission-plan.js','hud.js','glyphs.json','cast.js','../data/flight15.json'];
const sources=await Promise.all(names.map(f=>readFile(new URL('../tracker/deck/'+f,import.meta.url),'utf8')));
const [hud,mask,cast,archive]=sources.splice(-4);
const code=[...sources,hud.replace('__DIGITS__',()=>mask),await webcastMapSource(),
 cast.replace('function frame(b,input){','function frame(b,input){return new Uint8Array(1920*1080);')
     .replace('return {sync,mirror,','return {run,analyze,setStream(s){stream=s},get data(){return last},sync,mirror,'),
 `let synthetic;
  tab='flight';chart=clock=()=>{};HUD.read=()=>structuredClone(synthetic);
  return {Cast,MissionPlan,Fusion,
   schedule(n,t,details){schedule={missions:[{title:'Flight '+n,slug:'starship-flight-'+n,kind:'launch',
      target:Date.now()-1000*t,holdSeconds:null,details}]}},
   gps(n,t){
    const v={flight:n,id:'ship44',name:'Ship 44',met:t,gps:Date.now()/1000-gpsSec,lat:28.55,lon:-80.4,alt:30000,spd:1000};
    feed=[v];historyFeed={[v.id]:[v]};report='';
   },
   async direct(n,t,booster=false,focus='S'){
    mode='live';report='';StagePair.focus=focus;
    await MissionTimeline.get(n).pending;
    await loadRecording();
    const gps=Date.now()/1000-gpsSec;
    const s={flight:n,adaptive:true,id:'ship44',name:'Ship 44',met:t,gps,lat:28.55,lon:-78.5,alt:145000,spd:2400};
    const b={...s,id:'booster24',name:'Booster 24',lon:-80.24,alt:64000,spd:910};
    feed=booster?[s,b]:[s];
    historyFeed=Object.fromEntries(feed.map(p=>[p.id,[{...p,met:t-2,gps:gps-2,
      alt:p.alt+(p===s?-300:1200),lon:p.lon+(p===s?-.04:.014)},p]]));
    render();
   },
   start(q){synthetic=q;Cast.run($('still'),'image')},
   read(q){synthetic=q;Cast.analyze();Cast.analyze()}
  }`].join('\n;\n');
const details={
 launch:{name:'Test pad',id:'test',lat:28.51,lon:-80.6,alt:42},
 heading:85,boosterTarget:{name:'Test return pad',id:'north',lat:28.55,lon:-80.63},
 shipTarget:{name:'Remote target',id:'remote',lat:19,lon:126}
};
const milestones=[[150,'Stage separation'],[161,'Booster boostback ignition'],[196,'Booster boostback shutdown'],
 [409,'Booster catch'],[492,'Ship engine cutoff'],[7900,'Atmospheric entry'],[8550,'Ship catch']]
 .map(([seconds,label])=>({seconds,label}));
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const frame=(flight,seconds,extras={})=>({seconds,speed:null,alt:null,flight,right:false,dual:false,fields:[],
 hasDecimal:true,clock:{quality:.99,value:seconds},flightQuality:.99,...extras});
function browser(){
 const noop=()=>{},ctx=new Proxy({},{get:()=>noop});
 const elements={},$=k=>elements[k]??=element();
 function element(){
  const listeners={};
  return {value:'',textContent:'',innerHTML:'',dataset:{},classList:ctx,style:{},hidden:false,
   getContext:()=>ctx,add:noop,setAttribute:noop,getAttribute:()=>null,replaceChildren:noop,removeAttribute:noop,pause:noop,load:noop,
   addEventListener:(k,f)=>listeners[k]=f,dispatchEvent(e){return listeners[e.type]?.()??this['on'+e.type]?.()}};
 }
 const document={getElementById:$,querySelectorAll:()=>[],querySelector:element,createElement:element};
 $('gpsSource').value='auto';$('feedStage').value='auto';$('dragBeta').value='auto';$('orbits').value='1';
 $('returnFallback').checked=$('launchFallback').checked=true;
 $('watch').hidden=true;$('player').clientWidth=900;$('player').clientHeight=505;
 $('still').naturalWidth=1920;$('still').naturalHeight=1080;
 const view={opened:[],requests:[],shared:[]};
 const WebcastRecording={async open(flight,opts){
  assert.equal(opts.pastOnly,true);
  view.opened.push(flight);
  const epoch=1800000000;
  return {flight,first:5000,last:5020,epoch,rows:[],dispose(){this.disposed=true},
   at(t){return t===5010?null:{flight,t,met:t,gps:epoch+t-315964782,lat:10,lon:12,alt:261000}}};
 }};
 const mocks={document,WebcastRecording,Community:{connected:noop,display(p){view.matched=p},latest:()=>null,
  contribute(q,fix){view.shared.push(fix)}},Option:class{},Window:class{},window:ctx,ResizeObserver:class{observe(){}},Model:ctx,
  Globe:{update(point,trail,_,others,focus,otherTrail,cam,route,envelope,boosterRoute){Object.assign(view,{point,trail,others,envelope,route,boosterRoute})},paint:noop},
  Observer:{liveMode:()=>false,update:noop},
  fetch:async url=>{
   view.requests.push(url);
   if(url==='/flight15-replay.json')return Response.json(JSON.parse(archive));
   const slug=new URL(url,'https://test.invalid').searchParams.get('flight');
   return Response.json({slug,milestones:slug==='starship-flight-17'?milestones:[]});
  }};
 const app=new Function(...Object.keys(mocks),code)(...Object.values(mocks));
 async function source(value){$('gpsSource').value=value;await $('gpsSource').dispatchEvent(new Event('change'));await tick()}
 async function read(q){app.read(q);await tick()}
 async function start(q){app.start(q);await tick();await read(q)}
 return {app,$,view,source,read,start};
}

test('Only Webcast suppresses landing priors and historical coordinates',async()=>{
 const {app,source,start,view}=browser();
 await source('webcast');
 await start(frame(16,6000,{alt:2,speed:432,fields:[{},{}]}));
 assert.equal(app.Cast.data.webcastOnly,true);
 assert.equal(app.Cast.data.site,null);
 assert.doesNotMatch(app.Cast.data.result.pose?.source||'',/Entry · estimated pose|Landing · estimated pose/);
 assert.ok(!view.point&&!app.Cast.data.scenario);
 assert.ok(!view.requests.includes('/flight15-replay.json'));
 assert.deepEqual(view.opened,[]);
});

test('Webcast and GPS permits matching GPS without a modeled booster',async()=>{
 const {app,$,source,start,view}=browser();
 await source('flight');$('feedStage').value='B';
 await start(frame(15,370,{speed:450,alt:1,dual:true,fields:[{},{},{},{}]}));
 assert.ok(app.Cast.strict());
 assert.ok(view.requests.includes('/flight15-replay.json'));
 assert.doesNotMatch($('technical').innerHTML,/Position estimate/);
 assert.ok(!view.point?.illustrative);
 assert.ok(!app.Cast.data.result.pose?.assumed);
});

test('Sync with past flights uses a matched recording and handles a coverage gap',async()=>{
 const {app,$,source,start,read,view}=browser();
 await source('past');$('feedStage').value='S';
 await start(frame(16,5002));
 assert.equal(view.matched?.flight,16);
 assert.equal(view.matched?.met,5002);
 assert.deepEqual(view.opened,[16]);
 await read(frame(16,5010));
 assert.ok(!app.Cast.syncedPoint());
 $('feedStage').value='B';
 await read(frame(16,378));
 assert.ok(!view.point?.illustrative,'Missing archive coverage must not silently select a planned booster');
 await source('webcast');
 assert.ok(!app.Cast.syncedRecord());
 assert.ok(!view.point);
});

test('Auto honors the ascent estimate toggle on the same frame',async()=>{
 const {$,start,read,view}=browser();
 $('feedStage').value='S';$('launchFallback').checked=false;
 await start(frame(16,90));
 assert.ok(!view.point,'Disabled fallback must not draw the reference ship');
 $('launchFallback').checked=true;$('launchFallback').onchange();
 await read(frame(16,90));
 assert.ok(view.point?.proxy||view.point?.illustrative,'Enabled fallback draws an estimate');
 $('launchFallback').checked=false;$('launchFallback').onchange();
 await read(frame(16,90));
 assert.ok(!view.point,'Disabling estimates clears any previously drawn proxy');
});

test('Auto uses new mission details and discards the plan in Only Webcast',async()=>{
 const {app,$,source,start,read,view}=browser();
 app.schedule(17,90,details);
 $('feedStage').value='S';
 await start(frame(17,89));
 await read(frame(17,90));
 const mission=app.MissionPlan.get(17);
 assert.equal(mission.split,150);
 assert.equal(mission.shipLanding,8550);
 assert.equal(mission.boosterLanding,409);
 assert.equal(mission.shipTarget.id,'remote');
 assert.ok(view.point?.illustrative&&view.point?.scenario,'Missing new-flight ascent estimate');
 assert.equal(view.point.flight,17);
 assert.ok(view.point.uncertaintyKm>0);
 assert.ok(app.MissionPlan.range(view.point,details.launch)<100000);
 await source('webcast');
 await read(frame(17,91));
 assert.ok(!view.point&&!view.envelope);
 assert.ok(!app.Cast.data.site&&!app.Cast.data.scenario);
});

test('Webcast and GPS admits only a current, same-flight fix',async()=>{
 const {app,$,source,start,read,view}=browser();
 app.schedule(17,90,details);
 await source('flight');$('feedStage').value='S';
 await start(frame(17,89));
 app.Cast.setStream({getTracks:()=>[]});
 app.gps(18,90);
 await read(frame(17,90));
 assert.ok(app.Cast.data.canUseGPS);
 assert.ok(!view.point,'Flight 18 is not the webcast flight');
 app.gps(17,91);
 await read(frame(17,91));
 assert.equal(view.point?.reference,'Live ship GPS');
 assert.equal(view.point.lat,28.55);
 app.schedule(17,3000,details);
 app.gps(17,92);
 await read(frame(17,92));
 assert.ok(!app.Cast.data.canUseGPS&&!view.point,'Matching the number alone does not prove a live webcast');
 app.schedule(17,93,details);
 app.gps(17,93);
 await read(frame(17,93));
 assert.equal(view.point?.reference,'Live ship GPS');
 await source('webcast');
 await read(frame(17,94));
 assert.ok(!view.point&&!app.Cast.data.canUseGPS);
 assert.ok(!view.shared.some(p=>p?.globe),'GPS must not be labeled as a webcast globe fix');
});

test('Inclination alone gives a range around the current pad, never a unique heading',async()=>{
 const {app,start,read,view}=browser();
 app.schedule(17,90,{...details,heading:null,inclination:38});
 await start(frame(17,89));
 await read(frame(17,90));
 assert.ok(!view.point);
 assert.deepEqual(view.envelope?.center,{lat:details.launch.lat,lon:details.launch.lon});
 assert.equal(view.envelope.bearings.length,2);
 assert.ok(view.envelope.outerKm>view.envelope.innerKm);
});

test('New flight uses separate staging, booster recovery and ship return clocks',async()=>{
 const {app,$,start,read,view}=browser();
 app.schedule(17,90,details);
 await start(frame(17,89));
 await read(frame(17,90));
 await read(frame(17,149));
 assert.ok(!app.Cast.data.scenario?.B);
 await read(frame(17,151));
 assert.ok(app.Cast.data.scenario?.B?.point?.illustrative);
 $('feedStage').value='B';
 assert.ok(view.boosterRoute?.impact);
 assert.equal(view.boosterRoute.origin,'Booster');
 await read(frame(17,280));
 assert.ok(view.point.dual&&view.route?.impact&&view.route.modeledBooster);
 assert.equal(view.route.beta,15000);
 assert.equal(view.route.origin,'Booster');
 await read(frame(17,408));
 assert.ok(view.point?.illustrative&&view.point?.dual);
 assert.ok(app.MissionPlan.range(view.point,details.boosterTarget)<1000);
 await read(frame(17,410));
 assert.ok(!view.boosterRoute&&view.route?.origin!=='Booster');
 assert.ok(!app.Cast.data.scenario?.B&&!view.point?.dual);
 $('feedStage').value='S';
 await read(frame(17,493));
 assert.ok(!view.point&&!view.envelope);
 await read(frame(17,8540));
 const p=view.point||view.envelope?.center;
 assert.ok(app.MissionPlan.range(p,details.shipTarget)<5000,'Return uses the declared target');
 await read(frame(17,8552));
 assert.ok(!view.point&&!view.envelope);
});

test('Flight identification changes retire the previous GPS match before using a new launch site',async()=>{
 const {app,source,start,read,view}=browser();
 app.schedule(17,-60,details);
 await source('flight');
 await start(frame(15,89));
 assert.equal(view.point?.id,'ship42');
 await read(frame(17,-61));
 assert.notEqual(view.point?.id,'ship42');
 await read(frame(17,-60));
 assert.equal(app.Cast.data.observedFlight,17);
 assert.ok(app.Cast.strict());
 await source('auto');
 await read(frame(17,-59));
 assert.equal(view.point?.id,details.launch.id);
 await source('webcast');
 await read(frame(17,-58));
 assert.ok(!view.point&&!app.Cast.data.site);
});

test('A fresh orbital fit can replace an old course projection, while direct fixes and GPS orbit fits win',()=>{
 const {app}=browser();
 const q={phase:{id:'orbit'},seconds:5000};
 const fit={phaseFit:true,filtered:true,filterCount:8,lat:28,lon:150,alt:260000,velocity:{speed:7600},age:0};
 const bridge={estimated:true,baseTime:4975,lat:28.09,lon:150,alt:260500};
 const pick=(b={},f={})=>app.Fusion.preferOrbit(q,{...bridge,...b},{...fit,...f});
 assert.ok(pick());
 assert.ok(!pick({estimated:false}));
 assert.ok(!pick({baseTime:4998}));
 assert.ok(!pick({reference:'GPS orbit fit'}));
 assert.ok(!pick({},{age:15}));
 assert.ok(!pick({},{lon:160}));
 assert.ok(!pick({},{filterCount:2}));
 q.phase.burn='Deorbit burn';
 assert.ok(!pick());
});

test('Flight 17 GPS uses the planned booster only until independent booster fixes arrive',async()=>{
 const {app,view}=browser();
 app.schedule(17,300,details);
 await app.direct(17,300);
 assert.ok(view.boosterRoute?.impact&&view.boosterRoute.modeledBooster);
 await app.direct(17,300,false,'B');
 assert.ok(view.route?.impact&&view.route.modeledBooster&&view.point.scenario);
 await app.direct(17,300,true);
 assert.ok(view.boosterRoute?.impact&&!view.boosterRoute.modeledBooster);
 assert.equal(view.others[0].id,'booster24');
 await app.direct(17,300,true,'B');
 assert.equal(view.point.id,'booster24');
 assert.ok(view.route?.impact&&!view.route.modeledBooster);
 assert.equal(view.route.origin,'Booster');
});

test('A confirmed past webcast gets its own pad immediately and cannot carry it to another flight',async()=>{
 const {app,$,start,read,source,view}=browser();
 await start(frame(14,-10));
 assert.equal(app.Cast.data.site,null,'A single reading cannot select a historical pad');
 await read(frame(14,-9));
 assert.equal(app.Cast.data.observedFlight,14);
 assert.equal(app.Cast.data.site?.id,'starbase-2');
 assert.equal(app.Cast.skyPosition()?.lon,-97.158038);
 assert.match($('flightMatch').textContent,/Starbase Pad 2/);
 assert.equal($('launchFallback').disabled,false);
 assert.equal($('returnFallback').disabled,true);
 assert.ok(!app.Cast.data.archive&&!app.Cast.data.mission);
 await read(frame(11,-8));
 assert.equal(app.Cast.data.site,null);
 await read(frame(11,-7));
 assert.equal(app.Cast.data.site?.id,'starbase-1');
 assert.equal(app.Cast.skyPosition()?.lon,-97.15445);
 await read(frame(17,-6));
 await read(frame(17,-5));
 assert.equal(app.Cast.data.site,null);
 assert.ok(!app.Cast.skyPosition());
 assert.doesNotMatch($('flightMatch').textContent,/Starbase/);
 await source('webcast');
 await read(frame(14,-4));
 await read(frame(14,-3));
 assert.equal(app.Cast.data.observedFlight,14);
 assert.match($('flightMatch').textContent,/Starbase Pad 2/);
 assert.equal(app.Cast.data.site,null);
 assert.ok(!app.Cast.skyPosition()&&!view.point&&!app.Cast.data.scenario);
});

test('Flight 14 T+116 s uses the Flight 15 course only as an Auto illustration',async()=>{
 const {app,$,start,read,source,view}=browser();
 app.schedule(14,116,{launch:{id:'starbase-2',lat:25.99683,lon:-97.158038,name:'Starbase Pad 2'}});
 const ascent=t=>frame(14,t,{right:true,dual:false,alt:34.6,speed:4504,fields:[null,null,{quality:.99},{quality:.99}]});
 await start(ascent(115));
 await read(ascent(116));
 const sim=app.Cast.data.scenario?.S;
 assert.ok(sim?.point?.illustrative,sim?.label);
 assert.ok(!view.envelope&&view.point?.scenario);
 assert.ok(view.point.lon>-97.158038&&view.point.velocity.bearing>60&&view.point.velocity.bearing<130);
 assert.equal(view.point.alt,34600);
 assert.match($('mapTitle').textContent,/FLIGHT 15 COURSE/);
 assert.match($('technical').innerHTML,/≈ .*°/);
 assert.ok(!view.shared.some(p=>p?.illustrative));
 await source('webcast');
 await read(ascent(117));
 assert.ok(!app.Cast.data.scenario&&!view.point);
});

const cape={id:'lc-39a',name:'LC-39A',lat:28.60828,lon:-80.60085};
test('Auto uses the LC-39A sector until a matching launch corridor arrives, then yields to GPS',async()=>{
 const {app,$,start,read,view,source}=browser();
 app.schedule(17,90,{launch:cape,inclination:38});
 await start(frame(17,89));
 await read(frame(17,90));
 assert.deepEqual(view.envelope.sector,[40,115]);
 assert.ok(view.envelope.bearings.every(x=>x>=40&&x<=115));
 assert.match($('mapTitle').textContent,/FAA LAUNCH SECTOR/);
 assert.ok(!view.point);
 const corridor={flight:17,pad:cape.id,start:Date.now()-600000,end:Date.now()+600000,bearing:65,spread:19};
 app.schedule(17,91,{launch:cape,corridor});
 await read(frame(17,91));
 assert.match(view.point.reference,/USCG corridor · est. 65°/);
 assert.ok(view.point.illustrative&&view.point.lat>cape.lat&&view.point.lon>cape.lon);
 assert.ok(!view.envelope);
 assert.ok($('noticePanel').hidden);
 app.schedule(17,92,{launch:cape,corridor,heading:112});
 await read(frame(17,92));
 assert.ok(view.point.lat<cape.lat);
 assert.doesNotMatch(view.point.reference,/USCG/);
 app.schedule(17,93,{launch:cape,corridor:{...corridor,end:Date.now()-900000}});
 await read(frame(17,93));
 assert.ok(view.envelope.sector&&!view.point);
 app.schedule(17,94,{launch:cape,corridor});
 app.Cast.setStream({getTracks:()=>[]});
 app.gps(17,94);
 await read(frame(17,94));
 assert.ok(!view.point?.illustrative&&view.point?.lat===28.55);
 await source('webcast');
 await read(frame(17,95));
 assert.ok(!view.point&&!view.envelope);
});
test('A pasted notice is scoped to the current launch, removable, and never a shared fix',async t=>{
 t.mock.method(Date,'now',()=>1900000090000);
 const {app,$,start,read,view}=browser();
 app.schedule(17,90,{launch:cape});
 await start(frame(17,89));await read(frame(17,90));
 assert.equal($('noticePanel').hidden,false);
 const text='SPACE LAUNCH OPERATIONS FOR STARSHIP FLIGHT 17: A. FROM 28-37-03N/080-36-08W TO 28-56-00N/080-12-00W TO 28-52-00N/080-07-00W TO 28-34-00N/080-21-00W TO 28-28-29N/080-32-03W TO BEGINNING 17/1700 MAR 30 TO 17/1900 MAR 30';
 $('noticeText').value=text.replace('FLIGHT 17','FLIGHT 18');
 $('noticeApply').onclick();
 assert.match($('noticeResult').textContent,/No match/);
 $('noticeText').value=text;$('noticeApply').onclick();
 await read(frame(17,91));
 assert.match(view.point.reference,/Pasted notice/);
 assert.ok(view.shared.every(p=>!p?.illustrative));
 $('noticeClear').onclick();
 await read(frame(17,92));
 assert.ok(view.envelope.sector&&!view.point);
});
