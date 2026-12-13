
const $=s=>document.querySelector(s),S={filter:"live",q:"",matches:[],timelineEvents:[],showTechnical:false};const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));const fmt=v=>Number(v||0).toLocaleString("tr-TR");async function api(p,timeoutMs=45000){const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),timeoutMs);try{const r=await fetch(p,{signal:controller.signal});if(!r.ok)throw Error("HTTP "+r.status);return await r.json()}catch(e){if(e.name==="AbortError")throw Error("İstek 45 saniyede yanıtlanmadı. API veya arşiv sorgusu kontrol edilmeli.");throw e}finally{clearTimeout(timer)}}
function getMarkets(a){return(Array.isArray(a)?a:[]).map(m=>{let o=m.o||[],n=o.map(x=>x.n);let l=n.includes("Alt")&&n.includes("Üst")?"Alt/Üst":n.includes("Var")&&n.includes("Yok")?"KG":n.includes("1")&&n.includes("2")?"Maç Sonucu":"Oran";return{label:l+(m.sov?" · "+m.sov:""),o:o}})}
function draw(){let h=$("#matchList");if(!S.matches.length){h.innerHTML='<div class="empty">Bu filtreye uygun maç bulunamadı.</div>';return}h.innerHTML=S.matches.map(m=>{let mk=getMarkets(m.odds);return '<article class="match-card" data-id="'+esc(m.id)+'"><div><div class="league">'+esc(m.competitionName||("Lig "+(m.competition??"—")))+'</div><div class="teams">'+esc(m.home)+'<br>'+esc(m.away)+'</div></div><div class="middle"><div class="live-label">'+((["1","2"].includes(String(m.status))?"● CANLI":m.status==="0"?"BAŞLAMADI":"TAMAMLANDI"))+'</div><div class="minute">'+(["1","2"].includes(String(m.status))&&m.minute!=null?esc(m.minute)+"′":"—")+'</div><div class="placeholder">Skor: '+esc(m.score||"—")+'</div></div><div class="markets">'+(mk.length?mk.map(x=>'<div class="market"><label>'+esc(x.label)+'</label>'+x.o.map(o=>'<span>'+esc(o.n)+' <em>'+esc(o.odd)+'</em></span>').join("")+'</div>').join(""):'<small class="placeholder">Oran verisi yok</small>')+'</div><div class="arrow">DETAY ↗</div></article>'}).join("");h.querySelectorAll(".match-card").forEach(x=>x.onclick=()=>openMatch(x.dataset.id))}
async function matches() {
  if (S.filter === "archive") return;

  // API tarafındaki üst limit 200. Tüm kayıtları sayfalayarak al.
  const pageSize = 200;
  const params = new URLSearchParams({ limit: String(pageSize) });

  if (S.filter === "live") params.set("live", "1");
  if (S.q) params.set("q", S.q);

  let offset = 0;
  let total = 0;
  const rows = [];

  do {
    params.set("offset", String(offset));
    const data = await api("/api/matches?" + params.toString());
    const page = Array.isArray(data.matches) ? data.matches : [];

    if (offset === 0) total = Number(data.total) || page.length;
    if (!page.length) break;

    rows.push(...page);
    offset += page.length;
  } while (rows.length < total);

  S.matches = S.filter === "live"
    ? rows.filter(match => ["1", "2"].includes(String(match.status)))
    : rows;

  draw();
  $("#listMeta").textContent =
    total + " kayıt · " + S.matches.length + " gösteriliyor";
  $("#listTitle").textContent =
    S.filter === "live" ? "Canlı karşılaşmalar" : "Tüm karşılaşmalar";
  $("#updatedAt").textContent =
    "Son güncelleme " + new Date().toLocaleTimeString("tr-TR");
}
async function stats(){let d=await api("/api/stats");$("#totalMatches").textContent=fmt(d.counts.matches);$("#liveMatches").textContent=fmt(d.counts.liveMatches);$("#liveTabCount").textContent=fmt(d.counts.liveMatches);$("#recentEvents").textContent=fmt(d.last10Minutes.events);$("#eventMatches").textContent=fmt(d.last10Minutes.eventMatches)+" maçta";$("#recentOdds").textContent=fmt(d.last10Minutes.oddsSnapshots);$("#oddsMatches").textContent=fmt(d.last10Minutes.oddsMatches)+" maçta"}
async function refresh(){try{if(S.filter==="archive"){await Promise.all([loadArchive(),stats()]);}else{await Promise.all([matches(),stats()]);}$(".system-state i").textContent="● API BAĞLI"}catch(e){$(".system-state i").textContent="API HATASI";$("#matchList").innerHTML='<div class="empty">API bağlantısı kurulamadı. Sunucuyu kontrol et.</div>';console.error(e)}}
async function openMatch(id){let m=S.matches.find(x=>String(x.id)===String(id));if(!m)return;$("#modalTitle").textContent=m.home+" — "+m.away;$("#modalSub").textContent="Maç ID: "+m.id+" · BRI: "+(m.bri||"—");$("#homeName").textContent=m.home;$("#awayName").textContent=m.away;$("#matchMinute").textContent=["1","2"].includes(String(m.status))&&m.minute!=null?m.minute+"′":"—";const scoreParts=String(m.score||"").match(/^(\d+)\s*[-:]\s*(\d+)$/);const scoreNodes=document.querySelectorAll(".score-value");if(scoreNodes.length===2){scoreNodes[0].textContent=scoreParts?scoreParts[1]:"—";scoreNodes[1].textContent=scoreParts?scoreParts[2]:"—";}$("#modal").classList.remove("hidden");$("#timelineContent").innerHTML="Yükleniyor...";$("#oddsContent").innerHTML="Yükleniyor...";try{let [t,o]=await Promise.all([api("/api/matches/"+encodeURIComponent(id)+"/timeline?limit=500"),api("/api/matches/"+encodeURIComponent(id)+"/odds?limit=500")]);S.timelineEvents=t.events||[];timeline(S.timelineEvents);odds(o.snapshots||[])}catch(e){$("#timelineContent").textContent="Olaylar alınamadı: "+e.message}}
function isTechnicalEvent(e){const v=[e.type,e.name].filter(Boolean).join(" ").toLocaleLowerCase("en-US").replace(/[_-]+/g," ");return /matchsituation|pitch coordinates?|coordinates?|player position|ball position|tracking data|(?:^|\\s)formation(?:\\s|$)/i.test(v)}function timeline(a){let h=$("#timelineContent"),all=Array.isArray(a)?a:[],hidden=all.filter(isTechnicalEvent).length,shown=S.showTechnical?all:all.filter(e=>!isTechnicalEvent(e));$("#timelineMeta").textContent=shown.length+" olay gösteriliyor · "+hidden+" teknik olay "+(S.showTechnical?"dahil":"gizli");h.innerHTML=shown.length?shown.map(e=>'<div class="event-row"><div class="event-minute">'+(e.minute!=null?esc(e.minute)+"′":"—")+'</div><div><div class="event-name">'+esc(e.name||e.type||"Olay")+'</div><div class="event-meta">'+[e.team,e.player,e.period].filter(Boolean).map(esc).join(" · ")+'</div></div></div>').join(""):'<div class="empty">'+(all.length?"Filtreye uygun olay yok. Teknik olayları görmek için üstteki seçeneği açın.":"Kaydedilmiş olay bulunmuyor.")+'</div>'}
function odds(a){let h=$("#oddsContent");const rows=Array.isArray(a)?a:[];h.innerHTML=rows.length?rows.slice().reverse().map(s=>{const markets=(s.odds||[]).map(m=>{const values=(m.o||[]).map(x=>esc(x.n)+" <b>"+esc(x.odd)+"</b>").join(" <span>·</span> ");return values?'<div class="odds-market"><small>'+esc(m.n||m.name||m.sov||"Piyasa")+'</small><div>'+values+'</div></div>':""}).filter(Boolean).join("");return '<div class="odds-row"><div><strong>'+(markets||esc("Oran kaydı"))+'</strong><div class="odds-time">Oran görüntüsü</div></div><small class="odds-time">'+(s.captured_at?new Date(s.captured_at).toLocaleString("tr-TR"):"Zaman yok")+'</small></div>'}).join(""):'<div class="empty">Oran geçmişi bulunmuyor.</div>'}

const A={rows:[],columns:[],q:"",limit:50,loading:false,requestId:0};
function archiveTimeKey(point){const d=new Date(point.capturedAt);if(Number.isNaN(d.getTime()))return "";const p=n=>String(n).padStart(2,"0");return d.getFullYear()+"-"+p(d.getMonth()+1)+"-"+p(d.getDate())+"T"+p(d.getHours())+":"+p(d.getMinutes())+":"+p(d.getSeconds())}
function archiveTimeLabel(key){const d=new Date(key);if(Number.isNaN(d.getTime()))return key;const minute=key.slice(0,16),duplicates=A.columns.filter(x=>x.slice(0,16)===minute).length;return new Intl.DateTimeFormat("tr-TR",{hour:"2-digit",minute:"2-digit",...(duplicates>1?{second:"2-digit"}:{})}).format(d)}
function archiveCell(point){if(!point)return "";const o=point.odds||{};const s=point.stats||{};const h=s.home||{},a=s.away||{},av=s.available||{};const val=(x)=>x==null?"—":String(x).replace(".",",");const pair=(x,y)=>val(x)+"-"+val(y);const chunks=["MS "+(o.ms||[]).map(val).join("-"),"İY "+(o.iy||[]).map(val).join("-"),"AÜ2.5 "+(o.au25||[]).map(val).join("-"),"KG "+(o.kg||[]).map(val).join("-")];if(av.corners)chunks.push("KORNER "+pair(h.corners,a.corners));if(av.cards)chunks.push("KART "+(h.yellowCards||0)+"/"+(h.redCards||0)+"-"+(a.yellowCards||0)+"/"+(a.redCards||0));if(av.assists)chunks.push("ASİST "+pair(h.assists,a.assists));if(av.fouls)chunks.push("FAUL "+pair(h.fouls,a.fouls));if(av.saves)chunks.push("KURTARIŞ "+pair(h.saves,a.saves));return chunks.join(" · ")}
function archiveFilteredRows(){const q=A.q.toLocaleLowerCase("tr-TR");return A.rows.filter(r=>!q||[r.home,r.away,r.league].some(x=>String(x||"").toLocaleLowerCase("tr-TR").includes(q)))}
function drawArchive(){const wrap=$("#archiveTableWrap"),rows=archiveFilteredRows();const columns=A.columns;if(!rows.length){wrap.innerHTML='<div class="empty">Ar\u015Fiv kayd\u0131 bulunamad\u0131.</div>';return}let html='<table class="archive-table"><thead><tr><th class="fixed c-date">TAR\u0130H</th><th class="fixed c-time">SAAT</th><th class="fixed c-league">L\u0130G</th><th class="fixed c-home">EV SAH\u0130B\u0130</th><th class="fixed c-away">DEPLASMAN</th><th class="fixed c-score">SKOR</th>'+columns.map(k=>'<th class="time-col" title="'+esc(k)+'">'+esc(archiveTimeLabel(k))+'</th>').join("")+'</tr></thead><tbody>';for(const r of rows){const points=new Map();for(const p of r.timeline||[]){const k=archiveTimeKey(p);if(k)points.set(k,p)}const latestScore=[...(r.timeline||[])].reverse().find(p=>p.score)?.score||"\u2014";html+='<tr><td class="fixed c-date">'+esc(r.date||"\u2014")+'</td><td class="fixed c-time">'+esc(r.startTime||"\u2014")+'</td><td class="fixed c-league" title="'+esc(r.league||"")+'">'+esc(r.league||"\u2014")+'</td><td class="fixed c-home">'+esc(r.home||"\u2014")+'</td><td class="fixed c-away">'+esc(r.away||"\u2014")+'</td><td class="fixed c-score">'+esc(latestScore)+'</td>'+columns.map(k=>{const p=points.get(k);return '<td class="archive-value '+(p?.phase==="live"?"is-live":"")+'" title="'+esc(p?archiveCell(p):"")+'">'+(p?esc(archiveCell(p)):'<span class="blank">\u2014</span>')+'</td>'}).join("")+'</tr>'}html+='</tbody></table>';wrap.innerHTML=html;$("#archiveMeta").textContent=rows.length+" ma\u00E7 \u00B7 "+columns.length+" zaman s\u00FCtunu \u00B7 "+rows.reduce((n,r)=>n+(r.timeline||[]).length,0)+" de\u011Fi\u015Fim noktas\u0131"}
async function loadArchive(){
  if(A.loading)return;
  A.loading=true;
  if(!A.rows.length)$("#archiveTableWrap").innerHTML='<div class="loading">Yatay arşiv yükleniyor...</div>';
  try{
    const d=await api("/api/matches/archive/horizontal?limit="+A.limit,45000);
    if(!d||!Array.isArray(d.rows))throw Error("API yanıtında rows dizisi bulunamadı.");
    // Maç satırını yalnızca canlı faz kaydı varsa göster.
    // Faz ayrımı backend sorgusunda yapılmalı; burada timeline verisini değiştirmiyoruz.
    A.rows=d.rows.filter(r=>(r.timeline||[]).some(p=>String(p.phase||"").toLowerCase()==="live"));
    const set=new Set();
    for(const r of A.rows)for(const p of r.timeline||[]){const k=archiveTimeKey(p);if(k)set.add(k)}
    A.columns=[...set].sort();
    drawArchive();
  }catch(e){
    $("#archiveTableWrap").innerHTML='<div class="empty">Yatay arşiv yüklenemedi: '+esc(e.message)+'<br><button id="archiveRetry" class="btn">Tekrar dene</button></div>';
    $("#archiveRetry").onclick=()=>loadArchive();
    console.error("[YATAY ARŞİV]",e);
  }finally{A.loading=false}
}
function exportArchiveCsv(){const rows=archiveFilteredRows(),cols=A.columns;const matrix=[["Tarih","Saat","Lig","Ev sahibi","Deplasman","Skor",...cols.map(archiveTimeLabel)]];for(const r of rows){const points=new Map((r.timeline||[]).map(p=>[archiveTimeKey(p),p]));matrix.push([r.date||"",r.startTime||"",r.league||"",r.home||"",r.away||"",[...((r.timeline||[]).slice().reverse())].find(p=>p.score)?.score||"",...cols.map(k=>archiveCell(points.get(k)))])}const csv="\uFEFF"+matrix.map(row=>row.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(";")).join("\r\n");const blob=new Blob([csv],{type:"text/csv;charset=utf-8"}),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="CANLIORANARSIVI_Yatay_Arsiv_"+new Date().toISOString().slice(0,10)+".csv";a.click();URL.revokeObjectURL(url)}

function close(){ $("#modal").classList.add("hidden") }document.querySelectorAll(".tab").forEach(b=>b.onclick=()=>{document.querySelectorAll(".tab").forEach(x=>x.classList.remove("active"));b.classList.add("active");S.filter=b.dataset.filter;$("#matchList").classList.toggle("hidden",S.filter==="archive");$("#archiveSection").classList.toggle("hidden",S.filter!=="archive");$(".search-box").classList.toggle("hidden",S.filter==="archive");$("#listTitle").parentElement.parentElement.classList.toggle("hidden",S.filter==="archive");if(S.filter==="archive")loadArchive().catch(console.error);else matches().catch(console.error)});let timer;$("#searchInput").oninput=e=>{clearTimeout(timer);S.q=e.target.value.trim();timer=setTimeout(()=>matches().catch(console.error),250)};$("#showTechnicalEvents").onchange=e=>{S.showTechnical=e.target.checked;timeline(S.timelineEvents)};$("#refreshBtn").onclick=refresh;$("#archiveRefresh").onclick=loadArchive;$("#archiveCsv").onclick=exportArchiveCsv;$("#archiveLimit").onchange=e=>{A.limit=Number(e.target.value)||50;loadArchive()};$("#archiveSearch").oninput=e=>{A.q=e.target.value.trim();drawArchive()};$("#closeModal").onclick=close;$("#modal").onclick=e=>{if(e.target.dataset.close)close()};document.onkeydown=e=>{if(e.key==="Escape")close()};document.querySelectorAll(".detail-tab").forEach(b=>b.onclick=()=>{document.querySelectorAll(".detail-tab").forEach(x=>x.classList.remove("active"));b.classList.add("active");$("#timelinePanel").classList.toggle("hidden",b.dataset.panel!=="timelinePanel");$("#oddsPanel").classList.toggle("hidden",b.dataset.panel!=="oddsPanel")});setInterval(()=>$("#clock").textContent=new Date().toLocaleTimeString("tr-TR"),1000);refresh();setInterval(()=>{if($("#modal").classList.contains("hidden"))refresh()},15000);




