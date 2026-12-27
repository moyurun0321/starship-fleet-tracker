import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';

const read=name=>readFileSync(new URL('../tracker/'+name,import.meta.url),'utf8');
const shell=read('deck/console.js'),plan=read('deck/forecast.js'),archive=JSON.parse(read('data/flight15.json'));
const lines=(start,end)=>shell.slice(shell.indexOf(start),shell.indexOf(end,shell.indexOf(start)));
const elements={},$=id=>elements[id]??={setAttribute(){}};
const points=archive.rows.map(([met,alt,lat,lon])=>({met,lat,lon,alt,gps:archive.liftoffUnix+met-315964782}));
// Use the same paired trajectories, reference interpolation, stage selector,
// render path and camera as the linked video, without a browser or network.
const app=new Function('$','points',[
  lines('const V=','const esc='),lines('function toECEF','function hist('),
  lines('function arcPoint','function liveStep('),lines('function castHistory','// Raw fixes'),
  lines('function followCamera','let shipTrail='),lines('function coastControl','function shipReference('),
  lines('function positionSource(','function boosterReadout('),lines('let castBoosterClock','function linkMode('),plan.slice(0,plan.indexOf('let forecastRows')),
  read('deck/attitude.js'),read('deck/booster.js'),
  `const launchPad={lat:25.99683,lon:-97.158038,alt:93},gpsSec=315964782;
   const met=String,castPlan=()=>false,historyFeed={},feed=[],report='';
   const autoPlanActive=false,heldFrame=false;
   let autoPlanHadGPS;
   let recording=[],forecastRows=[],loads=0,refresh=0,forecasts=0,draw=null;
   function updatePlan(){forecastRows=Plan16.build(recording,Plan16.nominal)}
   async function preparePlan(){loads++;await Promise.resolve();recording=points;updatePlan()}
   function render(){refresh++}
   const Cutoff={estimate(){forecasts++;return {impact:{dt:10}}}},Globe={update(...args){draw=args}};
   let latestShip,latestBooster,separation,optical,shipTrail,webcastTracks,input;
   const boosterReference=()=>input.booster||null;
   const Cast={time:()=>input.t,flight:()=>input.n,adaptive:()=>input.adaptive,
    diverted:()=>input.diverted,boosterFields:()=>input.fields};
   return {separationIllustration,flight16BoosterView,frame(spec){
    input=spec;draw=null;forecasts=0;autoPlanHadGPS=spec.hadGPS??true;
    latestShip=spec.ship??null;separation=spec.split??null;
    optical={points:spec.stack??[]};shipTrail=spec.trail??[];
    webcastTracks={S:spec.history??[],B:spec.boosters??[]};
    $('feedStage').value=spec.focus??'S';$('gpsSource').value=spec.source??'auto';
    $('launchFallback').checked=true;
    castPair({observedFlight:spec.n,seconds:spec.t,dual:spec.dual,adaptive:spec.adaptive,
      diversion:spec.diverted,clock:{value:spec.t,quality:spec.quality??.98}});
    const shown=castMap(false);
    return {shown,point:draw?.[0],path:draw?.[1],others:draw?.[3],camera:draw?.[6],route:draw?.[7],
     latestShip,latestBooster,webcastTracks,loads,refresh,forecasts};
   }}`
].join('\n;'))($,points);
const {separationIllustration:illustrate,frame}=app;
const stack={met:139,lat:28.5,lon:-80.4,alt:59000,id:'stack',flight:17,
 velocity:{bearing:90,horizontal:1450,vz:620}};
const original=structuredClone(stack);
assert.equal(illustrate(140,140,null,false),null);
assert.equal(illustrate(139,140,stack,true),null);
assert.equal(illustrate(153,140,stack,true),null);
assert.equal(illustrate(140,140,{...stack,met:133},true),null);
assert.equal(illustrate(140,140,{...stack,met:141},true),null);
assert.equal(illustrate(140,140,{...stack,stale:true},true),null);
assert.equal(illustrate(140,140,{...stack,lat:200},true),null);
const lone={...stack,velocity:null};
assert.equal(illustrate(140,140,lone,true).lon,lone.lon);
assert.equal(illustrate(144,140,lone,true),null);
const prior={...lone,met:138,lon:lone.lon-.012,alt:lone.alt-600};
assert(illustrate(144,140,lone,true,prior).lon>lone.lon);
const staged={n:17,t:148,split:140,adaptive:true,history:[stack]};
const scene=frame(staged),ship=scene.point,booster=scene.others[0];
assert(ship.illustrative&&booster.illustrative&&booster.dual);
assert(ship.lon>booster.lon&&booster.lon>stack.lon&&ship.alt>booster.alt);
assert.equal(scene.route,null);assert.equal(scene.forecasts,0);
assert.equal(scene.latestShip,null);assert.equal(scene.latestBooster,null);
assert.equal(scene.webcastTracks.S.length,1);assert.deepEqual(stack,original);
assert.match($('location').textContent,/Illustrative/);
for(const item of [ship,booster])for(const field of ['gps','fit','velocity','speed'])assert(!(field in item));
assert.equal(frame({...staged,focus:'B'}).point.dual,true);
assert.equal(frame({...staged,t:153}).shown,false);
assert.equal(frame({...staged,n:18}).shown,false);
assert.equal(frame({...staged,history:[],stack:[stack]}).shown,false,'No default pad on adaptive missions');
assert.equal(frame({...staged,adaptive:false,history:[],stack:[stack]}).shown,true);
const fresh={...stack,met:148,name:'Starship',id:'ship',reference:'Live ship GPS'};
assert.equal(frame({...staged,ship:fresh}).point,fresh);
console.log('Stage split markers use recent same-flight positions, stay visual only and expire after 12 s.');

// Simulate seeking directly into the return in past flight sync mode.
// No split event, GPS samples or forecast table are loaded at first.
const gap={n:16,t:378,source:'past',focus:'B'};
assert.equal(frame({...gap,n:17,adaptive:true}).shown,false);
assert.equal(frame({...gap,quality:.45}).shown,false);
assert.equal(frame({...gap,diverted:true}).shown,false);
const waiting=frame(gap);
assert.equal(waiting.loads,1);assert.equal(waiting.shown,false);
await new Promise(resolve=>setImmediate(resolve));
for(const t of [140,148,234,364,378,389,409]){
 const view=frame({...gap,t});
 assert.equal(view.point.id,'booster23');
 assert.equal(view.point.met,t);assert(view.point.illustrative);
 assert.equal(view.camera.caught,false);
 assert.equal(!!view.route?.impact,view.point.alt>100);assert.equal(view.forecasts,Number(view.point.alt>100));
 assert.equal(view.latestBooster,null);assert.equal(view.latestShip,null);
 assert.equal(view.refresh,1);assert.equal(view.loads,1);
 assert.match($('location').textContent,/Illustrative/);
 assert.equal($('stageSwitch').hidden,false);
}
assert.equal(frame({...gap,t:410}).shown,false);
assert.equal(frame({...gap,t:139}).shown,false);
assert.equal(frame({...gap,n:18,adaptive:true}).shown,false);
assert.equal(frame({...gap,source:'auto'}).point.illustrative,true);
const paired=frame({...gap,t:142,focus:'S',hadGPS:false});
assert(paired.point.illustrative&&paired.others[0].illustrative);
assert.equal(paired.point.dual,false);assert.equal(paired.others[0].dual,true);
assert.equal(paired.latestShip,null);assert.equal(paired.latestBooster,null);
const real={...stack,id:'booster23',name:'Booster 23',reference:'Live booster GPS',flight:16,met:378,dual:true};
assert.equal(frame({...gap,source:'auto',booster:real}).point,real);
const expired=frame({...gap,source:'auto',boosters:[{...real,met:327}]});
assert(expired.point.illustrative&&expired.path.every(p=>p.estimated));
assert.equal(app.flight16BoosterView(140,{...stack,flight:16,met:140}),null);
const f15=frame({n:15,source:'f15',split:144,t:381,focus:'B',fields:{h:.6,s:384}});
assert(f15.point.offshore);assert.equal(f15.point.id,'booster22');assert.equal(f15.point.alt,600);
console.log('Flight 16 seeks, GPS gaps, direct reacquisition, clock checks and Flight 15 offshore diversion passed.');
