(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const data = window.SEMIS?.cta;
  const names = {SPX:'标普 500', NDX:'纳斯达克 100', RUT:'罗素 2000', SOX:'费城半导体'};
  const states = {long:'偏多', flat:'中性', short:'偏空'};
  if (!data?.days?.length || !Object.keys(names).every(k => data.tickers?.[k])) {
    $('notice').textContent = '暂时没有可用的完整指数数据。';
    return;
  }
  const {days, tickers, rankDays, neutral} = data;
  let code = 'SPX', horizon = '21', range = '260';
  const number = (x, digits=1) => x == null ? '—' :
    x.toLocaleString('en-US', {minimumFractionDigits:digits, maximumFractionDigits:digits});
  function signed(x, digits=1, unit='%') {
    if (x == null) return '—';
    const n = Number(x.toFixed(digits));
    return (n > 0 ? '+' : n < 0 ? '−' : '') + number(Math.abs(n),digits) + unit;
  }
  const tone = x => x > .04999 ? 'positive' : x < -.04999 ? 'negative' : '';
  const meter = x => `<div class="meter" aria-hidden="true"><i class="${tone(x)}" style="width:${Math.abs(x)/2}%;left:${50+Math.min(x,0)/2}%"></i></div>`;
  function active(id, key, value) {
    $(id).querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset[key] === value));
  }
  $('asof').textContent = $('asof').dateTime = data.date;
  $('dashboard').hidden = false;
  if (window.SEMIS.failed?.some(x => x === 'cta' || Object.keys(names).some(k => x === 'price'+k)) ||
      window.SEMIS.market?.date > data.date || Date.now() - Date.parse(data.date) > 6*86400000) {
    $('notice').textContent = '最新一期行情可能未齐，以下保留 '+data.date+' 的完整快照。';
  } else $('notice').hidden = true;
  $('markets').innerHTML = Object.entries(names).map(([k,name]) => {
    const r = tickers[k];
    return `<button data-code="${k}"><span><b>${k}</b>${name}</span>
      <span><strong>${number(r.price,2)}</strong><em class="${tone(r.change)}">${signed(r.change,2)}</em></span>
      <span>模型净仓位<b>${signed(r.net)}</b></span></button>`;
  }).join('');

  function overview(r) {
    $('position').innerHTML = `<div class="between"><h2>${code} · 模型净仓位</h2>
      <b class="badge ${r.regime}">${states[r.regime]}</b></div>
      <strong>${signed(r.net)}</strong>
      ${meter(r.net)}<div class="between"><span>空 −100%</span><span>0</span><span>多 +100%</span></div>
      <div class="metrics"><div>近 5 日变化<b>${signed(r.week,1,'')}<small> 个百分点</small></b></div>
      <div>${rankDays} 日仓位分位<b>${number(r.rank)}%</b></div>
      <div>年化波动率<b>${number(r.vol)}%</b></div><div>风险缩放 · 目标 ${data.target}%<b>${r.scale == null ? '—' : number(r.scale,2)+'×'}</b></div></div>`;
    $('legs').innerHTML = `<div class="leg captions"><span>周期 / 权重</span><span>趋势信号</span><span>慢均线</span><span>价格偏离</span></div>` +
      r.signals.map((s,i) => `<div class="leg">
        <div><b>${['短期','中期','长期'][i]}</b> <small>${Math.round(s.weight*100)}%</small><small>${s.fast} / ${s.slow} 日</small></div>
        <div class="signal"><b class="${tone(s.signal)}">${s.signal > .05 ? '多' : s.signal < -.05 ? '空' : '平'} ${number(Math.abs(s.signal))}</b>${meter(s.signal)}</div>
        <b>${number(s.pivot,2)}</b><b class="${tone(s.gap)}">${signed(s.gap,2)}</b>
      </div>`).join('');
    const nearest = r.signals.reduce((a,b) => Math.abs(a.gap)<Math.abs(b.gap) ? a : b);
    const leg = r.signals.find(s => s.signal*s.gap < 0) || nearest;
    const relative = n => n > 0 ? '高于' : n < 0 ? '低于' : '等于';
    const direction = leg.signal > .05 ? '偏多' : leg.signal < -.05 ? '偏空' : '持平';
    $('reading').textContent = `收盘价${relative(leg.gap)}${leg.slow} 日线，${leg.signal*leg.gap<0?'但':''}${leg.fast} 日均线（${number(leg.fastMA,2)}）${relative(leg.fastMA-leg.pivot)}${leg.slow} 日均线（${number(leg.pivot,2)}），该周期信号${direction}。`;
  }

  function scenarios(r) {
    $('paths').innerHTML = `<div class="pathHeader"><span>时间</span><span>上涨 +1σ</span><span>横盘</span><span>下跌 −1σ</span></div>` +
      ['5','21'].map(h => `<div class="pathRow"><h3>${h==='5'?'一周':'一个月'}<small>${h} 个交易日</small></h3>${r.scenarios[h].standard.map(p =>
        `<div class="case"><div>${number(p.price,0)} <span>${signed(p.move)}</span></div>
          <strong class="${tone(p.delta)}">${signed(p.delta,1,'')}</strong><small>净仓 ${signed(p.exposure)}</small></div>`
      ).join('')}</div>`).join('');
    project();
  }

  function project() {
    const move = Number($('shock').value);
    $('move').textContent = signed(move,0);
    $('projection').innerHTML = ['5','21'].map(h => {
      const p = tickers[code].scenarios[h].custom[move+20];
      return `<span>${h} 日后净仓 <b class="${tone(p.exposure)}">${signed(p.exposure)}</b></span>`;
    }).join('');
  }

  function compare() {
    const r = tickers[code], sample = r.samples[horizon];
    active('horizons','h',horizon);
    $('evidence').innerHTML = `<div class="stat captions"><span>期初仓位</span><span>样本数</span><span>上涨比例</span><span>涨跌中位数</span></div>` +
      ['long','flat','short','all'].map(k => {
        const s = sample[k], current = k === r.regime;
        return `<div class="stat${current?' current':''}"><b>${states[k] || '全部'}${current?' · 当前':''}</b>
          <span>${s.n}</span><span>${s.win == null ? '—' : number(s.win)+'%'}</span><span>${signed(s.median,2)}</span></div>`;
      }).join('');
    const n = sample[r.regime].n;
    $('sampleNote').textContent = `${days[0]} 至 ${data.date}，以 ${data.anchor} 为锚点，每 ${horizon} 个交易日取一次信号，统计随后 ${horizon} 日指数涨跌。仅计完整、不重叠区间。${n<30?'当前分组不足 30 个样本，结果容易受个别时段影响。':''}历史上涨比例不能当作预测概率或策略胜率。`;
  }

  const plot = window.echarts?.init($('history'));
  function firstIndex() {
    if (range === 'all') return 0;
    if (range === '260') return Math.max(0,days.length-260);
    const d = new Date(data.date);
    const day = d.getUTCDate();
    d.setUTCMonth(d.getUTCMonth()-Number(range), 1);
    const maxDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth()+1, 0)).getUTCDate();
    d.setUTCDate(Math.min(day,maxDay));
    const start = d.toISOString().slice(0,10);
    return days.findIndex(x => x >= start);
  }
  function view(start, end) {
    $('span').textContent = `${days[start]} — ${days[end]} · ${end-start+1} 个交易日`;
    active('ranges','range', start === firstIndex() && end === days.length-1 ? range : '');
  }
  function historyPlot() {
    if (!plot) {
      $('history').textContent = '图表组件加载失败，请刷新页面。';
      return;
    }
    const r = tickers[code], start = firstIndex(), end = days.length-1;
    const zoom = {startValue:start, endValue:end, minValueSpan:4, filterMode:'filter'};
    const base = r.performance[end];
    const lines = {type:'line', showSymbol:false, lineStyle:{width:2}, emphasis:{disabled:true}};
    const label = {fontSize:11, color:'#526984', hideOverlap:true};
    plot.setOption({
      animation:false, color:['#173e71','#be8324'],
      legend:{top:5, itemWidth:18, textStyle:{color:'#38516e'}, selectedMode:false},
      tooltip:{trigger:'axis', confine:true, renderMode:'richText', axisPointer:{type:'line'}},
      grid:{top:48,left:6,right:6,bottom:65,containLabel:true},
      xAxis:{type:'category', boundaryGap:false, data:days, axisLabel:{...label,formatter:v=>v.slice(2).replaceAll('-','/')}, axisTick:{show:false}, axisLine:{onZero:false,lineStyle:{color:'#d5deea'}}},
      yAxis:[
        {type:'value', min:-100,max:100,interval:50,axisLabel:{...label,formatter:'{value}%'},splitLine:{lineStyle:{color:'#e3ebf1'}}},
        {type:'value',scale:true,axisLabel:label,splitLine:{show:false}}
      ],
      dataZoom:[{...zoom,type:'inside',zoomOnMouseWheel:true,preventDefaultMouseMove:false},
        {...zoom,type:'slider',bottom:10,height:28,left:42,right:35,brushSelect:false,showDetail:false,moveHandleSize:0,
          handleIcon:'path://M4 0 H12 Q16 0 16 4 V24 Q16 28 12 28 H4 Q0 28 0 24 V4 Q0 0 4 0 Z M6 9 V19 M10 9 V19',
          handleSize:'100%',handleStyle:{color:'#fff',borderColor:'#628cc1',borderWidth:1.3},
          fillerColor:'rgba(48,105,192,.16)'}],
      series:[
        {...lines,name:'模型净仓位',data:r.exposure,tooltip:{valueFormatter:v=>signed(v)},
          markArea:{silent:true,data:[
            [{yAxis:0,itemStyle:{color:'#1186720a'}},{yAxis:100}],
            [{yAxis:-100,itemStyle:{color:'#cf433c0a'}},{yAxis:0}]
          ]},
          markLine:{silent:true,symbol:'none',label:{show:false},lineStyle:{color:'#8293aa',type:'dashed'},data:[{yAxis:0}]}},
        {...lines,name:code+' 相对走势',yAxisIndex:1,data:r.performance.map(x => 100*x/base),lineStyle:{width:1.6},tooltip:{valueFormatter:v=>number(v,2)}}
      ]
    }, true);
    view(start,end);
  }
  if (plot) {
    plot.on('datazoom', () => {
      const {startValue,endValue} = plot.getOption().dataZoom[0];
      view(startValue,endValue);
    });
    new ResizeObserver(() => plot.resize()).observe($('history'));
  }
  $('method').innerHTML = `<p><b>趋势</b>　短、中、长期分别取 5 / 50、20 / 120、50 / 200 日简单均线。信号为 100 × tanh[(快线 ÷ 慢线 − 1) ÷ 5 日波动率]，正值偏多，负值偏空。价格偏离为收盘价相对慢均线的涨跌幅。</p>
    <p><b>仓位</b>　三档按 20%、35%、45% 加权，再乘以风险缩放倍数，仓位限制在 ±100%。净仓位 ≥ +${neutral}% 为偏多，≤ −${neutral}% 为偏空，其余为中性。分位比较最近 ${rankDays} 日的仓位，按并列平均排名从 0% 到 100% 换算。</p>
    <p><b>波动</b>　日收益平方按 ${data.decay} 衰减系数做指数加权，乘 252 后开方得到年化波动率。风险缩放倍数为 ${data.target}% 除以年化波动率，上限 ${data.limit} 倍。N 日波动率为年化值乘以 √(N / 252)。</p>
    <p><b>情景</b>　沿假设路径滚动均线，计算期末仓位减去当前仓位。由 −20% 到 −30% 记为 −10 个百分点，表示净空头增加。自定义滑块对两个期限使用相同的累计涨跌幅。</p>`;

  function select() {
    const key = location.hash.slice(1).toUpperCase();
    code = Object.hasOwn(names,key) ? key : 'SPX';
    active('markets','code',code);
    overview(tickers[code]);
    scenarios(tickers[code]);
    historyPlot();
    compare();
  }
  $('markets').onclick = e => {
    const b = e.target.closest('button');
    if (b) location.hash = b.dataset.code;
  };
  $('ranges').onclick = e => {
    if (e.target.dataset.range) { range = e.target.dataset.range; historyPlot(); }
  };
  $('horizons').onclick = e => {
    if (e.target.dataset.h) { horizon = e.target.dataset.h; compare(); }
  };
  $('shock').oninput = project;
  $('reset').onclick = () => { $('shock').value = 0; project(); };
  window.addEventListener('hashchange',select);
  select();
})();
