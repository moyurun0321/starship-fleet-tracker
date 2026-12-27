import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as SGP from 'satellite.js';
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const deck=name=>read('tracker/deck/'+name+'.js');
const shell=deck('console'),sky=deck('observer').split('const Observer=')[0];
const {D,P,SkyMath,Sun}=Function('SGP',[
 'const finite=Number.isFinite,V=(v,a,b)=>Math.max(a,Math.min(b,v)),wrap=n=>((n+540)%360)-180;',
 read('tracker/orbit.js'),deck('sun'),sky,shell.slice(shell.indexOf('function toECEF'),shell.indexOf('function hist(')),
 deck('dashboard-data'),deck('payloads'),'return {D:FlightData,P:Payloads,SkyMath,Sun}'
].join('\n'))(SGP);
const log=JSON.parse(read('tracker/data/flight15.json'));
const pad={lat:25.99683,lon:-97.158038};
const rows=D.build(log.rows.map(([met,alt,lat,lon])=>({met,alt,lat,lon})),{pad,epoch:log.liftoffUnix,observer:pad});
test('Flight 15 archive, liftoff boundary, GPS speed and orbital values',()=>{
 assert.equal(rows.length,log.rows.length);
 const before=rows.findLast(p=>p.t<0);
 assert.ok(before.speed<1&&Math.abs(before.vertical)<1);
 const orbit=D.closest(rows,5000);
 assert.ok(orbit.height>200&&orbit.speed>25000&&orbit.speed<28000);
 assert.ok(orbit.inclination>29&&orbit.inclination<32);
 assert.ok(orbit.period>86&&orbit.period<94);
 assert.ok(!Number.isFinite(orbit.mach));
 assert.ok(D.offset({rows},'peak')>20&&D.offset({rows},'peak')<110);
 assert.equal(D.offset({rows,marks:[]},'landing'),undefined);
});
test('No generated positions, filled gaps, held telemetry or projections in data',()=>{
 const p={lat:3,lon:5,alt:10,speed:100};
 const data=D.build([{...p,t:0},...['projection','illustrative','scenario','proxy','catchEstimate','held','interpolated','modelOnly'].map((key,i)=>({...p,t:i+1,[key]:true})),
  {...p,t:25,gapEstimate:true},{...p,t:26,map:3},{...p,t:27,age:10},{...p,t:28,shipKnown:63,shipLit:31,boosterKnown:2**33-1,boosterLit:2**33-1}],{webcast:true});
 assert.equal(data.length,5);assert.equal(data[1].gap,true);
 assert.ok(data.slice(1,4).every(q=>!Number.isFinite(q.lat)&&!Number.isFinite(q.x)));
 assert.equal(D.closest(data,11),null);assert.equal(data[1].load,0);
 assert.equal(data.at(-1).shipEngines,5);assert.equal(data.at(-1).boosterEngines,33);
 assert.equal(D.delta('heading',1,359),2);assert.equal(D.delta('speed',null,5),null);
});
test('Atmosphere reference values and CSV unit handling',()=>{
 const p=D.air(0,1000);
 assert.equal(p.q,612.5);assert.ok(Math.abs(p.mach-2.939)<.005);
 assert.ok(Math.abs(p.heat-19.275)<.05);
 const list=D.csv('met_sched,lat,lon,alt,spd\n0,2,3,2000,0\n30,3,4,3000,0');
 assert.equal(list[0].alt,2000);
 assert.equal(D.csv('t_s,height_km,speed_kmh,lat_deg,lon_deg\n0,1,360,4,5\n2,1,720,4,5')[0].speed,100);
 assert.throws(()=>D.csv('source,t_s,height_km\na,1,20\nb,2,21'));
 assert.throws(()=>D.csv('met,altitude\n1,2\n2,3'));
});
test('A recorded pass includes a usable position at its peak even at a sample boundary',()=>{
 const pts=rows.map(r=>({...r,alt:r.height*1000}));
 const result=SkyMath.track(pad,pts,10);
 assert.ok(result.windows.length>1);
 for(const w of result.windows)assert.ok(Number.isFinite(Sun.sight(pad,result.at(w.peak.t).position,log.liftoffUnix+w.peak.t).fraction));
});
test('The optional payload forecast uses an independent object and rejects stale epochs',()=>{
 const obj=JSON.parse(read('scripts/test-orbit-sources.mjs').match(/const launchElements=(.*);/)[1]);
 const [o]=P.parse(JSON.stringify(obj));
 assert.ok(o.period>89&&o.period<91);
 assert.throws(()=>P.forecast(o,pad,o.epoch+10*86400000));
 assert.ok(P.forecast(o,pad,o.epoch).passes.length);
});
test('External requests accept only the enumerated flights and pad names',async()=>{
 const calls=[];
 const handler=Function('fetch',deck('launch-pads')+'\n'+read('worker/dashboard.js')+';return dashboardData')(async u=>{calls.push(u);return new Response('met_sched,lat,lon,alt')});
 for(const url of ['/pad-weather?pad=constructor','/gps-archive?flight=17','/gps-archive?flight=14/'])assert.equal((await handler(new URL('https://test'+url))).status,400);
 assert.equal(calls.length,0);
 await handler(new URL('https://test/gps-archive?flight=14'));
 assert.deepEqual(calls,['https://stardash.live/data/flight14-derived.csv']);
});

test('Compass guide requires absolute north and maps vertical phone poses correctly',()=>{
 assert.equal(D.aim({alpha:75,beta:90,gamma:0}),null);
 const west=D.aim({absolute:true,alpha:90,beta:90,gamma:0});
 assert.ok(Math.abs(west.az-270)<.001&&Math.abs(west.el)<.001);
 assert.ok(Math.abs(D.aim({webkitCompassHeading:45,beta:120,gamma:0}).el-30)<.001);
});
test('Airport fallback converts winds to metric and rejects stale observations',()=>{
 const readStation=Function(read('worker/dashboard.js')+';return airportReading')();
 const minute=new Date().toISOString().slice(0,16).replaceAll('-','/').replace('T',' ');
 const row=readStation('KBRO',minute+'\nKBRO 251100Z 24010G15KT 10SM BKN050 18/14 A3002');
 assert.equal(row.station,'KBRO');assert.ok(Math.abs(row.current.wind_gusts_10m-27.78)<.01);
 assert.equal(row.current.temperature_2m,18);
 assert.equal(readStation('KBRO','2020/01/01 02:30\nKBRO 010230Z 24010KT 18/15'),null);
});
test('Notices expose only original links and remaining windows, including backups',async()=>{
 const {notice,xml}=await import('./notice-fixture.mjs');
 const item=notice.replace('<item>','<item><pubDate>Sun, 17 Mar 2030 14:12:00 GMT</pubDate><link>https://content.govdelivery.com/accounts/USDHSCG/bulletins/abc123</link>');
 const Clock=class extends Date{static now(){return Date.parse('2030-03-18T10:00:00Z')}};
 const get=Function('Date','fetch',[deck('launch-pads'),deck('launch-corridor'),read('worker/launch-notices.js'),read('worker/dashboard.js'),'return rangeBulletins'].join('\n'))(Clock,async()=>new Response(xml(item+item.replace('content.govdelivery.com','other.invalid'))));
 const data=await (await get(new URL('https://test/range-bulletins?pad=lc-39a'))).json();
 assert.equal(data.rows.length,1);assert.equal(data.rows[0].periods.length,1);
});
