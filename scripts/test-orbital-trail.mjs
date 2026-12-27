import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=f=>readFileSync(new URL('../tracker/'+f,import.meta.url),'utf8');
const gui=read('deck/console.js');
const {Orbit,Cutoff,webcastTracks,trackPoint}=Function('const finite=Number.isFinite;'+read('orbit.js')+read('deck/coast.js')+
 gui.slice(gui.indexOf('const webcastTracks='),gui.indexOf('function castHistory('))+';return {Orbit,Cutoff,webcastTracks,trackPoint}')();
const ref=Orbit.coast({lat:15,lon:173,alt:270000},{horizontal:7330,bearing:63,vz:0},5400);
const samples=ref.points.map(q=>({...q,met:77442+q.dt-5400,phase:'orbit',flight:16}));
const p={...samples.at(-1),id:'webcast-ship',globe:true,velocity:ref.endVelocity,filtered:true};
const noisy=samples.slice(-121).map((q,i)=>({...q,lat:q.lat+(i===50?1:i%2?.08:-.08)}));
const original=structuredClone(noisy);
const trail=(point=p,rows=noisy,record=false,span='1')=>Cutoff.reconstructedTrail(point,rows,record,span);
const line=trail();
assert(line&&p.met-line[0].met>5100&&p.met-line[0].met<=5700);
assert.equal(line.at(-1).lat,p.lat);
assert.deepEqual(noisy,original);
assert(line.some((q,i)=>i&&Math.abs(q.lon-line[i-1].lon)>300));
const errors=line.slice(-120).map((q,i)=>Orbit.separationKm(q,samples.at(i-120)));
assert(Math.max(...errors)<4);
assert.equal(trail(p,noisy,true)[0].met,noisy[0].met);
const gap=noisy.slice(0,30).concat({...noisy[53],gap:true},...noisy.slice(54));
assert(trail(p,gap,true).some(q=>q.gap));
assert.equal(trail(p,noisy,false,'received'),null);
for(const change of [{phase:'launch'},{met:77727},{stale:true},{filtered:false},{velocity:null},{alt:1300}])
 assert.equal(trail({...p,...change}),null);
assert.equal(trail({...p,met:1800},[])[0].met,1576);
for(let i=0;i<6200;i++)trackPoint(webcastTracks.S,{...p,met:i},i);
assert.equal(webcastTracks.S.length,5701);
console.log('Synthetic noisy 30 min segment reconstructed',Math.round(p.met-line[0].met),'s, max deviation',Math.max(...errors).toFixed(2),'km.');
