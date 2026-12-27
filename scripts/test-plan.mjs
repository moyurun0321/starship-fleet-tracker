import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const [plan,astro,observer,source,raw]=await Promise.all(['deck/forecast.js','deck/sun.js','deck/observer.js','deck/console.js','data/flight15.json'].map(f=>readFile(new URL('../tracker/'+f,import.meta.url),'utf8')));
const {Plan16,Sun,SkyMath}=new Function('launchPad','gpsSec',plan.slice(0,plan.indexOf('let forecastRows'))+astro+observer.split('const Observer=')[0]+';return {Plan16,Sun,SkyMath}')({lat:25.99683,lon:-97.158038,alt:93},315964782);
const data=JSON.parse(raw).rows.map(([met,alt,lat,lon])=>({met,alt,lat,lon,id:'ship42'}));
const track=Plan16.build(data,Plan16.nominal);
for(const [a,b] of [[141,140],[1590,1576],[77757,77727],[81147.2,81129]]){assert.equal(Plan16.mapTime(a),b);assert.equal(Plan16.mapTime(b,true),a)}
assert(track.every((x,i)=>x.id==='ship43'&&x.alt>=0&&(!i||x.met>track[i-1].met)));
const finish=track.at(-2);
assert.equal(finish.met,81129);
assert.equal(new Date((finish.gps+315964782)*1000).toISOString(),'2026-12-22T19:32:09.000Z');
const pts=track.filter(p=>p.met>=0).map(p=>({...p,t:p.met}));
for(const site of [{lat:-33.8688,lon:151.2093},{lat:30.25,lon:140.75}]){
 const test=SkyMath.track(site,pts,0);
 assert(test.windows.length>0);
 for(const pass of test.windows){
  const peak=test.at(pass.peak.t),sun=Sun.vector(Plan16.nominal+peak.t);
  assert(peak.el>0&&peak.el<=90);
  const lit=Sun.light(peak.position,sun);
  assert(lit>=0&&lit<=1);
  console.log(site.lat,peak.t.toFixed(),peak.el.toFixed(1),Sun.elevation(site,sun).toFixed(1),lit.toFixed(2));
 }
}
const now=Date.now()/1000-315964782;
const merge=new Function('ageFix','feed','historyFeed','hist',source.slice(source.indexOf('function freshLive'),source.indexOf('function linkMode'))+';return mergeLive')(p=>now-p.gps,[{id:'ship42',gps:1480275998.109682}],{},x=>x);
assert.deepEqual(merge([{id:'ship42',gps:1480275998.109682}]),[]);
assert.deepEqual(merge([{id:'ship43',gps:now}]).map(p=>p.id),['ship43']);
assert.deepEqual(merge([]),[]);
console.log('Flight 16 plan, visibility, illumination and stale client removal passed.');
