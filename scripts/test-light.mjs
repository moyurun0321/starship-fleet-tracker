import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const [sun,plan,obs,archive]=await Promise.all(['deck/sun.js','deck/forecast.js','deck/observer.js','data/flight15.json']
 .map(path=>readFile(new URL('../tracker/'+path,import.meta.url),'utf8')));
const pad={lat:25.99683,lon:-97.158038,alt:93};
const {Sun,Plan16,SkyMath}=new Function('launchPad','gpsSec',sun+';'+plan.split('let forecastRows')[0]+';'+
 obs.split('const Observer=')[0]+';return {Sun,Plan16,SkyMath}')(pad,315964782);
const classify=Sun.visibility;
for(const [elevation,ground] of [[5,'daylight'],[-7,'twilight'],[-21,'night']]){
 for(const [light,ship] of [[1,'daylight'],[.4,'twilight'],[0,'night']]){
  const q=classify(elevation,light);
  assert.equal(q.ground,ground);assert.equal(q.ship,ship);
  const expect=ground!=='daylight'&&ship!=='night';
  assert.equal(q.visible,expect);
  assert.equal(q.label,expect?'Visible':'Not visible');
 }
}
assert.equal(classify(0,1).visible,false);
assert.equal(classify(-18,.5).ground,'twilight');
assert.equal(classify(-18.01,.5).ground,'night');
assert.equal(classify(-.01,0).visible,false);
assert.equal(classify(-2,NaN).visible,false);
assert.equal(classify(NaN,1).visible,false);
const bothDark=Sun.intervals(0,30,()=>classify(-20,0));
assert(!bothDark.visible);assert.match(bothDark.reason,/shadow/);
const day=Sun.intervals(0,30,()=>classify(5,1));
assert(!day.visible);assert.match(day.reason,/Daylight/);
const penumbra=Sun.intervals(0,30,()=>classify(-21,.1));
assert.deepEqual(penumbra.ranges,[[0,30]]);
const ranges=Sun.intervals(0,40,t=>classify(t<8.123?1:-4,t>30.234||t>9.233&&t<20.875?0:1)).ranges;
assert.equal(ranges.length,2);
for(const [i,a] of [8.123,9.233,20.875,30.234].entries())assert(Math.abs(ranges.flat()[i]-a)<.001);
const dayToEclipse=Sun.intervals(0,50,t=>classify(t<24?2:-2,t<18?1:0));
assert.equal(dayToEclipse.visible,false,'Sunlit daylight and dark shadow intervals never overlap');
// User scenario, launch 75 minutes after the opening. All Tokyo passes occur in daylight.
const rows=JSON.parse(archive).rows.map(([met,alt,lat,lon])=>({met,alt,lat,lon}));
const epoch=Plan16.nominal+75*60;
const pts=Plan16.build(rows,epoch).map(p=>({...p,t:p.met}));
const site={lat:35.6895,lon:139.6917};
const result=SkyMath.track(site,pts,0);
const at=t=>Sun.sight(site,result.at(t).position,epoch+t);
assert.equal(result.windows.length,5);
for(const w of result.windows){
 const q=Sun.intervals(w.start.t,w.end.t,at);
 assert.equal(q.visible,false);assert.match(q.reason,/Daylight/);
}
const last=result.windows.at(-1).peak;
assert(Math.abs(last.el-3.2)<.05);
assert(Math.abs(at(last.t).elev-1.26)<.05);
assert.equal(at(last.t).ship,'daylight');
console.log('Nine lighting combinations, transitions across partial passes and all five delayed Tokyo passes verified.');

// Undated video uses wall time for illumination, even during a held
// mission clock. A dated replay must instead stay on its own timeline.
{
 const map=await readFile(new URL('../tracker/deck/globe.js',import.meta.url),'utf8');
 const el={},$=id=>el[id]??={getAttribute:()=>'true'};
 const clock={t:1700000000,now(){return this.t*1000}};
 const replay=JSON.parse(archive),suns=[];
 const check=Function('$','Date','Sun','replay',`
  const finite=Number.isFinite,stamp=String,Cast={linked:()=>true,time:()=>550};
  const sight=null,shown=null,feed=[],schedule=null;
  let solar,lit,solarBin,dirty;
  ${plan.slice(plan.indexOf('function missionUnix('))}
  ${map.slice(map.indexOf('function sunState('),map.indexOf(' const nightTint='))}
  return ()=>{sunState();return lit};
 `)($,clock,{vector:t=>suns.push(t)},replay);
 for(const source of ['off','auto']){
  $('gpsSource').value=source;
  for(const dt of [0,30]){
   clock.t+=dt;
   assert(check());assert.equal(suns.at(-1),clock.t);
   assert.match($('mapClock').textContent,/^Now/);
  }
 }
 $('gpsSource').value='f15';assert(check());
 assert.equal(suns.at(-1),replay.liftoffUnix+550);
 assert.doesNotMatch($('mapClock').textContent,/Now/);
 console.log('Undated webcast follows current sunlight and dated replay retains mission time.');
}

// Replaying a known webcast with GPS disabled still has an absolute
// launch time. Pausing and seeking must never consult the viewing date.
{
 const f15=JSON.parse(archive).liftoffUnix,f16=Date.parse('2026-12-21T21:13:56Z')/1000;
 const test=Function('Sun','Date',`
  const finite=Number.isFinite,replay=null;
  const MissionTimeline={details:n=>n===17?{details:{launchUtc:1810000000}}:null};
  const state={},Cast={linked:()=>true,flight:()=>state.flight,time:()=>state.t,source:()=>state.source};
  ${plan.slice(plan.indexOf('function missionUnix('))}
  return (flight,t,source)=>{Object.assign(state,{flight,t,source});return missionUnix(null)};
 `)(Sun,{now:()=>1850000000000});
 for(const source of ['off','auto','webcast','past','flight']){
  for(const [flight,epoch] of [[15,f15],[16,f16],[17,1810000000]]){
   for(const t of [-5,20,20,45000,77737,20]){
    assert.equal(test(flight,t,source),epoch+t);
    assert.deepEqual(Sun.vector(test(flight,t,source)),Sun.vector(epoch+t));
   }
  }
 }
 assert.equal(test(0,20,'webcast'),null);
 assert.equal(test(16,20,'orbit'),null);
 console.log('Flight-specific sunlight across source switches, pauses and seeks passed.');
}

// Exercise the actual shade grid, fixed gain and toggle with
// known solar directions, independently of the orbit calculations.
{
 const map=await readFile(new URL('../tracker/deck/globe.js',import.meta.url),'utf8');
 const snippet=map.slice(map.indexOf(' const nightTint='),map.indexOf(' function viewFor('));
 const buttons={},get=k=>buttons[k]??={setAttribute(k,v){this[k]=v},getAttribute(k){return this[k]}};
 let persisted="100";
 const storage={getItem:()=>persisted,setItem:(key,v)=>persisted=v};
 const run=Function('$','localStorage',`
   const W=6,H=6,r=6,X=3,Y=3,pi=Math.PI,axes=[0,1,2],dot=(a,s)=>s[a];
   let lit=true,dirty=false,solar,drawn;
   function paint(){}
   const document={createElement:()=>({getContext:()=>({createImageData:()=>({data:new Uint8ClampedArray(4)}),fillRect(){},putImageData:im=>drawn=[...im.data]})})};
   ${snippet}
   return {pixel:z=>{solar=[0,0,z];shadeFallback(new Proxy({},{get:()=>()=>{}}));return drawn},gain:()=>nightGain,color:()=>nightColor};
 `);
 get('sunToggle').setAttribute('aria-pressed','true');
 const view=run(get,storage);
 assert.equal(view.gain(),.4);
 assert.equal(view.color(),.45);
 assert.deepEqual(view.pixel(-1),[128,128,128,255]);
 assert.equal(view.pixel(1)[3],0);
 assert.equal(view.pixel(0)[3],128);
 assert(view.pixel(-.05)[3]>view.pixel(.05)[3]);
 get('sunToggle').onclick();assert.equal(get('sunToggle')['aria-pressed'],'false');
 get('sunToggle').onclick();assert.equal(get('sunToggle')['aria-pressed'],'true');
 assert(!map.includes('nightBrightness'));
 console.log('Fixed night gain, grayscale mask, twilight, day and toggle passed.');
}

// With the night mosaic loaded, the overlay fades away before local views.
{
 const src=await readFile(new URL('../tracker/deck/globe.js',import.meta.url),'utf8');
 const strength=Function('r','lit','V','fadeIn','const lightPhoto=true,lightStart=0;'+
  src.slice(src.indexOf('function lightStrength()'),src.indexOf('let worldTex,'))+';return lightStrength()');
 for(const [radius,lit,value] of [[400,true,1],[2900,true,.5],[5000,true,0],[400,false,0]])
  assert.equal(strength(radius,lit,t=>Math.min(1,Math.max(0,t)),()=>1),value);
}
