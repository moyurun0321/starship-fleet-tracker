// Exercise the public mission parser, mission selection, globe label and center button together.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const globe=read('tracker/deck/globe.js');
const piece=(a,b)=>globe.slice(globe.indexOf(a),globe.indexOf(b,globe.indexOf(a)));
const app=Function(read('tracker/deck/launch-pads.js')+'\n'+read('worker/mission-details.js')+'\n'+read('tracker/deck/mission-plan.js')+`
 let launchStandby,id=null,linked=false,lat=0,lon=0,follow=true,sight=null,dirty=false,shown=null;
 let automatic,heading,focusHeight,tilt,zoom;
 const d=Math.PI/180,baseZoom=()=>1,detach=()=>{follow=false},turnMode=()=>{},paint=()=>{};
 const finite=Number.isFinite,schedule={missions:[]},Cast={linked:()=>linked};
 const rows=new Map(),MissionTimeline={current:()=>id,get:n=>rows.get(n)};
 const widgets={},$=k=>widgets[k]??={label:{},querySelector(){return this.label},setAttribute(k,v){this[k]=v}};
 `+piece(' const pad={lat:',' let chase=')+piece(" $('starbasePin').onclick="," $('viewImpact').onclick=")+`
 return {select(n,site,flight=null,cast=false,scheduledSite=null){
  id=n;linked=cast;shown={current:flight};$('gpsSource').value=cast?'webcast':'auto';
  const details=missionDetails({link:'starship-flight-'+n,vehicle:'Starship',launchSite:site,
   shipLandingSite:'Pad 2, Starbase',boosterLandingSite:'Pad 1, Starbase'});
  schedule.missions=scheduledSite?[{slug:details.slug,details:missionDetails({link:details.slug,launchSite:scheduledSite})}]:[];
  rows.set(n,{rows:[],revision:(rows.get(n)?.revision??0)+1,details});
  referenceSite();
  return {site:pinSite,pin:$('starbasePin'),home:$('starbaseHome'),credit:$('padCredit')};
 },center(){ $('starbaseHome').onclick();return [lat,lon] }};
`)();
function verify(view,name,coord){
 const {site,pin,home,credit}=view;
 assert.equal(pin.label.textContent,name);
 assert.equal(pin['aria-label'],name);
 assert.equal(home.title,'Center on '+name);
 assert.equal(home['aria-label'],home.title);
 assert(!home.hidden);
 assert.equal(credit.hidden,name!=='LC-39A');
 assert.deepEqual([site.lat,site.lon],coord);
 assert.deepEqual(app.center(),coord);
}
const tx=[25.99683,-97.158038],fl=[28.60828,-80.60085];
const empty=app.select(null);
assert.equal(empty.site,null);assert(empty.pin.hidden&&empty.home.hidden);
verify(app.select(17,'LC-39A, Florida'),'LC-39A',fl);
for(const flight of [{dual:true,met:280},{met:81000,alt:1000}]){
 verify(app.select(17,'Launch Complex 39A',flight,true),'LC-39A',fl);
}
const pending=app.select(18,null,{adaptive:true});
assert.equal(pending.site,null);assert(pending.pin.hidden&&pending.home.hidden);
verify(app.select(18,'Pad 39A, Kennedy Space Center'),'LC-39A',fl);
for(const site of ['Florida','Kennedy Space Center','Cape Canaveral','SLC-37, Florida','LC-39B','SLC-37 / LC-39A']){
 const v=app.select(18,site);
 assert.equal(v.site,null,site);assert(v.pin.hidden&&v.home.hidden);
}
for(const [report,tile] of [['SLC-37','LC-39A'],['LC-39A','SLC-37']]){
 const v=app.select(18,report,null,false,tile);
 assert.equal(v.site,null);assert(v.pin.hidden&&v.home.hidden);
}
verify(app.select(18,'Launch Complex 39A',null,false,'Florida'),'LC-39A',fl);
verify(app.select(15,'Pad 2, Starbase'),'Starbase',tx);
verify(app.select(14,'Pad 1, Starbase'),'Starbase',[25.99615,-97.15445]);
console.log('Launch site labels, coordinates, alternate recovery sites and the map center button passed.');
verify(app.select(11,null,null,true),'Starbase',[25.99615,-97.15445]);
verify(app.select(12,'Starbase, Texas',null,true),'Starbase',tx);
verify(app.select(14,null,null,true),'Starbase',tx);
assert.equal(app.select(14,'SLC-37, Florida',null,true).site,null);
assert.equal(app.select(17,null,null,true).site,null);
