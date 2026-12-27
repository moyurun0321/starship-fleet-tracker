import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

const src=readFileSync('tracker/deck/model.js','utf8');
const projection=src.slice(src.indexOf('const mapCanvas='),src.indexOf('// Interpolate the signed axis'));
test('globe projects a detailed stack and booster independently of the ship inspector',()=>{
 const calls=[],basis=[[1,0,0],[0,1,0],[0,0,1]];
 const ctx={drawImage(){}};
 const sprite=Function('basis','ctx','calls',`
  const document={createElement:()=>({getContext:()=>ctx})};
  const view={scope:'S'},mode=2,pose={aft:0,forward:0,fin:0,sep:12};
  const cam={target:[0,0,110.35]},W=300,H=200,cn={width:600,height:400},ready=true;
  const alignedFrame=()=>basis,toBody=(_,v)=>v;
  let [rt,up,eye]=basis,ppm=4;
  function draw(scope=view.scope,sep=pose.sep){calls.push([scope,sep,cam.target[2],ppm])}
  ${projection}
  return sprite;
 `)(basis,ctx,calls);
 const stack=sprite(basis,'A',110,0);
 assert.ok(stack.canvas);
 assert.deepEqual(calls,[['A',0,62.2,200/144.4],['S',12,110.35,4]]);
 assert.equal(sprite(basis,'A',110,0).canvas,stack.canvas);
 assert.equal(calls.length,2);
 assert.ok(sprite(basis,'B',110,0,true).canvas);
 assert.deepEqual(calls.slice(-2),[['B',0,36.15,200/92.3],['S',12,110.35,4]]);
 ctx.drawImage=()=>{throw Error('copy failed')};
 assert.throws(()=>sprite(basis,'S',90,10),/copy failed/);
 assert.deepEqual(calls.at(-1),['S',12,110.35,4]);
});
