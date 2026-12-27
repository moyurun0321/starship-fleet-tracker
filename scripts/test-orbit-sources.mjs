import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as SGP from 'satellite.js';
const [backend,client,plan,archive]=await Promise.all(['worker/orbit-sources.js','tracker/deck/orbital-sources.js','tracker/deck/forecast.js','tracker/data/flight15.json'].map(f=>readFile(new URL('../'+f,import.meta.url),'utf8')));
// Historical product used solely by the offline tests.
const launchElements={"OBJECT_NAME":"STARLINK-G31-3 SINGLE","OBJECT_ID":"2026-290B","EPOCH":"2026-12-21T22:01:51.810010","MEAN_MOTION":16.01427665,"ECCENTRICITY":0.000987,"INCLINATION":30.5015,"RA_OF_ASC_NODE":184.9469,"ARG_OF_PERICENTER":358.5026,"MEAN_ANOMALY":349.4125,"EPHEMERIS_TYPE":0,"CLASSIFICATION_TYPE":"C","NORAD_CAT_ID":72001,"ELEMENT_SET_NO":0,"REV_AT_EPOCH":1,"BSTAR":0.0012995,"MEAN_MOTION_DOT":0.0078454,"MEAN_MOTION_DDOT":0,"RMS":"0.206","DATA_SOURCE":"SpaceX-SV"};
const zero=Date.parse('2026-12-21T21:00Z')/1000,now=zero+3650;
const ctx={open:zero,target:zero,close:zero+4500,hold:false,lift:null};
let delta=0;const clock=class extends Date{static now(){return (now+delta)*1000}};
const files=['MEME_101381_STARLINK-40128_3541800_Operational_1482084060_UNCLASSIFIED.txt','MEME_101693_STARLINK-40137_3552200_Operational_1482084060_UNCLASSIFIED.txt','MEME_101694_STARLINK-40138_3552200_Operational_1482084060_UNCLASSIFIED.txt','../../forbidden.txt'];
let calls=[];
const mockFetch=async url=>{
 calls.push(url);
 if(url.includes('sup-gp.php'))return Response.json([launchElements]);
 if(url.includes('NAME=STARSHIP'))return Response.json([{...launchElements,OBJECT_NAME:'STARSHIP-15'}]);
 if(url.endsWith('/MANIFEST.txt'))return new Response(files.join('\n'));
 assert(files.slice(1,3).some(f=>url.endsWith('/'+f)));
 return new Response('created:2026-12-21 22:00:00 UTC\nephemeris_start:2026-12-21 22:00:00 UTC\nephemeris_source:blend\nUVW\n2026355220000.000 3933.3953 4972.4282 2226.1585 -4.8852 5.1856 -2.939\n1 2 3\n');
};
const products=Function('Date','fetch',backend+';return {orbitSources,parseEphemeris}')(clock,mockFetch);
const loaded=await (await products.orbitSources()).json();
assert(!('backup' in loaded));
const offline=Function('Date','fetch',backend+';return orbitSources')(clock,async()=>{throw Error('Unavailable')});
const missing=await (await offline()).json();
assert.equal(missing.plan,null);assert.equal(missing.ship,null);
assert(!backend.includes(launchElements.EPOCH));assert.equal(loaded.ship,null);
assert.equal(loaded.starlink.states.length,2);assert.equal(loaded.starlink.states[0].utc,zero+3600);
assert.equal(products.parseEphemeris(40,'1 2 3 4 5 6'),null);
await products.orbitSources();assert.equal(calls.length,5,'cache products independently');
const api=Function('SGP',client+';return Orbital')(SGP);
const scenario=Function('gpsSec','launchPad',plan.split('let forecastRows')[0]+';return Plan16')(315964782,{lat:25.99,lon:-97.15,alt:93});
assert.equal(scenario.nominal,zero);
const base=scenario.build(JSON.parse(archive).rows.map(([met,alt,lat,lon])=>({met,alt,lat,lon})),zero);
const model=api.choose(loaded,ctx,now);
assert(!api.choose(missing,ctx,now).payload);
assert(!api.choose({...loaded,backup:true},ctx,now).payload);
assert(model.payload);assert(!model.correction);assert(!model.ship);
const predicted=api.refine(base,model);
assert.equal(predicted.length,base.length);
for(let i=0;i<base.length;i++){
 const a=base[i],b=predicted[i];
 if(a.met<=1576||a.met>=77727)assert.strictEqual(a,b);
 else if(a.met>=10800){
  assert.match(b.orbitalSource,/G31-3 plane/);
  assert.equal(a.gps,b.gps);assert.equal(a.met,b.met);assert.equal(a.alt,b.alt);
  if(a.met<76000){
   const d=new Date(Math.round((model.open+b.met)*1000)),state=SGP.propagate(model.payload,d);
   const pt=SGP.ecfToEci(SGP.geodeticToEcf({latitude:b.lat*Math.PI/180,longitude:b.lon*Math.PI/180,height:b.alt/1000}),SGP.gstime(d));
   const {x,y,z}=state.position,{x:u,y:v,z:w}=state.velocity;
   const n=[y*w-z*v,z*u-x*w,x*v-y*u];
   const error=Math.abs(n[0]*pt.x+n[1]*pt.y+n[2]*pt.z)/Math.hypot(...n);
   assert(error<.001,'projected point within 1 m of modeled orbital plane');
  }
 }
 else{assert.match(b.orbitalSource,/payload estimate/);assert.equal(a.gps,b.gps);assert.equal(a.met,b.met);assert(Math.abs(a.lat-b.lat)<2)}
}
// Use the actual HUD fusion functions against G31-3 phase and plane data.
const fusion=await readFile(new URL('../tracker/deck/fusion.js',import.meta.url),'utf8');
const Fusion=Function('finite',fusion+';return Fusion')(Number.isFinite);
for(const at of [3800,25373,74312]){
 const ref=predicted.find(p=>p.met>=at);
 const q={seconds:ref.met,stage:'S',speed:26411,alt:261.5,hasDecimal:true,fields:[{quality:.99},{quality:.99}]};
 const seed={...ref,speed:7350,proxy:true,estimated:true};
 const fields=Fusion.select(q,'S',seed),combined=Fusion.position(seed,fields);
 assert.equal(fields.hs,'Webcast');assert.equal(fields.ss,'Webcast');
 assert.equal(combined.alt,261500);assert.equal(combined.speed,26411/3.6);
 assert.equal(combined.lat,ref.lat);assert.equal(combined.lon,ref.lon);
 assert.equal(combined.estimated,true);
 const lost=Fusion.select({...q,alt:null,speed:null},'S',seed);
 assert.equal(lost.hs,at>10800?'S42-based estimate':ref.orbitalSource);
 const live=Fusion.select(q,'S',{...seed,proxy:false,reference:'Live ship GPS',spd:7512,alt:271235});
 assert.equal(live.hs,'API');assert.equal(live.ss,'API');
 assert.equal(live.h,271.235);assert.equal(live.s,7512*3.6);
}
const sample=api.estimate(model,3735);
assert(Math.abs(sample.lat+5.4)<.1&&Math.abs(sample.lon-114.72)<.1&&Math.abs(sample.alt-263240)<100);
assert.equal(api.estimate(model,77727),null);
for(const bad of [{...ctx,open:zero+86400,target:zero+86400},{...ctx,hold:true}]){
 assert(!api.choose(loaded,bad,now).payload);
}
assert(!api.choose(loaded,ctx,zero+5000).payload);
assert(api.choose(loaded,{...ctx,lift:zero+12},zero+5000).payload);
assert(api.choose(loaded,{...ctx,webcast:true},zero+5000).payload);
assert(!api.choose(loaded,{...ctx,webcast:true,hold:true},zero+5000).payload);
assert(!api.choose({...loaded,plan:{...loaded.plan,OBJECT_NAME:'STARLINK-G31-2 SINGLE'}},ctx,now).payload);
assert(!api.choose({...loaded,plan:{...loaded.plan,EPOCH:'2026-12-20T22:01:51.810010'}},ctx,now).payload);
const ship={...loaded.plan,OBJECT_NAME:'STARSHIP-16',NORAD_CAT_ID:120001};
assert(api.choose({...loaded,ship},ctx,zero+4000).ship);
assert(!api.choose({...loaded,ship},ctx,zero+2000).ship);
assert(!api.choose({...loaded,ship},ctx,zero+19000).ship);
assert(!api.choose({...loaded,ship:{...ship,OBJECT_NAME:'STARSHIP-15'}},ctx,zero+4000).ship);
assert(!api.choose({...loaded,ship:{...ship,INCLINATION:52}},ctx,zero+4000).ship);
// Give two simulated, independent MEME vectors a small along-track drift.
// Invert the orthogonal J2000->fixed transform for a realistic fixture.
function simulated(id,seconds){
 const utc=zero+3600;
 const state=SGP.propagate(model.payload,new Date((utc+seconds)*1000));
 const fixed=v=>Object.values(SGP.eciToEcf(v,SGP.gstime(new Date(utc*1000))));
 const axes=[[1,0,0],[0,1,0],[0,0,1]].map(v=>api.earthFixed(v,utc));
 const convert=v=>axes.map(axis=>fixed(v).reduce((sum,x,i)=>sum+x*axis[i],0));
 return {id,utc,created:utc,r:convert(state.position),v:convert(state.velocity)};
}
const a=simulated(40137,5),b=simulated(40138,5.4);
const check=states=>api.choose({...loaded,starlink:{states}},ctx,now);
for(const rejected of [[a],[a,a],[a,simulated(40138,65)],[a,{...b,created:zero-200}],[a,{...b,v:[.25,0,1]}]])assert(!check(rejected).correction);
const refined=check([a,b]);
assert.equal(refined.correction.count,2);assert(refined.correction.shift>1&&refined.correction.shift<=3);
for(const t of [3500,7999])assert.deepEqual(api.estimate(refined,t),api.estimate(model,t));
assert.match(api.estimate(refined,4100).label,/Starlink/);
assert.notEqual(api.estimate(refined,4100).lon,api.estimate(model,4100).lon);
let drop=false;const mock={},get=id=>mock[id]??={value:0};
const app=Function('SGP','$','recording','launchPad','gpsSec','Date','fetch','Observer',plan.split("$('eventData').addEventListener")[0]+client+
 ';const localStamp=String,localLabel="UTC";let mode="test", schedule=null;return {Orbital,updatePlan,read:()=>forecastRows,change(m){schedule={missions:[m]}; updatePlan()}}')(
 SGP,get,base,{lat:25.99,lon:-97.15,alt:93},315964782,clock,async()=>{if(drop)throw Error('Network lost');return Response.json(loaded)},{update(){}});
app.updatePlan();await app.Orbital.refresh();
assert(app.read().some(p=>p.orbitalSource));
assert.equal(app.Orbital.live(),null,'payload plan cannot independently start a live track');
drop=true;delta+=121;await app.Orbital.refresh();
assert(!app.read().some(p=>p.orbitalSource),'failed refresh must clear cached flight rows');
assert(!app.Orbital.available);assert.match(get('orbitState').textContent,/estimate off/);
drop=false;delta+=121;await app.Orbital.refresh();
assert(app.read().some(p=>p.orbitalSource),'reacquisition after a network gap');
app.change({slug:'starship-flight-16',target:(zero+86400)*1000,holdSeconds:null});
assert(!app.read().some(p=>p.orbitalSource));
app.change({slug:'starship-flight-16',target:zero*1000});
assert(!app.read().some(p=>p.orbitalSource),'stale schedule must not resurrect a scrubbed launch');
// A healthy date-stamped server response can contain no match if the
// upstream is unreachable. Check CelesTrak directly, with the same rules.
const store=new Map(),storage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)};
const urls=[];
let directResult=[launchElements],newClock=zero-20000;
const browserDate=class extends Date{static now(){return newClock*1000}};
const direct=async(url,options)=>{
 urls.push(url);
 if(url.startsWith('/orbit-sources'))return Response.json({...missing,checked:newClock,active:newClock>=zero+1556});
 assert(url.startsWith('https://celestrak.org/NORAD/elements/'));
 assert.equal(options.credentials,'omit');assert.equal(options.referrerPolicy,'no-referrer');
 if(url.includes('NAME=STARSHIP'))return Response.json([{...ship,OBJECT_NAME:'STARSHIP-15'}]);
 if(directResult===null)throw Error('No product');
 return Response.json(directResult);
};
// Drive the full browser pipeline to verify reacquisition and refresh limits.
function browser(){
 return Function('SGP','$','Date','fetch','localStorage',client+
  ';let mode="test",Observer={update(){}};const updatePlan=()=>Orbital.set(Orbital.context);return Orbital')(SGP,get,browserDate,direct,storage);
}
let via=browser();via.set(ctx);await via.refresh();
assert(via.available);assert.match(get('orbitState').textContent,/Direct CelesTrak/);
assert.match(get('orbitState').textContent,/No current Ship 43/);
newClock+=122;via=browser();via.set(ctx);await via.refresh();
assert(via.available);assert.equal(urls.filter(s=>s.includes('sup-gp')).length,1);
via.set({...ctx,hold:true});assert(!via.available);via.set({...ctx,open:zero+86400});assert(!via.available);
via.set(ctx);newClock+=7200;
directResult=null;await via.refresh();assert(!via.available);
newClock+=122;await via.refresh();assert(!via.available);
assert.equal(urls.filter(s=>s.includes('sup-gp')).length,2,'throttle negative responses');
newClock+=7200;directResult=[{...launchElements,OBJECT_NAME:'STARLINK-G31-2 SINGLE'}];
await via.refresh();assert(!via.available);
newClock=zero+3700;directResult=[launchElements];await via.refresh();
assert(via.available);assert.equal(via.live(),null);
newClock+=122;await via.refresh();assert.equal(urls.at(-1),'/orbit-sources?matched=1');
assert.equal(urls.filter(s=>s.includes('NAME=STARSHIP')).length,1);
assert.match(get('orbitState').textContent,/No current Ship 43/);
console.log('CelesTrak SGP4, public MEME reader, cohort and timestamp gates, estimated-only phase correction, schedule rollover and upstream caching passed.');
