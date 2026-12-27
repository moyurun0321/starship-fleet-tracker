import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// Exercise the real request handler and feed reader without contacting SpaceX.
const source=readFileSync(new URL('../worker/runtime-template.js',import.meta.url),'utf8')
 .replace(/__[A-Z_]+__/g,'null')
 .replace('export default { async fetch(', 'return { async fetch(');
const missions='https://content.spacex.com/api/spacex-website/missions/';
const archive='https://content.spacex.com/api/spacex-website/launches-page-tiles';
function worker(pages){
 const urls=[];
 const app=Function('fetch',source)(async url=>{
  urls.push(url);
  return pages.has(url)?Response.json(pages.get(url)):new Response('',{status:404});
 });
 const get=slug=>app.fetch(new Request('https://test.invalid/flight-milestones'+
  (slug===undefined?'':'?flight='+encodeURIComponent(slug))));
 return {get,urls};
}
const entry=(time,description)=>({time,description});
const slug='starship-flight-24';
const pages=new Map([[missions+slug,{
 slug,title:'Flight 24',
 preLaunchTimeline:{timelineEntries:[
  entry('00:01:00',' Countdown '),entry(' T − 01 : 03 : 05 ','Loading'),
  entry('t-03:05','Check'),entry('T 00:00:10','Ten seconds'),
  entry('- 0:00:04','Ignition'),entry('+0:00:00','Liftoff')
 ]},
 postLaunchTimeline:{timelineEntries:[
  entry('T+25:00:09','Coast ends'),entry(' 00:00:01 ','Tower clear'),
  entry('T + 0:01:04','Maximum pressure'),entry('+ 02:15','Staging'),
  entry('T–00:00:02','Engine start'),entry('00:02:15','Separation'),
  null,{},false,entry(10,'Numeric'),entry('00:60:00','Invalid minutes'),
  entry('00:00:60','Invalid seconds'),entry('T+-00:02','Double sign'),
  entry('T+00:02 UTC','Not a mission clock'),entry('00:00:03',{}),
  entry('00:00:04',' '),entry('123456789123456789:00:00','Overflow')
 ]}
}]]);
const {get,urls}=worker(pages);
const response=await get(slug);
assert.equal(response.status,200);
assert.equal(response.headers.get('Cache-Control'),'public, max-age=30');
assert.deepEqual(await response.json(),{title:'Flight 24',slug,milestones:[
 [-3785,'Loading'],[-185,'Check'],[-60,'Countdown'],[-10,'Ten seconds'],
 [-4,'Ignition'],[-2,'Engine start'],[0,'Liftoff'],[1,'Tower clear'],
 [64,'Maximum pressure'],[135,'Staging'],[135,'Separation'],[90009,'Coast ends']
].map(([seconds,label])=>({seconds,label,phase:seconds<0?'countdown':'flight'}))});
for(const bad of ['', 'starship-flight-0','starship-flight-024','starship-flight-100000',
 'STARSHIP-FLIGHT-24','24',slug+' ',slug+'/extra',slug+'?flight=15',slug+'\n']){
 assert.equal((await get(bad)).status,400,bad);
}
assert.deepEqual(urls,[missions+slug],'invalid slugs may not trigger a fallback or upstream fetch');
for(const flight of [1,13,14,15,16,17,101,999,10000]){
 const id='starship-flight-'+flight;
 pages.set(missions+id,{preLaunchTimeline:{timelineEntries:{}},
  postLaunchTimeline:{timelineEntries:[null,entry('T+00:00:07','Published '+flight)]}});
 const result=await (await get(id)).json();
 assert.equal(result.slug,id);
 assert.deepEqual(result.milestones,[{seconds:7,label:'Published '+flight,phase:'flight'}]);
}
pages.set(missions+slug,{preLaunchTimeline:[entry('00:04:05','Prelaunch')],postLaunchTimeline:null});
assert.deepEqual((await (await get(slug)).json()).milestones,[{seconds:-245,label:'Prelaunch',phase:'countdown'}]);
pages.set(missions+slug,{slug:slug+'0',postLaunchTimeline:[entry('00:00:10','Wrong flight')]});
assert.equal((await get(slug)).status,502);
assert.equal((await get('starship-flight-888')).status,502);

// Default lookup picks the highest published number and never replaces a
// request for a particular flight with the cached latest flight.
const tile=link=>({link,missionStatus:'final',launchDate:'2020-01-01'});
pages.set(archive,[null,tile('starship-flight-9'),tile('starship-flight-999-final'),
 tile('starship-flight-17'),{...tile('starship-flight-99'),missionStatus:'upcoming'},
 {...tile('starship-flight-100'),launchDate:'2999-01-01'}]);
assert.equal((await (await get()).json()).slug,'starship-flight-17');
assert.equal((await (await get('starship-flight-1')).json()).slug,'starship-flight-1');
assert.equal((await (await get()).json()).slug,'starship-flight-17');
assert.equal(urls.filter(url=>url===archive).length,1);
const empty=worker(new Map([[archive,[]]]));
assert.deepEqual(await (await empty.get()).json(),{milestones:[]});
console.log('Published flight events passed for exact IDs, signed mission times, partial data and latest-flight selection.');
