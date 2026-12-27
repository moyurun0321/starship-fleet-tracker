// Fixed public resources only. No user-specified hosts, credentials or
// observer coordinates are passed to third parties.
async function dashboardData(url){
 const gps=url.pathname==='/gps-archive';
 const id=url.searchParams.get(gps?'flight':'pad');
 if(gps?!['13','14'].includes(id):!Object.hasOwn(LaunchPads.sites,id))return new Response('Unknown source',{status:400});
 const pad=LaunchPads.sites[id];
 const fields='temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover,precipitation';
 const src=gps?'https://stardash.live/data/flight'+id+'-derived.csv':
  'https://api.open-meteo.com/v1/forecast?latitude='+pad.lat+'&longitude='+pad.lon+'&current='+fields+'&hourly='+fields+'&timeformat=unixtime&forecast_days=2&wind_speed_unit=kmh';
 const ttl=gps?86400:900;
 try{
  const r=await fetch(src,{signal:AbortSignal.timeout(gps?9000:4200),cf:{cacheEverything:true,cacheTtl:ttl}});
  if(!r.ok||Number(r.headers.get('content-length'))>4000000)throw Error();
  const text=await r.text();
  if(text.length>4000000||!text.trim()||text.trimStart()[0]==='<')throw Error();
  if(!gps&&!(Math.abs(Date.now()/1000-JSON.parse(text)?.current?.time)<5400))throw Error();
  return new Response(text,{headers:{'Content-Type':gps?'text/csv;charset=UTF-8':'application/json',
   'X-Content-Type-Options':'nosniff','Cache-Control':'public, max-age='+ttl}});
 }catch{
  if(!gps)try{return await stationWeather(pad)}catch{}
  return new Response('Source unavailable',{status:503})}
}

// International designators for the orbital Starship Starlink launches.
// Never use payload elements to change a Starship observation.
async function payloadCatalog(url){
 const group=url.searchParams.get('flight'),designator=new Map([['14','2026-225'],['15','2026-256'],['16','2026-292']]).get(group);
 if(!designator)return new Response('No known payload group',{status:400});
 let data=await orbitCached('payloads-'+designator,7200,async()=>{
  const elements=JSON.parse(await orbitFile('https://celestrak.org/NORAD/elements/gp.php?INTDES='+designator+'&FORMAT=JSON'));
  if(!Array.isArray(elements))return null;
  return elements.filter(r=>r?.OBJECT_ID?.startsWith(designator)&&/^STARLINK[- ]\d+$/i.test(r.OBJECT_NAME?.trim())&&
    Number.isFinite(r.INCLINATION)&&Number.isFinite(r.MEAN_MOTION)&&r.MEAN_MOTION>0).slice(0,64);
 });
 if(!data?.length){
  const groups=await orbitCached('starlink-launches',7200,async()=>{
   const bulk=JSON.parse(await orbitFile('https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=JSON'));
   return bulk.filter(r=>/^2026-(225|256|292)[A-Z]+$/.test(r.OBJECT_ID)&&/^STARLINK[- ]\d+$/i.test(r.OBJECT_NAME?.trim())).slice(0,100);
  });
  if(groups?.length)data=groups.filter(r=>r.OBJECT_ID.startsWith(designator));
 }
 return Response.json({designator,rows:data||[]},{status:data?200:503,headers:{'Cache-Control':'public,max-age=300'}});
}

// NWS METAR text includes the actual observation date. Keep station and
// timestamp visible, since an airport reading is not a tower measurement.
function airportReading(id,text){
 const [when,line]=text.trim().split(/\r?\n/),time=Date.parse(when.replaceAll('/','-').replace(' ','T')+':00Z')/1000;
 if(!Number.isFinite(time)||!line?.startsWith(id+' ')||Math.abs(time-Date.now()/1000)>10800)return null;
 const wind=/\b(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?KT\b/.exec(line);
 const temps=/\b(M?\d{2})\/(M?\d{2})\b/.exec(line);
 const temp=temps?Number(temps[1].replace('M','-')):null;
 const dew=temps?Number(temps[2].replace('M','-')):null;
 if(temp===null&&!wind)return null;
 const vapor=t=>Math.exp(17.625*t/(243.04+t));
 return {station:id,current:{time,temperature_2m:temp,relative_humidity_2m:temps?Math.min(100,100*vapor(dew)/vapor(temp)):null,
  wind_speed_10m:wind?+wind[2]*1.852:null,wind_gusts_10m:wind?.[3]?+wind[3]*1.852:null,
  wind_direction_10m:wind&&wind[1]!=='VRB'?+wind[1]:null}};
}
async function stationWeather(pad){
 const id=pad.id==='lc-39a'?'KTTS':'KBRO';
 const r=await fetch('https://tgftp.nws.noaa.gov/data/observations/metar/stations/'+id+'.TXT',
  {signal:AbortSignal.timeout(3500),cf:{cacheEverything:true,cacheTtl:600}});
 const data=r.ok&&airportReading(id,await r.text());
 if(!data)throw Error('No current observation');
 return Response.json(data,{headers:{'Cache-Control':'public,max-age=600'}});
}

// A district bulletin list, not a navigational clearance or launch assignment.
async function rangeBulletins(url){
 const id=url.searchParams.get('pad');
 if(!Object.hasOwn(LaunchPads.sites,id))return new Response('Unknown pad',{status:400});
 try{
  const list=await districtNotices(id);
  const rows=[];
  for(const item of list){
   if(!item.link||!Number.isFinite(item.published))continue;
   const text=item.text.toUpperCase(),periods=LaunchCorridor.windows(text).filter(([a,b])=>b>Date.now());
   if(!periods.length)continue;
   const area=text.match(/HAZARD AREAS?\s+FOR\s+([A-Z0-9 -]{1,54})[:.]/)?.[1]?.trim();
   rows.push({id:item.id,link:item.link,area:area||'Space operations',published:item.published,periods:periods.slice(0,12)});
  }
  return Response.json({rows:rows.slice(0,18)},{headers:{'Cache-Control':'public,max-age=180'}});
 }catch{return new Response('Bulletins unavailable',{status:503})}
}
