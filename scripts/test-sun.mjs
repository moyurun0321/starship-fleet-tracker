import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const code=await readFile(new URL('../tracker/deck/sun.js',import.meta.url),'utf8');
const Sun=new Function(code+';return Sun;')();
const at=iso=>Sun.vector(Date.parse(iso)/1000);
function close(got,want,epsilon){assert(Math.abs(got-want)<epsilon,got+' vs '+want)}
const noon=at('2026-03-20T12:00:00Z');
close(Math.hypot(...noon),1,1e-12);
close(Sun.elevation({lat:0,lon:0},noon),88.15,.12);
close(Sun.elevation({lat:0,lon:180},noon),-88.15,.12);
close(Sun.elevation({lat:90,lon:0},at('2026-06-21T12:00:00Z')),23.44,.02);
close(Sun.elevation({lat:90,lon:0},at('2026-12-21T12:00:00Z')),-23.44,.02);
// Reda and Andreas, Solar Position Algorithm, Appendix A, example.
// 39.872° unrefracted, as distinct from the apparent solar elevation.
close(Sun.elevation({lat:39.742476,lon:-105.1786},at('2003-10-17T19:30:30Z')),39.872,.025);
const v=[1,0,0];
const f=(lon,alt)=>Sun.light({lat:0,lon,alt},v);
assert.equal(f(0,200000),1);
assert.equal(f(180,200000),0);
assert.equal(f(100,0),0);
assert.equal(f(100,200000),1);
const edge=90+Math.acos(6371000/6571000)*180/Math.PI;
close(f(edge,200000),.5,.012);
let prior=1;
for(let i=-40;i<=40;i++){
 const q=f(edge+i*.01,200000);
 assert(q>=0&&q<=prior);
 prior=q;
}
assert.equal(prior,0);
assert(Number.isNaN(Sun.light({lat:0,lon:0},noon)));
console.log('Solar coordinates, twilight geometry, altitude-dependent sunlight and penumbra passed.');
