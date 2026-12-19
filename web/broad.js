(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const root = $('#monitor');
  const archive = window.ETF_BROAD;
  if (!archive || !archive.core || !window.echarts) {
    root.textContent = '数据加载失败，请刷新重试。';
    return;
  }
  const {days, funds, core} = archive;
  const index = $('main').dataset.index;
  const last = days.length - 1;
  const members = Object.keys(funds).filter(c => funds[c].index === index);
  let scope = 'all', style = 'all', position = last, months = 3, selected = '';
  const fmt = (v, digits = 2) => v == null ? '—' : Math.abs(v).toLocaleString('zh-CN', {
    minimumFractionDigits: digits, maximumFractionDigits: digits
  });
  const signed = v => v == null ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') +
    fmt(v, v && Math.abs(v) < .005 ? 4 : 2);
  const tone = v => v > 0 ? 'positive' : v < 0 ? 'negative' : '';
  const amount = v => '<span class="' + tone(v) + '">' + signed(v) + '</span>';
  const row = (c, i) => funds[c].points[i];
  const flow = (c, i) => row(c,i)?.[2] ?? null;
  const scale = (c, i) => row(c,i)?.[3] ?? null;
  // 新上市首日没有可比份额，不将募集规模记为当日申购。
  function sum(values) {
    return values.length && !values.includes(null) ? values.reduce((a,b) => a + b, 0) : null;
  }
  function rolling(series, i, count) {
    return i < count - 1 ? null : sum(series.slice(i - count + 1, i + 1));
  }
  const scopeMatch = c => scope === 'all' || core.includes(c) === (scope === 'core');
  const styleMatch = c => style === 'all' || funds[c].enhanced === (style === 'enhanced');
  const names = {all:'全部', core:'主页重点', rest:'其余'};
  const scopes = Object.keys(names);
  const ranges = [[1,'1个月'],[3,'3个月'],[6,'6个月'],[12,'1年'],[0,'全部']];
  const controls = (items, key) => items.map(([k,v]) =>
    '<button type="button" data-' + key + '="' + k + '">' + v + '</button>').join('');
  DashboardDates.show(days[last]);
  root.innerHTML = `
    <section class="panel overview">
      <div class="bar">
        <div class="switch" id="scopes" role="group" aria-label="监控范围"></div>
        <div class="switch type" role="group" aria-label="基金类型">
          ${controls([['all','全部类型'],['plain','普通'],['enhanced','增强']], 'style')}
        </div>
      </div>
      <div id="metrics"></div>
    </section>
    <section class="panel trend">
      <div class="bar">
        <h2 id="chartTitle">申赎与规模</h2>
        <div class="switch" id="ranges" role="group" aria-label="历史区间">${controls(ranges,'months')}</div>
      </div>
      <div class="legend"><span>净申购</span><span>净赎回</span><span>估算规模</span><small>单位为亿元</small></div>
      <div id="trend" role="img" aria-label="每日净申购与估算规模历史，点选日期可查看明细"></div>
    </section>
    <section class="panel ranking">
      <div class="bar">
        <h2>规模排名 <small id="count"></small></h2>
        <div class="dates">
          <button type="button" id="previous" aria-label="上一交易日">‹</button>
          <select id="day" aria-label="选择交易日"></select>
          <button type="button" id="next" aria-label="下一交易日">›</button>
          <button type="button" id="reset">最新</button>
        </div>
      </div>
      <div class="tbl-scroll">
        <table data-responsive-cards aria-label="ETF 规模从大到小排名">
          <thead><tr><th>基金名称</th><th>规模 ↓<small>亿元</small></th><th>份额<small>亿份</small></th>
          <th>收盘价<small>元</small></th><th>当日净申购<small>亿元</small></th>
          <th>近 5 日<small>亿元</small></th><th>近 20 日<small>亿元</small></th><th>20 日申赎</th></tr></thead>
          <tbody id="ranking"></tbody>
        </table>
      </div>
      <p class="table-note">点击基金名称查看单只走势。红色为净申购，绿色为净赎回。</p>
    </section>
    <footer>
      <p>主页重点为「官军资金监控」中的同指数基金。其余为该指数下的其他上市 ETF。申赎数据无法确认买方身份。</p>
      <p>规模按当日份额 × 收盘价估算。净申购按相邻交易日份额变化 × 当日收盘价估算，拆分日按同一份额口径折算。首个交易日不计申购，缺数显示 —。</p>
      <p>数据来自上交所、深交所、天天基金和新浪财经。历史按纳入监控的基金回溯，5 日和 20 日统计均含所选交易日。</p>
    </footer>
    <dialog id="detail" aria-labelledby="fundTitle">
      <div class="bar"><h2 id="fundTitle"></h2><button type="button" id="close" aria-label="关闭">×</button></div>
      <div id="singleMetrics"></div>
      <div class="bar"><div class="legend"><span>净申购</span><span>净赎回</span><span>估算规模</span><small>亿元</small></div>
      <div class="switch" id="singleRanges" role="group" aria-label="单只历史区间">${controls(ranges,'period')}</div></div>
      <div id="singleTrend" role="img" aria-label="单只 ETF 申赎与规模"></div>
    </dialog>`;

  const chart = echarts.init($('#trend'));
  let singleChart, totals, visible, period = 3;
  for (let i = last; i >= 0; i--) $('#day').add(new Option(days[i], String(i)));
  function pressed(key, value) {
    root.querySelectorAll('[data-' + key + ']').forEach(b =>
      b.setAttribute('aria-pressed', String(b.dataset[key] === String(value))));
  }
  function aggregate(codes) {
    const net = [], sizes = [];
    days.forEach((d, i) => {
      const listed = codes.filter(c => row(c,i));
      const comparable = listed.filter(c => row(c,i-1));
      net.push(sum(comparable.map(c => flow(c,i))));
      sizes.push(sum(listed.map(c => scale(c,i))));
    });
    return {net, sizes};
  }
  function metric(title, value, color = false) {
    return '<div><small>' + title + '</small><strong>' +
      (color ? amount(value) : fmt(value)) + '</strong><small>亿元</small></div>';
  }
  function metrics(series, codes, i) {
    const values = codes.map(c => flow(c,i));
    const up = values.filter(v => v > 0).length, down = values.filter(v => v < 0).length;
    const count = values.filter(v => v != null).length;
    return metric('当日净申购', series.net[i], true) + metric('近 5 日净申购', rolling(series.net,i,5), true) +
      metric('近 20 日净申购', rolling(series.net,i,20), true) + metric('估算规模', series.sizes[i]) +
      (codes.length > 1 ? `<div class="breadth"><small>申赎分布 · ${count} 只可比</small>
        <div class="meter"><i style="width:${100*up/(count||1)}%"></i><i style="width:${100*down/(count||1)}%"></i></div>
        <div><span class="positive">申购 ${up}</span>持平 ${count-up-down}<span class="negative">赎回 ${down}</span></div></div>` : '');
  }
  function dayMarker() {
    return {silent:true,symbol:'none',label:{show:false},lineStyle:{color:'#566f99',type:'dashed',width:1},
      data:[{xAxis:days[position]}]};
  }
  function draw(instance, series, windowMonths, until, initial) {
    const compact = instance.getWidth() < 530;
    const dates = days.slice(initial,until+1);
    const end = windowMonths ? position : until;
    const cutoff = DashboardDates.cutoff(days[end],windowMonths);
    const start = cutoff ? Math.max(0, dates.findIndex(d => d >= cutoff)) : 0;
    const axis = {color:'#64748b',fontSize:compact?10:11,hideOverlap:true};
    function tick(v) {
      return Math.abs(v) >= 10000 ? (v/10000).toFixed(1)+'万' : v.toLocaleString('zh-CN',{maximumFractionDigits:3});
    }
    instance.setOption({
      animation:false,
      grid:{top:17,bottom:58,left:3,right:4,containLabel:true},
      tooltip:{trigger:'axis',confine:true,axisPointer:{type:'shadow',shadowStyle:{color:'#6685b518'}},
        formatter:p => {
          const i=initial+p[0].dataIndex;
          return '<b>'+days[i]+'</b><br>净申购　'+amount(series.net[i])+' 亿<br>规模　　'+fmt(series.sizes[i])+' 亿';
        }},
      xAxis:{type:'category',data:dates,axisLabel:{...axis,formatter:d=>d.slice(5)},axisTick:{show:false},
        axisLine:{onZero:false,lineStyle:{color:'#dce4ee'}}},
      yAxis:[{type:'value',splitNumber:4,axisLabel:{...axis,formatter:tick},
        splitLine:{lineStyle:{color:'#e8eef5',type:'dashed'}}},
        {type:'value',scale:true,splitNumber:4,axisLabel:{...axis,color:'#366eb3',formatter:tick},splitLine:{show:false}}],
      dataZoom:[{type:'inside',startValue:start,endValue:end-initial,zoomOnMouseWheel:'ctrl',moveOnMouseMove:!compact},
        {type:'slider',startValue:start,endValue:end-initial,height:19,bottom:9,showDetail:false,brushSelect:false,
          borderColor:'#dce6f0',fillerColor:'#397fcc20',handleSize:'115%'}],
      series:[{name:'净申购',type:'bar',barMaxWidth:20,data:series.net.slice(initial,until+1),
        markLine:instance===chart?dayMarker():undefined,
        itemStyle:{color:p=>p.value>0?'#d73940':'#07866c'}},
        {name:'估算规模',type:'line',yAxisIndex:1,data:series.sizes.slice(initial,until+1),
        showSymbol:false,lineStyle:{width:2},itemStyle:{color:'#285bdb'}}]
    },true);
  }
  function spark(values) {
    const peak = Math.max(...values.map(v => Math.abs(v)),.000001);
    return '<svg viewBox="0 0 99 34" aria-hidden="true"><path stroke="#dfe6ef" d="M0 17H99"/>' +
      values.map((v,i) => {
        if (!v) return '';
        const h = Math.max(1,16*Math.abs(v)/peak);
        return '<rect width="3.4" x="'+(i*5)+'" y="'+(v>0?17-h:17)+'" height="'+h+'" fill="'+(v>0?'#d73940':'#07866c')+'"/>';
      }).join('') + '</svg>';
  }
  function selectDay(i) {
    renderDay(i);
    const zoom=chart.getOption().dataZoom[0];
    if (i<zoom.startValue || i>zoom.endValue) {
      pressed('months',months);
      draw(chart,totals,months,last,0);
    } else {
      chart.setOption({series:[{name:'净申购',markLine:dayMarker()}]});
    }
  }
  function renderDay(i) {
    position = i;
    const listed = members.filter(c => row(c,i));
    const enhanced = listed.filter(c => funds[c].enhanced).length;
    $('#coverage').textContent = '指数代码 ' + index + '　·　沪深两市 ' + listed.length +
      ' 只　·　普通 ' + (listed.length - enhanced) + ' 只，增强 ' + enhanced + ' 只';
    for (const key of scopes) {
      const n = listed.filter(c => styleMatch(c) && (key==='all' || core.includes(c)===(key==='core'))).length;
      const btn = $('[data-scope="'+key+'"]');
      btn.textContent = names[key]+' '+n;
      btn.disabled = !n;
    }
    const codes = visible.filter(c => row(c,i));
    codes.sort((a,b) => (scale(b,i) ?? -1) - (scale(a,i) ?? -1) || a.localeCompare(b));
    const largest=codes.length?scale(codes[0],i):0;
    const badge = $('.data-date time');
    badge.dateTime = badge.textContent = days[i];
    $('#metrics').innerHTML = metrics(totals,codes,i);
    $('#count').textContent = codes.length + ' 只';
    $('#day').value = String(i);
    $('#previous').disabled = !i;
    $('#next').disabled = $('#reset').disabled = i === last;
    const body = $('#ranking');
    body.replaceChildren();
    codes.forEach((c,rank) => {
      const f = funds[c], r = row(c,i);
      const recent = f.points.slice(Math.max(0,i-19),i+1).map(p => p?.[2] ?? null);
      const tr = body.insertRow();
      tr.dataset.code = c;
      tr.innerHTML = `<td><div class="fund"><b>${rank+1}</b><div><button type="button" data-code="${c}"></button>
        <small>${c}　${c.startsWith('5')?'沪':'深'}　${f.enhanced?'增强':'普通'}${core.includes(c)?'<em>重点</em>':''}</small></div></div></td>
        <td data-label="规模 · 亿" class="size" style="--weight:${largest?r[3]*100/largest:0}%">${fmt(r[3])}</td><td data-label="份额 · 亿份">${fmt(r[0]/1e8)}</td>
        <td data-label="收盘 · 元">${fmt(r[1],3)}</td><td data-label="当日 · 亿">${amount(r[2])}</td>
        <td data-label="近 5 日 · 亿">${amount(rolling(recent,recent.length-1,5))}</td>
        <td data-label="近 20 日 · 亿">${amount(rolling(recent,recent.length-1,20))}</td>
        <td>${spark(recent)}</td>`;
      tr.querySelector('button').textContent = f.name;
    });
    if (!codes.length) body.innerHTML = '<tr><td colspan="8">该日期暂无符合条件的基金</td></tr>';
  }
  function refresh() {
    if (!members.some(c=>row(c,position) && scopeMatch(c) && styleMatch(c))) scope='all';
    $('#scopes').innerHTML = controls(scopes.map(k=>[k,names[k]]), 'scope');
    pressed('scope',scope);
    pressed('style',style);
    pressed('months',months);
    visible=members.filter(c=>scopeMatch(c) && styleMatch(c));
    totals=aggregate(visible);
    renderDay(position);
    draw(chart,totals,months,last,0);
  }
  function drawSingle() {
    const f=funds[selected];
    const series=aggregate([selected]);
    $('#singleMetrics').innerHTML=metrics(series,[selected],position);
    pressed('period',period);
    draw(singleChart,series,period,position,f.points.findIndex(Boolean));
  }
  function openFund(code) {
    selected=code;
    period=months;
    $('#fundTitle').textContent=funds[code].name+' · '+code+'　'+days[position];
    $('#detail').showModal();
    if (!singleChart) {
      singleChart=echarts.init($('#singleTrend'));
      singleChart.on('datazoom',()=>pressed('period',-1));
    }
    singleChart.resize();
    drawSingle();
  }
  root.addEventListener('click', e => {
    const b=e.target.closest('button');
    if (!b) return;
    const p=b.dataset;
    if (p.scope) { scope=p.scope; refresh(); }
    if (p.style) { style=p.style; refresh(); }
    if (p.months) { months=Number(p.months); pressed('months',months); draw(chart,totals,months,last,0); }
    if (p.period) { period=Number(p.period); drawSingle(); }
    if (p.code) openFund(p.code);
    if (b.id==='close') $('#detail').close();
    if (b.id==='previous') selectDay(position-1);
    if (b.id==='next') selectDay(position+1);
    if (b.id==='reset') selectDay(last);
  });
  $('#day').onchange=e=>selectDay(Number(e.target.value));
  $('#detail').onclick=e=>{if(e.target===$('#detail')) $('#detail').close();};
  chart.getZr().on('click',e=>{
    const xy=[e.offsetX,e.offsetY];
    if (chart.containPixel({gridIndex:0},xy)) {
      const i=chart.convertFromPixel({xAxisIndex:0},xy[0]);
      if (days[i]) selectDay(i);
    }
  });
  chart.on('datazoom',()=>pressed('months',-1));
  window.addEventListener('resize',()=>{
    chart.resize();
    if ($('#detail').open) singleChart.resize();
  });
  refresh();
})();
