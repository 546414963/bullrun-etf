(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const d = window.SEMIS, local = window.SEMIS_LOCAL;
  if (!d || !window.echarts) {
    $("notice").textContent = "数据文件或图表未加载，请刷新页面。";
    return;
  }
  const names = {SOX:"费城半导体",NVDA:"英伟达",AMD:"超微半导体",TSM:"台积电",AVGO:"博通",MU:"美光"};
  const ticks = d.market.tickers, stocks = Object.keys(names).slice(1);
  const colors = ["#285bdb","#07866c","#d88223","#8055c3","#c24671"];
  const chips = ["H100","H200","B200","B300","MI300X"];
  const cloud = {MSFT:"微软", GOOGL:"谷歌", AMZN:"亚马逊", META:"Meta"};
  const entries = o => Object.entries(o).sort(([a],[b]) => a.localeCompare(b));
  const fmt = (n, digits=2) => Number.isFinite(n) ? n.toLocaleString("en-US", {minimumFractionDigits:digits,maximumFractionDigits:digits}) : "—";
  const percent = n => Number.isFinite(n) ? fmt(n,1)+"%" : "—";
  function signed(n,unit="%",digits=2) {
    if(!Number.isFinite(n))return "—";
    if(Math.abs(n)<0.5*10**-digits)n=0;
    return (n>0?"+":"")+fmt(n,digits)+unit;
  }
  const delta = (n,unit="%",digits=2) => `<b class="${Math.abs(n)<0.5*10**-digits?"":n>0?"up":n<0?"down":""}">${signed(n,unit,digits)}</b>`;
  const ratio = (x,y) => Number.isFinite(x) && y>0 ? (x/y-1)*100 : null;
  const sum = a => a.reduce((x,y)=>x+y,0);
  const dayPlus = (day,n) => new Date(Date.parse(day)+86400000*n).toISOString().slice(0,10);
  const kpis = rows => rows.map(([title,n])=>`<div><span>${title}</span><strong>${n}</strong></div>`).join("");
  const table = (heads,rows) => `<div class="tbl-scroll"><table><thead><tr>${heads.map(x=>`<th scope="col">${x}</th>`).join("")}</tr></thead>
    <tbody>${rows.map(r=>`<tr>${r.map((v,n)=>`<td data-heading="${heads[n]}">${v}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  const charts = new Map();
  const observer = new ResizeObserver(items=>items.forEach(({target})=>{
    const plot=charts.get(target.id);
    if(!plot || plot.getWidth()===target.clientWidth && plot.getHeight()===target.clientHeight)return;
    plot.resize();
    const option=plot.getOption(), n=option.xAxis[0].data.length;
    const small = target.clientWidth < 400;
    plot.setOption({grid:{top:option.legend[0].show?(small&&option.series.length>3?59:39):14},
      legend:{itemGap:small?10:19,textStyle:{fontSize:small?11:12}},
      xAxis:{axisLabel:{interval:interval(target.clientWidth,n)}}});
  }));
  function interval(width,n){
    return Math.max(0,Math.ceil(n/Math.max(2,Math.floor(width/90)))-1);
  }
  function chart(id, days, lines, options={}) {
    const el = $(id);
    if (!charts.has(id)) {
      charts.set(id,echarts.init(el));
      observer.observe(el);
    }
    const width = el.clientWidth, small = width < 400;
    const fmtX = s => s.includes("Q") ? s.slice(2) : s.slice(2).replaceAll("-","/");
    const {unit="",dec=2,spark=false,legend=lines.length>1} = options;
    charts.get(id).setOption({
      animation:false, color:colors, textStyle:{fontFamily:"Segoe UI, Microsoft YaHei, sans-serif"},
      grid:{left:2,right:9,top:legend?(small&&lines.length>3?59:39):14,bottom:8,containLabel:true},
      tooltip:{trigger:"axis",confine:true,renderMode:"richText",backgroundColor:"#fff",borderColor:"#dbe5f2",
        textStyle:{fontSize:12},axisPointer:{lineStyle:{color:"#8399b9",type:"dashed"}},
        valueFormatter:v=>Number.isFinite(v)?fmt(v,dec)+unit:"—"},
      legend:{show:legend,top:0,left:0,itemGap:small?10:19,itemWidth:15,itemHeight:4,icon:"roundRect",textStyle:{fontSize:small?11:12,color:"#465d7b"}},
      xAxis:{type:"category",data:days,boundaryGap:lines.some(l=>l.bar),axisLine:{onZero:false,lineStyle:{color:"#e0e8f0"}},
        axisTick:{show:false},axisLabel:{color:"#5c7089",fontSize:11,margin:10,formatter:fmtX,hideOverlap:true,
          interval:interval(width,days.length),showMinLabel:true,showMaxLabel:true,
          alignMinLabel:"left",alignMaxLabel:"right"}},
      yAxis:{type:"value",scale:!lines.some(l=>l.bar),splitNumber:spark?2:4,
        axisLabel:{fontSize:11,color:"#5c7089",formatter:v=>v.toLocaleString("en-US",{maximumFractionDigits:3})+unit},
        splitLine:{lineStyle:{color:"#e6ecf4",type:"dashed"}}},
      series:lines.map(({label,values,bar,color,dashed,fill},i)=>{
        const c=color||colors[i];
        return {name:label,type:bar?"bar":"line",data:values,showSymbol:false,barMaxWidth:19,
          itemStyle:{color:c,borderRadius:bar?2:0},lineStyle:{width:bar?0:spark?1.65:2.1,type:dashed?"dashed":"solid"},
          areaStyle:fill?{color:new echarts.graphic.LinearGradient(0,0,0,1,[{offset:0,color:c+"39"},{offset:1,color:c+"02"}]),origin:"start"}:undefined};
      })
    },true);
  }

  function control(id, items, initial, callback) {
    const box=$(id);
    box.setAttribute("role","group");
    box.innerHTML=items.map(([v,label])=>`<button type="button" data-key="${v}" aria-pressed="${v===initial}">${label}</button>`).join("");
    box.onclick=e=>{
      const b=e.target.closest("button");
      if (!b||b.getAttribute("aria-pressed")==="true") return;
      Array.from(box.children).forEach(c=>c.setAttribute("aria-pressed",String(c===b)));
      callback(items.find(([v])=>String(v)===b.dataset.key)[0]);
    };
  }

  const state={ticker:"SOX",term:63,horizon:20,gpu:"spot",weeks:26,cash:4,macro:"rates",pos:"net"};
  const eps=stocks.filter(k=>d.eps[k]);
  const comparable=eps.filter(k=>Number.isFinite(d.eps[k].month));
  const rising=comparable.filter(k=>d.eps[k].month>0);
  const epsSummary=comparable.length ? rising.length+" / "+comparable.length+" 家" : "—";
  function quote() {
    const {ticker:k,term}=state, current=ticks[k];
    const closes=local?.quotes?.date===d.market.date?local.quotes.close:null;
    $("priceTitle").textContent = names[k]+(k==="SOX"?"指数":"")+" · 区间表现";
    const days=d.market.days.slice(-term-1);
    const lines=[k,"NDX"].map((code,i)=>{
      const x=ticks[code].performance.slice(-days.length);
      return {label:i?"纳斯达克 100":k,values:x.map(y=>ratio(y,x[0])),dashed:!!i,fill:!i};
    });
    $("priceInfo").innerHTML=kpis([
      [closes?(k==="SOX"?"收盘点位":"收盘价 / 美元"):"区间涨跌", closes?fmt(closes[k]):delta(lines[0].values.at(-1))],
      ["20 日涨跌",delta(current.month)],["20 日超额",signed(current.relative,"")+" <small>百分点</small>"],["距近一年高点",signed(current.drawdown)]]);
    chart("priceChart",days,lines,{unit:"%"});
    $("priceText").textContent=`${days[0]} 至 ${days.at(-1)}，${k} ${signed(lines[0].values.at(-1))}，纳指 100 ${signed(lines[1].values.at(-1))}。近 252 个交易日收盘高点在 ${current.peak}。`;
    const e=d.eps[k];
    const direction=current.relative===0?"与纳指 100 持平":`${current.relative>0?"领先":"落后于"}纳指 100 ${fmt(Math.abs(current.relative))} 个百分点`;
    const thesis=k==="SOX" ? `下一财年盈利预期上调 ${epsSummary}。下次财报可重点看云厂商的经营现金流能否覆盖资本开支。` :
      e ? `${names[k]} 下一财年 EPS 预期近 30 天变化 ${signed(e.month)}。${current.month*e.month<0?"股价与盈利预期方向相反，下次财报需核对收入和毛利率指引。":"可对照下方同行修订幅度，判断变化是否出现在多家公司。"}` : "";
    $("priceText").insertAdjacentHTML("beforeend",`<p class="brief"><b>观察</b>　近 20 日 ${k} ${direction}。${thesis}</p>`);
    analogs();
  }
  function analogs() {
    const {ticker:k,horizon:h}=state, q=ticks[k];
    const {similar:s,base,cases,edge}=q.ahead[h];
    const context=`${k} 过去 20 日${q.month>=0?"持平或上涨":"下跌"}，${q.relative>=0?"未跑输":"跑输"}纳指 100`;
    if(!s||s.n<10){
      $("analogs").innerHTML=`<div class="context">${context}</div><p class="read">仅 ${s?.n||0} 个相似样本，少于 10 个，暂不展示分布。可尝试更短的观察期。</p>`;
      return;
    }
    const bound=Math.max(1,Math.abs(s.q1),Math.abs(s.q3))*1.17;
    const point=v=>50+v*50/bound;
    $("analogs").innerHTML=`<p class="context">${context}</p>
      <div class="forecast"><div><span>随后 ${h} 日收益中位数</span><strong>${signed(s.median)}</strong></div>
      <div><span>样本上涨占比</span><strong>${fmt(s.win,1)}%</strong></div></div>
      <div class="band" aria-hidden="true"><i style="left:${point(s.q1)}%;width:${point(s.q3)-point(s.q1)}%"></i><em style="left:50%"></em><b style="left:${point(s.median)}%"></b></div>
      <div class="limits"><span>25 分位　${signed(s.q1)}</span><span>75 分位　${signed(s.q3)}</span></div>
      <div class="baseline"><span>同期全部 ${base.n} 个样本</span><strong>中位数 ${signed(base.median)}</strong><span>上涨 ${fmt(base.win,1)}%</span></div>
      <p class="read">换用不同取样日，中位数相对全部样本的差值在 ${signed(edge[0],"")} 至 ${signed(edge[1],"")} 个百分点之间。${edge[0]<=0 && edge[1]>=0?"方向随取样日改变，无法确认稳定优势。":"历史差值方向一致，未来仍可能反转。"}${s.n<30?"样本少于 30 个，谨慎解读。":""}</p>
      <details><summary>查看 ${s.n} 个历史样本及统计口径</summary>
      <p class="note">从 ${d.market.date} 向前每 ${h} 个交易日取一次，按此前 20 日涨跌和相对强弱筛选。每组内收益窗口不重叠。另向前平移 0 至 ${h-1} 天，分别比较两组中位数，仅保留至少 10 个相似样本的取样日。最早行情为 ${d.market.from}。历史统计只用股价，样本上涨占比不能当作未来概率。</p>
      <div class="cases">${table(["观察日","结束日","收益"],cases.map(([a,b,v])=>[a,b,delta(v)]))}</div></details>`;
  }
  $("content").hidden=false;
  $("asof").textContent=d.market.date;
  const notices=[];
  if(d.failed.length) notices.push("部分来源未更新，保留上次数据 · "+d.failed.join("、"));
  if(Date.now()-Date.parse(d.market.date)>5*86400000) notices.push("最近收盘数据已超过 5 天，请检查更新时间。");
  $("notice").textContent=notices.join("　");
  $("notice").hidden=!notices.length;
  function sparkline(series) {
    const values=series.slice(-21);
    if(values.length<2 || !values.every(Number.isFinite))return "";
    const min=Math.min(...values), span=Math.max(...values)-min;
    const points=values.map((v,i)=>`${i*70/(values.length-1)},${span?22-20*(v-min)/span:12}`).join(" ");
    return `<svg viewBox="-1 0 72 24" aria-hidden="true"><title>近 20 个交易日走势</title><polyline fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" points="${points}"/></svg>`;
  }
  control("tickers",Object.entries(names).map(([k,n])=>[k,`<span class="row"><strong>${k}</strong><small>${n}</small></span><span class="row" title="日涨跌幅 · 近 20 个交易日走势">${delta(ticks[k].day)}${sparkline(ticks[k].performance)}</span>`]),"SOX",v=>{state.ticker=v;quote();rentStudy()});
  control("priceTerm",[[21,"1个月"],[63,"3个月"],[126,"6个月"],[252,"1年"],[755,"3年"]],63,v=>{state.term=v;quote()});
  control("horizon",[[5,"5日"],[20,"20日"],[60,"60日"]],20,v=>{state.horizon=v;analogs()});
  quote();

  const weeks=entries(d.gpu), gpuDate=weeks.at(-1)[0], prev=d.gpu[dayPlus(gpuDate,-28)]||{};
  const gpuNow=d.gpu[gpuDate];
  const gpuChange=(k,i)=>ratio(gpuNow[k]?.[i],prev[k]?.[i]);
  function gpu(){
    const sel=state.gpu;
    const w=weeks.slice(-state.weeks), i=sel==="year"?2:0;
    const pair=sel==="compare";
    $("gpuIntro").textContent=`截至 ${dayPlus(gpuDate,6)} 的完整周 · ${pair?"对比同一型号的按需与 12 个月预留报价":"供应商周度报价中位数"}`;
    const series=chips.map((k,n)=>({label:k,values:w.map(([,o])=>o[k]?.[i]??null),color:colors[n]}));
    chart("gpuChart",w.map(([day])=>dayPlus(day,6)),pair?[0,2].map((col,j)=>({
      label:state.chip+(j?" · 12 个月":" · 按需"),values:w.map(([,o])=>o[state.chip]?.[col]??null),dashed:!!j
    })):series);
    $("gpuTable").innerHTML=table(["型号","按需","年约","4 周变化","供应商"],chips.map((k,n)=>{
      const row=gpuNow[k]||[];
      return [`<span class="dot" style="background:${colors[n]}"></span>${k}`,fmt(row[0]),fmt(row[2]),delta(gpuChange(k,i)),fmt(row[i+1],0)];
    }));
    const latest=chips.map(k=>gpuChange(k,i)).filter(Number.isFinite);
    const falling=latest.filter(x=>x<0).length;
    $("gpuRead").textContent=`表中变化及家数按${i?"年约":"按需"}报价计算。${latest.length} 款可比型号中，${falling} 款较四周前降价。若出租率和租用卡时也同时回落，需求转弱的解释更有说服力。`;
    $("chipPick").hidden=!pair;
  }
  // Quote keys are Mondays. Leave Monday after a completed week for publication.
  // Use a single set of Tuesday boundaries so no forward return windows overlap.
  function rentStudy(){
    const k=state.ticker, dates=d.market.days, series=ticks[k].performance;
    const boundary=monday=>dates.findIndex(x=>x>=dayPlus(monday,8) && x<=dayPlus(monday,11));
    const grouped=chips.map(chip=>{
      const groups={rise:[],fall:[],flat:[],all:[]};
      for(const [day,prices] of weeks.slice(-53)){
        const change=ratio(prices[chip]?.[0],d.gpu[dayPlus(day,-28)]?.[chip]?.[0]);
        const a=boundary(day),b=boundary(dayPlus(day,7));
        if(change===null || a<0 || b<=a) continue;
        const ret=ratio(series[b],series[a]);
        groups[change>0?"rise":change<0?"fall":"flat"].push(ret);
        groups.all.push(ret);
      }
      return groups;
    });
    const median=xs=>{
      if(xs.length<10)return null;
      const a=[...xs].sort((x,y)=>x-y),i=Math.floor(a.length/2);
      return xs.length%2?a[i]:(a[i]+a[i-1])/2;
    };
    const cell=xs=>`${delta(median(xs))} <small>${xs.length} 次</small>`;
    $("rentIntro").textContent=`${names[k]}（${k}）· 随后约一周的收益中位数，最近 ${Math.min(53,weeks.length)} 个完整报价周内有结果的样本。`;
    $("rentTable").innerHTML=table(["型号","当前 4 周变化","租金上涨后","租金下跌后","持平后","全期基准"],
      chips.map((chip,n)=>{
        const g=grouped[n];
        return [chip,delta(gpuChange(chip,0)),cell(g.rise),cell(g.fall),cell(g.flat),cell(g.all)];
      }));
    $("rentTable").querySelector("table").setAttribute("data-responsive-cards","");
    $("rentStock").querySelectorAll("button").forEach(btn=>btn.setAttribute("aria-pressed",String(btn.dataset.key===k)));
  }
  control("rentStock",Object.keys(names).map(k=>[k,k]),state.ticker,k=>{
    $("tickers").querySelector(`[data-key="${k}"]`).click();
  });
  state.chip="B200";
  $("gpuChart").insertAdjacentHTML("beforebegin",'<div class="switch" id="chipPick" aria-label="比较租期的型号"></div>');
  control("chipPick",chips.map(k=>[k,k]),state.chip,v=>{state.chip=v;gpu()});
  control("gpuMode",[["spot","按需"],["year","12 个月年约"],["compare","长短租对比"]],"spot",v=>{state.gpu=v;gpu()});
  control("gpuTerm",[[13,"13周"],[26,"26周"],[0,"全部"]],26,v=>{state.weeks=v;gpu()});
  gpu();
  rentStudy();

  function usage(){
    const source='<a href="https://lium.io/stats">Lium (lium.io)</a>';
    if(!local?.lium){
      $("usage").innerHTML=`<p class="intro">核对成交需求　${source} 提供出租率、租用卡时和账单。<a href="https://lium.io/data-license">历史数据限内部研究</a>，可在来源页查看。</p>`;
      return;
    }
    const rows=entries(local.lium).slice(-28);
    if(rows.length!==28||dayPlus(rows[0][0],27)!==rows.at(-1)[0]){
      $("usage").innerHTML=`${source} 连续完整日不足 28 天，暂不比较。`;return;
    }
    const data=rows.map(([,v])=>v);
    const vals=[0,1,2].map(i=>data.map(r=>r[i]*(i===0?100:i===2 ? .0001 : 1)));
    const changes=vals.map((v,i)=>{
      const a=sum(v.slice(0,14)),b=sum(v.slice(14));
      return i?ratio(b,a):(b-a)/14;
    });
    const current=vals.map((v,i)=>sum(v.slice(14))/(i?1:14));
    const average=ratio(sum(vals[2].slice(14))/sum(vals[1].slice(14)),sum(vals[2].slice(0,14))/sum(vals[1].slice(0,14)));
    $("usage").innerHTML=`<div class="head"><h3>实际租用与账单 · 本地研究</h3><span>${rows.at(-1)[0]} UTC · 近 14 日对前 14 日</span></div>
      <div class="trio">${["日均出租率","租用卡时合计","账单合计"].map((s,i)=>`<div><div class="sub">${s} ${delta(changes[i],i?"%":" pp")}</div>
      <strong>${fmt(current[i],i===1?0:2)}${["%"," 卡时"," 万美元"][i]}</strong>
      <div class="spark" id="spark${i}"></div></div>`).join("")}</div>
      <div class="read">每卡时对应的账单金额变化 ${signed(average)}。账单包括存储等费用，机型组合也会影响结果。图中为每日值。</div>
      <div class="note">${source} · 仅代表该平台。出租率基于当前挂牌节点的可用卡时，历史值会随节点变化修订。</div>`;
    vals.forEach((values,i)=>chart("spark"+i,rows.map(r=>r[0]),[{label:["出租率","卡时","账单 / 万美元"][i],values,fill:true,color:colors[i]}],{spark:true,unit:i?"":"%",dec:i===1?0:2}));
  }
  usage();

  const weak=comparable.filter(k=>d.eps[k].month<=-5 && d.eps[k].breadth<0);
  const periods=[...new Set(eps.map(k=>d.eps[k].date))].sort();
  $("epsDate").textContent="下一财年 EPS · 采集于 "+periods.join(" / ");
  $("epsTable").innerHTML=table(["公司","目标财年","股价 20 日","EPS 7 日","EPS 30 日","EPS 90 日","修订广度",...(local?["EPS / 美元","上调 / 下调"]:[])],
    eps.map(k=>{
      const e=d.eps[k], snapshot=local?.eps?.[k], a=snapshot?.date===e.date && snapshot.year===e.year?snapshot.values:null;
      const row=[`<a href="https://finance.yahoo.com/quote/${k}/analysis/">${k}</a><small>${names[k]}${periods.length>1?" · "+e.date.slice(5):""}</small>`,e.year,delta(ticks[k].month),delta(e.week),delta(e.month),delta(e.quarter),delta(e.breadth,"%",1)];
      if(local) row.push(fmt(a?.[0]),fmt(a?.[4],0)+" / "+fmt(a?.[5],0));
      return row;
    }));
  $("epsTable").querySelector("table").setAttribute("data-responsive-cards","");
  const divergence=eps.filter(k=>ticks[k].month<0 && d.eps[k].month>0);
  $("epsRead").textContent=comparable.length ? `${comparable.length} 家可比公司中有 ${rising.length} 家的下一财年 EPS 预期在 30 天内上调。${divergence.length?divergence.join("、")+" 股价回落而预期上调，需区分估值收缩与盈利转弱。":""}${weak.length?"下调至少 5% 且修订广度为负的有 "+weak.join("、")+"。":"可比数据中未见下调至少 5% 且修订广度为负的公司。"}` : "暂无可比较的 30 天 EPS 修订数据。";

  const companies=Object.keys(cloud), quarters=Object.keys(d.cloud.MSFT).filter(q=>companies.every(c=>d.cloud[c][q])).sort();
  function cashRow(qs,cs){
    const totals=[0,1].map(i=>sum(cs.flatMap(c=>qs.map(q=>d.cloud[c][q][i])))/100);
    return [...totals,totals[0]-totals[1],totals[0]>0?totals[1]/totals[0]*100:null];
  }
  function cash(){
    const length=state.cash, sliced=quarters.slice(length-1);
    const rows=sliced.map((_,i)=>cashRow(quarters.slice(i,i+length),companies));
    const current=rows.at(-1), yearAgo=rows.at(-5);
    const end=quarters.slice(-length);
    const fcfChange=ratio(current[2],yearAgo[2]);
    $("cashIntro").textContent=`截至 ${end.at(-1)} · ${length===1?"单个季度":"滚动四季"}自由现金流 ${fmt(current[2],1)} 亿美元，同比 ${signed(fcfChange)}。`;
    chart("cashChart",sliced.slice(-12),["经营现金流","资本开支","自由现金流"].map((label,i)=>({
      label,values:rows.slice(-12).map(r=>r[i]),bar:i!==2,color:["#6691ed","#ec9a54","#008477"][i]
    })),{dec:1});
    $("cashTable").innerHTML=table(["公司","经营现金流","资本开支","自由现金流","占比"],
      [...companies,null].map(k=>{
        const [op,cap,free,pct]=k?cashRow(end,[k]):current;
        return [k?`<a href="https://stockanalysis.com/stocks/${k.toLowerCase()}/financials/cash-flow-statement/?p=quarterly">${cloud[k]}</a>`:"合计",fmt(op,1),fmt(cap,1),fmt(free,1),percent(pct)];
      }));
    const without=cashRow(end,companies.filter(c=>c!=="AMZN"))[2];
    const change=current[3]==null || yearAgo[3]==null ? null : current[3]-yearAgo[3];
    $("cashRead").textContent=`资本开支占经营现金流的比例为 ${percent(current[3])}，同比变化 ${signed(change," 个百分点",1)}。剔除亚马逊后，其余三家自由现金流合计 ${fmt(without,1)} 亿美元。`;
  }
  control("cashMode",[[4,"滚动四季"],[1,"单季"]],4,v=>{state.cash=v;cash()});
  cash();

  const rates=entries(d.rates), credit=entries(d.credit), pos=entries(d.positions);
  const diff=(arr,n)=>arr.at(-1)[1]-arr.at(-1-n)[1];
  function macro(){
    const rate=state.macro==="rates", a=rate?rates:credit;
    const change=n=>signed(diff(a,n)*(rate?100:1),rate?" bp":"",rate?0:3);
    $("macroInfo").innerHTML=kpis([[a.at(-1)[0],fmt(a.at(-1)[1],rate?2:3)+(rate?"%":"")],["5 期变化",change(5)],["20 期变化",change(20)]]);
    chart("macroChart",a.slice(-252).map(r=>r[0]),[{label:rate?"实际利率":"信用压力",values:a.slice(-252).map(r=>r[1]),color:rate?colors[0]:colors[2],fill:true}],{unit:rate?"%":"",dec:rate?2:3});
    $("macroRead").textContent=rate?"实际利率"+(diff(a,20)>0?"走高，远期盈利的折现压力增加。":diff(a,20)<0?"回落，估值折现压力边际减轻。":"持平。")+"若信用压力同步上升，仍需关注需求风险。":"近 20 期信用压力"+(diff(a,20)>0?"上升，需留意云厂商外部融资成本。":diff(a,20)<0?"缓和，需结合实际利率判断估值环境。":"持平。")+"负值代表对总压力的贡献低于零。";
  }
  control("macroPick",[["rates","实际利率"],["credit","信用压力"]],"rates",v=>{state.macro=v;macro()});
  macro();
  const [lastDate,[long,short]]=pos.at(-1), dl=long-pos.at(-2)[1][0], ds=short-pos.at(-2)[1][1];
  function funds(){
    const net=state.pos==="net", a=pos.slice(-55);
    $("posInfo").innerHTML=kpis([[lastDate,fmt(long-short,0)+" 张"],["多头较上期",signed(dl,"",0)],["空头较上期",signed(ds,"",0)]]);
    chart("posChart",a.map(r=>r[0]),net?[{label:"净持仓",values:a.map(([,v])=>v[0]-v[1]),bar:true}]:["多头","空头"].map((label,i)=>({label,values:a.map(r=>r[1][i])})),{dec:0});
    $("posRead").textContent=`多头 ${fmt(long,0)} 张，空头 ${fmt(short,0)} 张。净持仓较上期变化 ${signed(dl-ds," 张",0)}，${dl===ds?"多空变化相抵":Math.abs(dl)>=Math.abs(ds)?(dl>0?"主要来自多头增加":"主要来自多头减仓"):(ds>0?"主要来自空头增加":"主要来自空头回补")}。`;
  }
  control("posPick",[["net","净持仓"],["both","多空拆分"]],"net",v=>{state.pos=v;funds()});
  funds();
  const ttm=cashRow(quarters.slice(-4),companies);
  $("signals").innerHTML=[
    ["gpu","B200 按需租金",signed(gpuChange("B200",0)),"近 4 周 · "+dayPlus(gpuDate,6).slice(5)],
    ["eps","EPS 预期上调",epsSummary,"下一财年 · 近 30 日"],
    ["cloud","资本开支占比",percent(ttm[3]),"滚动四季 · "+quarters.at(-1)],
    ["macro","10 年实际利率",fmt(rates.at(-1)[1])+"%",signed(diff(rates,20)*100," bp",0)+" · 近 20 期"],
    ["funds","杠杆基金净持仓",fmt(long-short,0)+" 张","纳指期货 · "+lastDate.slice(5)]
  ].map(([link,title,val,note])=>`<a href="#${link}"><span>${title}</span><strong>${val}</strong><small>${note}</small></a>`).join("");
  $("methodBody").innerHTML=`<p>行情 · <a href="https://indexes.nasdaqomx.com/index/overview/SOX">Nasdaq SOX</a> 为行业指数。收益按 <a href="https://finance.yahoo.com/quote/%5ESOX/history/">Yahoo Finance</a> 拆股调整收盘价计算，不含股息，剔除纽约当日未确认行情。按共同交易日对齐，1 个月约 21 个交易日，pp 为百分点。红涨绿跌仅指数字方向。</p>
    <p>历史参照 · 以价格方向及相对纳指 100 的变化区分四类行情，5、20、60 日重新分组。每新增一个交易日都会移动取样起点，结果可能敏感。区间为样本四分位数，虚线为零。指数构成、融资环境及公司业务随时间变化。</p>
    <p>产业证据 · 若短租、长约和盈利预期同时下降，需重新评估需求。若股价落后而盈利上修，可结合实际利率和持仓拆分判断估值压力。GPU 历史较短，财报存在披露时滞，这些指标仅用于交叉核对，未计入历史收益统计。</p>
    <p>各模块独立更新。行情截至 ${d.market.date}，GPU 周末 ${dayPlus(gpuDate,6)}，财报 ${quarters.at(-1)}，实际利率 ${rates.at(-1)[0]}，信用压力 ${credit.at(-1)[0]}，持仓 ${lastDate}。最近检查时间为北京时间 ${new Date(d.checked).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai"})}。</p>`;
})();
