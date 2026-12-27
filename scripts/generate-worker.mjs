import { readFile, writeFile } from 'node:fs/promises';
const root = new URL('../', import.meta.url);
const pagePath = new URL('tracker/index.html', root);
const templatePath = new URL('worker/runtime-template.js', root);
const outputPath = new URL('worker/index.js', root);
import { stampRelease } from './release.mjs';
import { webcastMapSource } from './webcast-map.mjs';
let page = (await readFile(pagePath, 'utf8'));
page = page.replace('/* INLINE_ORBIT */', await readFile(new URL('tracker/orbit.js', root), 'utf8'));
page = page.replace('label for="feedUrl">Browser-accessible feed URL (deploy proxy below)', 'label for="feedUrl">Built-in telemetry proxy');
page = page.replace('placeholder="https://your-worker.workers.dev/"', 'placeholder="/telemetry" readonly');
page = page.replace('The SpaceX source blocks cross-origin browser requests. Set up the included proxy before enabling live fetching.', 'SpaceX data loads through this site’s server-side proxy to handle CORS. StarDash can provide a fallback feed when SpaceX is unavailable.');
page = page.replace("try{const u=localStorage.getItem('starship-fleet-url');if(u)$('feedUrl').value=u}catch{}", "$('feedUrl').value=location.origin+'/telemetry';");
page = page.replace("initializeMap();init3D();countHistory();", "initializeMap();init3D();$('auto').checked=true;$('stardashFallback').checked=true;countHistory();fetchFeed();state.timer=setInterval(fetchFeed,10000);");
page = page.replace('id="auto"> Auto-refresh every 10 seconds</label></p>', 'id="auto"> Auto-refresh every 10 seconds</label></p><p><label><input style="width:auto" type="checkbox" id="stardashFallback"> Use StarDash failsafe when SpaceX is unavailable</label></p>');
page = page.replace("const url=$('feedUrl').value.trim();", "const url=$('feedUrl').value.trim();");
page = page.replace("const response=await fetch(url,{cache:'no-store',headers:{Accept:'application/json'}});", "const endpoint=new URL(url);if(!$('stardashFallback').checked)endpoint.searchParams.set('fallback','0');else endpoint.searchParams.delete('fallback');const response=await fetch(endpoint,{cache:'no-store',headers:{Accept:'application/json'}});");
page = page.replace("apply(await response.json(),'live proxy')", "apply(await response.json(),response.headers.get('X-Telemetry-Source')||'live proxy')");
page = page.replace('if(!response.ok){let detail=', 'if(!response.ok){let detail=');
page = page.replace('<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoZYd5oC0SS5Z4=" crossorigin="">', '<style>.leaflet-container{overflow:hidden;outline:0;position:relative;-webkit-tap-highlight-color:transparent}.leaflet-pane,.leaflet-tile,.leaflet-marker-icon,.leaflet-marker-shadow,.leaflet-tile-container,.leaflet-pane>svg,.leaflet-pane>canvas,.leaflet-zoom-box,.leaflet-image-layer,.leaflet-layer{position:absolute;left:0;top:0}.leaflet-container img.leaflet-tile{max-width:none!important;max-height:none!important}.leaflet-tile{visibility:hidden}.leaflet-tile-loaded{visibility:inherit}.leaflet-tile-container{pointer-events:none}.leaflet-marker-icon,.leaflet-marker-shadow{display:block}.leaflet-container .leaflet-overlay-pane svg,.leaflet-container .leaflet-pane>canvas{max-width:none!important;max-height:none!important}.leaflet-container .leaflet-marker-pane img,.leaflet-container .leaflet-shadow-pane img,.leaflet-container .leaflet-tile-pane img,.leaflet-container img.leaflet-image-layer{max-width:none!important;max-height:none!important;width:auto;padding:0}.leaflet-tile-pane{z-index:200}.leaflet-overlay-pane{z-index:400}.leaflet-shadow-pane{z-index:500}.leaflet-marker-pane{z-index:600}.leaflet-tooltip-pane{z-index:650}.leaflet-popup-pane{z-index:700}.leaflet-map-pane canvas{z-index:100}.leaflet-map-pane svg{z-index:200}.leaflet-control{position:relative;z-index:800;pointer-events:auto}.leaflet-top,.leaflet-bottom{position:absolute;z-index:1000;pointer-events:none}.leaflet-top{top:0}.leaflet-right{right:0}.leaflet-bottom{bottom:0}.leaflet-left{left:0}.leaflet-control{float:left;clear:both}.leaflet-right .leaflet-control{float:right}.leaflet-top .leaflet-control{margin-top:10px}.leaflet-bottom .leaflet-control{margin-bottom:10px}.leaflet-left .leaflet-control{margin-left:10px}.leaflet-right .leaflet-control{margin-right:10px}.leaflet-container .leaflet-control-attribution{background:#fff;background:rgba(255,255,255,.8);margin:0}.leaflet-control-attribution{padding:0 5px;color:#333;line-height:1.4}.leaflet-control-attribution a{text-decoration:none}.leaflet-control-zoom{border:1px solid rgba(0,0,0,.2);background-clip:padding-box}.leaflet-control-zoom a{width:30px;height:30px;line-height:30px;display:block;text-align:center;text-decoration:none}</style>');
page = page.replace("initializeMap();countHistory();", "initializeMap();countHistory();");
const template = await readFile(templatePath, 'utf8');
const land = await readFile(new URL('tracker/data/land.json', root), 'utf8');
const replay = await readFile(new URL('tracker/data/flight15.json', root), 'utf8');
const detailedLand = await readFile(new URL('tracker/data/land-detail.json.gz', root));
const dir = new URL('tracker/deck/',root);
const [outline,css,shell,globe,display,renderer,model,video,refs,orbit,geometry,coast,attitude,hud]=await Promise.all(['index.html','deck.css','console.js','globe.js','model.js','render.js','v3.json','cast.js','glyphs.json','../orbit.js','v3.gz','coast.gz','attitude.js','hud.js'].map(file=>readFile(new URL(file,dir),file.endsWith('.gz')?null:'utf8')));
const [liveSky,observer]=await Promise.all(['live-sky.js','observer.js'].map(f=>readFile(new URL(f,dir),'utf8')));
const [sun,plan,cutoff,booster,fusion]=await Promise.all(['sun.js','forecast.js','coast.js','booster.js','fusion.js'].map(f=>readFile(new URL(f,dir),'utf8')));
const [tower,pad2]=await Promise.all([readFile(new URL('tower.js',dir),'utf8'),readFile(new URL('pad2.gz',dir))]);
const [callouts,speech,frames,orbits]=await Promise.all(['callouts.js','speech.js','audio-frame.js','orbital-sources.js'].map(f=>readFile(new URL(f,dir),'utf8')));
const [satellite,license]=await Promise.all(['dist/satellite.min.js','LICENSE.md'].map(f=>readFile(new URL('node_modules/satellite.js/'+f,root),'utf8')));
const sgp='/* '+license+' */\nconst SGP=(()=>{const module={exports:{}},exports=module.exports;\n'+satellite+'\nreturn module.exports})();';
const community=await readFile(new URL('community.js',dir),'utf8');
const pads=(await Promise.all(['launch-pads','launch-corridor'].map(f=>readFile(new URL(f+'.js',dir),'utf8')))).join('\n');
const replayModules=await Promise.all(['graphs.js','mission-timeline.js','flight-model.js','mission-plan.js','replay-fit.js','webcast-recording.js','webcast-replay.js','replay-picker.js','dashboard-data.js','payloads.js','dashboard.js'].map(name=>readFile(new URL(name,dir),'utf8')));
const script=[orbit,sun,shell,plan,sgp,orbits,callouts,cutoff,booster,fusion,tower,globe,display.replace('__MODEL__',()=>model).replace('__RENDER__',()=>renderer),attitude,hud.replace('__DIGITS__',()=>refs),await webcastMapSource(),await readFile(new URL('contribution-gate.js',dir),'utf8'),community,video,liveSky,observer,pads,...replayModules,'start()'].join('\n;\n');
new Function(script);
const dashMarkup=await readFile(new URL('dashboard.html',dir),'utf8'),dashCss=await readFile(new URL('dashboard.css',dir),'utf8');
const deck=outline.replace('__DASHBOARD__',()=>dashMarkup).replace('__STYLE__',()=>css+'\n'+dashCss).replace('__LOGIC__',()=>script);
page=page.replace('<h1>STARSHIP','<a href="/" style="color:#67dfe7">Open flight console</a><h1>STARSHIP');
const icons = await Promise.all([
  ['lights.jpg', 'image/jpeg'],
  ['favicon.svg', 'image/svg+xml'],
  ['favicon.ico', 'image/x-icon'],
  ['apple-touch-icon.png', 'image/png'],
].map(async ([name, type]) => {
  const bytes = await readFile(new URL('tracker/' + name, root));
  return ['/' + name, { type, data: bytes.toString('base64') }];
}));
const backend=await readFile(new URL('worker/orbit-sources.js',root),'utf8');
const relay=await readFile(new URL('worker/community.js',root),'utf8');
const details=pads+'\n'+(await Promise.all(['mission-details','mission-archive','launch-notices','dashboard'].map(f=>readFile(new URL('worker/'+f+'.js',root),'utf8')))).join('\n');
let output=template.replace('/* MISSION DETAILS */',()=>details).replace('/* COMMUNITY */',()=>orbit+'\n'+relay).replace('/* ORBIT SOURCES */',()=>backend).replace('__ICONS__', () => JSON.stringify(icons));
for(const [key,v] of Object.entries({SPEECH:speech,FRAMES:frames,LAND:land,DETAIL_LAND:detailedLand.toString('base64'),REPLAY:replay,PAGE:page,DECK:deck,VEHICLE:geometry.toString('base64'),COAST:coast.toString('base64'),TOWER:pad2.toString('base64')})){
  output=output.replace('__'+key+'__',()=>JSON.stringify(v));
}
await writeFile(outputPath,await stampRelease(output));
