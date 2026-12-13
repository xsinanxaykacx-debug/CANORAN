import { chromium } from "playwright";

const TARGET_URL="https://www.iddaa.com/program/canli/futbol";
const browser=await chromium.launch({headless:process.env.SPORTRADAR_HEADLESS==="1",args:process.env.SPORTRADAR_HEADLESS==="1"?[]:["--window-position=-32000,-32000","--window-size=1440,1000"]});
const attempted=new Set(), results=[];
try {
 const context=await browser.newContext({locale:"tr-TR",timezoneId:"Europe/Istanbul",viewport:{width:1440,height:1000}});
 const page=await context.newPage();
 await page.goto(TARGET_URL,{waitUntil:"domcontentloaded",timeout:60000});
 await page.waitForLoadState("networkidle",{timeout:15000}).catch(()=>{}); await page.waitForTimeout(1500);
 const pageInfo=await page.evaluate(()=>({url:location.href,football:(document.body.innerText.match(/Futbol \(\d+\)/)||[])[0]||null,rows:document.querySelectorAll('[data-comp="match-group-item"]').length}));
 console.log("[PAGE_INFO]",JSON.stringify(pageInfo));

 while(results.length<3) {
   const rows=page.locator('[data-comp="match-group-item"]');
   const count=await rows.count();
   let target=null;
   for(let i=0;i<count;i++){
     const row=rows.nth(i), counter=row.locator("span.o_all__fRvUM").first();
     if(await counter.count()===0) continue;
     const info=await row.evaluate(el=>{
       const lines=(el.innerText||"").split(/\n+/).map(x=>x.trim()).filter(Boolean);
       return {lines:lines.slice(0,5),fingerprint:lines.length>=3?lines.slice(1,3).join("|").toLocaleLowerCase("tr-TR"):null,
         counter:el.querySelector("span.o_all__fRvUM")?.textContent?.trim()||null};
     });
     if(info.fingerprint&&!attempted.has(info.fingerprint)){target={row,counter,info,index:i};break;}
   }
   if(!target){console.log("[NO_NEW_ROW]",JSON.stringify({count,attempted:[...attempted]}));break;}

   console.log("[CLICK_START]",JSON.stringify({index:target.index,...target.info}));
   let success=false;
   try{
     const responsePromise=page.waitForResponse(res=>/match_timelinedelta\/\d+/i.test(res.url())&&res.status()===200,{timeout:12000});
     await target.counter.scrollIntoViewIfNeeded();
     await target.counter.click({timeout:10000});
     const response=await responsePromise;
     const u=new URL(response.url()), json=await response.json(), doc=json?.doc?.[0], events=doc?.data?.events;
     const detailUrl=page.url(), matchId=new URL(detailUrl).searchParams.get("d")||null;
     const item={fingerprint:target.info.fingerprint,matchId,bri:u.pathname.match(/match_timelinedelta\/(\d+)/i)?.[1]||null,
       status:response.status(),event:doc?.event||null,eventCount:Array.isArray(events)?events.length:null,detailUrl};
     results.push(item); attempted.add(target.info.fingerprint); success=true;
     console.log("[CLICK_OK]",JSON.stringify(item));
   }catch(e){
     const item={fingerprint:target.info.fingerprint,error:e.message.split("\\n")[0]};
     results.push(item); attempted.add(target.info.fingerprint); console.log("[CLICK_FAIL]",JSON.stringify(item));
   }
   if(success){
     await page.goBack({waitUntil:"domcontentloaded",timeout:30000});
     await page.waitForLoadState("networkidle",{timeout:10000}).catch(()=>{});
     await page.waitForSelector('[data-comp="match-group-item"]',{timeout:15000});
     await page.waitForTimeout(700);
     console.log("[RETURNED]",JSON.stringify({url:page.url(),rows:await page.locator('[data-comp="match-group-item"]').count()}));
   }
 }
 console.log("[SUMMARY]",JSON.stringify({pageInfo,attempted:attempted.size,results}));
}finally{await browser.close();}
