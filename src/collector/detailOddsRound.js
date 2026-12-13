import { chromium } from "playwright";
import { pool } from "../db/pool.js";

const TARGET_URL = "https://www.iddaa.com/program/canli/futbol";
const ROW_SELECTOR = '[data-comp="match-group-item"]';
const TEAM_SELECTOR = 'li[role="presentation"].cursor-pointer';

export const detailOddsState = {
  busy:false, rounds:0, lastAttempted:0, lastCaptured:0,
  lastMarkets:0, lastOutcomes:0, lastSaved:0, lastErrors:0,
  lastError:null, lastAt:null, lastDurationMs:0
};

function readBoundMatchId(row) {
  const key=Object.keys(row).find(k=>k.startsWith("__reactProps$"));
  const props=key?row[key]:null;
  if(!props)return null;
  const seen=new Set(),stack=[props];
  while(stack.length){
    const value=stack.pop();
    if(!value||typeof value!=="object"||seen.has(value))continue;
    seen.add(value);
    if(Array.isArray(value)){for(const item of value)stack.push(item);continue}
    const id=value.eventId??value.event?.i;
    if(id!=null&&/^[0-9]+$/.test(String(id)))return String(id);
    for(const name of Object.keys(value)){
      if(["_owner","return","child","sibling"].includes(name))continue;
      if(value[name]&&typeof value[name]==="object")stack.push(value[name]);
    }
  }
  return null;
}

export async function runDetailOddsRound(options={}) {
  if(detailOddsState.busy)return {ok:false,skipped:true,reason:"Zaten çalışıyor"};
  detailOddsState.busy=true;
  const started=Date.now();
  let browser,attempted=0,captured=0,marketsTotal=0,outcomesTotal=0,saved=0,errors=0;
  const failures=[];
  try {
    const db=await pool.query("SELECT id,bri,home,away FROM matches WHERE status='1' ORDER BY id");
    const targets=db.rows;
    if(!targets.length)return {ok:true,attempted:0,captured:0,saved:0,reason:"Aktif maç yok"};
    const targetIds=new Set(targets.map(x=>String(x.id)));
    const maxMatches=Math.min(Math.max(Number(options.maxMatches)||targets.length,1),100);
    browser=await chromium.launch({
      headless:process.env.DETAIL_ODDS_HEADLESS==="1",
      args:process.env.DETAIL_ODDS_HEADLESS==="1"?[]:["--window-position=-32000,-32000","--window-size=1440,1000"]
    });
    const context=await browser.newContext({
      locale:"tr-TR",timezoneId:"Europe/Istanbul",viewport:{width:1440,height:1000},
      userAgent:"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36"
    });
    const page=await context.newPage();
    await page.addInitScript(()=>{
      Object.defineProperty(navigator,"webdriver",{get:()=>undefined});
      Object.defineProperty(navigator,"languages",{get:()=>["tr-TR","tr","en-US","en"]});
      window.chrome=window.chrome||{runtime:{}};
    });
    await page.goto(TARGET_URL,{waitUntil:"domcontentloaded",timeout:60000});
    await page.waitForSelector(ROW_SELECTOR,{state:"visible",timeout:30000});
    await page.waitForTimeout(1200);
    const seen=new Set();

    while(attempted<maxMatches&&seen.size<targetIds.size){
      const rows=page.locator(ROW_SELECTOR),count=await rows.count();
      let target=null;
      for(let i=0;i<count;i++){
        const row=rows.nth(i);
        const id=await row.evaluate(readBoundMatchId).catch(()=>null);
        if(!id||!targetIds.has(id)||seen.has(id))continue;
        const team=row.locator(TEAM_SELECTOR).first();
        if(await team.count()) {target={id,team};break}
      }
      if(!target){
        const moved=await page.evaluate(()=>{
          const e=document.scrollingElement||document.documentElement,b=e.scrollTop;
          e.scrollTop=Math.min(b+Math.round(innerHeight*.75),e.scrollHeight);
          return {before:b,after:e.scrollTop}
        });
        if(moved.after<=moved.before)break;
        await page.waitForTimeout(500);
        continue;
      }

      seen.add(target.id);attempted++;
      const meta=targets.find(x=>String(x.id)===target.id);
      try{
        const responsePromise=page.waitForResponse(r=>{
          try{return new URL(r.url()).pathname==="/sportsbook/event/"+target.id&&r.status()===200}
          catch{return false}
        },{timeout:20000});
        await target.team.scrollIntoViewIfNeeded();
        await target.team.click({timeout:12000});
        const response=await responsePromise;
        const json=await response.json(),data=json?.data;
        if(json?.isSuccess!==true||!data||String(data.i)!==target.id||!Array.isArray(data.m))
          throw new Error("Detay market yanıtı beklenen şemada değil.");
        const odds=data.m;
        const outcomeCount=odds.reduce((n,m)=>n+(Array.isArray(m.o)?m.o.length:0),0);
        const capturedAt=new Date().toISOString();
        const key="detail|"+target.id+"|"+capturedAt;
        await pool.query(
          `INSERT INTO odds_snapshots (key,match_id,captured_at,odds,raw)
           VALUES ($1,$2,$3,$4::jsonb,$5::jsonb)
           ON CONFLICT (key) DO NOTHING`,
          [key,target.id,capturedAt,JSON.stringify(odds),JSON.stringify({
            source:"playwright:sportsbook/event",
            endpoint:new URL(response.url()).origin+new URL(response.url()).pathname,
            eventId:data.i,bri:Number(data.bri)||Number(meta?.bri)||null,
            marketCount:odds.length,outcomeCount,event:data
          })]
        );
        captured++;marketsTotal+=odds.length;outcomesTotal+=outcomeCount;saved++;
        console.log("[DETAIL ODDS] "+(meta?.home||target.id)+" - "+(meta?.away||"")+" | Market: "+odds.length+" | Seçenek: "+outcomeCount);
      }catch(error){
        errors++;failures.push({id:target.id,home:meta?.home,away:meta?.away,error:error.message});
        console.warn("[DETAIL ODDS HATA]",target.id,error.message);
      }
      await page.goto(TARGET_URL,{waitUntil:"domcontentloaded",timeout:60000});
      await page.waitForSelector(ROW_SELECTOR,{state:"visible",timeout:30000});
      await page.waitForTimeout(500);
    }

    const durationMs=Date.now()-started;
    const payload={attempted,captured,markets:marketsTotal,outcomes:outcomesTotal,saved,errors,failures,durationMs,source:"playwright:sportsbook/event"};
    await pool.query(
      "INSERT INTO polls (poll_type,started_at,completed_at,payload) VALUES ($1,$2,NOW(),$3::jsonb)",
      ["detail_odds",new Date(started).toISOString(),JSON.stringify(payload)]
    );
    detailOddsState.rounds++;
    Object.assign(detailOddsState,{
      lastAttempted:attempted,lastCaptured:captured,lastMarkets:marketsTotal,lastOutcomes:outcomesTotal,
      lastSaved:saved,lastErrors:errors,lastError:errors?failures.map(x=>x.error).join(" | "):null,
      lastAt:new Date().toISOString(),lastDurationMs:durationMs
    });
    console.log("[DETAIL ODDS TURU]",JSON.stringify(payload));
    return {ok:errors===0,...payload};
  }catch(error){
    detailOddsState.lastError=error.message;detailOddsState.lastErrors=errors+1;
    detailOddsState.lastDurationMs=Date.now()-started;
    console.error("[DETAIL ODDS TUR HATA]",error.message);
    return {ok:false,error:error.message,durationMs:detailOddsState.lastDurationMs};
  }finally{
    if(browser)await browser.close().catch(()=>{});
    detailOddsState.busy=false;
  }
}
