(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const issuers = {
    MU: ["美光科技", "MU", "https://investors.micron.com/news/default.aspx"],
    NVDA: ["英伟达", "NVDA", "https://nvidianews.nvidia.com/"],
    SK: ["SK 海力士", "000660.KS", "https://news.skhynix.com/en/"],
    AMD: ["超威半导体", "AMD", "https://ir.amd.com/news-events/press-releases"],
    QCOM: ["高通", "QCOM", "https://investor.qualcomm.com/stock-info/dividend-and-share-repurchase-releases/default.aspx"]
  };
  const data = window.SEMIS?.buybacks;
  if (!data) {
    $("notice").textContent = "未能读取回购记录，请稍后刷新。";
    return;
  }
  const names = Object.keys(issuers);
  const histories = {};
  const fmt = new Intl.NumberFormat("zh-CN",{maximumFractionDigits:2});
  const unit = k => k === "SK" ? "万亿韩元" : "亿美元";
  const amount = (v,k) => v == null ? null : v / (k === "SK" ? 1e6 : 100);
  const number = v => v == null ? "—" : fmt.format(v);
  const money = (v,k) => number(amount(v,k));
  const fy = key => "FY" + key.slice(2,4) + " " + key.slice(-2);
  const escape = text => String(text).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
  const source = (url,label) => /^https:\/\//.test(url)
    ? `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(label)} ↗</a>` : "—";
  const dateBJT = s => new Date(Date.parse(s) + 8*3600e3).toISOString().slice(0,10);
  const ago = (q,n) => {
    const i = Number(q.slice(0,4))*4 + Number(q.at(-1)) - 1 - n;
    return Math.floor(i/4) + "Q" + (i%4 + 1);
  };
  function sum(rows,key,field,count) {
    let total = 0;
    for (let i=0; i<count; i++) {
      const value = rows[ago(key,i)]?.[field];
      if (!Number.isFinite(value)) return null;
      total += value;
    }
    return total;
  }
  const change = (a,b) => a == null || !(b>0) ? null : (a/b-1)*100;
  function pct(v) {
    if (v == null) return "—";
    return (v>0 ? "+" : "") + v.toFixed(1) + "%";
  }
  const issues = [], checks = [];
  for (const k of names) {
    const item = data[k] || {}, rows = item.rows || {};
    histories[k] = Object.keys(rows).sort().map(key => ({
      ...rows[key], key, ttm:sum(rows,key,"buy",4), tax4:sum(rows,key,"tax",4),
      yoy:change(rows[key].buy,rows[ago(key,4)]?.buy),
      yoy4:change(sum(rows,key,"buy",4),sum(rows,ago(key,4),"buy",4))
    }));
    if (item.checked) checks.push(item.checked);
    const failed = item.failed || [];
    if (!histories[k].length) issues.push(issuers[k][0] + "暂无财报数据");
    else if (failed.length) issues.push(issuers[k][0] + failed.join("、") + "未更新，保留上次记录");
    else if (Date.now() - Date.parse(item.checked) > 5*86400000) issues.push(issuers[k][0] + "已超过 5 天未检查");
  }
  if (!checks.length || !names.some(k => histories[k].length)) {
    $("notice").textContent = "暂时没有可用的回购数据。";
    return;
  }
  $("asof").textContent = dateBJT(checks.sort().at(-1));
  $("notice").hidden = !issues.length;
  $("notice").textContent = issues.join("　");
  $("dashboard").hidden = false;
  const fromHash = () => names.find(k => histories[k].length && k === location.hash.slice(1).toUpperCase());
  let selected = fromHash() || names.find(k => histories[k].length);
  let period = 1, range = 8, view = "peers", showTax = false;
  const chart = window.echarts?.init($("chart"));
  if (chart) new ResizeObserver(() => chart.resize()).observe($("chart"));
  else $("chart").textContent = "图表未加载，可在下方查看逐季明细。";
  // Each entry is a dated disclosure in millions of the issuer's currency.
  // Supplement the quarterly feeds with post-quarter disclosures and more precise filing tables.
  const skReport = "https://news.skhynix.com/en/q3-2026-business-results/";
  const muAnnual = "https://www.sec.gov/Archives/edgar/data/723125/000072312526000023/mu-20260903.htm";
  const muCall = "https://s25.q4cdn.com/621799436/files/doc_financials/2027/q1/Q1FY27-Prepared-Remarks.pdf#page=9";
  const skCompletion = "https://www.yna.co.kr/view/AKR20261217158400003";
  const disclosures = {
    MU: [
      {date:"2026-12-17",value:52000,url:muCall,note:"美光在业绩会上披露，截至当日收盘尚余约 520 亿美元，已包含当日新增的 360 亿美元。"},
      {date:"2026-09-03",value:2160,url:muAnnual,note:"2018 年回购计划在 2026 财年末的剩余额度。"}
    ],
    SK: [
      {date:"2026-12-16",value:0,url:skCompletion,plan:"第二轮",note:"第二轮已完成，约 10 万亿韩元用于注销，其余用于员工激励。按已公布的用途，距年度至少 60 万亿韩元的回购注销目标还差约 10 万亿韩元。"}
    ],
    AMD: [
      {date:"2026-09-26",value:9200,url:"https://ir.amd.com/financial-information/sec-filings/content/0000002488-26-000191/amd-20260926.htm",note:"公司在三季报中披露，140 亿美元的回购计划尚余约 92 亿美元。"}
    ],
    QCOM: [
      {date:"2026-09-27",value:19551,url:"https://www.sec.gov/Archives/edgar/data/804328/000080432826000128/qcom-20260927.htm",note:"取自年报第 5 项回购明细表。原计划已用完，余额来自 3 月新批的 200 亿美元计划。"}
    ]
  };
  const balances = {}, latest = {};
  for (const k of names) {
    const entries = new Map();
    for (const r of histories[k]) {
      if (Number.isFinite(r.balance) && r.balance >= 0) {
        entries.set(r.end, {date:r.end, value:r.balance, url:r.balanceUrl || r.url,
          note:`截至 ${fy(r.key)} 季末可用于后续回购的额度。`});
      }
    }
    for (const entry of disclosures[k] || []) entries.set(entry.date,entry);
    balances[k] = entries;
    latest[k] = [...entries.values()].sort((a,b)=>b.date.localeCompare(a.date))[0];
  }
  // Both the authorization balance and market cap are in millions of local currency.
  const caps = {};
  for (const k of names) {
    const cap = data[k]?.cap;
    if (cap?.currency === (k === "SK" ? "KRW" : "USD") && Number.isFinite(Date.parse(cap.asOf))) {
      caps[k] = cap;
    }
  }
  const validCap = v => Number.isFinite(v) && v > 0;
  function share(value, cap) {
    if (!Number.isFinite(value) || value < 0 || !validCap(cap)) return "—";
    const pct = 100 * value / cap;
    return pct > 0 && pct < .005 ? "<0.01%" : pct.toFixed(2)+"%";
  }
  const capTime = cap => new Date(Date.parse(cap.asOf) + 8*3600e3).toISOString().slice(0,16).replace("T"," ");
  function capDetail(k) {
    const cap = caps[k];
    if (!validCap(cap?.value)) return '<div class="capDetail">暂无可核实的市值</div>';
    return `<div class="capDetail"><span>总市值 <b>${money(cap.value,k)} ${unit(k)}</b></span>
      ${source(cap.url,capTime(cap)+" 北京时间")}</div>`;
  }
  function capCell(k,entry,atQuarterEnd=false) {
    const cap = caps[k];
    const value = atQuarterEnd ? cap?.quarters?.[entry?.date] : cap?.value;
    if (!entry || !validCap(value)) return "—";
    const label = atQuarterEnd ? entry.date : capTime(cap)+" 北京时间";
    return `<span class="capCell" title="${label} · 总市值 ${money(value,k)} ${unit(k)}">${source(cap.url,share(entry.value,value))}</span>`;
  }
  const usd = names.filter(k=>k!=="SK");
  const allUsd = usd.every(k=>latest[k]);
  const sameDate = usd.every(k=>validCap(caps[k]?.value) && caps[k].date && caps[k].date===caps.MU?.date);
  if (allUsd) {
    const total = usd.reduce((sum,k)=>sum+latest[k].value,0);
    const combined = sameDate ? share(total,usd.reduce((sum,k)=>sum+caps[k].value,0)) : "—";
    $("balanceTotal").innerHTML = `<span>四家美企合计约 <b>${money(total,"MU")} 亿美元</b></span><span>占合计市值 <b>${escape(combined)}</b></span>`;
  } else $("balanceTotal").textContent = "各公司按最近披露的余额列示";
  const times = Object.values(caps).map(capTime).sort();
  const span = times.length<2 || times[0]===times.at(-1) ? times[0] :
    times[0]+" – "+(times[0].slice(0,10)===times.at(-1).slice(0,10) ? times.at(-1).slice(11) : times.at(-1));
  $("capDates").innerHTML = `<span>日期为余额截至日</span><span>${span ? "市值快照（北京时间）"+span : "暂无市值快照"}</span>`;
  // Scale all five bars against the highest comparable disclosed balance / market cap.
  const proportions = names.map(k => validCap(caps[k]?.value) && latest[k] ? latest[k].value/caps[k].value : null);
  const maxShare = Math.max(...proportions);
  $("issuers").innerHTML = names.map((k,i) => {
    const entry = latest[k];
    return `<button data-value="${k}" ${histories[k].length ? "" : "disabled"}>
      <span class="issuerName"><strong>${issuers[k][0]}</strong><span class="ticker">${issuers[k][1]}</span>${entry?.plan ? `<span class="shortPlan">${entry.plan}已完成</span>` : ""}</span>
      <span class="available"><b>${money(entry?.value,k)}</b> ${unit(k)}</span>
      <span class="asAt">${entry?.plan ? `<span class="planName">${entry.plan} · </span>` : ''}${entry?.date || "尚无披露"}</span>
      <span class="capShare">占市值 <em>${escape(share(entry?.value,caps[k]?.value))}</em></span>
      <span class="capBar" aria-hidden="true" style="visibility:${proportions[i]==null?"hidden":"visible"}"><i style="width:${maxShare?100*proportions[i]/maxShare:0}%"></i></span></button>`;
  }).join("");

  const extra = {
    MU: [
      ["2026-12-17","季内已回购",19000,"12 月 9 日恢复回购后至 17 日收盘，已回购约 190 亿美元。",muCall],
      ["2026-10-08","获批额度",35160,"自 12 月 9 日起可用，包含原计划尚余的 21.6 亿美元。",muAnnual]
    ],
    AMD: [
      ["2025-05-14","新增授权",6000,"董事会批准新一轮股票回购。","https://ir.amd.com/news-events/press-releases/detail/1251/amd-announces-new-6-billion-share-repurchase-authorization"]
    ],
    QCOM: [
      ["2026-03-17","新增授权",20000,"董事会批准额外回购额度。","https://investor.qualcomm.com/news-events/press-releases/news-details/2026/Qualcomm-Increases-Quarterly-Cash-Dividend-and-Announces-New-20-Billion-Stock-Repurchase-Authorization/default.aspx"]
    ],
    SK: [
      ["2026-12-16","第二轮已回购",20007700,"据韩联社转述公司披露，10 月 29 日至 12 月 16 日累计买入 1,631 万余股。",skCompletion],
      ["2026-10-28","年度回购注销目标",60000000,"2026 年目标至少 60 万亿韩元，含 8 月批准的 40 万亿。",skReport],
      ["2026-10-28","新批回购",20000000,"其中 10 万亿拟注销，约 10 万亿用于员工激励。",skReport],
      ["2026-10-28","已完成回购",40000000,"公司确认 8 月计划已完成买入，拟全数注销。",skReport],
      ["2026-08-19","批准回购注销",40000000,"董事会批准回购并注销股份。","https://news.skhynix.com/en/share-buyback-and-retirement/"]
    ]
  };
  function events(k) {
    const list = [...(extra[k] || [])];
    for (const r of histories[k]) {
      if (r.increase != null) list.push([r.released,"新增授权",r.increase,
        k === "NVDA" && r.key === "2027Q3" ? "董事会于 2026 年 9 月批准，11 月财报披露。"
          : "本次新增可回购额度，实际支出以之后的财报为准。",r.url]);
    }
    for (const entry of balances[k].values()) {
      if (entry !== latest[k]) list.push([entry.date,"剩余授权",entry.value,entry.note,entry.url]);
    }
    for (const n of data[k].news || []) {
      if (n.increase != null && !list.some(e=>e[0]===n.date && e[1]==="新增授权" && e[2]===n.increase)) {
        list.push([n.date,"新增授权",n.increase,"来自公司回购授权公告。",n.url]);
      }
    }
    return list.sort((a,b) => b[0].localeCompare(a[0]));
  }
  function renderPlan(k,last) {
    const list = events(k);
    $("newsLink").href = issuers[k][2];
    const hero = latest[k];
    const later = hero && (last.end > hero.date || (data[k].news || []).some(n=>n.date>hero.date && n.increase!=null));
    $("highlight").innerHTML = hero ? `<div class="head"><b>${hero.plan || ""}剩余回购额度</b>${source(hero.url,hero.date)}</div>
      <div class="capMain"><div class="major">${money(hero.value,k)} <span>${unit(k)}</span></div>
        <div>占市值 <em>${escape(share(hero.value,caps[k]?.value))}</em></div></div>
      ${capDetail(k)}
      <p>${hero.note}</p>${later?'<p class="subsequent">此后有新披露，最新余额尚待确认。</p>':''}` : "暂无已核实的剩余回购额度";
    const news = (data[k].news || []).filter(n=>n.increase == null).map(n => ({
      date:n.date, content:`<li><time>${escape(n.date)}</time><div>${source(n.url,n.title)}</div></li>`
    }));
    if (k !== "SK") {
      list.push([last.end,fy(last.key)+" 回购支出",last.buy,
        last.tax == null ? "据公司现金流量表。" : `另有员工股权代扣 ${money(last.tax,k)} 亿美元，已剔除。`,last.url]);
    }
    const rows = list.map(([d,t,v,n,url]) => ({
      date:d, content:`<li><div class="head">${source(url,d)}<strong>${t}　${t.includes("目标")?"≥ ":""}${money(v,k)} ${unit(k)}</strong></div>
      <p>${n}</p></li>`
    })).concat(news).sort((a,b)=>b.date.localeCompare(a.date)).map(e=>e.content);
    $("timeline").innerHTML = `<ul>${rows.slice(0,3).join("")}</ul>` +
      (rows.length>3 ? `<details><summary>更早的披露（${rows.length-3}）</summary><ul>${rows.slice(3).join("")}</ul></details>` : "");
  }
  function draw() {
    const k = selected, all = histories[k], last = all.at(-1);
    const roll = period === 4, field = roll ? "ttm" : "buy", tax = roll ? "tax4" : "tax";
    const rows = all.slice(-range);
    const metric = roll ? "滚动四季回购" : "单季回购";
    const hasTax = rows.some(r => r[tax] != null);
    const enabled = hasTax && showTax;
    const valid = rows.some(r => r[field] != null);
    $("company").textContent = issuers[k][0] + " · " + unit(k);
    const figure = (label,value) => `<div><span>${label}</span><strong>${value}</strong></div>`;
    $("figures").innerHTML = figure(metric,money(last[field],k))
      + figure("较上年同期",pct(roll ? last.yoy4 : last.yoy))
      + figure(roll ? "最新单季" : "近四季合计",money(roll ? last.buy : last.ttm,k));
    $("legends").innerHTML = `<span class="key">${metric}</span>` + (hasTax ?
      `<button id="tax" class="key" aria-pressed="${enabled}">员工代扣</button>` : "");
    if (hasTax) $("tax").onclick = () => { showTax = !showTax; draw(); $("tax").focus({preventScroll:true}); };
    const values = f => rows.map(r => amount(r[f],k));
    const bars = (f,name,color) => ({
      name, type:"bar", data:values(f), barMaxWidth:34, barGap:"15%",
      itemStyle:{color,borderRadius:[4,4,0,0]}, emphasis:{focus:"series"},
      labelLayout:{hideOverlap:true},
      label:{show:rows.length<=8 && !enabled && valid, position:"top", color:"#344b74",fontSize:12,
        formatter:p => p.value == null ? "" : number(p.value)}
    });
    const series = [bars(field,metric,"#285bdb")];
    if (enabled) series.push(bars(tax,"员工代扣","#8da7bd"));
    const el = $("chart");
    el.setAttribute("aria-label",`${issuers[k][0]}${metric}，单位${unit(k)}，${rows[0].key} 至 ${last.key}，数值可查逐季明细`);
    chart?.setOption({
      animation:false,
      grid:{left:8,right:12,top:29,bottom:10,containLabel:true},
      tooltip:{trigger:"axis",confine:true,transitionDuration:0,axisPointer:{type:"shadow",shadowStyle:{color:"#4875e210"}},
        formatter:items => {
          if (!items.length) return "";
          const r = rows[items[0].dataIndex];
          return `<b>${fy(r.key)}</b>　${r.end}<br>${metric}　${money(r[field],k)} ${unit(k)}<br>同比　${pct(roll ? r.yoy4 : r.yoy)}`
            + (enabled ? `<br>员工代扣　${money(r[tax],k)} ${unit(k)}` : "");
        }},
      xAxis:{type:"category",data:rows.map(r => fy(r.key)),axisTick:{show:false},axisLine:{lineStyle:{color:"#d6dfec"}},
        axisLabel:{fontSize:11,margin:11,color:"#607590",showMaxLabel:true,hideOverlap:true,formatter:s=>s.replace(" ","\n")}},
      yAxis:{type:"value",min:0,splitNumber:4,
        axisLabel:{color:"#7486a0",fontSize:11,formatter:number},splitLine:{lineStyle:{color:"#e8eef6",type:"dashed"}},axisLine:{show:false}},
      graphic:!valid && !enabled ?
        [{type:"text",left:"center",top:"44%",style:{text:"所选区间未披露完整回购金额",fill:"#70839b",backgroundColor:"#fff",padding:6}}] :
        k==="SK" && rows.length>1 && rows.slice(0,-1).every(r=>r.buy==null) ?
        [{type:"text",left:"21%",top:"44%",style:{text:"此前各季未单列金额",fill:"#70839b",backgroundColor:"#fff",padding:6}}] : [],
      series
    },true);
    $("chartNote").innerHTML = `${source(last.url,fy(last.key)+(k==="SK" ? " 现金流" : " 财报"))}　截至 ${last.end}${k==="SK" ? " · 可能含员工激励" : " · 不含员工代扣"}`;
  }
  function renderTable() {
    const history = view === "history", k = selected;
    const cols = history ? ["财季","季末日期","单季回购","同比","滚动四季","员工代扣","来源","季末剩余额度","占季末市值"]
      : ["公司","季末日期","近八季回购","单季回购","同比","滚动四季","单位","剩余回购额度","占市值"];
    const lines = history ? [...histories[k]].reverse().filter(r=>r.buy!=null || r.tax!=null || balances[k].has(r.end)).map(r=>[
      fy(r.key),r.end,money(r.buy,k),pct(r.yoy),money(r.ttm,k),money(r.tax,k),source(r.url,"原文"),
      balances[k].has(r.end) ? source(balances[k].get(r.end).url,money(balances[k].get(r.end).value,k)) : "—",
      capCell(k,balances[k].get(r.end),true)
    ]) : names.filter(s=>histories[s].length).map(s=>{
      const rows = histories[s].slice(-8), last = rows.at(-1);
      const max = Math.max(1,...rows.map(r=>r.buy || 0));
      const bars = rows.map(r => `<i class="${r.buy==null ? "na" : ""}" title="${fy(r.key)}　${money(r.buy,s)}"
         style="height:${Math.max(2,Math.round(r.buy/max*28))}px"></i>`).join("");
      return [`<button data-company="${s}" aria-pressed="${k===s}">${issuers[s][0]}<small>${issuers[s][1]}</small></button>`,
        last.end,`<div class="mini">${bars}</div>`,money(last.buy,s),pct(last.yoy),money(last.ttm,s),unit(s),
        latest[s] ? `<b>${money(latest[s].value,s)}</b><small>${latest[s].plan || ""} ${source(latest[s].url,latest[s].date)}</small>` : "—",capCell(s,latest[s])];
    });
    $("tableTitle").textContent = history ? issuers[k][0]+" · "+unit(k) : "同业对照";
    $("numbers").innerHTML = `<table data-responsive-cards class="${view}"><thead><tr>${cols.map(c=>`<th>${c}</th>`).join("")}</tr></thead>
      <tbody>${lines.map(line=>`<tr>${line.map((v,i)=>`<td data-label="${cols[i]}">${v}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    $("tableNote").textContent = history ? "季末剩余额度与同一财季末的市值配对。点击额度或占比查看来源，— 表示缺少可核实数据。"
      : "回购支出按最新财季列示，剩余额度按各自截至日列示，占比按最近采集的市值计算。点击占比查看市值来源。";
  }
  function pressed(id,val) {
    for (const b of $(id).querySelectorAll("button")) b.setAttribute("aria-pressed",String(b.dataset.value===String(val)));
  }
  function render() {
    const canRoll = histories[selected].some(r=>r.ttm!=null);
    $("period").lastElementChild.disabled = !canRoll;
    if (!canRoll) period = 1;
    pressed("period",period);
    pressed("issuers",selected);
    draw();
    renderPlan(selected,histories[selected].at(-1));
    renderTable();
  }
  function select(k) {
    selected = k;
    history.replaceState(null,"","#"+k);
    render();
  }
  window.addEventListener("hashchange", () => {
    const k = fromHash();
    if (k && k !== selected) { selected = k; render(); }
  });
  for (const id of ["issuers","period","range","view"]) {
    $(id).onclick = e => {
      const value = e.target.closest("button")?.dataset.value;
      if (!value) return;
      pressed(id,value);
      if (id==="issuers") select(value);
      if (id==="period") { period=Number(value); draw(); }
      if (id==="range") { range=Number(value); draw(); }
      if (id==="view") { view=value; renderTable(); }
    };
  }
  $("numbers").onclick = e => {
    const k = e.target.closest("button")?.dataset.company;
    if (k) { select(k); $("issuers").scrollIntoView({block:"start"}); }
  };
  render();
})();
