import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [workerSource, classic] = await Promise.all(['worker/runtime-template.js', 'tracker/index.html']
  .map(path => readFile(new URL('../' + path, import.meta.url), 'utf8')));
const now = Date.UTC(2026, 11, 16, 8);
const gps = now / 1000 - 315964800 + 18;
const fix = gps_time => ({ gps_time, latitude: 25.99, longitude: -97.16, altitude: 100 });
const old = { ship42: { current: fix(1480275998.109682), trajectory: [{ altitude: -17624 }] } };
const ship = { ship43: { current: fix(gps) } };
const backup = { samples: [{ veh: 'ship43', lat: 22.3, lon: 146.7, gps }] };
const clock = class extends Date { static now() { return now; } };

// Exercise the actual /telemetry route with a deterministic clock and no network access.
async function fetchTest(payloads, fallback = true, stages = false) {
  const requests = [];
  const request = new Request('https://example.test/telemetry' + (stages?'?stages=1'+(fallback?'':'&fallback=0'):fallback?'':'?fallback=0'));
  const mockFetch = async url => {
    requests.push(url);
    const body = payloads[requests.length - 1];
    if (!body) throw Error('No upstream data');
    return Response.json(body);
  };
  const worker = new Function('fetch', 'Date', workerSource
    .replace(/__[A-Z_]+__/g, 'null')
    .replace('export default { async fetch(', 'return { async fetch('))(mockFetch, clock);
  const response = await worker.fetch(request);
  return { requests, response, data: await response.json() };
}
const staleOnly = await fetchTest([old], false);
assert.equal(staleOnly.requests.length, 1);
assert.equal(staleOnly.response.headers.get('X-Telemetry-Stale'), '1');
assert.deepEqual(staleOnly.data, {});
const fresh = await fetchTest([{ ...old, ...ship, metadata: { generation_time: gps } }]);
assert.equal(fresh.requests.length, 1);
assert.deepEqual(fresh.data, { ...ship, metadata: { generation_time: gps } });
assert.equal(fresh.response.headers.get('X-Telemetry-Stale'), '1');
const fallback = await fetchTest([old, backup]);
assert.deepEqual(fallback.data, backup);
assert.equal(fallback.response.headers.get('X-Telemetry-Source'), 'StarDash fallback');
assert.equal(fallback.response.headers.get('X-Telemetry-Stale'), '1');
const bothStale = await fetchTest([old, { samples: [fix(gps - 121)] }]);
assert.deepEqual(bothStale.data, {});
assert.equal(bothStale.response.headers.get('X-Telemetry-Stale'), '2');
assert.deepEqual((await fetchTest([old, null])).data, {});
assert.deepEqual((await fetchTest([null, backup])).data, backup);
assert.equal((await fetchTest([null, null])).response.status, 502);
const bounds = await fetchTest([[
  fix(gps - 120), fix(gps + 10), fix(gps - 120.001), fix(gps + 10.001),
  fix(null), fix(undefined), fix('invalid'), { ...fix(gps), gps_valid: false },
  { ...fix(gps), latitude: 95 }, { ...fix(gps), longitude: null }, null,
]]);
assert.deepEqual(bounds.data, [fix(gps - 120), fix(gps + 10)]);
assert.equal(bounds.response.headers.get('X-Telemetry-Stale'), '1');
assert.equal(bounds.response.headers.get('X-Telemetry-Rejected'), '8');

const classicFns = classic.slice(classic.indexOf('function freshReport('), classic.indexOf('const demoMilestones'));
const currentReportIds = new Set(['ship43']);
const reports = new Map([['ship42', { gps, orbit: { horizon: 9999 } }], ['ship43', { gps }]]);
const display = new Map(reports);
const state = {}, missionClock = {}, demo = { running: false };
const redraw = new Function('currentReportIds', 'liveReports', 'liveDisplayFixes', 'state', 'missionClock', 'demo',
  'const ORIGIN=315964800,LEAPS=18, $=()=>({}),liveDisplayPosition=x=>x,display=()=>{};\n' +
  classic.match(/const ts=.+/)[0] + '\n' + classicFns + '\nreturn updateLivePositions;')(
  currentReportIds, reports, display, state, missionClock, demo);
redraw(now);
assert.deepEqual([...reports.keys()], ['ship43']);
demo.running = true;
redraw(now + 121000);
assert.equal(state.vehicles.length, 1);
demo.running = false;
redraw(now + 121000);
assert.deepEqual(state.vehicles, []);
assert.deepEqual(missionClock.telemetry, []);
assert.equal(display.size, 0);
console.log('Live GPS expiry, malformed fixes, fallback, mixed fleet and classic cache regression checks passed.');

const atStage={ship43:{current:{...fix(gps),mission_time:205,altitude:105000}}};
const east={booster23:{current:{r_ecef:[0,6466137,0],mission_time:205,gps_time:gps,speed:440}}};
const converted=await fetchTest([{...atStage,...east}],true,true);
assert.equal(converted.requests.length,1);
assert.equal(converted.data.booster23.current.longitude,90);
assert.equal(converted.data.booster23.current.latitude,0);
assert.equal(converted.data.booster23.current.altitude,88000);
const backupBooster=await fetchTest([atStage,east],true,true);
assert.equal(backupBooster.data.samples.length,2);
assert.equal(backupBooster.data.samples[1].veh,'booster23');
assert.equal(backupBooster.data.samples[1].altitude,88000);
assert.equal(backupBooster.data.samples[0].veh,'ship43');
assert.equal((await fetchTest([atStage,east],false,true)).requests.length,1);
const partial={booster23:{current:{mission_time:205,gps_time:gps,altitude:89000,speed:500}}};
const measured=await fetchTest([{...atStage,...partial}],false,true);
assert.equal(measured.data.boosterGauges.h,89);
assert.equal(measured.data.boosterGauges.s,1800);
assert.equal(measured.data.booster23,undefined);
partial.booster23.current.gps_time-=130;
assert.equal((await fetchTest([partial],false,true)).data.boosterGauges,undefined);
console.log('Independent ECEF, missing stage fallback and gauge-only telemetry verified.');
