// Approximate mount centers shared by the mission API and the flight console.
// Starbase 1: FAA PEA. Starbase 2: recorded launch GPS. LC-39A: Starship
// trench and gantry (OpenStreetMap ways 1445875982 and 1591808532–39).
const LaunchPads=(()=>{
 const sites={
  'starbase-1':{id:'starbase-1',name:'Starbase Pad 1',lat:25.99615,lon:-97.15445},
  'starbase-2':{id:'starbase-2',name:'Starbase Pad 2',lat:25.99683,lon:-97.158038},
  'lc-39a':{id:'lc-39a',name:'LC-39A',lat:28.60828,lon:-80.60085}
 };
 // Completed missions only. The first launch from Pad 2 was Flight 12.
 // https://www.spacex.com/updates/starship-testing-may-2026
 function historical(n){
  if(!Number.isInteger(n)||n<1||n>16)return null;
  return sites[n<=11?'starbase-1':'starbase-2'];
 }
 return {sites,historical};
})();
