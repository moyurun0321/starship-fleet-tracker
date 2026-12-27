import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker from '../worker/index.js';
const db=new DatabaseSync(':memory:');
for(const f of readdirSync('drizzle').filter(x=>x.endsWith('.sql')).sort())db.exec(readFileSync('drizzle/'+f,'utf8'));
const env=()=>({DB:{
 prepare:sql=>({bind:(...args)=>({run:()=>db.prepare(sql).run(...args),all:()=>({results:db.prepare(sql).all(...args)})})}),
 batch:async stmts=>stmts.map(s=>s.run())
}});
db.exec('INSERT INTO f16_imports VALUES(1,1)');
for(const t of [77726,77727,77736,77737,77738,81036,81129]){
 db.prepare("INSERT INTO f16_readings VALUES(?,1,1,1,'{}',1,1)").run(t);
 db.prepare("INSERT INTO f16_readings VALUES(?,-5,1,1,'{}',1,1)").run(t);
 db.prepare("INSERT INTO webcast_samples VALUES(?,1,?,'{}',1)").run(t,t);
 db.prepare("INSERT INTO webcast_orbits VALUES(?,1,?,1,'{}')").run(t,t);
 db.prepare("INSERT INTO f16_forecasts VALUES(?,1,?,1,'{}','[]')").run(t,t);
 db.prepare("INSERT INTO webcast_readings VALUES(17,?,1,1,1,'{}',1,1)").run(t);
}
const get=async()=> (await worker.fetch(new Request('https://tracker.invalid/archive/data?flight=16'),env(),{})).json();
const meta=await get();
assert.equal(meta.last,77737);assert.equal(meta.readings,8);
assert.equal(db.prepare('SELECT COUNT(*) AS n FROM webcast_readings WHERE flight=17').get().n,7);
for(const table of ['webcast_samples','webcast_orbits','f16_forecasts']){
 const col=table==='f16_forecasts'?'issued':'met';
 assert.deepEqual(db.prepare('SELECT '+col+' AS t FROM '+table+' ORDER BY t').all().map(x=>x.t),[77726,77727,77736,77737]);
}
db.exec("INSERT INTO f16_readings VALUES(77900,-10,2,1,'{}',1,1)");
assert.equal((await get()).last,77900);
console.log('Flight 16 shutdown boundary, public caches, other missions and one-time cleanup passed.');
