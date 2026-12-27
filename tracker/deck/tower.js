// Pad 2 exterior from Starship-V3-Tower.glb, in metres. Render in the
// map's ENU camera, with a local depth buffer independent of globe zoom.
const Tower=(()=>{
 function raster(data,params){
  const {basis,ppm,open,level,service,coarse,splitArms}=params;
  const width=136*ppm,height=208*ppm;
  const rgba=new Uint8ClampedArray(width*height*4);
  const depth=new Float32Array(width*height).fill(-Infinity);
  const near=splitArms?new Uint8Array(width*height):null;
  let x0=width,y0=height,x1=-1,y1=-1;
  const coords=new Float64Array(9);
  const bytes=new Uint8Array(data),words=new Int16Array(data);
  const view=new DataView(data);
  const [e,n,u]=basis;
  // Local +Y points away from the tower toward the vehicle.
  const yaw=-1.04,c=Math.cos(yaw),s=Math.sin(yaw);
  const xAxis=e.map((v,i)=>v*c+n[i]*s),yAxis=e.map((v,i)=>n[i]*c-v*s);
  const transforms=Array.from({length:11},(_,id)=>{
   // Face a corner of the square mast toward the pad. The overhead
   // gantry and carriage stay aligned with the vehicle centerline.
   const mast=id===0?Math.PI/4:0,center=-23.4;
   const a=id===0?mast:id===4?open:id===5?-open:id===6?service:0;
   const x=id===0?center*Math.sin(mast):id===6?7.33:0;
   const y=id===0?center*(1-Math.cos(mast)):id===4||id===5?-14.48:id===6?-21.11:0;
   const z=(id>=2&&id<=5?level:id===6?87.26:0)-83;
   return [Math.sin(a),Math.cos(a),x,y,z,id===2?138.26-level:1];
  });
  let pos=0;
  for(let batch=0;batch<(coarse?1:2);batch++){
   const size=view.getUint32(pos,true);pos+=4;
   for(let j=0;j<size;j++,pos+=22){
    const group=bytes[pos+21],t=transforms[group];
    const arm=group===4||group===5;
    for(let k=0;k<9;k+=3){
     const at=(pos>>1)+k,ay=words[at+1]/180;
     // Form a fork in the inner truss up to the 8.75 m cross-brace, then rotate each rigid
     // arm around the carriage center. Beyond that bay the original
     // straight rails retain their spacing and run parallel at 0°.
     const fork=arm?Math.max(0,Math.min(1,ay/8.75)):0;
     const ax=words[at]/180+(group===4?-6.77:6.77)*fork;
     const x=ax*t[1]-ay*t[0]+t[2],y=ay*t[1]+ax*t[0]+t[3],z=words[at+2]/180*t[5]+t[4];
     coords[k]=width*.5+ppm*(x*xAxis[0]+y*yAxis[0]+z*u[0]);
     coords[k+1]=height*.5-ppm*(x*xAxis[1]+y*yAxis[1]+z*u[1]);
     coords[k+2]=x*xAxis[2]+y*yAxis[2]+z*u[2];
    }
    const x=coords[0],y=coords[1],z=coords[2],dx=coords[3]-x,dy=coords[4]-y,ex=coords[6]-x,ey=coords[7]-y;
    const area=dx*ey-dy*ex;
    if(Math.abs(area)<.015)continue;
    const l=Math.max(0,Math.ceil(Math.min(x,coords[3],coords[6]))),r=Math.min(width-1,Math.max(x,coords[3],coords[6]));
    const top=Math.max(0,Math.ceil(Math.min(y,coords[4],coords[7]))),bottom=Math.min(height-1,Math.max(y,coords[4],coords[7]));
    const dz=coords[5]-z,ez=coords[8]-z;
    for(let row=top;row<=bottom;row++){
     for(let col=l;col<=r;col++){
      const a=((col-x)*ey-(row-y)*ex)/area,b=((row-y)*dx-(col-x)*dy)/area;
      if(a<0||b<0||a+b>1)continue;
      const h=z+a*dz+b*ez,i=row*width+col;
      if(h<=depth[i])continue;
      depth[i]=h;
      if(near){
       // Remove height's contribution to camera depth. The sign then
       // tells us which side of the vertical catch axis this pixel is
       // on, including when a rotating view sees both arm tips in front.
       near[i]=0;
       if(arm){
        const up=((col-width*.5)*u[0]+(height*.5-row)*u[1])/ppm+h*u[2];
        if(h-up*u[2]>.001){
         near[i]=1;
         x0=Math.min(x0,col);x1=Math.max(x1,col);
         y0=Math.min(y0,row);y1=Math.max(y1,row);
        }
       }
      }
      const idx=i*4;
      rgba[idx]=bytes[pos+18];rgba[idx+1]=bytes[pos+19];rgba[idx+2]=bytes[pos+20];rgba[idx+3]=255;
     }
    }
   }
  }
  // Copy only the arm fragments that won the final tower depth test.
  // A transparent gutter keeps interpolation clean at the crop edges.
  let front=null;
  if(x1>=x0){
   const w=x1-x0+3,h=y1-y0+3,source=new Uint32Array(rgba.buffer);
   const pixels=new Uint32Array(w*h);
   for(let row=y0;row<=y1;row++)for(let col=x0;col<=x1;col++){
    const i=row*width+col;
    if(near[i])pixels[(row-y0+1)*w+col-x0+1]=source[i];
   }
   front={x:x0-1,y:y0-1,width:w,height:h,rgba:new Uint8ClampedArray(pixels.buffer)};
  }
  return {width,height,rgba,front};
 }
 let data,worker,loading=false,busy=false,key='',cached='',done,failed=false;
 const surface=document.createElement('canvas'),foreground=document.createElement('canvas');
 let crop=null;
 function upload(canvas,image){
  if(canvas.width!==image.width)canvas.width=image.width;
  if(canvas.height!==image.height)canvas.height=image.height;
  canvas.getContext('2d').putImageData(new ImageData(image.rgba,image.width,image.height),0,0);
 }
 function install(result,id){
  upload(surface,result);
  crop=null;
  if(result.front){
   upload(foreground,result.front);
   crop={x:result.front.x,y:result.front.y};
  }
  cached=id;busy=false;done();
 }
 async function load(){
  if(loading||data)return;
  loading=true;
  try{
   const file=await fetch('/pad2.bin?v=1');
   if(!file.ok)throw Error('Tower asset unavailable');
   data=await file.arrayBuffer();
   if(data.byteLength<100000)throw Error('Incomplete tower asset');
   try{
    const code=raster.toString()+`;let mesh;onmessage=e=>{
     if(e.data.mesh){mesh=e.data.mesh;return}
     const result=raster(mesh,e.data),buffers=[result.rgba.buffer];
     if(result.front)buffers.push(result.front.rgba.buffer);
     postMessage(result,buffers)
    }`;
    const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
    worker=new Worker(url);URL.revokeObjectURL(url);
    worker.onmessage=e=>install(e.data,key);
    worker.onerror=()=>{worker.terminate();worker=null;busy=false;done()};
    worker.postMessage({mesh:data});
   }catch{worker=null}
   done();
  }catch{failed=true;data=null;done()}
 }
 function draw(ctx,basis,x,y,unit,cam,moving,repaint){
  done=repaint;
  if(!data){if(!failed)load();return null}
  const inbound=cam?.returning&&!cam.offshore;
  // Mesh origin is 10 m above ground. The top rail sits 0.57 m
  // above the moving carriage's rotation axis.
  const shipLift=Attitude.railHeight-(93-83)-.57;
  const lift=inbound?(cam.target.dual?114:shipLift):124.35;
  // Match the visible per-arm angle. Both arms swing around
  // the same pivot. The pad bearing and service arm are independent.
  const opening=inbound&&Number.isFinite(cam.armAngle)?
   Math.round(cam.armAngle*4)*Math.PI/720:
   inbound?Math.round(V((cam.target.alt-110)/100,0,1)*112)/224:.51;
  const service=inbound||cam?.t>0?-1.5:0;
  const coarse=moving||unit<.28;
  const ppm=coarse?2:unit<1.5?4:unit<3?6:9;
  const splitArms=!!(inbound&&cam.target.alt<210);
  const id=[ppm,lift,opening,service,splitArms,...basis.flat().map(v=>Math.round(v*(moving?45:500)))].join('/');
  if(!busy&&cached!==id){
   key=id;busy=true;
   const params={basis,ppm,open:opening,level:lift,service,coarse,splitArms};
   if(worker)worker.postMessage(params);
   else install(raster(data,params),id);
  }
  if(!cached)return null;
  // Both passes use the installed raster's scale, even if a new
  // resolution is still rendering in the worker.
  const scale=136*unit/surface.width;
  function blit(canvas,left,top){
   ctx.save();ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
   ctx.drawImage(canvas,x-68*unit+left*scale,y-104*unit+top*scale,canvas.width*scale,canvas.height*scale);
   ctx.restore()
  }
  blit(surface,0,0);
  return splitArms&&crop?()=>blit(foreground,crop.x,crop.y):null;
 }
 return {draw,preload(repaint){done=repaint;if(!data&&!loading)load()}};
})();
