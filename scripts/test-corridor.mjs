import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {notice,time,xml} from './notice-fixture.mjs';
const src=['tracker/deck/launch-pads','tracker/deck/launch-corridor','worker/launch-notices'].map(f=>readFileSync(new URL('../'+f+'.js',import.meta.url),'utf8')).join('\n');
const {parse,items,pads}=Function(src+';return {parse:LaunchCorridor.parse,items:noticeItems,pads:LaunchPads.sites}')();
const pad=pads['lc-39a'];
test('District feed matches launch-side polygon, exact flight, pad and primary or backup time',()=>{
 const [{text}]=items(xml(notice));
 const c=parse(text,17,pad,time);
 assert.equal(c.bearing,65);
 assert.equal(c.bulletin,'9011-30');
 assert.ok(c.spread>=10);
 assert.equal(parse(text,17,pad,time+86400000).start,c.start+86400000);
 assert.equal(parse(text,17,pad,time+86400000*2),null);
 assert.equal(parse(text,18,pad,time),null);
 assert.equal(parse(text,17,pads['starbase-2'],time),null);
 assert.equal(parse(text.replace('FLIGHT 17','FLIGHT 170'),17,pad,time),null);
 assert.equal(parse(text.replace('STARSHIP FLIGHT 17','KF-4'),17,pad,time),null);
 assert.equal(parse(text.replace('28-56','28-99'),17,pad,time),null);
 assert.equal(parse('CANCELLATION '+text,17,pad,time),null);
});
test('Explicit cancellations supersede both earlier and later entries, unlike expiry lines',()=>{
 const cancel='<item><title>CANCELLATIONATLANTIC/CGD-SE BNM 9011-30</title><description>1. CANCEL CGD-SE BNM 9011-30</description></item>';
 assert.deepEqual(items(xml(cancel+notice)),[]);
 assert.deepEqual(items(xml(notice+cancel)),[]);
 assert.equal(items(xml(cancel.replaceAll('9011','9012')+notice)).length,1);
 assert.throws(()=>items('offline'));
});
