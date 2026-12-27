// Query the matching CelesTrak product. No hard-coded orbital elements.
const supplementalURL='https://celestrak.org/NORAD/elements/supplemental/sup-gp.php?FILE=starlink-g31-3&FORMAT=json';
const catalogURL='https://celestrak.org/NORAD/elements/gp.php?NAME=STARSHIP&FORMAT=JSON';
const starlinkBase='https://api.starlink.com/public-files/ephemerides/';
const orbitCache=new Map();
// One key per public product. The URL and refresh interval cannot be changed by visitors.
async function orbitCached(name,ttl,loader){
 const now=Date.now(),entry=orbitCache.get(name);
 if(entry&&entry.until>now)return entry.promise;
 const promise=(async()=>{
  const key=new Request('https://starship-fleet-tracker.moyurun0321.chatgpt.site/_cache/f16-v1/'+name);
  try{
   const hit=await caches.default.match(key);
   if(hit){const obj=await hit.json();if(obj.until>now){orbitCache.get(name).until=obj.until;return obj.value}}
  }catch{}
  let value=null;
  try{value=await loader()}catch{}
  const until=now+ttl*1000;
  try{await caches.default.put(key,Response.json({value,until},{headers:{'Cache-Control':'public, max-age='+ttl}}))}catch{}
  return value;
 })();
 orbitCache.set(name,{promise,until:now+ttl*1000});
 return promise;
}
async function orbitFile(address,limit=false){
 const response=await fetch(address,{signal:AbortSignal.timeout(6500),headers:{Accept:limit?'text/plain':'*/*'},redirect:'error'});
 if(!response.ok)throw Error('No orbit product');
 if(!limit)return response.text();
 if(!response.body)throw Error('Empty ephemeris');
 const reader=response.body.getReader(),decoder=new TextDecoder();
 let str='';
 try{
  while(str.length<8192){
   const chunk=await reader.read();if(chunk.done)break;
   str+=decoder.decode(chunk.value,{stream:true});
   if(str.includes('\nUVW')&&str.split('\n').length>6||str.length>=2048)break;
  }
 }finally{reader.cancel().catch(()=>{})}
 return str.slice(0,8192);
}
async function elementsAt(url,name){
 const rows=JSON.parse(await orbitFile(url));
 return rows.filter(e=>e.OBJECT_NAME?.trim().toUpperCase()===name)
   .sort((a,b)=>String(b.EPOCH).localeCompare(String(a.EPOCH)))[0]||null;
}
// Existing 40xxx satellites in the public manifest before Flight 16.
// New names only select files for inspection. They never identify a launch by themselves.
const knownV3=new Set([40075,40076,40077,40078,40079,40080,40081,40082,40083,40084,40085,40086,40087,40088,40090,40091,40092,40093,40094,40095,40096,40097,40098,40099,40100,40101,40102,40103,40104,40108,40109,40110,40111,40113,40114,40115,40117,40118,40119,40120,40121,40124,40125,40126,40127,40128,40129,40130,40131,40132,40133,40134]);
function parseEphemeris(id,raw){
 const header=/created:\s*(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d(?:\.\d+)?) UTC/i.exec(raw);
 const row=raw.split(/\r?\n/).map(s=>s.trim()).find(s=>/^\d{13}(?:\.\d+)?\s/.test(s));
 if(!header||!row||!/\bUVW\b/.test(raw))return null;
 const created=Date.parse(header[1]+'T'+header[2]+'Z')/1000;
 const [stamp,...r]=row.split(/\s+/);
 const [y,day,h,m,s]=[stamp.slice(0,4),stamp.slice(4,7),stamp.slice(7,9),stamp.slice(9,11),stamp.slice(11)].map(Number);
 const utc=Date.UTC(y,0,day,h,m)/1000+s;
 const vec=r.map(Number);
 if(!(day>=1&&day<=366&&h<24&&m<60&&s<61&&Math.abs(created-utc)<=900)||vec.length!==6||!vec.every(Number.isFinite))return null;
 return {id,utc,created,r:vec.slice(0,3),v:vec.slice(3)};
}
async function starlinkSamples(){
 const manifest=await orbitFile(starlinkBase+'MANIFEST.txt');
 const choices=new Map();
 let count=0;
 for(const line of manifest.split(/\r?\n/)){
  const f=line.trim();
  const match=/^MEME_(\d{4,9})_STARLINK-(\d{3,7})_\d+_Operational_\d+_UNCLASSIFIED\.txt$/.exec(f);
  if(!match)continue;
  count++;
  const id=Number(match[2]);
  if(knownV3.has(id))continue;
  if(id>=40000&&id<50000||/^79\d{3,}$/.test(match[1]))choices.set(id,f);
 }
 if(!count)throw Error('Unexpected manifest');
 const candidates=[...choices].sort((a,b)=>Number(b[0]>=40000)-Number(a[0]>=40000)||b[0]-a[0]).slice(0,6);
 const states=await Promise.all(candidates.map(async([id,file])=>{
  try{return parseEphemeris(id,await orbitFile(starlinkBase+file,true))}catch{return null}
 }));
 return {count,candidates:candidates.length,states:states.filter(Boolean)};
}
async function orbitSources(browserMatched=false){
 const now=Date.now()/1000;
 const plan=await orbitCached('payload',7200,()=>elementsAt(supplementalURL,'STARLINK-G31-3 SINGLE'));
 const epoch=typeof plan?.EPOCH==='string'?plan.EPOCH:'';
 const open=epoch?Date.parse(epoch.endsWith('Z')?epoch:epoch+'Z')/1000-3711.81:NaN;
 // Limit polling to plausible launch and coast times. Check for a revised
 // window even if the prelaunch group was retired after a scrub.
 const nominal=Math.max(Date.UTC(2026,11,21,21)/1000,open||0);
 const active=now>nominal+1556&&now<nominal+7*86400;
 const [ship,starlink]=await Promise.all([
  active?orbitCached('ship',7200,()=>elementsAt(catalogURL,'STARSHIP-16')):null,
  active&&(plan||browserMatched)&&now>=nominal+2087?orbitCached('starlink',900,starlinkSamples):null
 ]);
 return Response.json({plan,ship,starlink,checked:now,active},
  {headers:{'Cache-Control':'public, max-age=120','X-Content-Type-Options':'nosniff'}});
}
