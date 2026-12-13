const r=await fetch("http://127.0.0.1:3000/api/matches/3464665/odds?limit=5");
const d=await r.json();
const snapshots=d.snapshots||[];
console.log(JSON.stringify({httpStatus:r.status,ok:d.ok,count:d.count,latestMarketCount:snapshots.at(-1)?.odds?.length??null,latestMarketOutcomes:snapshots.at(-1)?.odds?.map(m=>(m.o||[]).length)??[]},null,2));