// A separate catalog viewer. No access to the console's tracking state.
const Payloads=(()=>{
 let objects=[],raw='',file='',generation=0,loaded=false;
 const id=k=>$('sat'+k),msg=t=>id('Status').textContent=t;
 const utc=v=>new Date(v).toISOString().replace('T',' ').slice(0,19);
 function parse(text){
  const s=text.trim(),out=[];
  function add(o){
   if(!Number.isFinite(o.epoch)||!Number.isFinite(o.inc)||!(o.mm>0&&o.mm<20)||!(o.ecc>=0&&o.ecc<1)||o.inc<0||o.inc>180)return;
   o.period=1440/o.mm;o.height=Math.cbrt(398600.4418*(o.period*60/(2*Math.PI))**2)-6371;out.push(o);
  }
  if(/^[{[]/.test(s)){
   const data=JSON.parse(s);
   for(const r of (Array.isArray(data)?data:[data]).slice(0,256)){
    if(!r?.EPOCH)continue;
    add({name:String(r.OBJECT_NAME||r.NORAD_CAT_ID).slice(0,48),num:r.NORAD_CAT_ID,mm:+r.MEAN_MOTION,inc:+r.INCLINATION,
     ecc:+r.ECCENTRICITY,epoch:Date.parse(String(r.EPOCH).replace(/Z?$/,'Z')),omm:r});
   }
  }else{
   const lines=s.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
   for(let i=0;i<lines.length-1&&out.length<256;i++){
    const a=lines[i],b=lines[i+1];
    if(!/^1 /.test(a)||!/^2 /.test(b)||a.length<68||b.length<68||a.slice(2,7)!==b.slice(2,7))continue;
    const rec=SGP.twoline2satrec(a,b);
    add({name:i&&!/^2 /.test(lines[i-1])?lines[i-1].replace(/^0 /,'').slice(0,48):rec.satnum,num:rec.satnum,
     mm:+b.slice(52,63),inc:rec.inclo*180/Math.PI,ecc:rec.ecco,epoch:(rec.jdsatepoch-2440587.5)*86400000,tle:[a,b]});
   }
  }
  return out;
 }
 function show(items){
  objects=items;id('Object').replaceChildren(...items.map((o,i)=>new Option(o.name,String(i))));
  id('Save').disabled=id('Find').disabled=!items.length;id('Results').replaceChildren();
  id('List').innerHTML=!items.length?'':'<table><thead><tr><th>Satellite</th><th>Catalog ID</th><th>Epoch UTC</th><th>Mean height</th><th>Period</th><th>Inclination</th><th>Eccentricity</th></tr></thead><tbody>'+
   items.map((o,i)=>'<tr><td><button data-sat="'+i+'">'+esc(o.name)+'</button></td><td>'+esc(o.num||'—')+'</td><td>'+utc(o.epoch)+'</td><td>'+o.height.toFixed(1)+' km</td><td>'+o.period.toFixed(2)+' min</td><td>'+o.inc.toFixed(3)+'°</td><td>'+o.ecc.toFixed(6)+'</td></tr>').join('')+'</tbody></table>';
 }
 async function load(){
  const k=++generation,n=id('Flight').value;
  show([]);msg('Checking catalog…');
  try{
   const designator={14:'2026-225',15:'2026-256',16:'2026-292'}[n];
   const response=await fetch('/payload-catalog?flight='+n,{signal:AbortSignal.timeout(14500)}).catch(()=>null);
   const data=response?.ok?await response.json():{designator,rows:[]};
   if(k!==generation)return;
   if(!data.rows.length){
    const r=await fetch('https://celestrak.org/NORAD/elements/gp.php?INTDES='+designator+'&FORMAT=JSON',
      {credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(6000)});
    if(!r.ok)throw Error();
    const result=await r.json();if(k!==generation)return;
    data.rows=result.filter(r=>r.OBJECT_ID?.startsWith(designator)&&/^STARLINK[- ]\d+$/i.test(r.OBJECT_NAME?.trim()));
   }
   raw=JSON.stringify(data.rows,null,2);file='flight-'+n+'-elements.json';
   const items=parse(raw);show(items);loaded=true;
   msg(items.length?data.designator+' · '+items.length+' catalog objects':'No matching catalog elements yet.');
  }catch{if(k===generation)msg('No elements returned. Try another flight or open a TLE or OMM file.')}
 }
 function forecast(o,site,now){
  const rec=o.omm?SGP.json2satrec(o.omm):SGP.twoline2satrec(...o.tle),points=[];
  if(!rec||Math.abs(o.epoch-now)>7*86400000)throw Error('Use elements with an epoch within seven days of today.');
  for(let t=0;t<=172800;t+=20){
   const date=new Date(now+t*1000),s=SGP.propagate(rec,date);
   if(!s?.position||rec.error)break;
   const p=SGP.eciToGeodetic(s.position,SGP.gstime(date));
   if(!(p.height>0)||!Number.isFinite(p.longitude))break;
   points.push({t,lat:p.latitude*180/Math.PI,lon:p.longitude*180/Math.PI,alt:p.height*1000});
  }
  if(points.length<2)throw Error('These elements did not yield a usable orbit.');
  const {windows,at}=SkyMath.track(site,points,10);
  return {end:points.at(-1).t,passes:windows.map(w=>({...w,light:Sun.sight(site,at(w.peak.t).position,now/1000+w.peak.t)}))};
 }
 function find(){
  const loc=SkyMath.coords(id('Place').value),box=id('Results'),o=objects[Number(id('Object').value)];
  if(!loc){box.textContent='Enter latitude and longitude in decimal degrees.';return}
  const now=Date.now();
  try{
   const {end,passes}=forecast(o,loc,now);
   const rows=passes.filter(w=>!id('Light').checked||w.light.visible);
   box.innerHTML='<p>Estimated passes above 10° · '+esc(o.name)+' · '+(end/3600).toFixed(1)+' h · device time</p>'+
    (rows.length?'<div class="dsScroll"><table><thead><tr><th>Peak</th><th>Elevation</th><th>Azimuth</th><th>Duration</th><th>Peak lighting</th></tr></thead><tbody>'+
    rows.map(w=>'<tr><td>'+esc(new Date(now+w.peak.t*1000).toLocaleString())+'</td><td>'+w.peak.el.toFixed(1)+'°</td><td>'+(w.peak.az?.toFixed(1)??'—')+'°</td><td>'+Math.round(w.end.t-w.start.t)+' s</td><td>'+w.light.label+'</td></tr>').join('')+'</tbody></table></div>':'No matching passes.');
  }catch(e){box.textContent=e.message}
 }
 function init(){
  id('Refresh').onclick=id('Flight').onchange=load;
  id('Import').onclick=()=>id('File').click();
  id('File').onchange=async()=>{
   const selected=id('File').files[0];if(!selected)return;
   const k=++generation;
   try{
    if(selected.size>3000000)throw Error();
    const data=await selected.text();if(k!==generation)return;
    const items=parse(data);if(!items.length)throw Error();
    loaded=true;show(items);raw=data;file=items[0].omm?'catalog.json':'catalog.tle';msg('Local elements · '+items.length+' objects · independent of the flight selection');
   }catch{msg('No usable TLE or OMM JSON records. Select a file smaller than 3 MB.')}
   finally{id('File').value=''}
  };
  id('Save').onclick=()=>{
   const url=URL.createObjectURL(new Blob([raw],{type:'text/plain'})),a=document.createElement('a');
   a.href=url;a.download=file;a.click();setTimeout(()=>URL.revokeObjectURL(url),20000);
  };
  id('List').onclick=e=>{const b=e.target.closest('[data-sat]');if(b){id('Object').value=b.dataset.sat;id('Results').replaceChildren();id('Object').focus()}};
  id('Find').onclick=find;id('Light').onchange=()=>{if(id('Results').textContent)find()};
  id('Object').onchange=id('Place').oninput=()=>id('Results').replaceChildren();
 }
 let ready=false;
 return {parse,forecast,open(loc){
  if(!ready){init();ready=true}
  if(!id('Place').value&&loc)id('Place').value=loc.lat+', '+loc.lon;
  if(!loaded)load();
 },cancel(){generation++}};
})();
