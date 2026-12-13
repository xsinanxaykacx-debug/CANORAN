const urls=[0,1].map(type=>`http://127.0.0.1:8000/iddaa-api?path=${encodeURIComponent("/sportsbook/events?st=1&type="+type+"&version=0")}`);
for(let type=0;type<=1;type++){
 const r=await fetch(urls[type]),j=await r.json(),es=j.data.events;
 const s=es.filter(e=>[1,2].includes(Number(e.s)));
 const withScore=Object.entries(j.data.sc||{});
 console.log(JSON.stringify({type,count:es.length,liveByEventS:s.length,liveExamples:s.slice(0,5).map(e=>({id:e.i,s:e.s,m:e.m?.length,score:j.data.sc?.[e.i]})),scoreCount:withScore.length,scoreExamples:withScore.slice(0,5)}));
}
