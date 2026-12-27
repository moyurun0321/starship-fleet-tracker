// Exercise source transitions with the real poller, clock, orbit fitter,
// pass predictor and sky panel. No prerecorded points in the live fixture.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const files=['orbit.js','deck/sun.js','deck/console.js','deck/forecast.js','deck/coast.js','deck/booster.js','deck/attitude.js','deck/live-sky.js','deck/observer.js'];
const scripts=await Promise.all(files.map(f=>readFile(new URL('../tracker/'+f,import.meta.url),'utf8')));
const els={},noop=()=>{},ctx=new Proxy({},{get:()=>noop});
function element(){
 return {value:'',hidden:false,checked:false,textContent:'',dataset:{},children:[],options:[],
 classList:{add:noop,remove:noop,toggle:noop},setAttribute:noop,addEventListener:noop,getAttribute:()=>null,
 getContext:()=>ctx,append(x){this.children.push(x)},replaceChildren(...c){this.children=c},add:noop};
}
const $=id=>els[id]??=element();
const doc={getElementById:$,createElement:element,querySelector:element,querySelectorAll:()=>[],addEventListener:noop};
$('watch').hidden=true;$('cutoff').value='0°';$('orbits').value='2';$('dragBeta').value='60000';$('gpsSource').value='auto';
let now=Date.parse('2026-12-21T20:59:30Z'),payload={},sight,linked=false,requests=0,globe,marker;
const gps=()=>now/1000-315964782;
const mocks={document:doc,Date:class extends Date{static now(){return now}},setInterval:noop,ResizeObserver:class{observe(){}},
 localStorage:{getItem:()=>null,setItem:noop},Option:class{},Cast:{sync:noop,linked:()=>linked,capturing:()=>linked,time:()=>205},
 Model:ctx,Globe:{paint:noop,setObserver:s=>marker=s,observe:o=>sight=o,update:(...a)=>globe=a,resume:noop,retarget:noop},
 fetch:async url=>{assert(url.startsWith('/telemetry?'));requests++;if(!payload)throw Error();return Response.json(payload)}};
const test=new Function(...Object.keys(mocks),scripts.join('\n;\n')+`
chart=()=>{};
recording=[{met:0,lat:10,lon:4,alt:1000},{met:60,lat:10,lon:6,alt:100000}];
replay={liftoffUnix:1794672000};
forecastRows=recording;
mode='live';seconds=12;
return {LiveSky,Observer,Orbit,refresh,clock,render,
 setMode:m=>mode=m, clearArchive(){recording=forecastRows=new Proxy([],{get(){throw Error('Archive touched after launch')}})}}`)(...Object.values(mocks));
const {LiveSky,Observer,Orbit,refresh}=test;
$('watchOpen').onclick();
async function locate(lat,lon){$('place').value=lat+','+lon;await $('findPlace').onsubmit({preventDefault:noop})}
await locate(10,6);
assert.deepEqual(marker,{lat:10,lon:6});
$('clearSite').onclick();
assert.equal(marker,null);
await locate(10,6);
assert.equal($('watchMode').value,'active');
assert(Observer.liveMode());
assert.match($('watchSource').textContent,/Waiting for a live ship position/);
assert.equal(sight.current,null);
$('watchMode').value='demo';Observer.update();
assert.match($('watchSource').textContent,/historical Ship 42/);
assert.equal(sight.current.name,'Ship 42');
$('watchMode').value='active';Observer.update();
assert.equal(sight.current,null);
const ship=(met,alt,lon=6)=>({current:{latitude:10,longitude:lon,altitude:alt,gps_time:gps(),mission_time:met}});
payload={ship42:ship(500,250000),ship43:ship(-25,100)};
await refresh();assert.equal(requests,1);assert(Observer.liveMode());assert.equal(sight.current,null);
now+=31000;
Observer.update();
assert(Observer.liveMode());assert.equal(sight.current,null);assert($('skyView').hidden);
test.clearArchive();
const update=async(met,alt,lon=6)=>{
 payload={ship42:ship(500,250000),booster23:ship(met,45000,5),ship43:ship(met,alt,lon)};
 await refresh()
};
await update(1,102);
assert.match($('mission').textContent,/T\+00:00:01/);
assert.equal(sight.current.alt,102);
now+=10000;await update(11,540);
assert.match($('watchSource').textContent,/Short GPS trend/);
assert.equal(sight.current.name,'Ship 43');
assert.equal(sight.route.length,121);
assert(Math.abs(sight.route.at(-1).alt-(540+40*43.8))<.01);
assert(!JSON.stringify(els).includes('Ship 42 · replay'));
test.setMode('cast');linked=true;$('gpsSource').value='auto';
now+=10000;
payload={ship43:ship(21,1250)};
payload.ship43.trajectory=[{time:gps(),latitude:10,longitude:6,altitude:1250},{time:gps()+60,latitude:10,longitude:6,altitude:15000}];
await refresh();
assert.match($('watchSource').textContent,/Feed projection/);
assert.equal(sight.route.at(-1).alt,15000);assert.match($('mission').textContent,/03:25/);
payload.ship43.trajectory[1].altitude=-17624;
await refresh();assert.match($('watchSource').textContent,/Short GPS trend/);
payload.ship43.trajectory[1].altitude=15000;
payload.ship43.trajectory[0].time-=3600;
await refresh();assert.match($('watchSource').textContent,/Short GPS trend/);
now+=40000;Observer.update();assert(sight.current);now+=1000;Observer.update();
assert($('skyView').hidden);assert.equal(sight.current,null);assert.equal($('passList').children.length,0);
await locate(11,6);assert.equal(sight.site.lat,11);
payload={ship42:ship(2000,250000),booster23:ship(57,10000)};
await refresh();assert.equal(sight.current,null);assert.match($('skyFix').textContent,/Waiting/);
payload=null;await refresh();assert.equal(sight.current,null);
linked=false;test.setMode('live');
for(const t of [130,140,150,160]){
 now+=10000;payload={ship43:ship(t,50000+(t-130)*830,6+(t-130)*.012)};
 await refresh()
}
assert.equal(globe[3][0].id,'booster23');assert(globe[3][0].estimated);assert.equal(globe[5].at(-1).met,160);
assert(!$('stageSwitch').hidden);
const fixTime=globe[0].met;now+=40000;test.render();
assert(globe[0].estimated);assert.equal(globe[0].met,fixTime+40);
const endLon=globe[0].lon;now+=1000;test.render();
assert(globe[0].expired);assert.equal(globe[0].lon,endLon);assert.equal(globe[7],null);
now-=41000;test.render();
$('followBooster').onclick();assert.equal(globe[0].id,'booster23');assert(globe[0].estimated);
assert.match($('feedNote').textContent,/No booster GPS/);
assert.match($('metrics').innerHTML,/Estimated/);
payload.boosterGauges={met:160,gps:gps(),h:75.4,s:6100};
await refresh();assert.match($('metrics').innerHTML,/75.4/);assert.match($('metrics').innerHTML,/6,100/);
assert.equal(globe[0].id,'booster23');assert(globe[0].estimated);assert.equal(globe[0].alt,75400);
assert.match($('skyFix').textContent,/Ship 43 GPS/);
$('followShip').onclick();
now+=10000;await update(170,91000,6.5);
$('followBooster').onclick();assert.equal(globe[0].id,'booster23');assert(!globe[0].estimated);
assert.equal(globe[3][0].id,'ship43');
assert.match($('skyFix').textContent,/Ship 43 GPS/);
const over=Orbit.demoPoint(90);await locate(over.lat,over.lon);
for(let t=0;t<=40;t+=10){
 now+=10000;
 const a=Orbit.demoPoint(t);
 payload={booster23:ship(2000+t,95),ship43:{current:{...a,gps:gps(),met:2000+t}}};
 await refresh()
}
assert.match($('watchSource').textContent,/GPS orbital fit/);
assert.match($('watchSource').textContent,/Through expected entry/);
assert.equal(sight.current.name,'Ship 43');
assert(sight.route.length>100);assert(!promptText().includes('Ship 42'));
assert(Math.abs(sight.current.lat-over.lat)<.1);
function promptText(){return ['skyFix','watchSource','skyNow','passTimes'].map(k=>$(k).textContent).join(' ')}
console.log(promptText());
payload={boosterGauges:{gps:gps(),met:213,h:90.6,s:1796}};await refresh();
assert.match($('metrics').innerHTML,/90.6/);
assert.equal(globe[0],null);assert.equal(globe[7],null);
assert.equal(sight.current,null);
payload={};await refresh();
assert.equal(sight.current,null);assert.equal(sight.route.length,0);
assert.equal($('skyView').hidden,true);
console.log('Prelaunch, delayed feed, ascent, malformed projections, booster, linked clock, orbit, outage and recovery passed.');
// A webcast estimate belongs to the current frame, even with GPS off.
// A position gives a sky direction. Only a course supports a pass.
linked=true;test.setMode('cast');$('watchMode').value='active';$('gpsSource').value='off';
let video={lat:10,lon:6,alt:260000,utc:now/1000,met:4000,flight:16,skyKind:'Webcast globe',name:'Starship · est.'};
mocks.Cast.skyPosition=()=>video;
await locate(10,6);
assert(!Observer.watching16());assert(Observer.liveMode());
assert.match($('skyFix').textContent,/Webcast globe.*elevation/);
assert.equal(sight.route.length,0);assert.equal(sight.current.name,'Starship · est.');
video.velocity={horizontal:7300,vz:0,bearing:95};
$('orbits').value='1';
Observer.update();
assert.equal(sight.route.length,121);assert.match($('watchSource').textContent,/Low confidence/);
const future=LiveSky.predict(video);
assert(future.throughEntry&&future.planned);
assert.equal(future.route.at(-1).t,79801-video.met);
assert(Math.abs(future.route.at(-1).alt-85000)<1000);
assert(future.route.every((p,i,a)=>!i||p.t>a[i-1].t&&p.t-a[i-1].t<=16.01));
assert.match($('watchSource').textContent,/Assumes planned deorbit/);
const passes=$('passList').children;
assert(passes.length>4);
passes.at(-1).onclick();
assert(sight.utc>video.utc+4*Orbit.demoPeriod&&sight.utc<=video.utc+79801-video.met);
assert.match(passes.at(-1).textContent,/\d\d:\d\d/);
passes[0].onclick();
assert(!LiveSky.predict({...video,diverted:true}).planned);
const afterBurn=LiveSky.predict({...video,met:77738});
assert(!afterBurn.planned&&afterBurn.route.at(-1).t===79801-77738);
assert.equal(LiveSky.predict({...video,flight:15}).route.at(-1).t,79846-video.met);
assert(!LiveSky.predict({...video,met:77730}).planned);
assert(!LiveSky.predict({...video,met:79802}).planned);
assert(!LiveSky.predict({...video,velocity:{horizontal:6000,vz:-200,bearing:95}}).throughEntry);
console.log('Sky View reaches entry independently of map span, including the final pass and burn boundaries.');
$('skySeek').value=50;$('skySeek').oninput();const scrub=sight.utc;
video.utc++;Observer.update();assert(Math.abs(sight.utc-scrub)<1);
video.met=1550;
Observer.update();assert.match($('watchSource').textContent,/6 s forecast/);
video.pad=true;video.met=-1254;video.skyKind='Starbase · assumed pad position';
Observer.update();assert(sight.current.pad);assert.equal(sight.route.length,0);assert($('skyView').hidden);
video=null;Observer.update();assert.equal(sight.current,null);
video={lat:10,lon:6,alt:260000,utc:now/1000,met:4000,skyKind:'Webcast globe'};
const requestsOff=requests;await update(4000,260000);Observer.update();assert.equal(requests,requestsOff);
assert.match($('skyFix').textContent,/Webcast globe/);
$('gpsSource').value='auto';await update(4000,260000);assert.match($('skyFix').textContent,/Ship 43 GPS/);
payload={};await refresh();assert.match($('skyFix').textContent,/Webcast globe/);
$('watchMode').value='gps';Observer.update();assert.equal(sight.current,null);
linked=false;delete mocks.Cast.skyPosition;
console.log('Webcast direction, pass, manual scrub, burn limit, pad, GPS switch and outage passed.');
// An early launch must latch the live source even before the target time.
// An outage must not trigger a fallback to a previous mission.
now=Date.parse('2026-12-21T20:00:00Z');
const early=new Function(...Object.keys(mocks),scripts.join('\n;\n')+`
chart=()=>{};mode='live';return {LiveSky,refresh,Observer}`)(...Object.values(mocks));
$('watch').hidden=false;$('watchMode').value='active';
assert(!early.LiveSky.started());
payload={ship43:ship(5,150)};
await early.refresh();
assert(early.LiveSky.started());assert(early.Observer.liveMode());
assert.equal(early.LiveSky.current().id,'ship43');
payload={ship42:ship(5,12000)};
await early.refresh();
assert(early.Observer.liveMode());assert.equal(early.LiveSky.current(),null);
$('watchMode').value='demo';assert(!early.Observer.liveMode());
console.log('Early-launch latch, loss of GPS before scheduled T0 and explicit replay isolation passed.');

// Use the selected webcast archive directly, without polling the live
// feed, inserting a pad position, or loading another flight's GPS track.
{
 const epoch=Date.parse('2026-12-21T21:00:00Z')/1000;
 const point=(met,lon,extra={})=>({met,lat:10,lon,alt:260000,...extra});
 const record={flight:18,epoch,relativeClock:true,first:31000,last:31200,step:54,
  rows:[point(30991,-5),point(31000,1),point(31050,3),point(31060,null,{lat:null}),
   point(31070,5),point(31110,6),point(31114,7,{gap:true}),point(31200,9),point(31201,10)],
  at(t,rate){assert.equal(rate,0);return this.rows.find(p=>p.met===t)??null}};
 const WebcastReplay={record},snap=requests;
 $('watch').hidden=true;$('automatic').checked=true;
 const replaySky=new Function(...Object.keys(mocks),'WebcastReplay',scripts.join('\n;\n')+`
  chart=()=>{};mode='webcastReplay';seconds=31070;
  recording=new Proxy([],{get(){throw Error('Webcast accessed the GPS archive')}});
  return {Observer,move(t){seconds=t;Observer.update()},useGPSArchive(){
   recording=[{met:0,lat:10,lon:4,alt:1000},{met:60,lat:10,lon:6,alt:100000}];
   replay={liftoffUnix:1794672000}
  }}`)(...Object.values(mocks),WebcastReplay);
 $('watchOpen').onclick();await locate(10,6);
 assert.equal(requests,snap);
 assert(!replaySky.Observer.liveMode());assert(!replaySky.Observer.watching16());
 assert.match($('watchSource').textContent,/Flight 18 · webcast replay.*estimated launch time/);
 assert.equal(sight.current.name,'Starship · est.');
 assert(!promptText().includes('Ship 42'));
 assert.equal($('passList').children.length,3);
 assert(sight.utc>=epoch+31070&&sight.utc<=epoch+31110);
 assert(Math.abs(sight.route[0].lon-5)<1e-6);
 assert(Math.abs(sight.route.at(-1).lon-6)<1e-6);
 replaySky.move(31060);
 assert.match($('skyNow').textContent,/No recorded position/);
 replaySky.move(31114);
 assert.equal(sight.route[0].lon,7);assert.equal(sight.route.at(-1).lon,9);
 $('passList').children[0].onclick();
 assert.equal(sight.route[0].lon,1);assert.equal(sight.route.at(-1).lon,3);
 $('automatic').checked=false;$('watchMode').value='gps';await $('watchMode').onchange();
 assert(replaySky.Observer.liveMode());assert.equal(sight.current,null);
 replaySky.useGPSArchive();$('watchMode').value='demo';await $('watchMode').onchange();
 assert.equal(sight.current.name,'Ship 42');
 $('watchMode').value='active';await $('watchMode').onchange();
 assert.match(sight.name,/Flight 18/);
 WebcastReplay.record={...record,flight:19,epoch:null,relativeClock:false};
 replaySky.Observer.update();
 assert.match(sight.name,/Flight 19/);assert.equal(sight.utc,null);
 assert.match($('sunWindow').textContent,/mission time only/);
 assert.match($('pointReadout').textContent,/Lighting unknown · T\+/);
 assert(!/1970|NaN|Invalid/.test($('passTimes').innerHTML));
 WebcastReplay.record={...record,flight:20,rows:[point(31009,null),point(31111,6)]};
 replaySky.Observer.update();assert.equal(sight.current,null);
 assert.equal($('passList').children.length,0);
 assert.match($('watchSource').textContent,/Insufficient recorded positions/);
 console.log('Webcast sky replay source isolation, coverage breaks, time bounds and missing clocks passed.');
}

// Feed each archived fix once under the live ship ID. No replay reference
// or future fix is passed into the live position and forecast functions.
$('watch').hidden=true;$('orbits').value='4';$('dragBeta').value='auto';
const run=new Function(...Object.keys(mocks),scripts.join('\n;\n')+`
chart=()=>{};mode='live';recording=forecastRows=new Proxy([],{get(){throw Error('Future sample accessed')}});
return {render,liveAnimation,toECEF,add(p){feed=mergeLive(normalize({ship43:{current:p}}));return feed[0]}};
`)(...Object.values(mocks));
const archived=JSON.parse(await readFile(new URL('../tracker/data/flight15.json',import.meta.url),'utf8')).rows;
const epoch=Date.parse('2026-12-21T21:00:00Z'),errors=[],missed=[];
let previous,check=30;
const medianError=a=>a.slice().sort((a,b)=>a-b)[Math.floor(a.length/2)];
for(const [met,alt,lat,lon] of archived){
 if(previous&&met>0&&met<=488){
  now=epoch+met*1000;
  const forecast=run.liveAnimation(previous);
  const expected=run.toECEF({lat,lon,alt}),pos=run.toECEF(forecast);
  errors.push([Math.abs(alt-forecast.alt),Math.hypot(...pos.map((v,i)=>v-expected[i]))]);
  if(met<125)console.log('Before fix',met,forecast.alt,alt);
 }
 while(previous&&check<met&&check<488){
  now=epoch+check*1000;run.render();
  if(!globe[7])missed.push(check);
  // T+119.5 to T+149.5 brackets the F16 staging clock. Before the
  // next GPS fix the marker cannot use the future sample or archive.
  if(check>=140&&check<150){
   assert.equal(globe[0].met,check);
   const [other]=globe[3];
   assert(other?.dual&&other.secondary&&other.illustrative);
   assert.equal(other.gps,undefined);
   assert.equal(globe[5].length,0);
   assert(!globe[1].some(p=>p.illustrative));
  }
  if(check===150)assert.equal(globe[3][0].id,'booster23');
  check++;
 }
 if(previous&&previous.met>=81090&&previous.met<=81160){
  let h=previous.alt;
  for(let t=previous.met+1;t<met;t++){
   now=epoch+t*1000;
   const p=run.liveAnimation(previous);
   assert(p.alt<=h+.01&&p.alt>=0,'Descent discontinuity at '+t);
   h=p.alt;
  }
 }
 now=epoch+met*1000;
 previous=run.add({gps:gps(),met,lat,lon,alt});
 assert.equal(previous?.met,met);
}
const medians=[0,1].map(i=>medianError(errors.map(row=>row[i])));
console.log('Sequential fixes',archived.length,'ascent upper median errors in m',medians,'missing coast seconds',missed.length,missed.slice(0,5));
assert.deepEqual(missed,[]);
assert(medians[0]<3000&&medians[1]<8000);

// The same display path handles live GPS without a staging fix and
// recorded webcast packets. No extra position belongs in the packet.
{
 const modules=await Promise.all(['mission-timeline','contribution-gate','community'].map(name=>
  readFile(new URL('../tracker/deck/'+name+'.js',import.meta.url),'utf8')));
 const fixture={...mocks,fetch:async url=>{
  assert.equal(url,'/flight-milestones?flight=starship-flight-17');
  return Response.json({slug:'starship-flight-17',milestones:[{seconds:163,label:'Stage separation'}]});
 }};
 const view=new Function(...Object.keys(fixture),'archive',scripts.concat(modules).join('\n;\n')+`
  chart=clock=()=>{};
  recording=archive.map(([met,alt,lat,lon])=>({met,alt,lat,lon,gps:met+100000}));
  forecastRows=Plan16.build(recording,Plan16.nominal);
  const WebcastReplay={trail:p=>p.lat==null?[]:[p]};
  return {
   focusStage:key=>{StagePair.focus=key},
   schedule:()=>MissionTimeline.get(17).pending,
   point:t=>recordedShip(forecastRows,t,0),
   show(p){mode='webcastReplay';Community.display(p,false,{flight:p.flight})},
   live(p){mode='live';feed=mergeLive([p]);render()}
  }`)(...Object.values(fixture),archived);
 const point=(flight,met,more={})=>({met,flight,t:met,id:'webcast-replay-'+flight,
  adaptive:flight!==16,name:'Starship',speed:1400,phase:'launch',alt:60000,
  lat:25.8,lon:-96.5,velocity:{horizontal:1100,bearing:103,vz:700,path:32},...more});
 now=epoch+212000;
 const fix=view.point(212);
 view.live({met:212,lat:fix.lat,lon:fix.lon,alt:fix.alt,gps:gps(),id:'ship43',name:'Ship 43'});
 assert.equal(globe[0].id,'ship43');
 assert(globe[3][0]?.illustrative&&globe[3][0].dual);
 assert(!globe[1].some(p=>p.illustrative));
 now+=41000;view.live({...fix,gps:gps()-41,id:'ship43'});
 assert.equal(globe[3].length,0,'Expired GPS cannot extend the illustration');
 view.show(point(16,139));assert.equal(globe[6].split,null);
 assert.equal(globe[3].length,0);
 const packet=Object.freeze(point(16,143));
 view.show(packet);assert.equal(globe[0],packet);
 assert.equal(globe[6].split,140);
 assert(globe[3][0]?.illustrative&&globe[3][0].secondary);
 assert.deepEqual(globe[1],[packet]);
 for(const met of [140,205,389]){
  view.show(point(16,met,{lat:null,lon:null,velocity:null}));
  assert.equal(globe[0],null);
  assert.equal(globe[1].length,0);
  assert.equal(globe[6],null);assert.equal(globe[7],null);
  assert.equal(!!globe[9]?.impact,met<389);
  assert.match(globe[3][0].name,/illustrative/);
  assert.match($('location').textContent,/No position recorded/);
 }
 view.focusStage('B');
 view.show(point(16,218,{...view.point(218),flight:16}));
 assert.ok(globe[0].dual&&globe[7]?.impact&&globe[7].modeledBooster);
 assert.equal(globe[7].origin,'Booster');
 assert.equal(globe[3][0].dual,undefined);
 view.show(point(16,410,{lat:null,lon:null,velocity:null}));assert.equal(globe[3].length,0);
 view.show(point(15,381));assert(globe[3][0].offshore&&globe[3][0].illustrative);
 view.show(point(17,144));assert.equal(globe[3].length,0);
 await view.schedule();
 view.show(point(17,162));assert.equal(globe[6].split,null);
 view.show(point(17,167));assert.equal(globe[6].split,163);
 assert(globe[3][0]?.illustrative&&globe[3][0].dual);
 assert.equal(globe[3][0].gps,undefined);
 for(const p of [point(17,167,{coarse:true}),point(17,167,{lat:null,lon:null,velocity:null}),
  point(17,176),point(17,389),point(18,167)]){
  view.show(p);assert.equal(globe[3].length,0);
 }
 console.log('Live staging gaps, gauge-only booster illustration, offshore divert and published split isolation passed.');
}
