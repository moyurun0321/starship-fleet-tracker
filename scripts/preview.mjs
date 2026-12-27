// Adapter for running the same generated Worker under the managed dev CLI.
import {createServer} from 'node:http';
import {Readable} from 'node:stream';
import worker from '../worker/index.js';
const arg=name=>process.argv.includes(name)?process.argv[process.argv.indexOf(name)+1]:undefined;
const port=Number(arg('--port')||process.env.PORT||5173);
createServer(async(req,res)=>{
 try{
  if(!['GET','HEAD','OPTIONS'].includes(req.method)){res.writeHead(405);res.end();return}
  const request=new Request('http://localhost'+req.url,{method:req.method,headers:req.headers});
  const response=await worker.fetch(request,{},{waitUntil:p=>p.catch(()=>{})});
  res.writeHead(response.status,Object.fromEntries(response.headers));
  if(!response.body||req.method==='HEAD')res.end();
  else Readable.fromWeb(response.body).pipe(res);
 }catch{res.writeHead(502);res.end('Preview resource unavailable')}
}).listen(port,arg('--host')||'0.0.0.0');
