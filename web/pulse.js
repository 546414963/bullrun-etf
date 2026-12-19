(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const model = window.ETF_PULSE, original = window.ETF_OFFICIAL_CONFIG;
  if (!model || !original || !window.echarts || !window.DashboardDates || typeof PulseSignals==='undefined') {
    $('#loading').textContent = '分时或净申购数据未加载，请刷新重试。';
    return;
  }
  const {days, slots, series, warmup} = model;
  const codes = original.config.codes, last = days.length - 1;
  const time = t => t.slice(0,2)+':'+t.slice(2);
  const times = slots.map(time);
  const interval = i => (i===0?'09:30':i===24?'13:00':times[i-1])+'–'+times[i];
  const name = c => original.funds[c].name.replace('科创板50','科创50');
  const money = n => n == null ? '—' : (n/1e8).toFixed(n && Math.abs(n)<5e5?4:2);
  const signed = v => v == null ? '—' : (v>0?'+':'')+v.toFixed(v && Math.abs(v)<.005 ? 4 : 2);
  const tone = v => v>0?'positive':v<0?'negative':'flat';
  const pct = (v,n) => n ? (100*v/n).toFixed(1)+'%' : '—';
  const color = dir => dir>0?'#df5146':dir<0?'#129572':'#657da8';
  const flows = {};
  for (const c of [...codes,'TOTAL']) {
    flows[c] = Object.fromEntries(original.series[c].map(r => [r.date,r.flow]));
  }
  let day = last, mode='dual', multiple=10, symbol='', slot=0, showingWatch=false, selected;
  let analysis;
  try {
    analysis = PulseSignals.prepare(model, codes);
  } catch {
    $('#loading').textContent = '分时基准不完整或基金名单与净申购数据不一致，请刷新重试。';
    return;
  }
  const kinds = {start:'突发', continued:'持续', single:'历史达标', ordinary:'普通放量',
    history:'仅历史达标', opening:'首段放量', quiet:'未触发'};
  const timesLabel = value => value == null ? '—' : value.toFixed(2)+'×';
  const strongest = points => points.reduce((a,b)=>a.ratio>b.ratio?a:b);
  function focusPoint(points) {
    const hits = points.filter(x=>x.hit);
    return strongest(hits.length ? hits : points);
  }
  function evaluateDay(i, key, fixed) {
    const dual = key === 'dual';
    const limit = c => key==='fixed' ? fixed : series[c][i].limits[dual ? 1 : +key];
    return PulseSignals.evaluate(analysis[i], limit, dual);
  }
  function stats(key, fixed) {
    const counts=[];
    let n=0, sessions=0, sync=0, closing=0, same=0, comparable=0;
    for (let i=warmup;i<=last;i++) {
      const {events, byDir, simultaneous, starts}=evaluateDay(i,key,fixed);
      const balances={};
      for (const x of events) {
        if (x.j>=42) closing++;
        balances[x.c]=(balances[x.c] || 0)+x.dir*x.amount;
      }
      for (const [c,balance] of Object.entries(balances)) {
        const net=flows[c][days[i]];
        if (balance && net) {
          comparable++;
          if (net*balance>0) same++;
        }
      }
      n+=events.length;
      if (events.length) sessions++;
      sync+=simultaneous;
      counts.push({byDir, simultaneous, starts, n:events.length});
    }
    return {counts,n,sessions,sync,closing,same,comparable};
  }
  const rules=[['dual',0,'V2.1 · 双条件 + 持续追踪'],['1',0,'V2.0 · 仅历史 P99.5'],
               ['0',0,'灵敏 P99'],['2',0,'严格 P99.9'],
               ['fixed',3,'固定 3 倍'],['fixed',5,'固定 5 倍'],['fixed',10,'固定 10 倍']];
  const cache = rules.map(([k,v])=>stats(k,v));
  let current;
  const timeline=days.slice(warmup);
  $('#loading').hidden=true;
  $('#pulse').hidden=false;
  DashboardDates.show(days[last]);
  $('#span').textContent=timeline[0]+' 至 '+days[last]+' · '+timeline.length+' 个交易日';
  $('#method').textContent='存档始于 '+days[0]+'，前 '+warmup+' 个交易日用于计算基准和阈值。可对照的 '+timeline.length+
    ' 天中有 '+timeline.filter((d,k)=>codes.every(c=>series[c][k+warmup].actual)).length+
    ' 天使用腾讯分时累计成交额差分。较早日期根据新浪 5 分钟成交量与开高低收均价估算，再按当日实际成交额校准。估算会影响临界信号。';
  for(let i=last;i>=warmup;i--) $('#day').add(new Option(days[i],String(i)));
  for(const c of codes) $('#symbol').add(new Option(c+'　'+name(c),c));
  const tape=echarts.init($('#tape')), past=echarts.init($('#past'));
  const axis={color:'#63758e',fontSize:11,hideOverlap:true};
  function mobileHeadings(body){
    const columns=body.closest('table').tHead.rows[0].cells;
    for(const tr of body.rows){
      for(let i=1;i<tr.cells.length;i++) tr.cells[i].dataset.heading=columns[i].textContent;
    }
  }
  const grid={left:3,right:5,top:26,bottom:10,containLabel:true};
  const splitLine={lineStyle:{color:'#e8eef5',type:'dashed'}};
  const xAxis=data=>({type:'category',data,axisLabel:axis,axisLine:{onZero:false,lineStyle:{color:'#dbe4ef'}},axisTick:{show:false}});
  const yAxis=(unit,right=false)=>({type:'value',name:unit,nameTextStyle:axis,axisLabel:axis,splitNumber:4,
    splitLine:right?{show:false}:splitLine});
  function renderPast(){
    const bar=(title,dir)=>({name:title,type:'bar',stack:'n',barMaxWidth:20,
      itemStyle:{color:color(dir)},data:current.counts.map(r=>r.byDir[dir+1])});
    past.setOption({animation:false,grid,tooltip:{trigger:'axis',confine:true,
      formatter:p=>{
        const k=p[0].dataIndex, r=current.counts[k];
        return '<b>'+timeline[k]+'</b><br>上涨 '+r.byDir[2]+'　下跌 '+r.byDir[0]+'　持平 '+r.byDir[1]+
          (mode==='dual'?'<br>突发 '+r.starts+'　持续 '+(r.n-r.starts):'')+
          '<br>同向共振 '+r.simultaneous+' 个时段<br>原版净申购 '+signed(flows.TOTAL[timeline[k]])+' 亿';
      }},
      xAxis:{...xAxis(timeline),axisLabel:{...axis,formatter:d=>d.slice(5)}},
      yAxis:[{...yAxis('次数'),minInterval:1},yAxis('亿元',true)],
      series:[bar('上涨',1),bar('下跌',-1),bar('持平',0),{name:'净申购',type:'line',yAxisIndex:1,
        itemStyle:{color:'#295fba'},showSymbol:false,data:timeline.map(d=>flows.TOTAL[d]??null),
        markLine:{symbol:'none',label:{show:false},silent:true,lineStyle:{color:'#6581a3'},data:[{xAxis:days[day]}]}}]
    },true);
  }
  function signal(x) {
    const badge = '<span class="kind '+x.kind+'">'+kinds[x.kind]+'</span>';
    return badge+(x.peers ? '<span class="peers">'+x.peers+' 只共振</span>' : '');
  }
  function readout(x) {
    const prevHint=x.prev===null ? (x.j===0||x.j===24 ? '首段无环比' : '前段为零') :
      '前段 '+money(selected.funds[x.c][x.j-1].amount)+' 亿';
    const limitHint=mode==='dual' ? ' · 阈值 '+timesLabel(x.prevLimit) : '';
    const run=x.hit && x.start!==null ? '本轮累计 '+money(x.cumulative)+' 亿' : '当日净申购 '+signed(flows[x.c][days[day]])+' 亿';
    $('#readout').innerHTML=`<div><b>${x.c}　${interval(x.j)}</b><div>${signal(x)}</div></div>
      <div><b>成交 ${money(x.amount)} 亿</b><small class="${tone(x.dir)}">涨跌幅 ${signed(x.change)}%</small></div>
      <div><b>历史 ${timesLabel(x.ratio)}</b><small>中位数 ${money(x.base)} 亿 · 阈值 ${timesLabel(x.threshold)}</small></div>
      <div><b>环比 ${timesLabel(x.prev)}</b><small>${prevHint}${limitHint}</small></div>
      <div><b>${run}</b><small>${x.hit && x.start!==null ? interval(x.start).slice(0,5)+' 起' : '原版估算'}</small></div>`;
  }
  function select(c,j){
    symbol=c;
    slot=j;
    $('#symbol').value=c;
    const points=selected.funds[c], r=series[c][day];
    $('#heat .selected')?.classList.remove('selected');
    const previous=$('#heat .picked');
    if(previous){previous.classList.remove('picked'); previous.tabIndex=-1;}
    const row=$('#heat [data-code="'+c+'"]');
    row.classList.add('selected');
    const picked=row.querySelectorAll('.cells button')[j];
    picked.classList.add('picked');
    picked.tabIndex=0;
    readout(points[j]);
    tape.setOption({
      animation:false,grid,tooltip:{trigger:'axis',confine:true,formatter:p=>{
        const k=p[0].dataIndex, x=points[k];
        return '<b>'+interval(k)+'</b>　'+signal(x)+'<br>成交 '+money(x.amount)+' 亿 · 中位数 '+money(x.base)+' 亿'+
          '<br>历史 '+timesLabel(x.ratio)+'　阈值 '+timesLabel(x.threshold)+
          '<br>环比 '+timesLabel(x.prev)+(mode==='dual'?'　阈值 '+timesLabel(x.prevLimit):'')+
          (x.cumulative!==null?'<br>本轮累计 '+money(x.cumulative)+' 亿':'')+
          '<br>价格 '+(r.p[k+1]/1000).toFixed(3)+' 元　'+signed(x.change)+'%';
      }},
      xAxis:{...xAxis(times),axisLabel:{...axis,showMaxLabel:true}},
      yAxis:[yAxis('亿元'),{...yAxis('元',true),scale:true,axisLabel:{...axis,color:'#295fba'}}],
      series:[{type:'bar',name:'成交额',barMaxWidth:16,data:points.map(x=>x.amount/1e8),
          itemStyle:{color:p=>points[p.dataIndex].hit?color(points[p.dataIndex].dir):'#a7bddc'},
          markLine:{symbol:'none',label:{show:false},silent:true,lineStyle:{color:'#637e9b'},data:[{xAxis:times[j]}]}},
        {type:'line',name:'中位数',showSymbol:false,data:points.map(x=>x.base/1e8),lineStyle:{type:'dashed',width:1.5,color:'#d28d2b'}},
        {type:'line',name:'价格',showSymbol:false,yAxisIndex:1,data:r.p.slice(1).map(p=>p/1000),lineStyle:{width:2,color:'#295fba'}}]
    },true);
  }
  function drawHeat(){
    const h=$('#heat');
    h.innerHTML='<div class="grid-row labels"><span>基金</span><div><span>09:30</span><span>10:30</span><span>11:30 / 13:00</span><span>14:00</span><span>15:00</span></div><span>历史峰值</span><span>对应环比</span><span>当日净申购</span></div>';
    for (const c of codes){
      const line=document.createElement('div');
      line.className='grid-row';
      line.dataset.code=c;
      const points=selected.funds[c], peak=strongest(points), net=flows[c][days[day]];
      line.innerHTML='<button type="button" class="ticker" data-slot="'+peak.j+'"></button><div class="cells"></div>'+
        '<span class="'+(peak.hit?tone(peak.dir):'')+'">'+timesLabel(peak.ratio)+'</span><span>'+timesLabel(peak.prev)+
        '</span><span class="'+tone(net)+'">'+signed(net)+' 亿</span>';
      line.firstChild.textContent=c+' '+name(c).replace('ETF',' ');
      line.firstChild.dataset.ticker=c;
      const cells=line.querySelector('.cells');
      for (const x of points){
        const cell=document.createElement('button');
        cell.type='button';
        cell.tabIndex=-1;
        cell.dataset.slot=x.j;
        cell.setAttribute('aria-label',c+' '+interval(x.j)+' '+kinds[x.kind]+' 历史 '+timesLabel(x.ratio)+' 环比 '+timesLabel(x.prev));
        if (x.peers) cell.className='resonance';
        if (x.hit) cell.style.backgroundColor=color(x.dir);
        else cell.style.backgroundColor='rgba(73,116,170,'+(.09+.35*Math.min(1,x.ratio/x.threshold))+')';
        cells.append(cell);
      }
      h.append(line);
    }
  }
  function renderDetails() {
    const {events,watch}=selected;
    $('#hitCount').textContent='异常 '+events.length;
    $('#watchCount').textContent='观察 '+watch.length;
    $('#hitCount').setAttribute('aria-pressed',String(!showingWatch));
    $('#watchCount').setAttribute('aria-pressed',String(showingWatch));
    $('#watchCount').hidden=mode!=='dual';
    $('#detailNote').textContent=(showingWatch ? '单项达标的时段仅供观察，不计入异常。' :
      mode==='dual' ? '累计金额从本轮突发时段算起，包含后续连续放量。' : '仅按历史倍数识别，环比供参考。')+'金额单位为亿元。';
    const list=showingWatch ? watch : events;
    $('#noHits').hidden=!!list.length;
    $('#noHits').textContent=showingWatch?'该日没有单项达标的时段。':'该日没有符合所选规则的异常时段。';
    const body=$('#hits');
    body.replaceChildren();
    for (const x of [...list].sort((a,b)=>a.j-b.j||b.amount-a.amount)) {
      const tr=body.insertRow(), flow=flows[x.c][days[day]];
      const prevLimit=mode==='dual' && x.prev!==null ? '<small>阈值 '+timesLabel(x.prevLimit)+'</small>' : '';
      const sum=x.cumulative!==null ? '<small>累计 '+money(x.cumulative)+'</small>' : '';
      tr.innerHTML=`<td><button type="button" data-code="${x.c}" data-slot="${x.j}">${x.c}　${interval(x.j)}</button></td>
        <td>${signal(x)}</td><td class="${tone(x.dir)}">${signed(x.change)}%</td><td>${money(x.amount)}${sum}</td>
        <td>${timesLabel(x.ratio)}<small>阈值 ${timesLabel(x.threshold)}</small></td>
        <td>${timesLabel(x.prev)}${prevLimit}</td><td class="${tone(flow)}">${signed(flow)}</td>`;
    }
    mobileHeadings(body);
  }
  function renderDay(i) {
    day=i;
    $('#day').value=String(i);
    const badge=$('.data-date time');
    badge.dateTime=badge.textContent=days[i];
    $('#prev').disabled=i===warmup;
    $('#next').disabled=$('#latest').disabled=i===last;
    const actual=codes.filter(c=>series[c][i].actual).length;
    $('#source').textContent=actual===10?'分时实额':actual===0?'分时估算':actual+' 只实额，其余估算';
    selected=evaluateDay(i,mode,multiple);
    const {events,byDir,simultaneous,total,starts}=selected;
    const net=flows.TOTAL[days[i]];
    const nFunds=new Set(events.map(x=>x.c)).size;
    const breakdown=mode==='dual' ? `<small class="breakdown">突发 ${starts}　持续 ${events.length-starts}</small>` : '';
    $('#metrics').innerHTML=`<div><small>异常 · ${nFunds} 只 ETF</small><strong>${events.length}</strong><small>次</small>${breakdown}</div>
      <div><small>上涨 / 下跌 / 持平</small><strong><span class="positive">${byDir[2]}</span> / <span class="negative">${byDir[0]}</span> / ${byDir[1]}</strong></div>
      <div><small>同向共振</small><strong>${simultaneous}</strong><small>个时段</small></div>
      <div><small>异常时段成交额</small><strong>${money(total)}</strong><small>亿元</small></div>
      <div><small>原版净申购</small><strong class="${tone(net)}">${signed(net)}</strong><small>亿元</small></div>`;
    drawHeat();
    renderDetails();
    const primary=focusPoint(Object.values(selected.funds).flat());
    select(primary.c,primary.j);
    renderPast();
  }
  function refresh(){
    showingWatch=false;
    $('#ruleNote').textContent=mode==='dual'
      ? '历史倍数达到 P99.5 且环比达到 P95 时标记突发。此后历史倍数连续达标，记为持续放量。'
      : '仅按历史同时段倍数识别异常，环比不参与判断。';
    $('#custom').hidden=mode!=='fixed';
    $('#mode').value=mode;
    $('#multiple').value=multiple;
    const body=$('#compare');
    body.replaceChildren();
    const options=rules.slice();
    if (mode==='fixed'&&!rules.some(r=>r[1]===multiple)) options.push(['fixed',multiple,'固定 '+multiple+' 倍']);
    options.forEach(([k,v,title],idx)=>{
      const result=cache[idx]||stats(k,v);
      const tr=body.insertRow();
      if (mode===k && (k!=='fixed'||multiple===v)) {
        current=result;
        tr.className='chosen';
      }
      tr.innerHTML=`<td><button type="button">${title}</button></td><td>${result.n}</td><td>${result.sessions}</td>
        <td>${result.sync}</td><td>${pct(result.closing,result.n)}</td><td>${pct(result.same,result.comparable)} <small>(${result.same}/${result.comparable})</small></td>`;
      tr.onclick=()=>{mode=k; if(v) multiple=v; refresh();};
    });
    mobileHeadings(body);
    renderDay(day);
  }
  $('#day').onchange=e=>renderDay(+e.target.value);
  $('#prev').onclick=()=>renderDay(day-1);
  $('#next').onclick=()=>renderDay(day+1);
  $('#latest').onclick=()=>renderDay(last);
  $('#mode').onchange=e=>{mode=e.target.value; refresh();};
  function applyMultiple(){
    const input=$('#multiple');
    if(!input.reportValidity() || input.valueAsNumber===multiple) return;
    multiple=input.valueAsNumber;
    refresh();
  }
  $('#multiple').onchange=applyMultiple;
  $('#multiple').onkeydown=e=>{
    if(e.key==='Enter') applyMultiple();
    if(e.key==='Escape') e.target.value=multiple;
  };
  $('#hitCount').onclick=()=>{showingWatch=false; renderDetails();};
  $('#watchCount').onclick=()=>{showingWatch=true; renderDetails();};
  $('#symbol').onchange=e=>select(e.target.value,focusPoint(selected.funds[e.target.value]).j);
  $('#heat').onmouseover=e=>{
    const b=e.target.closest('[data-slot]');
    if (b) readout(selected.funds[b.closest('[data-code]').dataset.code][+b.dataset.slot]);
  };
  $('#heat').onmouseleave=()=>readout(selected.funds[symbol][slot]);
  $('#heat').onpointercancel=()=>readout(selected.funds[symbol][slot]);
  $('#heat').onkeydown=e=>{
    if(!e.target.matches('.cells button'))return;
    const steps={ArrowLeft:[0,-1],ArrowRight:[0,1],ArrowUp:[-1,0],ArrowDown:[1,0]};
    const step=steps[e.key];
    if(!step)return;
    e.preventDefault();
    const nextCode=codes[codes.indexOf(symbol)+step[0]], nextSlot=slot+step[1];
    if(!nextCode || !times[nextSlot])return;
    select(nextCode,nextSlot);
    $('#heat .picked').focus();
  };
  $('#heat').onpointermove=e=>{
    if(e.pointerType!=='touch')return;
    const b=document.elementFromPoint(e.clientX,e.clientY)?.closest('.cells button');
    if (b) readout(selected.funds[b.closest('[data-code]').dataset.code][+b.dataset.slot]);
  };
  $('#heat').onpointerup=e=>{
    if(e.pointerType!=='touch')return;
    const b=document.elementFromPoint(e.clientX,e.clientY)?.closest('.cells button');
    if(b)select(b.closest('[data-code]').dataset.code,+b.dataset.slot);
    else readout(selected.funds[symbol][slot]);
  };
  $('#heat').onclick=e=>{
    const b=e.target.closest('[data-slot]');
    if (b) select(b.closest('[data-code]').dataset.code,+b.dataset.slot);
  };
  tape.getZr().on('click',e=>{
    const xy=[e.offsetX,e.offsetY];
    if(!tape.containPixel({gridIndex:0},xy))return;
    const j=tape.convertFromPixel({xAxisIndex:0},xy[0]);
    if(times[j])select(symbol,j);
  });
  $('#hits').onclick=e=>{
    const b=e.target.closest('button');
    if(!b)return;
    select(b.dataset.code,+b.dataset.slot);
    $('#readout').scrollIntoView({block:'center'});
  };
  past.getZr().on('click',e=>{
    const xy=[e.offsetX,e.offsetY];
    if(!past.containPixel({gridIndex:0},xy))return;
    const k=past.convertFromPixel({xAxisIndex:0},xy[0]);
    if(timeline[k]){renderDay(warmup+k);$('#pulse').scrollIntoView();}
  });
  window.addEventListener('resize',()=>{tape.resize();past.resize();});
  refresh();
})();
