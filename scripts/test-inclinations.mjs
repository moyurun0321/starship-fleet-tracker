import assert from 'node:assert/strict';
import {webcastMapSource} from './webcast-map.mjs';
import {readFileSync} from 'node:fs';
const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const {Orbit,WebcastFilter,validMotion,compatible,candidate}=new Function([
 read('tracker/orbit.js'),read('tracker/deck/webcast-filter.js'),read('worker/community.js'),
 'return {Orbit,WebcastFilter,validMotion,compatible,candidate}'
].join('\n;'))();

// Confirm the numbered-flight pipeline can promote and forecast these fits.
// No Flight 16 launch site, target or inclination is supplied.
const consoleJS=read('tracker/deck/console.js');
const {WebcastGlobe,FlightProfiles,Cutoff}=new Function('finite','window','sessionStorage','$',[
 'const wrap=x=>(x+540)%360-180',read('tracker/deck/attitude.js'),read('tracker/orbit.js'),read('tracker/deck/coast.js'),
 consoleJS.slice(consoleJS.indexOf('function advanceTrack('),consoleJS.indexOf('function liveStep(')),
 await webcastMapSource(),'return {WebcastGlobe,FlightProfiles,Cutoff}'
].join('\n;'))(Number.isFinite,{addEventListener(){}},{getItem:()=>null,setItem(){}},id=>({value:id==='orbits'?'4':'auto'}));
function forecast(samples,flight){
 const reader=WebcastGlobe.tracker(),phases=FlightProfiles.create(),adaptive=flight!==16;
 let point,q;
 for(const p of samples){
  const f={s:Math.round(p.speed*3.6),h:p.alt/1000,dp:0,hs:'Webcast',ss:'Webcast'};
  q={seconds:p.t,flight,adaptive,observedFlight:flight,fused:{S:f},speed:f.s,alt:f.h,fields:[{quality:.97},{quality:.99}]};
  q.phase=phases.phase(q,reader.memory.book(flight));
  point=reader.track({lat:p.lat,lon:p.lon,score:.94},q,null,null);
 }
 assert(point?.orbitCurve&&point.filtered&&point.planeFit);
 const ship={...point,met:q.seconds,flight,phase:q.phase.id,adaptive,globe:true};
 const route=Cutoff.estimate(ship,q.seconds,ship.velocity,'Webcast globe');
 assert(route?.arcFit);
 return route.points.find(p=>p.dt===5400);
}

// Independent Cartesian velocity Verlet trajectory, 1 s steps and J2.
// This exercises the numerics with artificial gauge rounding and globe
// jitter. It cannot validate the camera model or a real polar webcast.
const rad=Math.PI/180,wrap=x=>(x+540)%360-180;
function simulate(inc){
 const mu=3.986004418e14,R=6378137,e2=.00669437999014,w=7.292115e-5;
 const l=-56*rad,i=inc*rad,r=R+270000,v=Math.sqrt(mu/r);
 const p=[r*Math.cos(l),r*Math.sin(l),0];
 const u=[-v*Math.sin(l)*Math.cos(i),v*Math.cos(l)*Math.cos(i),v*Math.sin(i)];
 function acceleration([x,y,z]){
  const d=x*x+y*y+z*z,k=1.5*1.08262668e-3*R*R/d,c=5*z*z/d,g=-mu/d**1.5;
  return [x*g*(1+k*(1-c)),y*g*(1+k*(1-c)),z*g*(1+k*(3-c))];
 }
 let a=acceleration(p);
 const rows=[];
 for(let t=1;t<=18000;t++){
  for(let j=0;j<3;j++){u[j]+=a[j]/2;p[j]+=u[j]}
  a=acceleration(p);
  for(let j=0;j<3;j++)u[j]+=a[j]/2;
  if(t<1800||t%30)continue;
  const [x,y,z]=p,h=Math.hypot(x,y),lon=wrap((Math.atan2(y,x)-w*t)/rad);
  let b=Math.atan2(z,h*(1-e2)),n;
  for(let j=0;j<6;j++){
   n=R/Math.sqrt(1-e2*Math.sin(b)**2);
   b=Math.atan2(z+n*e2*Math.sin(b),h);
  }
  const speed=Math.hypot(u[0]+w*y,u[1]-w*x,u[2]);
  rows.push({t,lat:b/rad,lon,alt:h/Math.cos(b)-n,speed});
 }
 return rows;
}
const phase={id:'orbit',label:'Orbit',arc:[1800,86400]},t=12600;
let worst=0;
for(const inc of [0,30.5,51.6,65,67,70,85,89.95,90,90.05,97.5,110,145,179.95,180]){
 const truth=simulate(inc),filter=WebcastFilter.create();
 const samples=truth.slice(0,361).map((p,i)=>({
  t:p.t,lat:p.lat+.08*Math.sin(i*.93+.51),
  lon:wrap(p.lon+.08*Math.cos(i*1.31-.1)/Math.max(.05,Math.cos(p.lat*rad))),
  alt:Math.round(p.alt/1000)*1000,speed:Math.round(p.speed*3.6)/3.6
 }));
 for(const [i,p] of samples.entries()){
  const filtered=filter.push(p);
  if(i>=5){
   assert(filtered,inc+' filter at '+p.t);
   assert(Orbit.groundAngle(filtered,truth[i])<.2);
  }
 }
 assert.equal(filter.generation,0);
 const plane=Orbit.webcastPlane(samples),fit=Orbit.fitWebcastArc(samples,phase);
 assert(Math.abs(plane.inclination-inc)<.1,inc+' oriented plane');
 assert.equal(fit.arc?.length,20,inc+' arc');
 const model=Orbit.arcProjector(fit.arc,t),point=model.place(t),velocity=Orbit.curveMotion(model,t);
 const live=fit.at(t,samples.at(-1).alt,samples.at(-1).speed);
 assert(live&&Orbit.groundAngle(live,point)<1e-5);
 assert(Orbit.courseAgreement(live,live.velocity.bearing,point,velocity.bearing)>.99999);
 const route=Orbit.arcForecast({...point,velocity,adaptive:true,orbitCurve:fit.arc},t,5400);
 assert(route?.arcFit,inc+' forecast');
 const error=Orbit.groundAngle(route.points.at(-1),truth.at(-1))*111.195;
 assert(error<5,inc+' forecast error '+error);
 worst=Math.max(error,worst);
 const packet={...point,t,speed:velocity.speed,bearing:velocity.bearing,vz:velocity.vz,
  phase:'orbit',inclination:plane.inclination,age:0,map:3,orbitCurve:fit.arc,
  period:model.period,fixes:samples.length,span:10800};
 assert(validMotion(packet)&&candidate(packet,t),inc+' relay');
 assert(!validMotion({...packet,inclination:181}));
 assert(!validMotion({...packet,inclination:-.001}));
 const tampered=fit.arc.slice();
 tampered[4]+=1e-6;
 assert(!validMotion({...packet,orbitCurve:tampered}));
 tampered[4]=fit.arc[4];tampered[5]=1.1;
 assert(!validMotion({...packet,orbitCurve:tampered}));
 if([51.6,90,97.5].includes(inc)){
  const endpoint=forecast(samples,17);
  assert(Orbit.groundAngle(endpoint,truth.at(-1))*111.195<5);
  if(inc===51.6)assert.deepEqual(forecast(samples,16),endpoint);
 }
 if(inc===90){
  assert(fit.arc[5]>=1.5);
  const start=samples.findIndex(p=>p.lat< -84);
  const seed=WebcastFilter.create();
  for(const p of samples.slice(start,start+6))seed.push(p);
  assert(seed.ready&&seed.project(samples[start+6].t));
  const frozen=samples.map(p=>({...p,lat:90,lon:0}));
  assert.equal(Orbit.webcastPlane(frozen),null);
  assert.equal(Orbit.fitWebcastArc(frozen,phase),null);
 }
}
const first={phase:'orbit',alt:270000,speed:7750,lat:89.8,lon:0,bearing:0,inclination:90,t:100,received:100};
const second={...first,t:106,received:106,lon:180,bearing:180};
assert(compatible(second,first)&&Orbit.courseAgreement(first,0,second,180)>.999);
assert(!compatible({...second,bearing:0},first));
const joined=Orbit.weightedCourse([[.75,first],[.25,second]]);
assert(Orbit.groundAngle(joined,{lat:89.9,lon:0})<.0001);
assert(Orbit.courseAgreement(first,0,joined,joined.bearing)>.99999);
// A v2.3.0 fit generated with the original 30.5° prograde codec.
const old=[7200,10800,12600,.0011670578087,-.0000015076554567,.50635157687,
 -.014761531089,.99957496882,.025139190501,.61118048485,.0095626499667,
 -.0000012365716848,.0012854153846,-.0021206626126,264105.86067,9.0936173931,
 -8214.7121577,554.43158596,218.93036651,2331.5105917];
const legacy=Orbit.arcProjector(old,t);
assert(legacy&&Orbit.groundAngle(legacy.place(t),simulate(30.5)[360])<.03);
console.log('15 synthetic inclinations including polar crossings, retrograde, relay and legacy arc passed.');
console.log('Worst horizontal endpoint error after 90 min:',worst.toFixed(3),'km');
