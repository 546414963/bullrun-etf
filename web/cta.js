(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const data = window.SEMIS?.cta;
  const names = {SPX:'标普 500', NDX:'纳斯达克 100', RUT:'罗素 2000', SOX:'费城半导体'};
  const states = {long:'偏多', flat:'中性', short:'偏空'};
  if (data?.version !== 2 || !data.days?.length || !Object.keys(names).every(k => data.tickers?.[k])) {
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
    $('legs').innerHTML = '<div class="leg captions"><span>周期 / 均线（日）</span><span>趋势信号</span><span>持仓策略</span><span>净仓贡献</span></div>' +
      r.signals.map((s,i) => `<div class="leg">
        <div><b>${['短期','中期','长期'][i]}</b><small>${s.pairs.map(pair=>pair.join('/')).join(' · ')}</small></div>
        <div class="signal"><b class="${tone(s.signal)}">${s.signal > .05 ? '多' : s.signal < -.05 ? '空' : '平'} ${number(Math.abs(s.signal))}</b>${meter(s.signal)}</div>
        <b>${s.active} <small>/ 4</small></b><b class="${tone(s.contribution)}">${signed(s.contribution)}</b>
      </div>`).join('');
    const held = r.signals.reduce((n,s) => n+s.active,0);
    $('reading').textContent = `每个周期用两组指数移动均线判断方向，分成四种止损设置。当前 12 个策略中有 ${held} 个持仓，净仓贡献已计入风险缩放。`;
    $('pressure').innerHTML = ['sell','cover'].map(side => {
      const sell = side === 'sell', triggers = r.stops[side];
      const values = [...new Set(triggers.map(x=>x.price))].sort((a,b)=>a-b);
      const nearest = sell ? values.at(-1) : values[0];
      const gap = 100*(nearest/r.price-1);
      return `<article><div class="between"><h3>${sell?'多头止损':'空头回补'}</h3>
        ${values.length ? `<b class="${sell?'negative':'positive'}">最近 ${signed(gap,2)}</b>` : ''}</div>
        ${values.length ? `<strong>${number(values[0],2)}${values.length>1?' – '+number(values.at(-1),2):''}</strong>
          ${triggers.length} 个策略 · ${values.length} 个触发点位` :
          `<strong class="empty">暂无有效点位</strong>当前没有设置该方向止损的持仓`}
      </article>`;
    }).join('');
  }

  const band = p => `${signed(p.low,1,'')} 至 ${signed(p.high,1,'')}`;
  function scenarios(r) {
    $('paths').innerHTML = `<div class="pathHeader"><span>时间</span><span>上涨 +1σ</span><span>横盘</span><span>下跌 −1σ</span></div>` +
      ['5','21'].map(h => `<div class="pathRow"><h3>${h==='5'?'一周':'一个月'}<small>${h} 个交易日</small></h3>${r.scenarios[h].standard.map(p =>
        `<div class="case"><div>${number(p.price,0)} <span>${signed(p.move)}</span></div>
          <strong class="${tone(p.delta)}">${signed(p.delta,1,'')}</strong>
          <small class="scenario-band">${band(p)}</small><small>净仓 ${signed(p.exposure)}</small></div>`
      ).join('')}</div>`).join('');
    $('pathNote').textContent = `±1σ 表示该期限的一倍波动幅度。用波动率相近的历史走势模拟 ${r.scenarios['5'].n} 条路径，固定期末涨跌幅，逐日重算仓位。区间表示仓位变化的第 25 至 75 分位，不是价格预测。`;
    project();
  }

  function project() {
    const move = Number($('shock').value);
    $('move').textContent = signed(move,0);
    $('projection').innerHTML = ['5','21'].map(h => {
      const p = tickers[code].scenarios[h].custom[move+20];
      return `<span>${h} 日后净仓 <b class="${tone(p.exposure)}">${signed(p.exposure)}</b>
        <small>变化 ${band(p)} 个百分点</small></span>`;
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
    const {n,spread,offsets} = sample[r.regime];
    $('stability').textContent = spread ?
      `将抽样起点逐日平移，${offsets} 组结果中，${states[r.regime]}组与全样本的上涨比例之差为 ${signed(spread[0],1,'')} 至 ${signed(spread[1],1,'')} 个百分点。${spread[0]<0 && spread[1]>0?'换个起点，结论就可能反转。':''}` :
      '当前方向暂无可供对照的完整样本。';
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
  const ref = data.reference || {};
  const stale = key => ref.failed?.includes(key) ? ' · 本次更新失败' : '';
  const metric = (label,value,style='') => `<div>${label}<b class="${style}">${value}</b></div>`;
  const ratio = ([long,short,oi]) => 100*(long-short)/oi;
  let fundPlot, years = '3';
  function observations(r) {
    const rows = ref.tff?.[code], quote = ref[code];
    const covered = code !== 'SOX';
    $('coverage').hidden = $('observations').hidden = false;
    $('reportDate').textContent = '';
    $('fundHistory').hidden = !rows;
    $('reported').innerHTML = $('futures').innerHTML = '';
    if (!covered) {
      $('coverage').textContent = '费城半导体指数暂无可对照的同口径 CFTC 持仓数据，仅展示趋势模型。';
      $('observations').hidden = true;
      return;
    }
    if (quote) {
      $('futures').innerHTML = `<a href="https://finance.yahoo.com/quote/${quote.symbol}%3DF/history/">${quote.symbol} 期货 · ${quote.date}</a>${stale(code)}
        <span>收盘 <b>${number(quote.price,2)}</b></span><span>成交量 <b>${number(quote.volume,0)}</b> 手</span>
        ${quote.volumeDate && quote.volumeDate !== quote.date ? '当日成交量重复或缺失，沿用 '+quote.volumeDate+' 数据。' : ''}`;
    } else $('futures').textContent = '暂无同日期的期货行情';
    $('coverage').hidden = !!rows;
    if (!rows) {
      $('coverage').textContent = '暂未取得该指数的 CFTC 持仓数据。';
      return;
    }
    const dates = Object.keys(rows).sort();
    const end = dates.at(-1), last = rows[end], prev = rows[dates.at(-2)];
    const [long,short,oi] = last, net = long-short, c = r.comparison;
    const change = prev ? net-(prev[0]-prev[1]) : null;
    $('reportDate').textContent = `CFTC · ${code} E-mini · 持仓日 ${end}${stale('tff')}`;
    $('reported').innerHTML = [
      metric('净持仓（手）',signed(net,0,''),tone(net)),
      metric('较上期（手）',signed(change,0,''),tone(change)),
      metric('净持仓占比',signed(ratio(last),2)),
      metric(`近 ${c.periods} 期占比分位`,c.rank==null?'—':number(c.rank)+'%'),
      metric('多头 / 空头（手）',number(long,0)+' / '+number(short,0)),
      metric('未平仓量（手）',number(oi,0))
    ].join('');
    const weak = Math.abs(c.correlation)<.2;
    const context = c.rank == null ? '' : `当前${net<0?'为净空头':net>0?'为净多头':'多空持平'}。分位越高，说明净持仓占比在近 ${c.periods} 期中排名越靠前。`;
    $('comparison').innerHTML = c.correlation == null ? '可匹配的变动不足或缺少波动，暂无法计算相关系数。' :
      `${context}截至 ${c.through}，全历史共 ${c.n} 段可比较的变动，净持仓占比变化与模型净仓位变化的相关系数为 <b>${signed(c.correlation,3,'')}</b>。${weak?'两者线性关系较弱。':c.correlation<0?'样本内两者倾向反向变化。':'样本内两者倾向同向变化。'}`;
    drawFunds();
  }

  function drawFunds() {
    active('fundRanges','years',years);
    const rows = ref.tff?.[code];
    if (!rows) return;
    if (!window.echarts) {
      $('fundChart').textContent = '图表组件加载失败，请刷新页面。';
      return;
    }
    if (!fundPlot) {
      fundPlot = window.echarts.init($('fundChart'));
      new ResizeObserver(() => {
        if ($('fundChart').clientWidth) fundPlot.resize();
      }).observe($('fundChart'));
    }
    let dates = Object.keys(rows).sort();
    if (years !== 'all') {
      const last = dates.at(-1);
      const cut = (Number(last.slice(0,4))-Number(years))+last.slice(4);
      dates = dates.filter(d=>d>=cut);
    }
    fundPlot.resize();
    const label = {fontSize:11, color:'#526984', hideOverlap:true};
    fundPlot.setOption({
      animation:false,
      grid:{top:14,left:4,right:12,bottom:6,containLabel:true},
      tooltip:{trigger:'axis',confine:true,renderMode:'richText',formatter:items=>{
        const day = items[0].name, row = rows[day];
        return `${day}\n净持仓  ${signed(row[0]-row[1],0,' 手')}\n占比  ${signed(ratio(row),2)}\n未平仓  ${number(row[2],0)} 手`;
      }},
      xAxis:{type:'category',data:dates,boundaryGap:false,axisLine:{onZero:false,lineStyle:{color:'#d9e3ec'}},axisTick:{show:false},axisLabel:{...label,formatter:v=>v.slice(2).replaceAll('-','/')}},
      yAxis:{type:'value',axisLabel:{...label,formatter:'{value}%'},splitNumber:4,splitLine:{lineStyle:{color:'#e8edf4'}}},
      series:[{name:'净持仓占比',type:'line',showSymbol:false,data:dates.map(d=>ratio(rows[d])),
        lineStyle:{color:'#226ca3',width:1.8},areaStyle:{color:'#2871ad16'},
        markLine:{silent:true,symbol:'none',label:{show:false},lineStyle:{color:'#8596ab',type:'dashed'},data:[{yAxis:0}]}}]
    },true);
  }

  function institutions() {
    const quarter = Object.keys(ref.aum||{}).sort().at(-1);
    const date = Object.keys(ref.sg||{}).sort().at(-1);
    const [total,systematic] = ref.aum?.[quarter] || [];
    const [month,year] = ref.sg?.[date] || [];
    $('institutions').innerHTML = `<article>
      <div class="between"><h3><a href="https://ionanalytics.com/barclayhedge/solutions/assets-under-management/cta-industry-assets-under-management/">BarclayHedge · 亿美元</a></h3>
        <span>季度估计 · ${quarter || '暂无数据'}${stale('aum')}</span></div>
      ${quarter ? `<div class="pair">${metric('管理期货总规模',number(total*10))}${metric('其中系统化交易',number(systematic*10))}</div>` : ''}
      </article><article><div class="between">
      <h3><a href="https://portal.barclayhedge.com/cgi-bin/indices/displayHfIndex.cgi?indexCat=SG-Prime-Services-Indices&amp;indexName=SG-Trend-Index">SG Trend · 预估收益</a></h3>
        <span>${date || '暂无数据'}${stale('sg')}</span></div>
      ${date ? `<div class="pair">${metric('本月以来',signed(month,2),tone(month))}${metric('今年以来',signed(year,2),tone(year))}</div>` : ''}
      </article>`;
  }

  $('fundRanges').onclick = e => {
    if (e.target.dataset.years) { years = e.target.dataset.years; drawFunds(); }
  };
  institutions();

  $('method').innerHTML = `<p><b>趋势</b>　每个周期取两组快慢指数移动均线。将快慢线的相对偏离除以日波动率及该组均线在随机游走下的理论波动倍数，经 tanh 映射到 −1 至 +1 后取平均。表中信号放大 100 倍。</p>
    <p><b>仓位</b>　每种周期分成四份，三份设移动止损，一份只跟随趋势。12 份等权，空仓贡献为零。信号乘以风险缩放后合成净仓位，≥ +${neutral}% 为偏多，≤ −${neutral}% 为偏空，其余为中性。分位按近 ${rankDays} 日并列平均排名，换算至 0% 到 100%。</p>
    <p><b>止损</b>　以收盘价乘以 exp(±k × 5 日波动率) 设置止损，k 取 1、1.5、2。多头止损只上移，空头止损只下移。收盘触及前一日止损线后平仓，同方向需突破此前 10 日收盘极值才重新入场。持仓时信号反向则直接换向。</p>
    <p><b>波动</b>　日简单收益率平方按 ${data.decay} 衰减系数加权，乘 252 后开方得到年化波动率。风险缩放为 ${data.target}% 除以年化波动率，最高 1 倍。N 日波动率为年化值乘以 √(N / 252)。</p>
    <p><b>情景</b>　选取起点波动率接近当前的非重叠历史区间，去除对数收益趋势，按波动率缩放，再叠加指定的累计涨跌幅。每条路径逐日重算趋势、止损与风险，期末净仓减当前净仓即为调仓幅度。由 −20% 变为 −30% 记作 −10 个百分点。</p>
    <p><b>公开持仓</b>　CFTC 的 E-mini 杠杆基金多头减空头，再除以合约总未平仓量。分位使用最近 156 期。相关系数比较相邻持仓日之间该占比和模型净仓位的变化，按共同日期计算 Pearson 相关，间隔超过 10 天跳过。仅用于事后对照。</p>`;

  function select() {
    const key = location.hash.slice(1).toUpperCase();
    code = Object.hasOwn(names,key) ? key : 'SPX';
    active('markets','code',code);
    overview(tickers[code]);
    observations(tickers[code]);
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
