const add=(a,b)=>a.map((x,i)=>x+b[i]),sub=(a,b)=>a.map((x,i)=>x-b[i]),mul=(a,t)=>a.map(x=>x*t),dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
function rotate(v,u,a){return add(add(mul(v,Math.cos(a)),mul(cross(u,v),Math.sin(a))),mul(u,(1-Math.cos(a))*dot(v,u)))}
const shaderV=`#version 300 es
precision highp float;
layout(location=0) in vec3 aP;
layout(location=1) in vec3 aN;
uniform vec3 offset,lo,dim,focus,right,up,eye;
uniform mat3 rot;
uniform vec2 scale,shift;
out vec3 n,p;
void main(){
 p=rot*(lo+dim*aP)+offset;
 n=rot*aN;
 vec3 q=p-focus;
 gl_Position=vec4(vec2(dot(q,right),dot(q,up))*scale+shift,-dot(q,eye)/184.,1.);
}`;
const shaderF=`#version 300 es
precision highp float;
in vec3 p,n;
uniform float stageZ;
uniform vec3 eye,right,up,albedo;
uniform vec4 surf;
out vec4 col;
float hash(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float band(float x,float m,float s){float t=(x-m)/s;return 1./(1.+t*t*t*t);}
float sat(float v){return clamp(v,0.,1.);}
void main(){
 vec3 N=normalize(n);if(dot(N,eye)<0.)N=-N;
 float metal=surf.x,r=surf.y,k=surf.z;
 float h=p.z-stageZ;
 float radius=length(p.xy);
 float grain=hash(floor(p*180.))-.5;
 float ring=sin(h*3.43);
 if(k==1.){
  float a=dot(p.xy,vec2(.7,.53));
  float u=.010*sin(6.*a+7.1*h)+.009*sin(h*21.+sin(4.8*a))+.004*sin(51.*h+6.*a);
  float v=.004*cos(8.*a+8.*h)+.004*sin(10.*p.x+4.*p.y+2.2*h);
  N=normalize(N+vec3(v,v*.47,u)+.003*grain);
  r+=.02*ring+grain*.022;
 }
 float fr=pow(1.-sat(dot(eye,N)),3.);
 vec3 L=normalize(eye*.56+up*.68-right*.86);
 vec3 L2=normalize(-eye*.35+right*.81+up*.22);
 float nl=sat(dot(N,L)),r2=sat(dot(N,L2));
 vec3 R=reflect(-eye,N);
 float az=atan(R.y,R.x);
 float w=.036+.31*r*r;
 float y=R.z;
 vec3 env=vec3(.073,.093,.145)+vec3(.34,.45,.61)*smoothstep(-.1,.52,y)+vec3(.28,.232,.19)*(1.-smoothstep(-.94,-.3,y));
 float c=cos(az-1.75);
 env+=vec3(1.,.937,.845)*(1.64*band(c,.53,.13+w)+.82*band(c,-.93,.034+w)+.32*band(c,-.77,.02+w));
 env+=vec3(.69,.83,1.)*(1.5*band(sin(az+.87),-.12,.15+w)+.4*band(c,-.55,.028+w));
 env*=.27+.73*(1.-smoothstep(.67,.95,abs(y)));
 env+=vec3(.78,.87,1.)*(1.18*band(y,.885,.17)+.47*band(y,-.92,.11));
 env+=vec3(.9,.806,.673)*band(y,-.295,.082+w)*.21;
 float ndh=sat(dot(N,normalize(L+eye)));
 vec3 base=pow(albedo,vec3(2.18));
 vec3 illumination=vec3(.41,.47,.55)+nl*vec3(1.30,1.2,1.1)+r2*vec3(.42,.54,.72)+.17*sat(N.z);
 vec3 result=base*illumination*(1.-metal)+mix(vec3(.022),base,metal)*mix(env,vec3(.49,.55,.65),sat((r-.23)*1.53));
 result+=vec3(.75,.87,1.)*(fr*(.11+.23*metal)+pow(ndh,52./(r+.05))*(.12+.45*metal));
 if(k==2.)result=base*(illumination*.95+.08)+.012*pow(ndh,8.)+(.008+.012*nl+fr*.105)*vec3(.72,.84,1.);
 if(k==3.){result*=.79;if(surf.w>0.5)result*=.23+.21*sat(-N.z);}
 if(stageZ>1.&&h<4.8&&radius<4.33)result*=.94-.56*smoothstep(.35,4.8,h);
 if(stageZ<1.&&h<3.35&&radius<4.16)result*=.98-.55*smoothstep(.4,3.4,h);
 result*=1.+grain*(k==2.?.105:.032);
 result*=1.14;
 col=vec4(pow(result/(result+vec3(.86)),vec3(.454545)),1.);
}`;
const postV=`#version 300 es
out vec2 uv;
void main(){vec2 xy=vec2(float(gl_VertexID==1)*2.,float(gl_VertexID==2)*2.);uv=xy;gl_Position=vec4(xy*2.-1.,0.,1.);}`;
const postF=`#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D colorTex,depthTex;
uniform vec2 size;
uniform float pp;
in vec2 uv;
out vec4 frag;
float noise(vec2 p){return fract(52.982*fract(dot(p,vec2(.06711056,.00583715))));}
void main(){
 vec3 rgb=texture(colorTex,uv).rgb;
 float depth=texture(depthTex,uv).r;
 float grain=noise(gl_FragCoord.xy)-.5;
 if(depth>.99999){
  vec2 q=(uv-vec2(.51,.51))*vec2(1.18,1.);
  float glow=exp(-dot(q,q)*3.44);
  float mist=exp(-pow(abs(q.y-q.x*.405)*3.1,2.));
  vec3 background=mix(vec3(.024,.039,.064),vec3(.080,.123,.172),glow)+vec3(.018,.022,.026)*mist;
  frag=vec4(0.);return;
 }
 float occ=0.;
 float z=depth*368.;
 vec2 d=vec2(dFdx(z),dFdy(z));
 float stepSize=clamp(.23*pp,3.,16.);
 float a=noise(gl_FragCoord.xy)*6.28;
 vec2 dir=vec2(cos(a),sin(a));
 for(int i=0;i<14;i++){
   float t=(float(i)+.8)/14.;
   vec2 v=dir*(1.45+stepSize*t*t);
   float s=texture(depthTex,uv+v/size).r*368.;
   float dz=(z-s+clamp(dot(d,v),-1.4,1.4))*pp;
   float f=length(v);
   occ+=smoothstep(.22*f,.92*f,dz)*(1.-smoothstep(1.3*f,10.*f,dz));
   dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
 }
 rgb*=1.-.72*occ/14.;
 frag=vec4(rgb+grain*.006,1.);
}`;
const gl=cn.getContext('webgl2',{alpha:true,antialias:false,powerPreference:'default',preserveDrawingBuffer:true});
function program(v,f,unames){
 const p=gl.createProgram();
 for(const [kind,src] of [[gl.VERTEX_SHADER,v],[gl.FRAGMENT_SHADER,f]]){
  const s=gl.createShader(kind);gl.shaderSource(s,src);gl.compileShader(s);
  if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
  gl.attachShader(p,s);
 }
 gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));
 const result={p};for(const key of unames.split(' '))result[key]=gl.getUniformLocation(p,key);
 return result
}
let model,post,buffer,screen,depth,W,H,dpr,ready=false;
function gpuGeometry(raw){
 model=program(shaderV,shaderF,'rot offset lo dim focus right up eye scale shift stageZ albedo surf');
 post=program(postV,postF,'size pp colorTex depthTex');
 const aligned=n=>4*Math.ceil(n/4);
 function push(kind,arr){let b=gl.createBuffer();gl.bindBuffer(kind,b);gl.bufferData(kind,arr,gl.STATIC_DRAW)}
 for(const g of data.geo){
   g.va=gl.createVertexArray();gl.bindVertexArray(g.va);
   let k=g.start;
   push(gl.ARRAY_BUFFER,new Uint16Array(raw,k,g.n*3));k+=aligned(g.n*6);
   gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.UNSIGNED_SHORT,true,0,0);
   push(gl.ARRAY_BUFFER,new Int8Array(raw,k,g.n*3));k+=aligned(g.n*3);
   gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,3,gl.BYTE,true,0,0);
   const big=g.n>=65535;
   push(gl.ELEMENT_ARRAY_BUFFER,big?new Uint32Array(raw,k,g.nt*3):new Uint16Array(raw,k,g.nt*3));
   g.type=big?gl.UNSIGNED_INT:gl.UNSIGNED_SHORT;g.bytes=big?4:2;
 }
 gl.bindVertexArray(null);
 for(const m of data.materials)m.u=[m.metal,m.rough,m.k,m.name.includes('interior')?1:0];
 buffer=gl.createFramebuffer();screen=gl.createTexture();depth=gl.createTexture();
}
// Software path for devices without WebGL 2. Cluster nearby mesh vertices
// once in model space. Keep the stage transforms, moving surfaces, material
// groups, camera basis and depth testing used by the primary renderer.
let software,rgba,zBuffer;
function cpuGeometry(raw){
 software=cn.getContext('2d');
 const align=n=>(n+3)&~3;
 for(const g of data.geo){
  const p=new Uint16Array(raw,g.start,g.n*3);
  const idx=g.start+align(g.n*6)+align(g.n*3);
  const indices=g.n>=65535?new Uint32Array(raw,idx,g.nt*3):new Uint16Array(raw,idx,g.nt*3);
  const lookup=new Map(),map=new Uint32Array(g.n),v=[],counts=[];
  const step=Math.max(...g.size)<3?.12:.23;
  for(let i=0;i<g.n;i++){
   const x=g.size[0]*p[3*i]/65535,y=g.size[1]*p[3*i+1]/65535,z=g.size[2]*p[3*i+2]/65535;
   const key=Math.round(x/step)+1024*(Math.round(y/step)+1024*Math.round(z/step));
   let j=lookup.get(key);
   if(j===undefined){j=v.length;lookup.set(key,j);v.push(0,0,0);counts[j]=0}
   map[i]=j;counts[j]++;v[j]+=x;v[j+1]+=y;v[j+2]+=z;
  }
  for(let j=0;j<v.length;j+=3)for(let k=0;k<3;k++)v[j+k]=g.lo[k]+v[j+k]/counts[j];
  const faces=[];
  let i=0;
  for(let j=0;j<g.p.length;j+=2){
   const end=i+g.p[j+1];
   for(;i<end;i+=3){
    const a=map[indices[i]],b=map[indices[i+1]],c=map[indices[i+2]];
    if(a!==b&&b!==c&&a!==c)faces.push(a,b,c,g.p[j]);
   }
  }
  g.cpu={v:Float32Array.from(v),screen:new Float32Array(v.length),faces:Uint32Array.from(faces)};
 }
}
function drawSoftware(scope,sep){
 const w=cn.width,h=cn.height,pixels=rgba.data,scale=ppm*dpr;
 pixels.fill(0);zBuffer.fill(-Infinity);
 for(const obj of data.nodes){
  if(scope!=='A'&&obj.stage!==scope)continue;
  // Surface blankets are already modeled beneath the individual tiles.
  if(/Tile field|spot weld rows|weld beads/.test(obj.name))continue;
  const {v,screen:q,faces:f}=data.geo[obj.geo].cpu;
  const shift=sub(obj.pos,cam.target);
  if(obj.stage==='S')shift[2]+=72.3+sep;
  const M=obj.motion;
  const inverse=axis=>{
   const u=rotate(axis,[0,0,1],-obj.az);
   return M?rotate(u,M.slice(1,4),-M[4]*pose[M[0]]*rad):u;
  };
  const a=inverse(rt),b=inverse(up),c=inverse(eye);
  const X=w/2+scale*dot(shift,rt),Y=h/2-scale*dot(shift,up),Z=scale*dot(shift,eye);
  for(let i=0;i<v.length;i+=3){
   const x=v[i],y=v[i+1],z=v[i+2];
   q[i]=X+scale*(x*a[0]+y*a[1]+z*a[2]);
   q[i+1]=Y-scale*(x*b[0]+y*b[1]+z*b[2]);
   q[i+2]=Z+scale*(x*c[0]+y*c[1]+z*c[2]);
  }
  for(let i=0;i<f.length;i+=4){
   const p=f[i],u=f[i+1],t=f[i+2],x=q[p],y=q[p+1],z=q[p+2];
   const dx=q[u]-x,dy=q[u+1]-y,dz=q[u+2]-z,ex=q[t]-x,ey=q[t+1]-y,ez=q[t+2]-z;
   const det=dx*ey-dy*ex;
   if(Math.abs(det)<.001)continue;
   const x0=Math.max(0,Math.ceil(Math.min(x,q[u],q[t]))),x1=Math.min(w-1,Math.floor(Math.max(x,q[u],q[t])));
   const y0=Math.max(0,Math.ceil(Math.min(y,q[u+1],q[t+1]))),y1=Math.min(h-1,Math.floor(Math.max(y,q[u+1],q[t+1])));
   if(x0>x1||y0>y1)continue;
   const nx=(dy*ez-dz*ey)/det,ny=(dz*ex-dx*ez)/det,nz=1/Math.sqrt(1+nx*nx+ny*ny);
   const diffuse=Math.max(0,(.65-.6*nx-.46*ny)*nz);
   const m=data.materials[f[i+3]],rgb=m.rgb;
   const shine=m.metal*Math.pow(Math.max(0,(.91-.29*nx-.29*ny)*nz),22);
   const light=112+130*diffuse+72*shine,edge=8+28*(1-nz)**3+(m.k===2?17+12*diffuse+34*(1-nz)**2:0);
   const red=light*rgb[0]+edge,green=light*rgb[1]+edge+3,blue=light*rgb[2]+edge+10;
   for(let sy=y0;sy<=y1;sy++){
    let l=((x0-x)*ey-(sy-y)*ex)/det,r=((sy-y)*dx-(x0-x)*dy)/det;
    for(let sx=x0;sx<=x1;sx++,l+=ey/det,r-=dy/det){
     if(l<0||r<0||l+r>1)continue;
     const depth=z+l*dz+r*ez,j=sy*w+sx;
     if(depth<=zBuffer[j])continue;
     zBuffer[j]=depth;
     pixels[4*j]=red;pixels[4*j+1]=green;pixels[4*j+2]=blue;pixels[4*j+3]=255;
    }
   }
  }
 }
 software.putImageData(rgba,0,0);
}

function sizeCanvas(){
 W=cn.clientWidth;H=cn.clientHeight;
 dpr=Math.max(.65,Math.min(2.5,Math.max(1.85,devicePixelRatio*1.3),Math.sqrt(4350000/(W*H))));
 if(!gl)dpr=Math.min(dpr,Math.sqrt(1450000/Math.max(1,W*H)));
 const w=cn.width=Math.max(1,Math.round(W*dpr)),h=cn.height=Math.max(1,Math.round(H*dpr));
 if(!gl){rgba=software.createImageData(w,h);zBuffer=new Float32Array(w*h);return}
 gl.bindFramebuffer(gl.FRAMEBUFFER,buffer);
 for(const [tex,fmt,type,src,att] of [[screen,gl.RGBA8,gl.UNSIGNED_BYTE,gl.RGBA,gl.COLOR_ATTACHMENT0],[depth,gl.DEPTH_COMPONENT24,gl.UNSIGNED_INT,gl.DEPTH_COMPONENT,gl.DEPTH_ATTACHMENT]]){
  gl.bindTexture(gl.TEXTURE_2D,tex);
  gl.texImage2D(gl.TEXTURE_2D,0,fmt,w,h,0,src,type,null);
  for(const k of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,k,gl.NEAREST);
  for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,att,gl.TEXTURE_2D,tex,0);
 }
 if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Depth buffer unavailable');
 gl.bindFramebuffer(gl.FRAMEBUFFER,null);
 gl.viewport(0,0,w,h);
}
function draw(scope=view.scope,sep=pose.sep){
 if(!gl)return drawSoftware(scope,sep);
 const m=model;
 gl.bindFramebuffer(gl.FRAMEBUFFER,buffer);gl.enable(gl.DEPTH_TEST);gl.clearColor(0,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.useProgram(m.p);
 gl.uniform3fv(m.focus,cam.target);gl.uniform3fv(m.right,rt);gl.uniform3fv(m.up,up);gl.uniform3fv(m.eye,eye);
 gl.uniform2f(m.scale,2*ppm/W,2*ppm/H);gl.uniform2f(m.shift,px*2/W,-py*2/H);
 const u=[[1,0,0],[0,1,0],[0,0,1]];
 for(const obj of data.nodes){
   if(scope!=='A'&&obj.stage!==scope)continue;
   const g=data.geo[obj.geo], pos=obj.pos.slice(),z0=obj.stage==='B'?0:72.3+sep;
   pos[2]+=z0;
   let a=obj.az,M=obj.motion;
   if(!M){obj.cache??=[Math.cos(a),Math.sin(a),0,-Math.sin(a),Math.cos(a),0,0,0,1]}
   else{const axis=M.slice(1,4);obj.cache=u.flatMap(v=>rotate(rotate(v,axis,M[4]*pose[M[0]]*rad),u[2],a))}
   gl.uniformMatrix3fv(m.rot,false,obj.cache);gl.uniform3fv(m.offset,pos);gl.uniform1f(m.stageZ,z0);gl.uniform3fv(m.dim,g.size);gl.uniform3fv(m.lo,g.lo);
   gl.bindVertexArray(g.va);let ix=0;
   for(let j=0;j<g.p.length;j+=2){
     const material=data.materials[g.p[j]],count=g.p[j+1];
     gl.uniform3fv(m.albedo,material.rgb);gl.uniform4fv(m.surf,material.u);
     gl.drawElements(gl.TRIANGLES,count,g.type,ix);ix+=g.bytes*count;
   }
 }
 gl.bindVertexArray(null);gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.disable(gl.DEPTH_TEST);
 gl.useProgram(post.p);
 gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,screen);gl.uniform1i(post.colorTex,0);
 gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,depth);gl.uniform1i(post.depthTex,1);
 gl.uniform2f(post.size,cn.width,cn.height);gl.uniform1f(post.pp,ppm*dpr);gl.drawArrays(gl.TRIANGLES,0,3);
}

