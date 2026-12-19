(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const A = window.FUTURES_ARCHIVE, M = window.FuturesModel;
  if (!A?.days?.length || !M || !window.echarts) {
    $('error').hidden = false;
    return;
  }
  const names = {IC:'中证500', IM:'中证1000', IF:'沪深300'};
  const labels = {points:'贴水点数', rate:'贴水率', annual:'年化贴水率'};
  const terms = ['近月','次月','当季','下季'];
  const colors = ['#285bdb','#089486','#8460ce','#dc812a'];
  const saved = A.config.latest;
  const chart = echarts.init($('chart'));
  const fmt = new Intl.NumberFormat('zh-CN', {minimumFractionDigits:2, maximumFractionDigits:2});
  let code = 'IC', unit = 'rate', period = 0, chosen = '', latest = saved, busy = false;
  const enabled = [true,true,true,true];

  function value(x) {
    if (x == null) return '—';
    const n = Math.abs(x).toFixed(2);
    return (n === '0.00' ? '' : x < 0 ? '−' : '+') + n + (unit === 'points' ? '' : '%');
  }
  function tone(x) {
    return x > 0 ? 'positive' : x < 0 ? 'negative' : '';
  }
  function measure(day, vector, i) {
    const expiry = A.expiries[A.contracts[day][i]];
    return M.basis(vector[0],vector[i+1],day,expiry)?.[unit] ?? null;
  }
  function term(day, i, compact=false) {
    const month = A.contracts[day][i];
    const expiry = A.expiries[month];
    const days = (Date.parse(expiry)-Date.parse(day))/86400000;
    if (!days) return '交割日';
    return (A.estimated.includes(month) ? '约' : '') +
      (compact ? days+'天' : expiry.slice(5)+' 到期 · '+days+'天');
  }
  function current(c) {
    if (latest === saved) return ['15:00', ...A.daily[saved][c]];
    return A.minutes[latest][c]?.at(-1) || ['—',null,null,null,null,null];
  }
  function matrix() {
    $('asof').textContent = latest;
    $('asof').dateTime = latest;
    const months = A.contracts[latest];
    let html = '<div class="matrix-head"><div>指数 / 现货点位</div>';
    html += months.map((m,i) => '<div><strong>'+terms[i]+' · '+m+'</strong><small>'+term(latest,i)+'</small></div>').join('') + '</div>';
    for (const c of M.codes) {
      const [time, ...vector] = current(c);
      html += '<div class="matrix-row" data-code="'+c+'"><div><h3>'+names[c]+' <small>'+c+'</small></h3>'+
        '<strong class="spot">'+(vector[0] ? fmt.format(vector[0]) : '—')+'</strong><span class="spot-time">'+time+'</span></div>';
      html += months.map((m,i) => {
        // 远月有时晚一个或多个分钟。单独列明该合约的时间和匹配现货。
        const prior = !vector[i+1] && A.minutes[latest][c]?.findLast(r=>r[i+2]!=null);
        const pair = prior ? prior.slice(1) : vector;
        const v = measure(latest, pair, i);
        const price = pair[i+1];
        const earlier = prior ? '<small class="earlier">'+prior[0]+' · 现 '+fmt.format(pair[0])+'</small>' : '';
        return '<div class="quote" title="'+c+m+' · '+term(latest,i)+'"><span class="tenor">'+c+m+'</span>'+
          '<b class="'+tone(v)+'">'+value(v)+'</b><div class="row-foot">'+c+m+
          '<span>'+(price ? fmt.format(price) : '—')+'</span></div>'+earlier+'<span class="mobile-term">'+term(latest,i,true)+'</span></div>';
      }).join('') + '</div>';
    }
    $('matrix').innerHTML = html;
    const options = Object.keys(A.minutes).sort().reverse().map(d =>
      '<option value="'+d+'">'+d+(latest === d ? ' · 最新' : '')+'</option>').join('');
    if ($('session').innerHTML !== options) $('session').innerHTML = options;
    $('session').value = chosen || latest;
  }
  function series(day) {
    if (period) {
      const start = M.startDate(saved,period);
      return A.days.filter(d => d >= start).map(d => ({day:d, key:d, v:A.daily[d][code]}));
    }
    const data = new Map((A.minutes[day][code]||[]).map(([time,...v]) => [time,v]));
    return M.minutes.map(t => ({day,key:t,v:data.get(t)||[]}));
  }
  function draw(reset=true) {
    const day = chosen || latest;
    const points = series(day);
    const symbols = A.contracts[day];
    const mobile = $('chart').clientWidth < 520;
    $('title').textContent = names[code]+' · '+labels[unit]+'走势';
    $('session').hidden = !!period;
    $('range').hidden = !period;
    $('range').textContent = points[0].key + ' — ' + points.at(-1).key;
    $('curves').innerHTML = terms.map((term,i) =>
      '<button style="--line:'+colors[i]+'" data-value="'+i+'" aria-pressed="'+enabled[i]+'">'+
      (period ? term : code + symbols[i])+'</button>').join('');
    const lines = [];
    const changes = [];
    for (let j=1; j<points.length; j++) {
      if (A.contracts[points[j].day][0] !== A.contracts[points[j-1].day][0]) changes.push(j);
    }
    terms.forEach((name,i) => {
      if (!enabled[i]) return;
      const data = points.map(p => measure(p.day,p.v,i));
      // 中途打开或临时断网时，孤立报价也要可见，不跨缺口连线。
      const visible = data.map((y,j) => y!=null && data[j-1]==null && data[j+1]==null
        ? {value:y, symbolSize:6} : y);
      const sparse = visible.some(v => v?.symbolSize);
      lines.push({
        type:'line', id:String(i), name, data:visible, color:colors[i], showSymbol:sparse, showAllSymbol:true, symbol:'circle',
        symbolSize:sparse ? 0 : 5, lineStyle:{width:1.9}, connectNulls:false, animation:false,
        markLine: lines.length ? undefined : {
          silent:true, symbol:'none', label:{show:false}, lineStyle:{color:'#b8c7d9',type:'dashed',width:1},
          data: (period ? changes : [119]).map(xAxis => ({xAxis}))
        }
      });
    });
    const hasData = lines.some(line => line.data.some(n => n != null));
    const zoom = reset ? undefined : chart.getOption()?.dataZoom?.[0];
    chart.setOption({
      animation:false, textStyle:{fontFamily:'"Segoe UI","Microsoft YaHei",sans-serif'},
      grid:{top:20,left:5,right:mobile ? 16 : 25,bottom:period ? 55 : 11,containLabel:true},
      graphic: hasData ? [] : [{type:'text',left:'center',top:'middle',style:{text:'所选合约暂无可用数值',fill:'#526984',fontSize:13}}],
      tooltip:{
        trigger:'axis', confine:true, transitionDuration:0, backgroundColor:'#fffffffc',borderColor:'#dce5f2',
        textStyle:{fontSize:12,color:'#1e3555'},padding:10,
        axisPointer:{type:'line',snap:true,lineStyle:{color:'#6988b4',type:'dashed'}},
        formatter: items => {
          const p = points[items[0]?.dataIndex];
          if (!p) return '';
          const prefix = p.day + (period ? '' : ' '+p.key);
          let html = '<strong>'+prefix+'</strong><br>'+names[code]+'　'+(p.v[0] ? fmt.format(p.v[0]) : '—');
          terms.forEach((term,i) => {
            if (!enabled[i]) return;
            const v = measure(p.day,p.v,i);
            const price = p.v[i+1];
            html += '<br><span style="color:'+colors[i]+'">●</span> '+code+A.contracts[p.day][i]+
              '　'+(price ? fmt.format(price) : '—')+'　<b>'+value(v)+'</b>';
          });
          return html;
        }
      },
      xAxis:{
        type:'category',data:points.map(p=>p.key),boundaryGap:false,axisLine:{onZero:false,lineStyle:{color:'#d8e2f0'}},
        axisTick:{show:false},axisLabel:{fontSize:11,color:'#607590',margin:12,hideOverlap:true,
          interval:period ? 'auto' : i => (mobile ? [0,59,119,179,239] : [0,29,59,89,119,149,179,209,239]).includes(i),
          formatter:v => period ? v.slice(5) : v}
      },
      yAxis:{type:'value',scale:true,splitNumber:5,axisLabel:{fontSize:11,color:'#607590',
        formatter:x => x+(unit==='points' ? '' : '%')},splitLine:{lineStyle:{color:'#e8eef6'}}},
      dataZoom:period ? [
        {type:'inside',start:zoom?.start ?? 0,end:zoom?.end ?? 100,minValueSpan:4,zoomOnMouseWheel:'ctrl'},
        {type:'slider',height:21,bottom:6,borderColor:'#dbe4ef',fillerColor:'#285bdb18',showDetail:false,brushSelect:false}
      ] : [],
      series:lines
    },{notMerge:true});
    const expiring = !period && unit === 'annual' && term(day,0) === '交割日';
    $('chart-info').textContent = period ? '日线取收盘价，竖虚线为换月日。悬停或轻触查看当日合约。' :
      (expiring ? '近月合约今日交割，不计算年化。' : '') +
      (day > saved ? '分时仅显示已配对的分钟，缺失留空。' : '竖虚线为午休分界，悬停或轻触查看同一分钟的期现价格。');
    $('slices').innerHTML = period ? '' : '<div class="cut"><span>时间</span>'+
      symbols.map(m=>'<span>'+code+m+'</span>').join('')+'</div>'+
      points.filter(p=>['09:31','10:00','10:30','11:30','13:30','14:00','14:30','15:00'].includes(p.key) && p.v.length)
        .map(p=>'<div class="cut"><span>'+p.key+'</span>'+symbols.map((m,i)=>{
          const v=measure(day,p.v,i);
          return '<span><b class="'+tone(v)+'">'+value(v)+'</b></span>';
        }).join('')+'</div>').join('');
  }
  function group(id, set) {
    $(id).addEventListener('click',e => {
      const button = e.target.closest('button');
      if (!button) return;
      for (const item of $(id).children) item.setAttribute('aria-pressed',String(item===button));
      set(button.dataset.value);
      draw();
    });
  }
  group('units',v=>{ unit=v; matrix(); });
  group('indexes',v=>{ code=v; });
  group('periods',v=>{ period=Number(v); });
  $('session').onchange = e => { chosen = e.target.value === latest ? '' : e.target.value; draw(); };
  $('curves').onclick = e => {
    const i = e.target.dataset.value;
    if (i == null || (enabled[i] && enabled.filter(Boolean).length === 1)) return;
    enabled[i] = !enabled[i];
    draw(false);
    $('curves').children[i].focus({preventScroll:true});
  };
  new ResizeObserver(()=>{chart.resize();draw(false);}).observe($('chart'));

  const source = 'https://futsseapi.eastmoney.com/list/220?orderBy=dm&sort=asc&pageIndex=0&pageSize=500';
  const indexSource = 'https://web.ifzq.gtimg.cn/appstock/app/day/query?code=';
  async function get(url) {
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(),9000);
    try {
      const result = await fetch(url, {cache:'no-store',credentials:'omit',signal:abort.signal});
      if (!result.ok) throw new Error('行情不可用');
      return await result.json();
    } finally {
      clearTimeout(timeout);
    }
  }
  function note(text, warn=false) {
    $('status').textContent = text;
    $('status').classList.toggle('warn',warn);
  }
  function state() {
    const phase = M.market(A,Date.now());
    $('state').classList.toggle('live',phase.poll);
    $('state').textContent = phase.label + (phase.poll ? ' · 每分钟查询' : '');
    return phase;
  }
  // 重载时恢复本标签已收到的分钟。正式归档优先，不把缺失分钟填成平盘。
  const key = 'basis-session-v1';
  function restore() {
    try {
      const first = state();
      const cache = JSON.parse(sessionStorage.getItem(key));
      if (cache?.day !== first.target || cache.day <= saved) return;
      const frame = cache.frame;
      for (const c of M.codes) {
        if (!Array.isArray(frame[c]) || !frame[c].every(r => Array.isArray(r) && r.length === 6 &&
          M.minutes.includes(r[0]) && r.slice(1).every(n => n === null || (Number.isFinite(n) && n>0)))) return;
      }
      A.minutes[cache.day] = frame;
      latest = cache.day;
    } catch { /* 浏览器可能禁用存储 */ }
  }
  async function update(manual=false) {
    const {target,day,time,poll} = state();
    if (busy || document.hidden || !target || target < latest) return;
    if (!manual && !poll && (target === saved || (target === latest && M.codes.every(c => current(c)[0] === '15:00' && !current(c).includes(null))))) return;
    busy = true;
    $('refresh').disabled = true;
    note('正在核对期货与现货时间…');
    try {
      const months = A.contracts[target];
      const quotes = await Promise.allSettled([get(source), ...M.codes.map(c=>get(indexSource+M.indexes[c]))]);
      const now = M.beijing(Date.now());
      const ticks = M.futuresRows(quotes[0].value,target,months,now.day === target ? now.time : '23:59');
      const frame = {};
      let total = 0, matching = 0;
      M.codes.forEach((c,i)=>{
        const spots = M.spotRows(quotes[i+1].value,c,target);
        const pairs = new Map();
        months.forEach((m,j)=>{
          const tick = ticks.get(c+m);
          if (!tick || !spots.has(tick.time)) return;
          pairs.set(c+m,[[tick.time,tick.price]]);
          total++;
          if (target === saved && tick.time === '15:00' &&
              spots.get(tick.time) === A.daily[saved][c][0] && tick.price === A.daily[saved][c][j+1]) matching++;
        });
        frame[c] = M.join(c,months,spots,pairs,target > saved ? A.minutes[target]?.[c] : []);
      });
      if (!total) throw new Error('未取得同一分钟的报价');
      if (target === saved) {
        note(now.time+(matching===12 ? ' 已核对全部 12 份合约及对应指数，收盘价一致' :
          ' 仅核对到 '+matching+' 份一致的收盘报价，保留盘后归档'),matching!==12);
        return;
      }
      A.minutes[target] = frame;
      latest = target;
      try { sessionStorage.setItem(key,JSON.stringify({day:target,frame})); } catch { /* 可关闭会话存储 */ }
      matrix();
      if (!chosen && !period) draw(false);
      const delayed = target === day && poll && M.codes.some(c => {
        const t = current(c)[0];
        return t === '—' || (t < time && !(t==='11:30' && time<'13:00') && t!=='15:00');
      });
      const partial = total < 12 || M.codes.some(c=>current(c).includes(null));
      note(now.time+' 检查 · '+(partial ? '部分合约缺少同分钟报价 · ' : '')+
           (delayed ? '行情有延迟，请以各行时间为准' : '按各行时间配对，期指可能延迟约 15 分钟'),partial);
    } catch {
      note(time+' 暂无可配对的新行情，保留 '+latest+' 已有数据'+(poll ? '，下分钟重试' : ''),true);
    } finally {
      busy = false;
      $('refresh').disabled = false;
    }
  }
  restore();
  matrix();
  draw();
  note(latest === saved ? '北京时间 15:00 收盘 · 盘中每分钟查询，期指行情可能延迟约 15 分钟' : '已恢复本次浏览记录，时间见各指数');
  $('refresh').onclick = () => update(true);
  document.addEventListener('visibilitychange',()=>{ if (!document.hidden) update(); });
  setInterval(()=>{ if (!document.hidden && state().poll) update(); },60000);
  update();
})();
