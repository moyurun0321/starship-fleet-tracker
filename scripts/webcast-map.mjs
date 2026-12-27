import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';

// Build a compact land mask from the tracker's existing globe. No runtime
// download or GIS processing is required to match a webcast frame.
export async function webcastMapSource(){
 const root=new URL('../tracker/deck/',import.meta.url);
 const [source,coast]=await Promise.all([readFile(new URL('webcast-globe.js',root),'utf8'),readFile(new URL('coast.gz',root))]);
 const scale=4,width=360*scale;
 function rasterize(polygons){
  const grid=new Uint8Array(width*width/2);
  for(const rings of polygons){
   const rows=new Map();
   for(const ring of rings)for(let i=1;i<ring.length;i++){
    let [x,y]=ring[i-1],[u,v]=ring[i];
    if(y===v)continue;
    if(v<y){[x,u]=[u,x];[y,v]=[v,y]}
    for(let k=Math.ceil((90+y)*scale-.5);k<(90+v)*scale-.5;k++){
     if(!rows.has(k))rows.set(k,[]);
     const lon=x+((k+.5)/scale-90-y)*(u-x)/(v-y);
     rows.get(k).push(Math.round((180+lon)*scale));
    }
   }
   // Even-odd fill preserves holes in a continent.
   for(const [y,row] of rows){
    row.sort((a,b)=>a-b);
    for(let i=0;i+1<row.length;i+=2)grid.fill(1,y*width+row[i],y*width+row[i+1]);
   }
  }
  return grid;
 }
 const map=rasterize(JSON.parse(gunzipSync(coast)).coordinates),edges=[];
 for(let i=0;i<map.length;i++)if(map[i]!== (map[i-1]||0))edges.push(i);
 if(map.at(-1))edges.push(map.length);
 const extra=await Promise.all(['flight-profiles.js','webcast-filter.js','webcast-solution.js'].map(n=>readFile(new URL(n,root),'utf8')));
 return extra.join('\n;')+'\n;'+source.replace('__COAST_EDGES__',JSON.stringify(edges)).replace('__COAST_SCALE__',String(scale));
}
