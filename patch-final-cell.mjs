import {readFile,writeFile} from "node:fs/promises";
const base=new URL("../src/",import.meta.url);
const hu=new URL("collector/horizontalArchive.js",base);
let h=await readFile(hu,"utf8");
h=h.replace('away: { corners: 0, yellowCards: 0, redCards: 0, saves: 0, shotsOnTarget: 0, assists: 0 }',
'away: { corners: 0, yellowCards: 0, redCards: 0, saves: 0, shotsOnTarget: 0, assists: 0, fouls: 0 }');
await writeFile(hu,h,"utf8");
const ru=new URL("routes/matches.js",base);
let r=await readFile(ru,"utf8");
r=r.replace('"KORNER " + (point.state?.stats?.home?.corners ?? "-") + "-" + (point.state?.stats?.away?.corners ?? "-"),',
'"KORNER " + (point.state?.stats?.available?.corners ? (point.state?.stats?.home?.corners ?? 0) + "-" + (point.state?.stats?.away?.corners ?? 0) : "—"),');
r=r.replace('"KART " + (point.state?.stats?.home?.yellowCards ?? "-") + "/" + (point.state?.stats?.home?.redCards ?? "-") + "-" + (point.state?.stats?.away?.yellowCards ?? "-") + "/" + (point.state?.stats?.away?.redCards ?? "-"),',
'"KART " + (point.state?.stats?.available?.cards ? (point.state?.stats?.home?.yellowCards ?? 0) + "/" + (point.state?.stats?.home?.redCards ?? 0) + "-" + (point.state?.stats?.away?.yellowCards ?? 0) + "/" + (point.state?.stats?.away?.redCards ?? 0) : "—"),');
r=r.replace('"ASIST " + (point.state?.stats?.home?.assists ?? "-") + "-" + (point.state?.stats?.away?.assists ?? "-"),',
'"ASIST " + (point.state?.stats?.available?.assists ? (point.state?.stats?.home?.assists ?? 0) + "-" + (point.state?.stats?.away?.assists ?? 0) : "—"),');
r=r.replace('"FAUL " + (point.state?.stats?.home?.fouls ?? "-") + "-" + (point.state?.stats?.away?.fouls ?? "-"),',
'"FAUL " + (point.state?.stats?.available?.fouls ? (point.state?.stats?.home?.fouls ?? 0) + "-" + (point.state?.stats?.away?.fouls ?? 0) : "—"),');
r=r.replace('"KURTARIS " + (point.state?.stats?.home?.saves ?? "-") + "-" + (point.state?.stats?.away?.saves ?? "-")',
'"KURTARIS " + (point.state?.stats?.available?.saves ? (point.state?.stats?.home?.saves ?? 0) + "-" + (point.state?.stats?.away?.saves ?? 0) : "—")');
await writeFile(ru,r,"utf8");
console.log("Unavailable event stats now render as unknown, not false zero.");
