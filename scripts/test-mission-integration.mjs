// Exercise the generated Worker, including its per-flight schedule cache.
// The upstream bodies are fixtures. No external requests or archive writes.
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import worker from '../worker/index.js';

const source='https://content.spacex.com/';
const upcoming=source+'api/spacex-website/launches-page-tiles/upcoming';
const timing=source+'cms-assets/future_missions.json';
const telemetry=source+'cms-assets/starship_tracker_public.json';
const mission=n=>source+'api/spacex-website/missions/starship-flight-'+n;
const route=n=>'/flight-milestones?flight=starship-flight-'+n;
const stages='/telemetry?stages=1&fallback=0';
const now=1_900_000_000;
const gps=now-315964782;
const tile=(n,site)=>({vehicle:'Starship',title:'Starship Flight '+n,link:'starship-flight-'+n,
 correlationId:'F'+n,launchSite:site,returnSite:'Mechazilla',missionStatus:'upcoming'});
const page=(n,text='')=>({missionId:'starship-flight-'+n,correlationId:'F'+n,
 title:'Starship Flight '+n,paragraphs:[{content:text}]});
const fix=(met=207)=>({gps_time:gps,mission_time:met,latitude:28.71,longitude:-79.32,altitude:92000});
function mock(t){
 const replies=new Map(),requests=[];
 let ms=now*1000;
 t.mock.method(Date,'now',()=>ms);
 t.mock.method(globalThis,'fetch',async url=>{
  requests.push(url);
  return replies.has(url)?Response.json(replies.get(url)):new Response('No data',{status:503});
 });
 async function get(path,status=200){
  const response=await worker.fetch(new Request('https://tracker.invalid'+path),{},{});
  const body=await response.json();
  assert.equal(response.status,status,path+' '+JSON.stringify(body).slice(0,180));
  return {body,headers:response.headers};
 }
 return {get,replies,requests,advance:seconds=>{ms+=seconds*1000}};
}

test('Florida launch, UTC, RTLS and measurements stay independent of the tracker flag',async t=>{
 const {replies,get,requests}=mock(t);
 replies.set(upcoming,[null,tile(21,'LC-39A, Florida'),{vehicle:'Falcon 9',title:'Starlink'},
  tile(22,'Pad 2, Starbase')]);
 replies.set(timing,{F21:{CorrelationId:'F21',TZeroLaunchDate:{Seconds:now+120}},
  F22:{CorrelationId:'F22',PrimaryLaunchWindow:{Open:{Seconds:now+3600},Close:{Seconds:now+7200}}}});
 const {missions}= (await get('/mission-schedule')).body;
 assert.deepEqual(missions.map(m=>m.slug),['starship-flight-21','starship-flight-22']);
 const [fl,tx]=missions;
 assert.equal(fl.details.launch.id,'lc-39a');
 assert(Math.abs(fl.details.launch.lat-28.60828)<.0002&&Math.abs(fl.details.launch.lon+80.60085)<.0002);
 assert.equal(fl.target,(now+120)*1000);
 assert.equal(fl.details.launchUtc,now+120);
 assert.equal(tx.details.launch.id,'starbase-2');
 assert.equal(tx.kind,'window');
 assert.equal(tx.windowOpen,(now+3600)*1000);
 assert.equal(tx.windowClose,(now+7200)*1000);
 assert.equal(tx.details.launchUtc,null,'a window is not a liftoff timestamp');
 for(const m of missions){
  assert.equal(m.details.shipTarget,null);
  assert.equal(m.details.boosterTarget,null,'Mechazilla cannot identify the stage or pad');
 }
 replies.set(mission(21),{...page(21,'Ship 51 flies with Booster 31. Launch azimuth: 88 degrees. '+
  'Orbital inclination of 40.2°. The booster will return to the launch site. Starship may land at Pad 2, Starbase.'),
  vehicleTrackerEnabled:false,preLaunchTimeline:{timelineEntries:[{time:'T − 01:00',description:'Countdown'}]},
  postLaunchTimeline:{timelineEntries:[null,{time:'T+0:07:01',description:'Booster catch'},{time:'00:00:00',description:'Liftoff'}]}});
 const {body:{details:d,milestones}}=await get(route(21));
 assert.equal(d.trackerEnabled,false);
 assert.deepEqual([d.shipId,d.boosterId,d.heading,d.inclination],['S51','B31',88,40.2]);
 assert.equal(d.shipTarget,null);
 assert.deepEqual(d.boosterTarget,fl.details.launch);
 assert.deepEqual(milestones.map(m=>m.seconds),[-60,0,421]);
 replies.set(mission(22),page(22,'Starship RTLS. The booster diverted offshore.'));
 const prior=(await get(route(22))).body.details;
 assert.deepEqual(prior.shipTarget,tx.details.launch);
 assert.equal(prior.boosterTarget,null);
 for(const k of ['trackerEnabled','shipId','boosterId','heading','inclination'])assert.equal(prior[k],null,k);
 replies.set(telemetry,{ship51:{current:fix()},booster31:{current:{r_ecef:[0,6466137,0],gps_time:gps,mission_time:207}}});
 const {headers,body}=await get(stages);
 assert.equal(headers.get('X-Telemetry-Source'),'SpaceX');
 assert.equal(body.ship51.current.latitude,28.71);
 assert.equal(body.booster31.current.longitude,90);
 assert.equal(body.booster31.current.altitude,88000);
 assert.deepEqual(requests,[upcoming,timing,mission(21),mission(22),telemetry]);
});

test('sparse schedule, missing timing feed, stale cache and wrong IDs never borrow another mission',async t=>{
 const {replies,get,requests,advance}=mock(t);
 replies.set(upcoming,[tile(30,'LC-39A, Florida'),tile(31),tile(32,'Pad 1, Starbase')]);
 const {missions}=(await get('/mission-schedule')).body;
 assert.equal(missions[0].details.launch.id,'lc-39a');
 assert.equal(missions[1].details.launch,null);
 assert(missions.every(m=>m.target===null));
 replies.set(mission(31),page(31,'The ship returns to the launch site.'));
 const sparse=(await get(route(31))).body;
 assert.deepEqual(sparse.milestones,[]);
 assert.equal(sparse.details.launch,null);
 assert.equal(sparse.details.shipTarget,null);
 replies.set(mission(32),{...page(32,'Super Heavy RTLS.'),correlationId:'different'});
 const other=(await get(route(32))).body.details;
 assert.equal(other.launch,null);
 assert.equal(other.boosterTarget,null);
 replies.set(mission(33),page(30));
 const wrong=(await get(route(33),502)).body;
 assert(!wrong.details&&!wrong.milestones);
 advance(2*86400);
 replies.set(mission(30),page(30,'Super Heavy RTLS.'));
 const expired=(await get(route(30))).body.details;
 assert.equal(expired.launch,null);
 assert.equal(expired.boosterTarget,null);
 assert.deepEqual(requests,[upcoming,timing,mission(31),mission(32),mission(33),mission(30)]);
});

test('a timing record with the wrong correlation ID supplies no UTC or countdown',async t=>{
 const {replies,get}=mock(t);
 replies.set(upcoming,[tile(40,'LC-39A, Florida')]);
 replies.set(timing,{F40:{CorrelationId:'F41',TZeroLaunchDate:{Seconds:now+90},TZeroPaused:true,
  TZeroValue:-90,PrimaryLaunchWindow:{Open:{Seconds:now+30},Close:{Seconds:now+200}}}});
 const [flight]=(await get('/mission-schedule')).body.missions;
 assert.equal(flight.details.launchUtc,null);
 assert.equal(flight.target,null);
 assert.equal(flight.holdSeconds,null);
 assert.equal(flight.windowOpen,null);
 assert.equal(flight.windowClose,null);
});

test('generic booster-only gauges expire, and sparse samples never restore a prior track',async t=>{
 const {replies,get,requests}=mock(t);
 const gauges={gps_time:gps,mission_time:207,altitude:90000,speed:500};
 replies.set(telemetry,{S102:{current:fix()},'Super Heavy 72':{current:gauges},ship42:{current:{...fix(),gps_time:gps-121}}});
 const {body,headers}=await get(stages);
 assert.equal(headers.get('X-Telemetry-Stale'),'1');
 assert.deepEqual(body.boosterGauges,{gps,met:207,id:'Super Heavy 72',h:90,s:1800});
 assert.deepEqual(body.S102.current,fix());
 assert(!body['Super Heavy 72']&&!body.ship42);
 replies.set(telemetry,{B72:{current:{...gauges,gps_time:gps-44}}});
 assert.deepEqual((await get(stages)).body,{});
 replies.set(telemetry,{samples:[{veh:'Ship 103',...fix(211)},{veh:'B73',...fix(211),valid:false}]});
 assert.deepEqual((await get(stages)).body.samples.map(v=>v.veh),['Ship 103']);
 assert.deepEqual(requests,[telemetry,telemetry,telemetry],'fallback disabled');
});

test('an unmatched booster gauge cannot join a fresh ship from another mission',async t=>{
 const {replies,get,requests}=mock(t);
 replies.set(telemetry,{ship62:{current:fix(230)},booster42:{current:{gps_time:gps,mission_time:27,altitude:3400,speed:100}}});
 const {body}=await get(stages);
 assert.deepEqual(body.ship62.current,fix(230));
 assert.equal(body.boosterGauges,undefined);
 assert.deepEqual(requests,[telemetry]);
});

test('revisions, paused clocks, withdrawn T0 and the window opening',async t=>{
 const {replies,get}=mock(t);
 const target=now+120;
 replies.set(upcoming,[tile(51,'LC-39A, Florida'),tile(52,'Starbase')]);
 const clock=async patch=>{
  replies.set(timing,{F52:{TZeroLaunchDate:{Seconds:now+5}},F51:{CorrelationId:'F51',
   PrimaryLaunchWindow:{Open:{Seconds:now+60},Close:{Seconds:now+600}},...patch}});
  const r=await get('/mission-schedule');
  assert.equal(r.headers.get('Cache-Control'),'no-store');
  return r.body.missions.find(m=>m.id==='F51');
 };
 assert.equal((await clock({})).kind,'window');
 const revised=await clock({TZeroLaunchDate:{Seconds:target,Nanos:500000000},TZeroChanged:true});
 assert.equal(revised.target,target*1000+500);
 assert.equal(revised.changed,true);
 const hold=await clock({TZeroPaused:true,TZeroValue:44});
 assert(hold.paused);assert.equal(hold.holdSeconds,-44);
 const missing=await clock({TZeroPaused:true});
 assert(missing.paused);assert.equal(missing.holdSeconds,null);
 const stale=await clock({TZeroPaused:true,TZeroStale:true,TZeroLaunchDate:{Seconds:target},TZeroValue:-12});
 assert(!stale.paused);assert.equal(stale.kind,'window');assert.equal(stale.holdSeconds,null);
 assert.equal((await clock({TZeroLaunchDate:{Seconds:now-10}})).kind,'window');
 const resumed=await clock({TZeroPaused:false,TZeroLaunchDate:{Seconds:now+480}});
 assert.equal(resumed.target,(now+480)*1000);assert(!resumed.paused);
});

test('live globe follows the current SpaceX card through listing, hold and withdrawal',async t=>{
 const {get,replies,advance}=mock(t);
 const read=file=>readFileSync(new URL('../tracker/deck/'+file+'.js',import.meta.url),'utf8');
 const deck=read('console'),globe=read('globe');
 const snippet=(s,a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
 const screen=Function(read('launch-pads')+read('mission-plan')+'\n'+snippet(deck,'const met=t=>','const metric=')+
  snippet(deck,'let launchStandby;','function updateWebcastLink(')+snippet(globe,' const pad={lat:',' let chase=')+`
  const mode='live',tab='flight',feed=[],chosen=null,vehicle='',boosterAPI=null,localLabel='',finite=Number.isFinite;
  let schedule=null,shown=null,follow=true,sight=null,lat=0,lon=0,dirty=false;
  const Cast={linked:()=>false,capturing:()=>false},Observer={liveMode:()=>false},LiveSky={started:()=>true};
  const Globe={paint(){}},showOrbit=()=>{},localStamp=()=>'',boosterReadout=()=>false;
  const MissionTimeline={current:()=>16,get:()=>({rows:[],revision:1})};
  const nodes={},$=id=>nodes[id]??={classList:{toggle(){}},querySelector:()=>({}),setAttribute(){}};
  function flag(s){$('fresh').textContent=s}
  return s=>{schedule=s;clock();referenceSite();
   return [$('mapName').textContent,$('mission').textContent,pinSite?.id??null,$('starbaseHome').hidden]};
 `)();
 async function check(cards,heading,timer,pad=null){
  replies.set(upcoming,cards);
  const {body}=await get('/mission-schedule');
  assert.deepEqual(screen(body),[heading,timer,pad,!pad]);
 }
 const idle='Next Launch TBD',waiting='Awaiting telemetry';
 await check([{vehicle:'Falcon 9',launchSite:'LC-39A'}],idle,idle);
 assert.deepEqual(screen({missions:[{...tile(16),archivedClock:true,target:now*1000}]}),[idle,idle,null,true]);
 await check([tile(17,'Florida')],waiting,'Time pending');
 await check([{...tile(17,'Pad 2 at Starbase, Texas'),link:null}],waiting,'Time pending','starbase-2');
 const cards=[tile(17,'LC-39A, Florida')];
 replies.set(timing,{F17:{TZeroLaunchDate:{Seconds:now+90}}});
 await check(cards,waiting,'T−00:01:30','lc-39a');
 advance(10);
 await check(cards,waiting,'T−00:01:20','lc-39a');
 replies.set(timing,{F17:{TZeroPaused:true,TZeroValue:-80}});
 await check(cards,waiting,'Hold · T−00:01:20','lc-39a');
 replies.set(timing,{F17:{PrimaryLaunchWindow:{Open:{Seconds:now+130}}}});
 await check(cards,waiting,'Window · T−00:02:00','lc-39a');
 await check([],idle,idle);
});

test('Historical launch pads work with description-only or missing site information',async t=>{
 const {get,replies,advance}=mock(t);
 // Expire the Flight 17 card loaded by the preceding live-schedule test.
 advance(2*86400);
 for(let n=1;n<=17;n++){
  replies.set(mission(n),page(n,n===14?'Starship lifted off from Starbase, Texas on its 14th flight.':''));
  const {details}= (await get(route(n))).body;
  assert.equal(details.launch?.id??null,n<=11?'starbase-1':n<=16?'starbase-2':null);
  assert.equal(details.shipTarget,null);
  assert.equal(details.boosterTarget,null);
 }
 replies.set(mission(14),page(14,'Starship lifted off from SLC-37, Florida.'));
 assert.equal((await get(route(14))).body.details.launch,null);
});
