(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const A = window.FUTURES_ARCHIVE, M = window.FuturesModel, F = window.FuturesFeed;
  if (!A?.days?.length || !M || !F || !window.echarts) {
    $('error').hidden = false;
    return;
  }
  const names = {IC:'中证500', IM:'中证1000', IF:'沪深300'};
  const labels = {points:'贴水点数', rate:'贴水率', annual:'年化贴水率'};
  const terms = ['近月','次月','当季','下季'];
  const colors = ['#2e5bcb','#098ead','#895bc9','#ca8121'];
  const style = getComputedStyle(document.querySelector('main'));
  const red = style.getPropertyValue('--discount').trim(), green = style.getPropertyValue('--premium').trim();
  const saved = A.config.latest;
  const chart = echarts.init($('chart'));
  const fmt = new Intl.NumberFormat('zh-CN', {minimumFractionDigits:2, maximumFractionDigits:2});
  let code = 'IC', secondary = $('units').querySelector('[aria-pressed=true]').dataset.value;
  let period = 0, chosen = '', latest = saved, busy = false;
  let selected = -1, lastIntraday = '';

  function value(x,unit) {
    if (x == null) return '—';
    const n = Math.abs(x).toFixed(2);
    return (n === '0.00' ? '' : x < 0 ? '−' : '+') + n + (unit === 'points' ? '' : '%');
  }
  function tone(x) {
    if (x == null || Math.abs(x).toFixed(2)==='0.00') return '';
    return x > 0 ? 'positive' : x < 0 ? 'negative' : '';
  }
  function measure(day, vector, i) {
    const expiry = A.expiries[A.contracts[day][i]];
    return M.basis(vector[0],vector[i+1],day,expiry);
  }
  function figures(basis, withLabel=false) {
    const points = basis?.points, rate = basis?.[secondary];
    const label = secondary==='annual' ? '年化' : '贴水率';
    return '<b class="points '+tone(points)+'">'+value(points,'points')+'</b>'+
      '<span class="aux '+tone(rate)+'">'+(withLabel ? '<small>'+label+'</small>' : '')+value(rate,secondary)+'</span>';
  }
  function term(day, i, compact=false) {
    const month = A.contracts[day][i];
    const expiry = A.expiries[month];
    const days = M.daysLeft(day,expiry);
    if (!days) return secondary === 'annual' && !compact ? '交割日 · 不年化' : '交割日';
    return (A.estimated.includes(month) ? '约' : '') +
      (compact ? days+'天' : expiry.slice(5)+' 到期 · '+days+'天');
  }
  function current(c) {
    if (latest === saved) return ['15:00', ...A.daily[saved][c]];
    return A.minutes[latest][c]?.at(-1) || ['—',null,null,null,null,null];
  }
  function delayLabel(time) {
    const lag = M.lagMinutes(latest,time,Date.now());
    return lag ? '延迟约 '+lag+' 分钟' : '';
  }
  function matrix() {
    $('asof').textContent = latest;
    $('asof').dateTime = latest;
    const months = A.contracts[latest];
    let html = '<div class="matrix-head"><div>指数 / 现货点位</div>';
    html += months.map((m,i) => '<div><strong style="--line:'+colors[i]+'">'+terms[i]+' · '+m+'</strong><small>'+term(latest,i)+'</small></div>').join('') + '</div>';
    for (const c of M.codes) {
      const [time, ...vector] = current(c);
      html += '<div class="matrix-row" data-code="'+c+'"><div><h3>'+names[c]+' <small>'+c+'</small></h3>'+
        '<span class="spot">'+(vector[0] ? fmt.format(vector[0]) : '—')+'</span><span class="spot-time">'+
        time+'</span><span class="lag">'+delayLabel(time)+'</span></div>';
      html += months.map((m,i) => {
        // 远月有时晚一个或多个分钟。单独列明该合约的时间和匹配现货。
        const prior = !vector[i+1] && A.minutes[latest][c]?.findLast(r=>r[1]!=null && r[i+2]!=null);
        const pair = prior ? prior.slice(1) : vector;
        const basis = measure(latest, pair, i);
        const price = pair[i+1];
        const earlier = prior ? '<small class="earlier">'+prior[0]+' · 现 '+fmt.format(pair[0])+'</small>' : '';
        return '<div class="quote" title="'+c+m+' · '+term(latest,i)+'"><span class="tenor">'+c+m+'</span>'+
          figures(basis,true)+'<div class="row-foot">'+c+m+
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
  function legend(symbols) {
    const controls = $('curves');
    if (!controls.childElementCount) {
      controls.innerHTML = '<button class="compare" data-value="-1">全部对比</button>' +
        terms.map((_,i)=>'<button style="--line:'+colors[i]+'" data-value="'+i+'"></button>').join('');
    }
    for (const button of controls.children) {
      const i = Number(button.dataset.value);
      button.setAttribute('aria-pressed',String(selected===i));
      if (i<0) continue;
      const text = period ? terms[i] : code+symbols[i];
      button.textContent = text;
      button.title = '单看'+text;
    }
  }
  function tooltip(p, indices) {
    if (!p) return '';
    const date = p.day+(period ? '' : ' '+p.key);
    let html = '<strong>'+date+'</strong><div class="tip-index">'+names[code]+' · 现货 '+
      (p.v[0] ? fmt.format(p.v[0]) : '—')+'</div>';
    html += '<div class="basis-tip"><small>合约</small><small>贴水点数</small><small>'+
      labels[secondary]+'</small><small>期货价</small>';
    for (const i of indices) {
      const b = p.basis[i], points = b?.points, rate = b?.[secondary];
      const price = p.v[i+1];
      const dot = indices.length>1 ? '<i style="background:'+colors[i]+'"></i>' : '';
      html += '<span class="tip-month">'+dot+code+A.contracts[p.day][i]+'<small>'+term(p.day,i,true)+'</small></span>'+
        '<b class="'+tone(points)+'">'+value(points,'points')+'</b>'+
        '<span class="'+tone(rate)+'">'+value(rate,secondary)+'</span>'+
        '<span class="tip-price">'+(price ? fmt.format(price) : '—')+'</span>';
    }
    return html+'</div>';
  }
  function draw(reset=true) {
    const day = chosen || latest;
    const rows = series(day);
    const symbols = A.contracts[day];
    // 分时单选跟随合约代码。跨换月后若已摘牌，回到全部对比。日线按期限衔接。
    if (!period && selected>=0 && lastIntraday && day!==lastIntraday) {
      selected = symbols.indexOf(A.contracts[lastIntraday][selected]);
    }
    lastIntraday = period ? '' : day;
    const mobile = $('chart').clientWidth < 520;
    const solo = selected>=0;
    const indices = solo ? [selected] : terms.map((_,i)=>i);
    const expiring = !period && secondary==='annual' && A.expiries[symbols[0]]===day;
    // 交割日近月仍可看点数。单看它时收起无年化数据的副图。
    const metrics = expiring && selected===0 ? ['points'] : ['points',secondary];
    const changes = [];
    rows.forEach((p,j)=>{
      p.basis = terms.map((_,i)=>measure(p.day,p.v,i));
      if (j && A.contracts[p.day][0]!==A.contracts[rows[j-1].day][0]) changes.push(j);
    });
    $('title').textContent = names[code]+' · 贴水走势';
    $('chart').setAttribute('aria-label',$('title').textContent+'，'+metrics.map(k=>labels[k]).join('与')+
      (period ? ' · 日线' : ' · '+day+' 分时'));
    $('session').hidden = !!period;
    $('range').hidden = !period;
    $('range').textContent = rows[0].key+' — '+rows.at(-1).key;
    legend(symbols);

    const grid=[], xAxis=[], yAxis=[], lines=[], captions=[];
    const bottom = period ? 69 : 34;
    const gap = 46, top = 36;
    const height = $('chart').clientHeight - top - bottom;
    const mainHeight = metrics.length===1 ? height : Math.round((height-gap)*.61);
    const keys = rows.map(p=>p.key);
    const ticks = mobile ? [0,59,119,179,239] : [0,29,59,89,119,149,179,209,239];
    const axes = metrics.map((_,i)=>i);
    metrics.forEach((metric,k)=>{
      const panelTop = k ? top+mainHeight+gap : top;
      const panelHeight = k ? height-mainHeight-gap : mainHeight;
      const last = k===metrics.length-1;
      grid.push({top:panelTop,height:panelHeight,left:mobile ? 49 : 62,right:mobile ? 19 : 26});
      captions.push({text:labels[metric]+(k ? '' : '（点）'),left:0,top:panelTop-33,
        textStyle:{fontSize:k ? 12 : 13,fontWeight:600,color:k ? '#516783' : '#1a3357'}});
      xAxis.push({
        type:'category',gridIndex:k,data:keys,boundaryGap:false,
        axisLine:{onZero:false,lineStyle:{color:'#d8e2f0'}},axisTick:{show:false},
        axisLabel:{show:last,fontSize:11,color:'#607590',margin:10,hideOverlap:true,
          interval:period ? 'auto' : i=>ticks.includes(i),
          formatter:v=>period ? v.slice(5) : v}
      });
      yAxis.push({type:'value',gridIndex:k,scale:true,splitNumber:k ? 3 : 5,
        axisLabel:{fontSize:11,color:x=>x>0?red:x<0?green:'#607590',hideOverlap:true,
          formatter:x=>x+(k ? '%' : '')},splitLine:{lineStyle:{color:'#e8eef6'}}});
      const values = indices.map(i=>rows.map(p=>p.basis[i]?.[metric] ?? null));
      const marks = (period ? changes : [119]).map(xAxis=>({xAxis}));
      if (values.some(v=>v.some(x=>x<0)) && values.some(v=>v.some(x=>x>0))) {
        marks.push({yAxis:0,lineStyle:{color:'#94a6be',type:'solid',width:1.25}});
      }
      indices.forEach((i,j)=>{
        const data = values[j];
        // 中途打开或临时断网时，孤立报价也要可见，不跨缺口连线。
        const visible = data.map((y,n)=>y!=null && data[n-1]==null && data[n+1]==null
          ? {value:y,symbolSize:6} : y);
        const sparse = visible.some(v=>v?.symbolSize);
        lines.push({
          type:'line',id:metric+'-'+i,name:terms[i]+labels[metric],xAxisIndex:k,yAxisIndex:k,
          data:visible,color:colors[i],showSymbol:sparse,showAllSymbol:true,symbol:'circle',
          symbolSize:sparse ? 0 : 5,lineStyle:{width:k ? 1.6 : 2},connectNulls:false,animation:false,
          markLine:j ? undefined : {silent:true,symbol:'none',label:{show:false},
            lineStyle:{color:'#b8c7d9',type:'dashed',width:1},data:marks}
        });
      });
    });
    const hasData = lines.some(line=>line.data.some(n=>n!=null));
    const zoom = reset ? undefined : chart.getOption()?.dataZoom?.[0];
    chart.setOption({
      animation:false,textStyle:{fontFamily:'"Segoe UI","Microsoft YaHei",sans-serif'},
      grid,xAxis,yAxis,title:captions,series:lines,
      axisPointer:{link:[{xAxisIndex:'all'}]},
      // 两位小数显示为零的窄区间用中性色。两个边界也能让 ECharts 正确识别纵轴方向。
      visualMap:solo ? {show:false,type:'piecewise',seriesIndex:axes,dimension:1,
        pieces:[{lte:-0.005,color:green},{gt:-0.005,lt:0.005,color:'#697c94'},{gte:0.005,color:red}]} : [],
      graphic:hasData ? [] : [{type:'text',left:'center',top:'middle',style:{text:'所选合约暂无可用数值',fill:'#526984',fontSize:13}}],
      tooltip:{
        trigger:'axis',confine:true,transitionDuration:0,backgroundColor:'#fffffffc',borderColor:'#dce5f2',
        textStyle:{fontSize:12,color:'#1e3555'},padding:mobile ? 7 : 10,
        axisPointer:{type:'line',snap:true,lineStyle:{color:'#6988b4',type:'dashed'}},
        formatter:items=>tooltip(rows[items[0]?.dataIndex],indices)
      },
      dataZoom:period ? [
        {type:'inside',xAxisIndex:axes,start:zoom?.start ?? 0,end:zoom?.end ?? 100,minValueSpan:4,zoomOnMouseWheel:'ctrl'},
        {type:'slider',xAxisIndex:axes,height:21,bottom:6,borderColor:'#dbe4ef',fillerColor:'#285bdb18',showDetail:false,brushSelect:false}
      ] : []
    },{notMerge:true});
    $('chart-info').textContent = period ? '日线取收盘价，竖虚线为换月日。'+
      (secondary==='annual' ? '临近交割时年化波动会放大。' : '') :
      (expiring && indices.includes(0) ? code+symbols[0]+' 当日交割，仅显示贴水点数。' : '')+
      (day>saved ? '分时仅显示已配对的分钟，缺失留空。' : '竖虚线为午休分界，悬停或轻触查看同一分钟的期现价格。');
    const column = (html,i)=>'<span'+(selected===i ? ' class="focused"' : '')+'>'+html+'</span>';
    $('slices').innerHTML = period ? '' : '<div class="cut"><span>时间<small>现货指数</small></span>'+
      symbols.map((m,i)=>column(code+m,i)).join('')+'</div>'+
      rows.filter(p=>['09:31','10:00','10:30','11:30','13:30','14:00','14:30','15:00'].includes(p.key) && p.v.length)
        .map(p=>'<div class="cut"><span>'+p.key+'<small>'+(p.v[0] ? fmt.format(p.v[0]) : '—')+'</small></span>'+
          p.basis.map((b,i)=>column(figures(b),i)).join('')+'</div>').join('');
  }
  function group(id, set) {
    $(id).addEventListener('click',e=>{
      const button = e.target.closest('button');
      if (!button || button.getAttribute('aria-pressed')==='true') return;
      for (const item of $(id).children) item.setAttribute('aria-pressed',String(item===button));
      set(button.dataset.value);
      draw(id==='periods');
    });
  }
  group('units',v=>{secondary=v;matrix();});
  group('indexes',v=>{code=v;});
  group('periods',v=>{period=Number(v);});
  group('curves',v=>{selected=Number(v);});
  $('session').onchange = e=>{chosen=e.target.value===latest ? '' : e.target.value;draw();};
  new ResizeObserver(()=>{chart.resize();draw(false);}).observe($('chart'));

  const feed = F.create(A);
  let wake, lastFrameAt;
  function note(text, warn=false) {
    $('status').textContent = text;
    $('status').classList.toggle('warn',warn);
  }
  function showFrame(data,phase) {
    // 同一交易日有正式归档时，以归档为准。暂停期间也要更新延迟说明。
    if (data?.day===phase.target && data.day>saved && data.at!==lastFrameAt &&
        data.frame && M.codes.some(c=>data.frame[c].length)) {
      if (data.day!==latest && latest!==saved) {
        if (chosen===latest) chosen='';
        delete A.minutes[latest];
      }
      A.minutes[data.day] = data.frame;
      latest = data.day;
      lastFrameAt = data.at;
      matrix();
      if (!chosen && !period) draw(false);
    } else {
      for (const c of M.codes) {
        $('matrix').querySelector('[data-code="'+c+'"] .lag').textContent = delayLabel(current(c)[0]);
      }
    }
  }
  function display(data) {
    const now = Date.now();
    const phase = M.market(A,now);
    showFrame(data,phase);
    const stop = data?.pause;
    const denied = stop?.status===403;
    const waiting = stop && now<stop.until;
    const paused = denied || waiting;
    const live = phase.poll && !paused;
    $('state').classList.toggle('live',live);
    $('state').classList.toggle('paused',!!paused);
    $('state').textContent = phase.label+(paused ? ' · 查询暂停' : live ? ' · 每分钟查询' : '');
    $('refresh').disabled = busy || !!waiting;
    $('action').textContent = waiting ? '等待恢复' : denied ? '重新连接' : '检查行情';
    clearTimeout(wake);
    if (paused) {
      let message = F.sources[stop.source] + (denied ? '拒绝访问（403）' : '请求受限（429）');
      if (waiting) {
        const retry = M.beijing(stop.until);
        const when = (retry.day===phase.day ? '' : retry.day+' ')+retry.time+':'+
          String(new Date(stop.until).getUTCSeconds()).padStart(2,'0');
        message += '，'+when+' 后'+(denied ? '可手动重连' : '可再查询');
        wake = setTimeout(()=>{
          const currentData = feed.read();
          display(currentData);
          if (!document.hidden && M.market(A,Date.now()).poll && currentData?.pause?.status===429 &&
              currentData.pause.until<=Date.now()) update();
        }, Math.min(stop.until-now+50,2147483647));
      } else message += '，已暂停自动查询';
      note(message+' · 保留已有行情',true);
      return;
    }
    if (!data || data.day!==phase.target || stop || M.beijing(data.at).day!==phase.day ||
        (data.day===saved && data.frame)) {
      note(latest===saved ? '北京时间 15:00 收盘 · 盘中每分钟查询，期指行情可能延迟约 15 分钟' :
        '已恢复 '+latest+' 分时数据，时间见各指数');
      return;
    }
    const time = M.beijing(data.at).time;
    if (!data.total || data.failed) {
      note(time+(data.failed ? ' 行情请求失败' : ' 暂无同分钟报价')+'，保留 '+latest+' 已有数据'+
        (live ? '，下分钟重试' : ''),true);
    } else if (data.day===saved) {
      note(time+(data.matching===12 ? ' 已核对全部 12 份合约及对应指数，收盘价一致' :
        ' 仅核对到 '+data.matching+' 份一致的收盘报价，保留盘后归档'),data.matching!==12);
    } else {
      const partial = data.total<12 || M.codes.some(c=>current(c).includes(null));
      note(time+' 检查 · '+(partial ? '部分合约缺少同分钟报价 · ' : '')+
        '按同一分钟配对，时间以各行标注为准',partial);
    }
  }
  async function update(manual=false) {
    if (busy || document.hidden) return;
    const phase = M.market(A,Date.now());
    const {target,poll} = phase;
    const data = feed.read();
    display(data);
    if (!target || target<latest || $('refresh').disabled || (!manual && data?.pause?.status===403)) return;
    if (!manual && !poll && (target===saved || (target===latest &&
        M.codes.every(c=>current(c)[0]==='15:00' && !current(c).includes(null))))) return;
    if (F.sameMinute(data,target,Date.now())) {
      if (manual) $('action').textContent = '本分钟已检查';
      return;
    }
    busy = true;
    $('refresh').disabled = true;
    note('正在核对期货与现货时间…');
    try {
      const result = await feed.update(target,manual);
      busy = false;
      display(result || feed.read());
    } catch {
      busy = false;
      display(feed.read());
      note('暂时无法检查行情，保留已有数据',true);
    }
  }
  matrix();
  draw();
  display(feed.read());
  $('refresh').onclick = () => update(true);
  document.addEventListener('visibilitychange',()=>{ if (!document.hidden) update(); });
  window.addEventListener('storage',e=>{
    if (e.key===F.key && !busy && !document.hidden) display(feed.read());
  });
  setInterval(()=>{
    if (document.hidden || busy) return;
    if (M.market(A,Date.now()).poll) update();
    else display(feed.read());
  },60000);
  update();
})();
