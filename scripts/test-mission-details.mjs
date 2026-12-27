import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const missionDetails=Function(readFileSync(new URL('../tracker/deck/launch-pads.js',import.meta.url),'utf8')+'\n'+readFileSync(new URL('../worker/mission-details.js',import.meta.url),'utf8')+';return missionDetails')();
const slug='starship-flight-17';
const fl={link:slug,launchSite:'LC-39A, Florida',returnSite:'Mechazilla',vehicle:'Starship',
 launchDate:'2026-12-27',launchTime:'14:30:00',correlationId:'F17'};
const tx={...fl,launchSite:'Pad 2, Starbase'};
const get=(text,tile=fl,more={},events=[])=>missionDetails(tile,null,{missionId:slug,paragraphs:[{content:text}],...more},events);
const id=o=>o?.id??null;
const dest=o=>[id(o.launch),id(o.shipTarget),id(o.boosterTarget)];
const lc='lc-39a',p1='starbase-1',p2='starbase-2';
const none=[lc,null,null];
const checks=[
 ['Starship and Super Heavy will return to Earth.',none],
 ['Starship and Super Heavy will return to the launch site.',[lc,lc,lc]],
 ['Super Heavy and Starship will return to the launch site.',[lc,lc,lc]],
 ['Starship will return to the launch site. Super Heavy will land at LC-39A.',[lc,lc,lc]],
 ['Super Heavy will return to its launch pad. Starship will splash down in the Pacific.',[lc,null,lc]],
 ['Starship will return to Starbase, Texas. Super Heavy will return to the launch site.',[lc,null,lc]],
 ['Starship will return to Pad 2 at Starbase. The booster will land at Pad 1, Starbase.',[lc,p2,p1]],
 ['Starship will be caught by Mechazilla.',none],
 ['Starship will be caught at the launch tower.',[lc,lc,null]],
 ['Starship RTLS. Super Heavy RTLS.',[lc,lc,lc]],
 ['Starship could land at LC-39A if the weather permits.',none],
 ['The booster will return to LC-39A or land offshore.',none],
 ['If conditions allow, Starship will return to the launch site.',none],
 ['The booster mimics a maneuver for future return to launch site missions.',none],
 ['Starship returned to integrated flight testing with its first launch from LC-39A.',none],
 ['Starship will not return to the launch site.',none],
 ['The booster was diverted offshore.',none],
 ['Super Heavy RTLS. Super Heavy diverted offshore.',none],
 ['Starship landing at LC-39A. Starship landing at Pad 2 at Starbase.',none],
 ['Starship at LC-39A launched to orbit. Booster returned to launch site.',[lc,null,lc]],
 ['Super Heavy will launch from LC-39A and return to Pad 1 at Starbase.',[lc,null,p1]],
 ['Super Heavy will return to the launch site while Starship will land at Pad 2, Starbase.',[lc,p2,lc]],
 ['The booster will return to the launch site in Texas.',none],
 ['The upper stage will return to the launch site.',[lc,lc,null]],
 ['The ship will land at Launch Complex 39A.',[lc,lc,null]],
 ['Starship will attempt to return to the launch site if approved.',none],
 ['Starship returns to Starbase.',[p2,p2,null],tx],
 ['Booster will land at Pad 3, Starbase.',[p2,null,null],tx],
 ['Starship landed in Texas.',[p2,null,null],tx],
 ['Starship RTLS.',[null,null,null],{...fl,launchSite:'Florida'}],
 ['Starship lifted off from Pad 2, Starbase.',[null,null,null],fl],
 ['Starship launched from Launch Complex 39A, Florida. Super Heavy RTLS.',[lc,null,lc],{link:slug}],
];
for(const [text,want,tile] of checks)assert.deepEqual(dest(get(text,tile)),want,text);
assert.deepEqual(dest(get('Starship might return to the launch site.',fl,{},[{label:'Ship RTLS'}])),none);
assert.deepEqual(dest(get('',fl,{},[{label:'Ship landing burn shutdown and catch'},{label:'Booster catch'}])),none);
assert.deepEqual(dest(get('',fl,{},[{label:'Ship landing at LC-39A'},{label:'Booster catch at Starbase Pad 2'}])),[lc,lc,p2]);
assert.deepEqual(dest(get('Super Heavy diverted to the Gulf.',fl,{},[{label:'Booster RTLS'}])),none);
assert.deepEqual(dest(get('Ship RTLS.',fl,{missionId:'starship-flight-16'})),none);
assert.deepEqual(dest(get('Ship RTLS.',fl,{correlationId:'WRONG'})),none);
assert.deepEqual(dest(get('Ship RTLS.',{...fl,link:'starship-flight-17x'})),[null,null,null]);
assert.deepEqual(dest(get('Ship RTLS.',{...fl,vehicle:'Falcon 9'})),[null,null,null]);
assert.deepEqual(dest(missionDetails(fl,{LaunchSite:'Starbase, Pad 2'},{})),[null,null,null]);
assert.deepEqual(dest(missionDetails(fl,{CorrelationId:'WRONG',LaunchSite:'Starbase, Pad 2'},{})),none);
assert.deepEqual(dest(missionDetails(fl,{LandingSites:[{VehicleName:'Super Heavy',Name:'RTLS'},{Name:'Starbase Pad 1'}]},{})),[lc,null,lc]);
assert.deepEqual(dest(get('',fl,{shipLandingSite:'Starbase Pad 1'})),[lc,p1,null]);
const elsewhere=get('Starship launched from LC-39A.',{...fl,launchSite:'SLC-37, Florida'});
assert.equal(elsewhere.launch,null);
assert.equal(elsewhere.launchSite,'SLC-37, Florida');
assert.equal(get('Starship launched from Space Launch Complex 37, Florida.',fl).launch,null);
assert.equal(get('Starship launched from Pad 2 at Starbase, Texas.',{link:slug}).launch.id,p2);
assert.equal(get('Starship launched from Kennedy Space Center.',{link:slug}).launch,null);
const fixture=get('Ship 45 flies with Booster 24. Launch azimuth: 94.6 degrees. Orbital inclination of 26.5°.',fl,{vehicleTrackerEnabled:false});
assert.deepEqual([fixture.shipId,fixture.boosterId,fixture.heading,fixture.inclination,fixture.trackerEnabled],['S45','B24',94.6,26.5,false]);
assert(Math.abs(fixture.launch.lon+80.60085)<.00015);
assert.equal(get('Ship 42 flew with S43.').shipId,null);
assert.equal(get('The booster was first flown on Flight 16.').boosterId,null);
assert.equal(get('The reentry heading is 49°.').heading,null);
assert.equal(get('Launch heading 400 degrees. Inclination 183 degrees.').inclination,null);
assert.equal(get('Launch heading 400 degrees. Inclination 183 degrees.').heading,null);
const bad=get('Starship <b>launches</b>.<script>alert(5)</script>',fl,{title:'<a href="abc">Test</a>',webcasts:[{videoId:'javascript:doThing()'}]});
assert.equal(bad.title,'Test');
assert.equal(bad.description,'Starship launches.');
assert.equal(bad.webcastId,null);
assert.equal(missionDetails(fl,{TZeroLaunchDate:{Seconds:1780000012}}).launchUtc,1780000012);
assert.equal(missionDetails(fl,{TZeroPaused:true,TZeroLaunchDate:{Seconds:1780000012}}).launchUtc,null);
assert.equal(missionDetails(fl,{TZeroStale:true,TZeroLaunchDate:{Seconds:1780000012}}).launchUtc,null);
assert.equal(missionDetails(fl,{}).launchUtc,null);
assert.deepEqual(dest(missionDetails()),[null,null,null]);
console.log('Flight planning geometry, explicit RTLS, ambiguity, stage isolation, metadata and launch clock tests passed.');
