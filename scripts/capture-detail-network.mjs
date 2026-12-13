import { chromium } from "playwright";
import fs from "node:fs";
const URL="https://www.iddaa.com/program/canli/futbol";
const browser=await chromium.launch({headless:false,args:["--window-position=-32000,-32000","--window-size=1440,1000"]});
const context=await browser.newContext({locale:"tr-TR",timezoneId:"Europe/Istanbul",viewport:{width:1440,height:1000},userAgent:"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36"});
const page=await context.newPage();
await page.addInitScript(()=>{Object.defineProperty(navigator,"webdriver",{get:()=>undefined});window.chrome=window.chrome||{runtime:{}}});
const records=[]; const pending=[];
function safeUrl(raw){try{const u=new URL(raw);for(const k of [...u.searchParams.keys()])if(/token|auth|key|signature|(^t$)/i.test(k))u.searchParams.set(k,"[REDACTED]");return u.origin+u.pathname+(u.search?"?"+u.searchParams.toString():"")}catch{return raw}}
page.on("request",req=>{records.push({kind:"request",url:safeUrl(req.url()),method:req.method(),resourceType:req.resourceType(),postData:(req.postData()||"").slice(0,500)});});
page.on("response",res=>{const job=(async()=>{const h=res.headers();const ct=h["content-type"]||"";let summary={kind:"response",url:safeUrl(res.url()),status:res.status(),contentType:ct,bytes:Number(h["content-length"]||0)};if(/json|text|javascript/i.test(ct)&&res.status()===200){try{const txt=await res.text();summary.bytes=txt.length;let obj;try{obj=JSON.parse(txt)}catch{};if(obj){const hits=[];const walk=(v,path="$",depth=0)=>{if(depth>7||!v||typeof v!=="object")return;if(Array.isArray(v)){if(v.length>=8)hits.push({path,length:v.length,firstKeys:v[0]&&typeof v[0]==="object"?Object.keys(v[0]).slice(0,25):[],sample:JSON.stringify(v[0]).slice(0,400)});for(let i=0;i<Math.min(v.length,5);i++)walk(v[i],path+"["+i+"]",depth+1)}else for(const [k,x] of Object.entries(v).slice(0,100))walk(x,path+"."+k,depth+1)};walk(obj);summary.jsonKeys=Object.keys(obj).slice(0,40);summary.largeArrays=hits;summary.textStart=hits.length?undefined:txt.slice(0,700)}}catch(e){summary.readError=e.message}}records.push(summary)})();pending.push(job);});
try{
 await page.goto(URL,{waitUntil:"domcontentloaded",timeout:60000});await page.waitForLoadState("networkidle",{timeout:15000}).catch(()=>{});await page.waitForSelector('[data-comp="match-group-item"]',{timeout:30000});
 await page.waitForTimeout(2000);
 const first=page.locator('[data-comp="match-group-item"]').first();
 const info=await first.innerText().catch(()=> "");
 console.log("FIRST ROW:",info.slice(0,300));
 await first.scrollIntoViewIfNeeded();await first.click({timeout:15000});
 await page.waitForTimeout(12000);
 await Promise.allSettled(pending);
 const result={clickedRow:info.slice(0,300),finalUrl:safeUrl(page.url()),records};
 fs.writeFileSync("detail-network-capture.json",JSON.stringify(result,null,2),"utf8");
 console.log("CAPTURED",JSON.stringify({requests:records.filter(x=>x.kind==="request").length,responses:records.filter(x=>x.kind==="response").length,finalUrl:safeUrl(page.url()),large:records.filter(x=>x.largeArrays?.length).map(x=>({url:x.url,arrays:x.largeArrays}))},null,2));
}catch(e){console.error("DIAG ERROR",e.stack);fs.writeFileSync("detail-network-capture.json",JSON.stringify({error:e.message,records},null,2))}
finally{await browser.close()}
