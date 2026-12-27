// Offline Flight 15 orbital check. Withhold every third archive row entirely.
// Synthetic pixels + rounded gauges exercise the live matcher and fitter,
// but cannot measure the calibration of the real SpaceX camera.
import {readFileSync as read} from 'node:fs';
import assert from 'node:assert/strict';
import {webcastMapSource} from './webcast-map.mjs';
const source=f=>read(new URL('../tracker/'+f,import.meta.url),'utf8');
const deck=source('deck/console.js'),world=await webcastMapSource();
const helpers=deck.slice(deck.indexOf('function advanceTrack('),deck.indexOf('function liveStep('));
const {Orbit,Cutoff,WebcastGlobe,HUD,recordedShip}=Function('finite','window','$',[
 source('orbit.js'),source('deck/attitude.js'),source('deck/coast.js'),helpers,world,
 source('deck/hud.js').replace('__DIGITS__',()=>source('deck/glyphs.json')),
 'const wrap=x=>(x+540)%360-180;return {Orbit,Cutoff,WebcastGlobe,HUD,recordedShip}'
].join('\n;'))(Number.isFinite,{addEventListener(){}},()=>({value:'auto'}));
const rows=JSON.parse(source('data/flight15.json')).rows.map(([met,alt,lat,lon])=>({met,alt,lat,lon}));
const d=Math.PI/180;
const km=(a,b)=>12742*Math.asin(Math.min(1,Math.hypot(Math.sin((a.lat-b.lat)*d/2),
 Math.sqrt(Math.cos(a.lat*d)*Math.cos(b.lat*d))*Math.sin((a.lon-b.lon)*d/2))));
const stats=xs=>{
 const a=xs.toSorted((a,b)=>a-b);
 const q=p=>p===.5&&a.length%2===0?+((a[a.length/2-1]+a[a.length/2])/2).toFixed(2):+a[Math.ceil(a.length*p)-1]?.toFixed(2);
 return {n:a.length,medianKm:q(.5),p90Km:q(.9),maxKm:q(1)};
};
if(process.argv.length>2&&!process.argv.includes('--legacy-speed')){
 // Normalized grayscale 1920 x 1080 frames, in time order. No GPS
 // lookup until after the frame has been read and the estimate saved.
 const reader=WebcastGlobe.tracker(),results=new Map();
 for(const file of process.argv.slice(2)){
  const bytes=read(file);assert.equal(bytes.length%2073600,0);
  for(let i=0;i<bytes.length;i+=2073600){
   const pixels=bytes.subarray(i,i+2073600),q=HUD.read(pixels);
   if(!q||q.flight!==15||!Number.isInteger(q.seconds)){console.log('Unreadable Flight 15 clock or ID',i/2073600);continue}
   const t=q.seconds;
   q.phase=Cutoff.phase(t,true);
   q.fused={S:{s:q.speed,h:q.alt,hs:'Webcast',ss:'Webcast',dp:+q.hasDecimal}};
   const fix=reader.read(pixels,q),v=reader.track(fix,q,null,null);
   const inset=WebcastGlobe.locate(pixels,WebcastGlobe.marker(pixels,q));
   const score=p=>[3,0].map(offset=>{
    const ref=recordedShip(rows,t,offset);
    return p&&ref?+km(p,ref).toFixed(2):null;
   });
   if(q.phase?.id==='orbit'&&q.phase.arc)results.set(t,score(fix));
   console.log({t,speed:q.speed,h:q.alt,large:fix?.large,position:score(fix),inset:score(inset),tracked:score(v)});
  }
 }
 for(const [index,delay] of [3,0].entries()){
  const errors=[...results.values()].map(pair=>pair[index]).filter(Number.isFinite);
  console.log({orbitalFrames:results.size,delay,...stats(errors)});
 }
 process.exit();
}
const fixtures=read(new URL('test-linked.mjs',import.meta.url),'utf8');
// Render the synthetic globe from the same land mask as test-linked.mjs.
const grid=Function(world.replace('return {marker,locate,tracker,setCoast};','return loadLand();')+';return WebcastGlobe')();
const render=Function('grid',fixtures.slice(fixtures.indexOf('function globePixels('),fixtures.indexOf('const single=',fixtures.indexOf('function globePixels(')))+';return globePixels')(grid);
const orbital=rows.filter(p=>p.met>=1590&&p.met<77757);
const reader=WebcastGlobe.tracker();
const xyz=({lat,lon,alt})=>{
 const b=lat*d,l=lon*d,e2=.00669437999014,n=6378137/Math.sqrt(1-e2*Math.sin(b)**2);
 return [(n+alt)*Math.cos(b)*Math.cos(l),(n+alt)*Math.cos(b)*Math.sin(l),(n*(1-e2)+alt)*Math.sin(b)];
};
const retained=[],legacy=process.argv.includes('--legacy-speed');
let prev,attempts=0,held=0;
const direct=[],tracked=[],predictions=[],tests=[30,600,5400,10600,21000].map(dt=>({dt,eligible:0,errors:[],leads:[],paired:[],arc:[],combined:[]}));
for(const [i,p] of orbital.entries()){
 if(i%3===2){
  held++;
  for(const test of tests){
   const end=p.met-test.dt;
   if(end<orbital[0].met)continue;
   test.eligible++;
   const start=predictions.findLast(x=>x.t<=end+.5);
   if(!start?.v?.velocity||end-start.t>65)continue;
   const dt=p.met-start.t;
   const out=Orbit.coast(start.v,start.v.velocity,dt,Cutoff.drag(start.t))?.points.at(-1);
   if(out?.dt!==dt)continue;
   const original=km(out,p);
   test.errors.push(original);test.leads.push(dt);
   const arc=Orbit.arcForecast({...start.v,flight:15},start.t,dt)?.points.at(-1);
   const error=arc?km(arc,p):original;
   test.combined.push(error);
   if(arc){test.paired.push(original);test.arc.push(error)}
  }
  continue;
 }
 const a=prev;prev=p;
 const fixNow={...p,gps:p.met};
 const solved=!legacy&&Orbit.solve(retained,fixNow,false,false,420);
 retained.push(fixNow);if(retained.length>10)retained.shift();
 if(!legacy&&!solved)continue;
 if(!a||p.met-a.met>95)continue;
 // Estimate instantaneous Earth-relative speed using past retained rows only.
 // The old chord speed is an interval average, kept for paired comparisons.
 const dt=p.met-a.met,t=Math.round(p.met),f=(t-p.met)/dt;
 const b=xyz(a),speed=solved?Orbit.localMotion(solved,{...p,dt:0}).speed:Math.hypot(...xyz(p).map((x,j)=>x-b[j]))/dt;
 const at={lat:p.lat+f*(p.lat-a.lat),lon:p.lon+f*((p.lon-a.lon+540)%360-180)};
 const q={flight:15,seconds:t,clock:{x:850,y:989},fields:[{},{}],phase:Cutoff.phase(t,true),
  fused:{S:{s:Math.round(speed*3.6),h:Math.round(p.alt/1000),hs:'Webcast',ss:'Webcast',dp:0}}};
 const fix=reader.read(render(at.lat,at.lon),q);
 const v=reader.track(fix,q,null,null);
 attempts++;
 if(fix)direct.push(km(fix,at));
 if(v)tracked.push(km(v,at));
 predictions.push({t,v});
}
console.log({attempts,held,direct:stats(direct),tracked:stats(tracked),accepted:reader.memory.book(15).size});
for(const {dt,eligible,errors,leads,paired,arc,combined} of tests){
 console.log({leadSeconds:dt,min:Math.min(...leads),max:Math.max(...leads),eligible,
   ballistic:stats(errors),pairedBaseline:stats(paired),fullFit:stats(arc),withFallback:stats(combined)});
}
const one=tests.find(x=>x.dt===5400);
assert.ok(one.arc.length>500&&stats(one.arc).p90Km<30);
assert.ok(tests[0].errors.length>held/2);
