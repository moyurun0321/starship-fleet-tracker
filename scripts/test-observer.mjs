import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const [code,json]=await Promise.all(['deck/observer.js','data/flight15.json'].map(n=>readFile(new URL('../tracker/'+n,import.meta.url),'utf8')));
const M=new Function(code.split('const Observer=')[0]+';return SkyMath')();
const o={lat:0,lon:0},p=(lon,lat=0)=>({lat,lon,alt:400000});
assert.equal(M.look(o,p(0)).el,90);
assert.equal(M.look(o,p(2)).az,90);
assert.equal(M.look(o,p(-2)).az,270);
assert.equal(M.look(o,p(0,2)).az,0);
const horizon=Math.acos(6371/6771)*180/Math.PI;
assert(Math.abs(M.look(o,p(horizon)).el)<1e-7);
assert.equal(M.coords('91,122'),null);assert.deepEqual(M.coords('30.25, 140.75'),{lat:30.25,lon:140.75});
const pass=M.track(o,[{...p(-40),t:0},{...p(40),t:80}],0).windows[0];
assert(Math.abs(pass.start.t-40+horizon)<.001);assert.equal(pass.peak.el,90);
assert(Math.abs(pass.end.t-40-horizon)<.001);
assert.equal(M.track(o,[{...p(-40),t:0},{...p(40),t:180}],0).windows.length,0);
const data=JSON.parse(json),pts=data.rows.filter(x=>x[0]>0).map(([t,alt,lat,lon])=>({t,alt,lat,lon}));
for(const obs of [M.coords('30.25,140.75'),M.coords('25.99683,-97.158038')]){
 const a=M.track(obs,pts,0),b=M.track(obs,pts,10);
 console.log(obs,a.windows.length,b.windows.length,a.windows.map(w=>[w.start.t,w.peak.el,w.end.t].map(v=>v.toFixed(1))).slice(0,5));
 assert(a.windows.length>0);
 for(const w of a.windows)assert(w.peak.el>0&&w.start.t<=w.peak.t&&w.peak.t<=w.end.t);
}
