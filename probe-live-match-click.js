import { chromium } from "playwright";
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({locale:"tr-TR",timezoneId:"Europe/Istanbul"});
const timeline=[];
page.on("request",req=>{const raw=req.url();if(/sportradar|timeline|T=exp=/i.test(raw)){try{const u=new URL(raw);timeline.push({host:u.hostname,path:u.pathname,hasT:u.searchParams.has("T"),tokenLength:(u.searchParams.get("T")||"").length});}catch{}}});
await page.goto("https://www.iddaa.com/program/canli/futbol",{waitUntil:"domcontentloaded",timeout:45000});
await page.waitForTimeout(5000);
const name="Calavera CF U19";
const loc=page.getByText(name,{exact:false}).first();
const count=await page.getByText(name,{exact:false}).count();
let ancestors=[];
if(count){ancestors=await loc.evaluate(el=>{const out=[];for(let n=el;n&&out.length<7;n=n.parentElement)out.push({tag:n.tagName,cls:typeof n.className==="string"?n.className:"",role:n.getAttribute("role"),text:(n.innerText||"").slice(0,180)});return out;});}
let clicked=false,clickError=null;
if(count){try{await loc.click({timeout:8000});clicked=true;}catch(e){clickError=e.message;}}
await page.waitForTimeout(12000);
console.log(JSON.stringify({name,count,ancestors,clicked,clickError,url:page.url(),timelineRequests:timeline},null,2));
await browser.close();
