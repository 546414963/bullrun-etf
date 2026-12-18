(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const model = window.ETF_PULSE, original = window.ETF_OFFICIAL_CONFIG;
  if (!model || !original || !window.echarts) {
    $('#loading').textContent = '分时或净申购数据未加载，请刷新重试。';
    return;
  }
  const {days, slots, series, warmup, lookback} = model;
  const codes = original.config.codes, last = days.length - 1;
  const time = t => t.slice(0,2)+':'+t.slice(2);
  const times = slots.map(time);
  const interval = i => (i===0?'09:30':i===24?'13:00':times[i-1])+'–'+times[i];
  const name = c => original.funds[c].name.replace('科创板50','科创50');
  const money = n => n == null ? '—' : (n/1e8).toFixed(n && Math.abs(n)<5e5?4:2);
  const signed = v => v == null ? '—' : (v>0?'+':'')+v.toFixed(2);
  const tone = v => v>0?'positive':v<0?'negative':'flat';
  const pct = (v,n) => n ? (100*v/n).toFixed(1)+'%' : '—';
  const color = dir => dir>0?'#df5146':dir<0?'#129572':'#657da8';
  const flows = {};
  for (const c of [...codes,'TOTAL']) {
    flows[c] = Object.fromEntries(original.series[c].map(r => [r.date,r.flow]));
  }
  let day = last, mode='1', multiple=10, symbol='', slot=0;
  const analysis = [];
  for (let i=warmup; i<=last; i++) {
    const points = {};
    for (const c of codes) {
      const r = series[c][i];
      const history = series[c].slice(i-lookback,i);
      points[c] = r.a.map((amount,j) => {
        const values=history.map(v=>v.a[j]).sort((a,b)=>a-b);
        const base=(values[lookback/2-1]+values[lookback/2])/2;
        const dir=Math.sign(r.p[j+1]-r.p[j]);
        return {c,j,amount,base,ratio:amount/base,dir,change:(r.p[j+1]/r.p[j]-1)*100};
      });
    }
    analysis[i]=points;
  }
  const limit = (i,c,key=mode,fixed=multiple) => key==='fixed'?fixed:series[c][i].limits[+key];
  const hit = x => x.ratio >= limit(day,x.c);
  const strongest = points => points.reduce((a,b)=>a.ratio>b.ratio?a:b);
  function stats(key, fixed) {
    const counts=[], hits=[];
    let sessions=0, sync=0, closing=0, same=0, comparable=0;
    for (let i=warmup;i<=last;i++) {
      const triggers=Array(48).fill(0), byDir=[0,0,0], events=[];
      for (const c of codes) {
        const threshold=limit(i,c,key,fixed);
        let balance=0;
        for (const x of analysis[i][c]) {
          if (x.ratio<threshold) continue;
          events.push(x);
          triggers[x.j]++;
          byDir[x.dir+1]++;
          if (x.j>=42) closing++;
          balance+=x.dir*x.amount;
        }
        const net=flows[c][days[i]];
        if (balance && net) {
          comparable++;
          if (net*balance>0) same++;
        }
      }
      if (events.length) sessions++;
      const simultaneous=triggers.filter(n=>n>=2).length;
      sync+=simultaneous;
      hits.push(...events);
      counts.push({byDir,events,simultaneous});
    }
    return {counts,n:hits.length,sessions,sync,closing,same,comparable};
  }
  const rules=[['0',0,'灵敏 P99'],['1',0,'自适应 P99.5'],['2',0,'严格 P99.9'],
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
          '<br>原版净申购 '+signed(flows.TOTAL[timeline[k]])+' 亿';
      }},
      xAxis:{...xAxis(timeline),axisLabel:{...axis,formatter:d=>d.slice(5)}},
      yAxis:[{...yAxis('次数'),minInterval:1},yAxis('亿元',true)],
      series:[bar('上涨',1),bar('下跌',-1),bar('持平',0),{name:'净申购',type:'line',yAxisIndex:1,
        itemStyle:{color:'#295fba'},showSymbol:false,data:timeline.map(d=>flows.TOTAL[d]??null),
        markLine:{symbol:'none',label:{show:false},silent:true,lineStyle:{color:'#6581a3'},data:[{xAxis:days[day]}]}}]
    },true);
  }
  function readout(x) {
    const triggered=hit(x);
    $('#readout').innerHTML='<b>'+x.c+'　'+interval(x.j)+'</b><span>成交 '+money(x.amount)+' 亿</span><span>中位数 '+money(x.base)+
      ' 亿</span><strong class="'+(triggered?tone(x.dir):'')+'">'+x.ratio.toFixed(2)+' 倍</strong><span>阈值 '+
      limit(day,x.c).toFixed(2)+' 倍</span><span class="'+tone(x.dir)+'">'+signed(x.change)+'%</span>';
  }
  function select(c,j){
    symbol=c;
    slot=j;
    $('#symbol').value=c;
    const points=analysis[day][c], r=series[c][day];
    $('#heat .selected')?.classList.remove('selected');
    $('#heat [data-code="'+c+'"]').classList.add('selected');
    readout(points[j]);
    tape.setOption({
      animation:false,grid,tooltip:{trigger:'axis',confine:true,formatter:p=>{
        const k=p[0].dataIndex, x=points[k];
        return '<b>'+interval(k)+'</b><br>成交 '+money(x.amount)+' 亿 · '+x.ratio.toFixed(2)+' 倍<br>中位数 '+
          money(x.base)+' 亿<br>价格 '+(r.p[k+1]/1000).toFixed(3)+' 元　'+signed(x.change)+'%';
      }},
      xAxis:{...xAxis(times),axisLabel:{...axis,showMaxLabel:true}},
      yAxis:[yAxis('亿元'),{...yAxis('元',true),scale:true,axisLabel:{...axis,color:'#295fba'}}],
      series:[{type:'bar',name:'成交额',barMaxWidth:16,data:points.map(x=>x.amount/1e8),
          itemStyle:{color:p=>hit(points[p.dataIndex])?color(points[p.dataIndex].dir):'#a7bddc'},
          markLine:{symbol:'none',label:{show:false},silent:true,lineStyle:{color:'#637e9b'},data:[{xAxis:times[j]}]}},
        {type:'line',name:'中位数',showSymbol:false,data:points.map(x=>x.base/1e8),lineStyle:{type:'dashed',width:1.5,color:'#d28d2b'}},
        {type:'line',name:'价格',showSymbol:false,yAxisIndex:1,data:r.p.slice(1).map(p=>p/1000),lineStyle:{width:2,color:'#295fba'}}]
    },true);
  }
  function drawHeat(){
    const h=$('#heat');
    h.innerHTML='<div class="grid-row labels"><span>基金</span><div><span>09:30</span><span>10:30</span><span>11:30 / 13:00</span><span>14:00</span><span>15:00</span></div><span>峰值</span><span>阈值</span><span>原版净申购</span></div>';
    for (const c of codes){
      const line=document.createElement('div');
      line.className='grid-row';
      line.dataset.code=c;
      const points=analysis[day][c], peak=strongest(points), net=flows[c][days[day]];
      line.innerHTML='<button type="button" class="ticker" data-slot="'+peak.j+'"></button><div class="cells"></div>'+
        '<span class="'+(hit(peak)?tone(peak.dir):'')+'">'+peak.ratio.toFixed(1)+'×</span><span>'+limit(day,c).toFixed(1)+
        '×</span><span class="'+tone(net)+'">'+signed(net)+' 亿</span>';
      line.firstChild.textContent=c+' '+name(c).replace('ETF',' ');
      line.firstChild.dataset.ticker=c;
      const cells=line.querySelector('.cells');
      for (const x of points){
        const cell=document.createElement('button');
        cell.type='button';
        cell.tabIndex=-1;
        cell.dataset.slot=x.j;
        cell.setAttribute('aria-label',c+' '+interval(x.j)+' '+x.ratio.toFixed(2)+' 倍');
        if (hit(x)) cell.style.backgroundColor=color(x.dir);
        else cell.style.backgroundColor='rgba(73,116,170,'+(.09+.35*Math.min(1,x.ratio/limit(day,c)))+')';
        cells.append(cell);
      }
      h.append(line);
    }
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
    const {events,byDir,simultaneous}=current.counts[i-warmup];
    const total=events.reduce((n,x)=>n+x.amount,0), net=flows.TOTAL[days[i]];
    const nFunds=new Set(events.map(x=>x.c)).size;
    $('#metrics').innerHTML=`<div><small>触发异常 · ${nFunds} 只</small><strong>${events.length}</strong><small>次</small></div>
      <div><small>上涨 / 下跌 / 持平</small><strong><span class="positive">${byDir[2]}</span> / <span class="negative">${byDir[0]}</span> / ${byDir[1]}</strong></div>
      <div><small>多只同步放量</small><strong>${simultaneous}</strong><small>个时段</small></div>
      <div><small>异常时段成交额</small><strong>${money(total)}</strong><small>亿元</small></div>
      <div><small>原版净申购</small><strong class="${tone(net)}">${signed(net)}</strong><small>亿元</small></div>`;
    drawHeat();
    $('#hitCount').textContent=events.length+' 次';
    $('#noHits').hidden=!!events.length;
    const body=$('#hits');
    body.replaceChildren();
    for (const x of [...events].sort((a,b)=>a.j-b.j||b.amount-a.amount)){
      const tr=body.insertRow(), flow=flows[x.c][days[i]];
      tr.innerHTML=`<td><button type="button" data-code="${x.c}" data-slot="${x.j}">${x.c}　${interval(x.j)}</button></td>
        <td class="${tone(x.dir)}">${signed(x.change)}%</td><td>${money(x.amount)}</td><td>${money(x.base)}</td>
        <td><b>${x.ratio.toFixed(2)}×</b></td><td>${limit(i,x.c).toFixed(2)}×</td>
        <td class="${tone(flow)}">${signed(flow)}</td>`;
    }
    mobileHeadings(body);
    const primary=events.length?strongest(events):strongest(Object.values(analysis[i]).flat());
    select(primary.c,primary.j);
    renderPast();
  }
  function refresh(){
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
  $('#multiple').onchange=e=>{
    if(e.target.value && e.target.reportValidity()) multiple=+e.target.value;
    refresh();
  };
  $('#symbol').onchange=e=>select(e.target.value,strongest(analysis[day][e.target.value]).j);
  $('#heat').onmouseover=e=>{
    const b=e.target.closest('[data-slot]');
    if (b) readout(analysis[day][b.closest('[data-code]').dataset.code][+b.dataset.slot]);
  };
  $('#heat').onmouseleave=()=>readout(analysis[day][symbol][slot]);
  $('#heat').onpointermove=e=>{
    if(e.pointerType!=='touch')return;
    const b=document.elementFromPoint(e.clientX,e.clientY)?.closest('.cells button');
    if (b) readout(analysis[day][b.closest('[data-code]').dataset.code][+b.dataset.slot]);
  };
  $('#heat').onclick=e=>{
    const b=e.target.closest('[data-slot]');
    if (b) select(b.closest('[data-code]').dataset.code,+b.dataset.slot);
  };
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
