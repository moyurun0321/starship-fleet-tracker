// Probe the generated Worker, including the bundled playback client. No
// upstream calls or writes to the hosted archive are needed for these tests.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker from '../worker/index.js';

const origin='https://tracker.invalid';
const call=(path,env={},init={})=>worker.fetch(new Request(new URL(path,origin),init),env,{});
async function page(path){
 const response=await call(path);
 assert.equal(response.status,200,path);
 assert.match(response.headers.get('Content-Type'),/^text\/html/);
 return response.text();
}
const html=await page('/');
const markup=html.split('<script>')[0];
assert(markup.includes('<title>Starship Fleet Tracker · Flight console</title>'));
for(const id of ['liveMode','replayMode','replayToggle','recordingList','world','craft','metrics',
 'mission','timeline','play','seek','rate','events','watchOpen']){
 assert.equal(markup.split('id="'+id+'"').length,2,'Expected one shared '+id+' control');
}
const removed=/href=["']\/(archive|landing)\b|Starbase approach|Compare landing tracks|Separation from F15|Mission time lookup|Latest shared second|Forecast comparison|Save public JSON/i;
assert(!removed.test(html),'Analysis links or standalone archive UI remain in the flight console');
assert(!removed.test(await page('/classic')),'Classic tracker still links to an analysis page');
assert(html.includes('WebcastReplay.restore()')&&html.includes('WebcastReplay.render('),'Missing console replay integration');

// Old analysis links drop all parameters. Webcast bookmarks carry over
// only the flight number. No request should render a second player.
const cases=[
 ['/landing','/'],['/landing/?flight=16&view=turn','/'],
 ['/archive','/?replay=menu'],['/archive/?flight=0','/?replay=menu'],
 ['/archive?flight=1000','/?replay=menu'],['/archive?flight=16%26foo','/?replay=menu'],
 ['/archive?flight=16&replay=1','/?replay=16'],['/archive/?flight=27','/?replay=27'],
 ['/archive?flight=110&view=forecasts','/?replay=110']
];
for(const [path,target] of cases){
 const r=await call(path);
 assert.equal(r.status,302,path);
 assert.equal(r.headers.get('location'),target,path);
 assert.equal(r.headers.get('cache-control'),'no-store');
 assert.equal(await r.text(),'');
}
for(const path of new Set(cases.map(c=>c[1])))assert(await page(path)===html,'Different UI for '+path);
for(const path of ['/archive.html','/landing.html','/tracker/landing.html','/tracker/archive.html','/tracker/data/landing.json']){
 assert.equal((await call(path)).status,404,path);
}
const gps=await call('/flight15-replay.json');
assert.equal(gps.status,200);
assert((await gps.json()).rows.length>0,'GPS replay must remain available');
assert.equal((await call('/archive/data?flights=1')).status,503,'Unavailable storage should not serve HTML');
assert.equal((await call('/archive/data',{},{method:'POST'})).status,405);

const db=new DatabaseSync(':memory:');
const migrations=new URL('../drizzle/',import.meta.url);
for(const name of readdirSync(migrations).filter(n=>n.endsWith('.sql')).sort()){
 db.exec(readFileSync(new URL(name,migrations),'utf8'));
}
const env={DB:{
 prepare:sql=>({bind:(...args)=>({
  run:()=>db.prepare(sql).run(...args),
  all:()=>({results:db.prepare(sql).all(...args)})
 })}),
 batch:async statements=>statements.map(s=>s.run())
}};
const epoch=1800000000;
db.prepare('INSERT INTO webcast_launches (flight,epoch,checked,source,locked) VALUES (27,?,?,?,1)').run(epoch,epoch,'webcast');
for(const flight of [16,27]){
 for(const t of [31531,31532,31550]){
  const packet=JSON.stringify({t,phase:'orbit',lat:flight,lon:8,alt:265000,speed:7500,bearing:88,vz:7,session:12});
  if(flight===16)db.prepare('INSERT INTO f16_readings (met,stream,received,quality,payload) VALUES (?,1,?,9,?)').run(t,epoch+t,packet);
  else db.prepare('INSERT INTO webcast_readings (flight,met,stream,received,quality,payload) VALUES (?,?,1,?,9,?)').run(flight,t,epoch+t,packet);
 }
}
const catalog=await call('/archive/data?flights=1',env);
assert.equal(catalog.status,200);
assert.deepEqual((await catalog.json()).flights.map(f=>f.flight),[27,16]);

// Exercise the deployed client and server together, using the same API
// paths a real recording will request from inside the console.
const start=html.indexOf('const WebcastRecording='),end=html.indexOf('const WebcastReplay=',start);
assert(start>=0&&end>start,'Missing playback modules in generated console');
const api=Function('fetch',html.slice(start,end)+';return WebcastRecording')((url,init)=>{
 assert.equal(new URL(url,origin).pathname,'/archive/data');
 return call(url,env,init);
});
for(const flight of [16,27]){
 const record=await api.open(flight);
 try{
  assert.equal(record.flight,flight);
  assert.deepEqual([record.first,record.last],[31531,31550]);
  assert.equal(record.at(31531,0).lat,flight);
  assert.equal(record.at(31532,0).velocity.bearing,88);
  assert.equal(record.at(31532,0).session,undefined);
  assert.equal(record.at(31539,0),null);
  if(flight===27){
   assert.equal(record.epoch,epoch);assert.equal(record.relativeClock,true);
  }
 }finally{record.dispose()}
}
await assert.rejects(api.open(28),/No recorded readings/);
db.close();
console.log('Generated Worker redirects, shared console, retired analysis pages, GPS and numbered webcast playback passed.');
