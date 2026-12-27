// NAVCEN district Broadcast Notices to Mariners. Fetch only fixed RSS URLs.
// Never follow links in feed items or accept notices from clients.
const noticeCache=new Map();
function noticeItems(xml){
 if(!/<rss\b/i.test(xml)||!/<\/rss>/i.test(xml))throw Error('Invalid notice feed');
 const items=[],cancelled=new Set();
 const clean=s=>s.replace(/<!\[CDATA\[|\]\]>/g,'').replace(/<[^>]*>/g,' ')
  .replace(/&(?:nbsp|#160|#xA0);/gi,' ').replace(/\s+/g,' ').trim();
 for(const [,item] of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)){
  const title=clean(item.match(/<title>([\s\S]*?)<\/title>/i)?.[1]||'');
  const body=clean(item.match(/<description>([\s\S]*?)<\/description>/i)?.[1]||'');
  const text=title+' '+body;
  const id=/\bBNM\s+(\d{3,5}-\d\d)\b/i.exec(text)?.[1];
  if(!id)continue;
  if(/CANCEL(?:L?ATION|LED|ED)|\bCANCEL\s+(?:CG\S*\s+)?BNM\b/i.test(title+' '+body.slice(0,110))){
   cancelled.add(id);continue;
  }
  if(/STARSHIP|\bIFT[\s-]|SPACE LAUNCH OPERATIONS/i.test(text)){
   const link=item.match(/<link>\s*(https:\/\/content\.govdelivery\.com\/accounts\/USDHSCG\/bulletins\/[a-f0-9]+)\s*<\/link>/i)?.[1];
   const published=Date.parse(item.match(/<pubDate>([^<]+)<\/pubDate>/i)?.[1]);
   items.push({text,id,link,published});
  }
 }
 return items.filter(item=>!cancelled.has(item.id));
}
async function districtNotices(id){
 const district=id==='lc-39a'?422:414;
 const prev=noticeCache.get(district);
 if(prev?.until>Date.now())return prev.items;
 const r=await fetch('https://public.govdelivery.com/topics/USDHSCG_'+district+'/feed.rss',
  {signal:AbortSignal.timeout(1900),redirect:'error',cf:{cacheTtl:180,cacheEverything:true}});
 if(!r.ok||Number(r.headers.get('content-length'))>2000000)throw Error('Notice feed unavailable');
 const xml=await r.text();
 if(xml.length>2000000)throw Error('Oversized feed');
 const items=noticeItems(xml);
 noticeCache.set(district,{items,until:Date.now()+180000});
 return items;
}
async function matchLaunchNotice(db,m){
 const n=Number(/^starship-flight-(\d{1,3})$/.exec(m.slug)?.[1]);
 if(!(n>=17)||!Number.isFinite(m.target)||m.stale||m.paused||m.holdSeconds!=null||
    m.target<Date.now()-600000||m.target>Date.now()+10*86400000||
    m.details.launchBlocked||Number.isFinite(m.details.heading))return;
 const prior=!m.details.launch?(await archivedMission(db,m.slug))?.saved:null;
 if(prior?.correlationId&&m.correlationId&&prior.correlationId!==m.correlationId)return;
 const pad=m.details.launch||prior?.details.launch;
 if(!pad)return;
 const items=await districtNotices(pad.id);
 const matches=items.map(({text})=>LaunchCorridor.parse(text,n,pad,m.target)).filter(Boolean);
 // A successful refresh may revoke a provisional match. A network error
 // leaves the previous result intact for its own window only.
 m.details.corridor=matches.length===1?matches[0]:null;
}
