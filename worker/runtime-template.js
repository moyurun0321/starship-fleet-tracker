const icons = new Map(__ICONS__);
const page = __PAGE__;
const deck = __DECK__;
const geometry = __VEHICLE__;
const padGeometry = __TOWER__;
const coastlines = __COAST__;
const land = __LAND__;
const detailedLand = __DETAIL_LAND__;
const replay = __REPLAY__;
const speechWorker = __SPEECH__;
const frameWorklet = __FRAMES__;
/* ORBIT SOURCES */
/* MISSION DETAILS */
/* COMMUNITY */
const SPACE_X_SOURCE = 'https://content.spacex.com/cms-assets/starship_tracker_public.json';
const SPACE_X_LEGACY = 'https://sxcontent9668.blob.core.usgovcloudapi.net/cms-assets/starship_tracker_public.json';
const STARDASH_SOURCE = 'https://stardash.live/api/feed';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'Accept', 'Cache-Control': 'no-store' };
const LAUNCH_TILES = 'https://content.spacex.com/api/spacex-website/launches-page-tiles/upcoming';
const LAUNCH_TIMINGS = 'https://content.spacex.com/cms-assets/future_missions.json';

function epochMillis(time) {
  return Number.isFinite(time?.Seconds) && time.Seconds > 0 ? time.Seconds * 1000 + (Number.isInteger(time.Nanos)&&time.Nanos>=0&&time.Nanos<1e9?time.Nanos/1e6:0) : null;
}

// Retain only the compact public launch fields, never rich media or raw HTML.
const missionSites=new Map();
function keepSite(tile,timing){
  if(typeof missionDetails!=='function'||!FLIGHT_SLUG.test(tile?.link))return;
  const {link,title,launchSite,returnSite,missionStatus,launchDate,launchTime,correlationId,inclination,launchAzimuth,launchHeading,vehicleTrackerEnabled}=tile;
  const item={link,title,launchSite,returnSite,missionStatus,launchDate,launchTime,correlationId,inclination,launchAzimuth,launchHeading,vehicleTrackerEnabled,
    shipLandingSite:tile.shipLandingSite,boosterLandingSite:tile.boosterLandingSite,shipReturnSite:tile.shipReturnSite,boosterReturnSite:tile.boosterReturnSite};
  if(missionSites.size>=64&&!missionSites.has(link))missionSites.delete(missionSites.keys().next().value);
  missionSites.set(link,{tile:item,timing,at:Date.now()});
  return missionDetails(item,timing||{}, {},[]);
}
// Countdown rows are keyed by correlation ID. Their array order is unrelated to the tiles.
function timingFor(tile,timings){
  const key=tile?.correlationId;
  if(key==null||!timings||!Object.hasOwn(timings,key))return null;
  const row=timings[key];
  return row?.CorrelationId!=null&&String(row.CorrelationId)!==String(key)?null:row;
}
function upcomingMission(tile,timings){
  const timing=timingFor(tile,timings);
  const stale=!!timing?.TZeroStale;
  const zero=stale?null:epochMillis(timing?.TZeroLaunchDate);
  const primary=timing?.IsPrimaryLaunchTimeGiven&&!stale?epochMillis(timing.PrimaryLaunchDate):null;
  const windowOpen=epochMillis(timing?.PrimaryLaunchWindow?.Open);
  const windowClose=epochMillis(timing?.PrimaryLaunchWindow?.Close);
  const exact=zero??primary;
  const outOfWindow=exact!=null&&((windowOpen&&exact<windowOpen)||(windowClose&&exact>windowClose));
  const target=outOfWindow?windowOpen:exact??windowOpen;
  const paused=timing?.TZeroPaused===true&&!stale&&!outOfWindow;
  const holdSeconds=paused&&Number.isFinite(timing.TZeroValue)?-Math.abs(timing.TZeroValue):null;
  const slug=FLIGHT_SLUG.test(tile.link)?tile.link:null;
  const clock=outOfWindow?{...timing,TZeroStale:true}:timing;
  // A Starship card can identify the pad before there is a numbered flight page.
  const details=slug?keepSite(tile,clock):typeof missionDetails==='function'&&/^starship$/i.test(tile.vehicle?.trim())?
    missionDetails({vehicle:'Starship',title:tile.title,launchSite:tile.launchSite,correlationId:tile.correlationId},clock||{}, {},[]):undefined;
  return {details,correlationId:tile.correlationId,id:tile.correlationId??String(tile.id),title:tile.title||(slug?'Starship Flight '+slug.split('-').pop():'Starship'),
    slug,target,windowOpen,windowClose,kind:target==null?'pending':exact==null||outOfWindow?'window':'launch',
    holdSeconds,paused,stale,changed:timing?.TZeroChanged===true,live:tile.isLive===true};
}
async function missionSchedule(db) {
  try {
    const { data: tiles } = await readFeed(LAUNCH_TILES, 'SpaceX launch list');
    if (!Array.isArray(tiles)) throw Error('Invalid SpaceX launch list');
    const starship = tiles.filter(tile => tile && tile.missionStatus!=='final' &&
      (FLIGHT_SLUG.test(tile.link)||/^starship$/i.test(tile.vehicle?.trim())||/^starship\b/i.test(tile.title)));
    // Keep mission discovery and webcast access working during a clock outage.
    const timings = starship.length ? (await readFeed(LAUNCH_TIMINGS,'SpaceX launch timings',AbortSignal.timeout(4000))
      .catch(()=>({data:null}))).data : {};
    const missions=starship.map(tile=>upcomingMission(tile,timings));
    // Keep the last official prelaunch clock if the listing disappears at liftoff.
    if(db){
      if(typeof saveCard==='function')await Promise.all(missions.map(m=>saveCard(db,m).catch(()=>{})));
      await rememberSchedules(db,missions,Math.floor(Date.now()/1000)).catch(()=>{});
      await activeSchedule(db,missions).catch(()=>{});
    }
    for(const m of missions)if(!m.details&&missionSites.has(m.slug)){
      const stored=missionSites.get(m.slug);
      if(Date.now()-stored.at<86400000)m.details=missionDetails(stored.tile,stored.timing||{},{},[]);
    }
    return Response.json({ missions,timingUnavailable:!timings }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    const missions=[];
    if(db)await activeSchedule(db,missions).catch(()=>{});
    if(missions.length)return Response.json({missions},{headers:{'Cache-Control':'no-store'}});
    return Response.json({ error: 'SpaceX launch schedule unavailable' }, { status: 502, headers: { 'Cache-Control': 'no-store' } });
  }
}

const FLIGHT_SLUG = /^starship-flight-[1-9]\d{0,4}$/;
function publishedMilestone(entry, sectionSign) {
  if (typeof entry?.time !== 'string' || typeof entry.description !== 'string') return null;
  const label = entry.description.trim();
  if (!label) return null;
  // SpaceX can provide unsigned section-relative times or a signed mission
  // clock. Preserve long coasts and accept MM:SS as well as H:MM:SS.
  const parts = /^(?:T\s*)?([+−–-])?\s*(?:(\d+)\s*:\s*)?([0-5]?\d)\s*:\s*([0-5]?\d)$/i.exec(entry.time.trim());
  if (!parts) return null;
  const [, prefix, hours = '0', minutes, seconds] = parts;
  const elapsed = Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
  if (!Number.isSafeInteger(elapsed)) return null;
  const sign = prefix ? (prefix === '+' ? 1 : -1) : sectionSign;
  return { seconds: sign * elapsed, label, phase: sign < 0 ? 'countdown' : 'flight' };
}
let latestFlight;
async function flightMilestones(slug,db) {
  let stored=null;
  const archived=()=>Response.json({...stored.saved,archived:true},{headers:{'Cache-Control':'no-store'}});
  if (slug != null && (typeof slug !== 'string' || !FLIGHT_SLUG.test(slug))) {
    return new Response('Invalid flight', { status: 400 });
  }
  try {
    if (!slug) {
      if (!latestFlight || latestFlight.expires < Date.now()) {
        const { data } = await readFeed(LAUNCH_TILES.replace(/\/upcoming$/, ''), 'SpaceX launch archive');
        const today = new Date().toISOString().slice(0, 10);
        const flights = data.filter(tile => typeof tile?.link === 'string' && FLIGHT_SLUG.test(tile.link) &&
          tile.missionStatus === 'final' && typeof tile.launchDate === 'string' &&
          /^\d{4}-\d{2}-\d{2}(?:T|$)/.test(tile.launchDate) && tile.launchDate.slice(0, 10) <= today);
        flights.sort((a, b) => Number(b.link.split('-').at(-1)) - Number(a.link.split('-').at(-1)));
        latestFlight = { slug: flights[0]?.link, expires: Date.now() + 15 * 60_000 };
      }
      slug = latestFlight.slug;
    }
    if (!slug) return Response.json({ milestones: [] });
    if(db&&typeof archivedMission==='function'){
      stored=await archivedMission(db,slug).catch(()=>null);
      if(stored?.locked&&stored.saved?.details.launch&&stored.saved.milestones.length&&
         (!stored.epoch||Date.now()/1000>stored.epoch+86490))return archived();
    }
    const { data } = await readFeed('https://content.spacex.com/api/spacex-website/missions/' + slug, 'SpaceX mission page',AbortSignal.timeout(6500));
    if (!data || typeof data !== 'object' || Array.isArray(data) || data.slug != null && data.slug !== slug || data.missionId != null && data.missionId!==slug) {
      throw Error('Unexpected SpaceX mission page');
    }
    const milestones = [];
    for (const [timeline, sign] of [[data.preLaunchTimeline, -1], [data.postLaunchTimeline, 1]]) {
      const entries = Array.isArray(timeline) ? timeline : timeline?.timelineEntries;
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        const event = publishedMilestone(entry, sign);
        if (event) milestones.push(event);
      }
    }
    const cached=missionSites.get(slug);
    const same=cached&&Date.now()-cached.at<86400000&&(!data.correlationId||data.correlationId===cached.tile.correlationId);
    const prior=stored?.saved;
    const matches=prior&&(!data.correlationId||!prior.correlationId||data.correlationId===prior.correlationId);
    let tile=same?cached.tile:{link:slug,launchSite:matches?prior.details.launch?.name:null};
    if(stored&&stored.flight>16&&!same&&!prior?.details.launch&&!prior?.details.launchBlocked){
      const past=await completedCard(slug,data.correlationId).catch(()=>null);
      if(past)tile=past;
    }
    const details=typeof missionDetails==='function'?missionDetails(tile,same?cached.timing||{}:{},data,milestones):undefined;
    let result={title:data.title,slug,details,correlationId:data.correlationId??tile.correlationId,
      milestones:milestones.sort((a,b)=>a.seconds-b.seconds)};
    if(db&&typeof saveMission==='function'&&(data.missionId===slug||data.slug===slug||same)){
      result=await saveMission(db,result,false,tile.missionStatus==='final').catch(()=>result);
    }
    return Response.json(result,{headers:{'Cache-Control':'public, max-age=30'}});
  } catch {
    if(stored?.saved)return archived();
    return Response.json({ error: 'SpaceX flight timeline unavailable' }, { status: 502 });
  }
}

// GPS epoch shifted by the GPS–UTC offset for these missions.
const gpsUnixOffset = 315964800 - 18;
function numeric(value) {
  if (typeof value === 'string' && value.trim()) value = Number(value);
  return Number.isFinite(value) ? value : NaN;
}
// A current ECEF fix is sufficient even when the upstream omits the
// geodetic fields. Never read projected trajectory points as fixes.
function expandECEF(fix) {
  const v=fix?.r_ecef??fix?.ecef;
  if(!Array.isArray(v)||v.length!==3||!v.every(Number.isFinite))return;
  const [x,y,z]=v,p=Math.hypot(x,y);
  if(p<1||Math.hypot(x,y,z)>8500000||Math.hypot(x,y,z)<6350000)return;
  const e2=0.0066943799901413165;
  let lat=Math.atan2(z,p*(1-e2)),n;
  for(let i=0;i<6;i++){
    n=6378137/Math.sqrt(1-e2*Math.sin(lat)**2);
    lat=Math.atan2(z+e2*n*Math.sin(lat),p);
  }
  const h=p/Math.cos(lat)-n;
  if(h< -500||h>2000000)return;
  if((fix.latitude??fix.lat)==null&&(fix.longitude??fix.lon)==null){
    fix.latitude=lat*180/Math.PI;fix.longitude=Math.atan2(y,x)*180/Math.PI;
  }
  if((fix.altitude??fix.alt)==null)fix.altitude=h;
}
function freshFeed(data, now = Date.now()) {
  let accepted = 0, stale = 0, rejected = 0;
  function keep(fix) {
    const gps = numeric(fix?.gps_time ?? fix?.gps);
    const age = now - (gps + gpsUnixOffset) * 1000;
    expandECEF(fix);
    const lat = numeric(fix?.latitude ?? fix?.lat);
    const lon = numeric(fix?.longitude ?? fix?.lon);
    if (!(gps > 0) || age < -10000 || !(Math.abs(lat) <= 90 && Math.abs(lon) <= 180) ||
        fix.valid === false || fix.fix_valid === false || fix.gps_valid === false) {
      rejected++;
      return false;
    }
    if (age > 120000) {
      stale++;
      return false;
    }
    accepted++;
    return true;
  }
  let filtered;
  if (Array.isArray(data)) {
    filtered = data.filter(item => keep(item?.current ?? item));
  } else if (Array.isArray(data?.samples)) {
    filtered = { samples: data.samples.filter(keep) };
  } else {
    filtered = Object.fromEntries(Object.entries(data || {}).filter(([id, item]) =>
      !['metadata', 'status', 'samples', '__proto__', 'prototype', 'constructor'].includes(id) &&
      item?.current && keep(item.current)));
  }
  if (data?.metadata && !Array.isArray(filtered)) filtered.metadata = data.metadata;
  return { data: filtered, accepted, stale, rejected };
}
async function readFeed(source, name, signal) {
  const response = await fetch(source, { signal, headers: { Accept: 'application/json', 'User-Agent': 'StarshipFleetTracker/1.0 (telemetry dashboard)' } });
  if (!response.ok) throw new Error(`${name} returned HTTP ${response.status}`);
  const data = JSON.parse(await response.text());
  return { data };
}
// A ship fix must not mask a missing booster in the optional backup.
function vehicleRows(data){
  const list=Array.isArray(data)?data:data?.samples;
  if(Array.isArray(list))return list.filter(Boolean).map(v=>[v.veh??v.vehicle??v.id??v.name,v.current??v,v.trajectory]);
  return Object.entries(data||{}).filter(([id,v])=>id!=='metadata'&&v?.current).map(([id,v])=>[id,v.current,v.trajectory]);
}
const isBoosterId=id=>/^(?:b(?:ooster)?|sh|super[ _-]?heavy)[ _-]?\d{1,4}$/i.test(id);
function gaugeOnly(data){
  for(const [id,v] of vehicleRows(data)){
    if(!isBoosterId(id)||v.valid===false||v.fix_valid===false||v.gps_valid===false)continue;
    const gps=numeric(v.gps_time??v.gps),met=numeric(v.mission_time??v.met);
    const age=Date.now()/1000-gpsUnixOffset-gps;
    if(!(age>=-2&&age<=40&&met>=0&&met<=600))continue;
    const h=numeric(v.altitude??v.alt),speed=numeric(v.speed??v.spd);
    if(h>=0&&h<=200000||speed>0&&speed<5000)
      return {gps,met,id:String(id),h:h>=0&&h<=200000?h/1000:null,s:speed>0&&speed<5000?speed*3.6:null};
  }
}
async function telemetry(useFallback, stages=false) {
  const sources = [[SPACE_X_SOURCE, 'SpaceX']];
  if (useFallback) sources.push([STARDASH_SOURCE, 'StarDash fallback']);
  const failures = [];
  let stale = 0, rejected = 0, chosen, gauges;
  for (const [url, name] of sources) {
    try {
      let data,err;
      try{({data}=await readFeed(url,name,chosen?.accepted?AbortSignal.timeout(1500):undefined))}catch(e){err=e}
      // Keep the older official host available if the current one has no payload.
      if(url===SPACE_X_SOURCE&&(!data||!Object.keys(data).length)){
        try{({data}=await readFeed(SPACE_X_LEGACY,name,AbortSignal.timeout(2000)))}catch{}
      }
      if(!data)throw err||Error('No telemetry');
      if(stages)gauges??=gaugeOnly(data);
      const result = freshFeed(data);
      stale += result.stale;
      rejected += result.rejected;
      // Prefer a filtered empty response over reviving old data on errors.
      if(chosen?.accepted){
        const matching=vehicleRows(result.data).filter(([id,fix])=>isBoosterId(id)&&
          Math.abs(numeric(fix.gps_time??fix.gps)-numeric(fix.mission_time??fix.met)-chosen.epoch)<3&&
          Math.abs(numeric(fix.mission_time??fix.met)-chosen.shipTime)<=40);
        if(matching.length===1){
          const booster=matching[0];
          const rows=vehicleRows(chosen.data).concat([booster]);
          chosen.data={samples:rows.map(([id,v,trajectory])=>({...v,veh:id,trajectory:trajectory??v.trajectory})),metadata:chosen.data.metadata};
          chosen.name='SpaceX + StarDash booster';
        }
        break;
      }
      if (!chosen || result.accepted) chosen = { data: result.data, name, accepted:result.accepted };
      if (result.accepted){
        if(!stages)break;
        const rows=vehicleRows(result.data),ships=rows.filter(([id])=>/^s(?:hip)?[ _-]?\d{1,4}$/i.test(id));
        if(ships.length!==1)break;
        const ship=ships[0][1];
        chosen.shipTime=numeric(ship?.mission_time??ship?.met);
        chosen.epoch=numeric(ship?.gps_time??ship?.gps)-chosen.shipTime;
        if(!useFallback||url!==SPACE_X_SOURCE||!(chosen.shipTime>=90&&chosen.shipTime<=600)||rows.some(([id])=>isBoosterId(id)))break;
      }
    } catch (error) {
      failures.push(String(error?.message || error));
    }
  }
  if (!chosen) return Response.json({ error: 'Telemetry unavailable', detail: failures.join(' / ') },
    { status: 502, headers: cors });
  if(stages&&gauges&&(!chosen.accepted||Number.isFinite(chosen.epoch)&&Math.abs(gauges.gps-gauges.met-chosen.epoch)<3)){
    if(Array.isArray(chosen.data))chosen.data={samples:chosen.data.map(v=>({...v.current??v,veh:v.veh??v.vehicle??v.id??v.name,trajectory:v.trajectory}))};
    chosen.data.boosterGauges=gauges;
  }
  return Response.json(chosen.data, { headers: {
    ...cors, 'X-Telemetry-Source': chosen.name,
    'X-Telemetry-Stale': String(stale), 'X-Telemetry-Rejected': String(rejected),
    'Access-Control-Expose-Headers': 'X-Telemetry-Source, X-Telemetry-Stale, X-Telemetry-Rejected',
  } });
}
export default { async fetch(request, env, ctx) {
  void env; void ctx; const url = new URL(request.url);
  if(request.method==='GET'&&url.pathname==='/range-bulletins')return rangeBulletins(url);
  if(request.method==='GET'&&url.pathname==='/payload-catalog')return payloadCatalog(url);
  if(request.method==='GET'&&['/gps-archive','/pad-weather'].includes(url.pathname))return dashboardData(url);
  if(url.pathname==='/archive/data')return flightHistory(request,env);
  // Legacy bookmarks open the same console as the live feed.
  if(/^\/(archive|landing)\/?$/.test(url.pathname)){
    const flight=url.searchParams.get('flight');
    const path=url.pathname.startsWith('/archive')?'/?replay='+(/^[1-9]\d{0,2}$/.test(flight)?flight:'menu'):'/';
    return new Response(null,{status:302,headers:{Location:path,'Cache-Control':'no-store'}});
  }
  if(url.pathname==='/community')return communityFeed(request,env);
  if(request.method==='GET'&&url.pathname==='/orbit-sources')return orbitSources(url.searchParams.get('matched')==='1');
  if(request.method==='GET'&&['/audio-frame.js','/speech.js'].includes(url.pathname)){
    return new Response(url.pathname==='/speech.js'?speechWorker:frameWorklet,{headers:{
      'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"default-src 'none'; script-src 'self' https://cdn.jsdelivr.net blob: 'wasm-unsafe-eval'; connect-src https://cdn.jsdelivr.net https://huggingface.co https://*.huggingface.co https://*.hf.co; worker-src 'self' blob:"
    }});
  }
  const icon = icons.get(url.pathname);
  if (icon && (request.method === 'GET' || request.method === 'HEAD')) {
    const body = request.method === 'HEAD' ? null : Uint8Array.from(atob(icon.data), c => c.charCodeAt(0));
    return new Response(body, { headers: {
      'Content-Type': icon.type,
      'Cache-Control': 'public, max-age=86400'
    } });
  }
  // Cache the two static NASA mosaics at the edge. The requested
  // geography is fixed and is never derived from an observer location.
  if(request.method==='GET'&&['/earth-base.jpg','/earth-hd.jpg','/earth-gulf.jpg'].includes(url.pathname)){
    let src=url.pathname!=='/earth-gulf.jpg'?
      "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=BlueMarble_ShadedRelief_Bathymetry&STYLES=&FORMAT=image/jpeg&CRS=EPSG:4326&BBOX=-90,-180,90,180&WIDTH=2048&HEIGHT=1024":
      "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=BlueMarble_ShadedRelief_Bathymetry&STYLES=&FORMAT=image/jpeg&CRS=EPSG:4326&BBOX=0,-123,48,-51&WIDTH=3072&HEIGHT=2048";
    if(url.pathname==='/earth-hd.jpg')src=src.replace('2048&HEIGHT=1024','4096&HEIGHT=2048');
    try{
      const image=await fetch(src,{signal:AbortSignal.timeout(4800),cf:{cacheTtl:604800,cacheEverything:true}});
      if(image.ok&&image.headers.get('content-type')?.startsWith('image/')){
        return new Response(image.body,{headers:{'Content-Type':image.headers.get('content-type'),'Cache-Control':'public, max-age=604800, stale-while-revalidate=86400'}});
      }
    }catch{}
    return new Response(null,{status:503});
  }
  const imagery=/^\/starbase-(0|1|2|3|4)\.jpg$/.exec(url.pathname);
  if(request.method==='GET'&&imagery){
    const width=[.105,.54,2.4,8,.009][+imagery[1]];
    const x=-97.158038,y=25.99683,h=width/2;
    const params=new URLSearchParams({bbox:[x-h,y-h,x+h,y+h].join(','),bboxSR:'4326',imageSR:'4326',format:'jpg',size:width<.01?'2048,2048':width<.6?'3072,3072':'1792,1792',f:'image'});
    if(width<.2&&url.searchParams.get('base')!=='1'){
      try{
        const close=await fetch('https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage?'+params+'&bandIds=0,1,2&interpolation=RSP_CubicConvolution',{signal:AbortSignal.timeout(9500),cf:{cacheTtl:86400,cacheEverything:true}});
        if(close.ok&&close.headers.get('content-type')?.startsWith('image/'))return new Response(close.body,{headers:{'Content-Type':close.headers.get('content-type'),'Cache-Control':'public,max-age=86400'}});
      }catch{}
    }
    try{
      const response=await fetch('https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/export?'+params,{cf:{cacheTtl:86400,cacheEverything:true}});
      if(response.ok&&response.headers.get('content-type')?.startsWith('image/'))return new Response(response.body,{headers:{'Content-Type':response.headers.get('content-type'),'Cache-Control':'public,max-age=86400'}});
    }catch{}
    return new Response(null,{status:503});
  }
  if (request.method==='GET'&&url.pathname==='/pad2.bin') {
    return new Response(Uint8Array.from(atob(padGeometry),v=>v.charCodeAt(0)),{
      encodeBody:'manual',headers:{'Content-Type':'application/octet-stream','Content-Encoding':'gzip','Cache-Control':'public, max-age=86400'}
    });
  }
  if (request.method==='GET'&&url.pathname==='/vehicle-v3.bin') {
    return new Response(Uint8Array.from(atob(geometry), v => v.charCodeAt(0)), {
      headers:{'Content-Type':'application/octet-stream','Cache-Control':'public, max-age=3600'}
    });
  }
  if (request.method==='GET'&&url.pathname==='/earth-land.json') {
    return new Response(Uint8Array.from(atob(coastlines), v => v.charCodeAt(0)), {
      encodeBody:'manual',headers:{'Content-Type':'application/json','Content-Encoding':'gzip','Cache-Control':'public, max-age=86400'}
    });
  }
  if (request.method === 'GET' && url.pathname === '/map-land-detail.json') {
    const encoded = Uint8Array.from(atob(detailedLand), c => c.charCodeAt(0));
    return new Response(encoded, { encodeBody: 'manual', headers: {
      'Content-Type': 'application/json', 'Content-Encoding': 'gzip', 'Cache-Control': 'public, max-age=86400',
    } });
  }
  if (request.method === 'GET' && (url.pathname === '/map-land.json' || url.pathname === '/flight15-replay.json')) {
    return new Response(url.pathname === '/map-land.json' ? land : replay, {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400' },
    });
  }
  if (url.pathname === '/flight-milestones' && request.method === 'GET') return flightMilestones(url.searchParams.get('flight'),env?.DB);
  if (url.pathname === '/mission-schedule' && request.method === 'GET') return missionSchedule(env?.DB);
  if (url.pathname === '/telemetry') {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: cors });
    return telemetry(url.searchParams.get('fallback') !== '0',url.searchParams.get('stages')==='1');
  }
  if (!['/','/classic','/classic/'].includes(url.pathname) || request.method !== 'GET') return new Response('Not found', { status: 404 });
  return new Response(url.pathname==='/'?deck:page, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache','Referrer-Policy':'no-referrer','Permissions-Policy':'microphone=()' } });
} };
