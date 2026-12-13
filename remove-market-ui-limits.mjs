import fs from "node:fs";
const file="public/app.js";
let s=fs.readFileSync(file,"utf8");
const changes=[
 ["(Array.isArray(a)?a:[]).slice(0,3).map","(Array.isArray(a)?a:[]).map"],
 ["o:o.slice(0,3)","o:o"],
 ["(s.odds||[]).slice(0,4).map","(s.odds||[]).map"]
];
for(const [a,b] of changes){
 const n=s.split(a).length-1;
 if(n!==1) throw new Error("Beklenen ifade tek kez bulunmalı: "+a+" (adet "+n+")");
 s=s.replace(a,b);
}
fs.copyFileSync(file,file+".bak-markets-"+Date.now());
fs.writeFileSync(file,s,"utf8");
console.log("OK: kart market limiti 3→yok; outcome limiti 3→yok; snapshot market limiti 4→yok.");
