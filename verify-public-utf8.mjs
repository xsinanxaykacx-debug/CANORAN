import fs from "node:fs";
const h=fs.readFileSync("public/index.html","utf8"),a=fs.readFileSync("public/app.js","utf8");
const bad=["Ã","Ä°","â€”","â€","Å\u009e","AÃœ"];
console.log("FILE_CHECK",JSON.stringify({htmlTurkish:h.includes("Yatay Arşiv")&&h.includes("Maçlar"),jsTurkish:a.includes("İY")&&a.includes("KURTARIŞ")&&a.includes("AÜ2.5"),htmlMojibake:bad.filter(x=>h.includes(x)),jsMojibake:bad.filter(x=>a.includes(x))}));
for(const [name,url,ok] of [["HTML","http://127.0.0.1:3000/","Yatay Arşiv"],["JS","http://127.0.0.1:3000/app.js","KURTARIŞ"]]){const r=await fetch(url),s=await r.text();console.log(name,r.status,r.headers.get("content-type"),"utf8="+s.includes(ok),"mojibake="+bad.some(x=>s.includes(x)))}
