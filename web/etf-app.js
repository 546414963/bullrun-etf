/* etf-app.js  纳指ETF追踪页
 * 严格对齐 nasdaq.html 里的 id：fundTable / bannerMeta / premChips / flowRanges / shareRanges
 */

(function(){
  'use strict';

  /* 数据文件（data_etf_nasdaq.js）加载失败时给出可见提示，避免整页空白、只在控制台报错 */
  var CFG = window.ETF_NASDAQ_CONFIG;
  if(!CFG || !CFG.funds || !CFG.series){
    console.error('[nasdaq] 数据未加载：window.ETF_NASDAQ_CONFIG 缺失（data_etf_nasdaq.js）');
    var tipTable = document.getElementById('fundTable');
    if(tipTable) tipTable.innerHTML = '<tbody><tr><td style="padding:26px 10px;">数据文件加载失败，请刷新页面重试</td></tr></tbody>';
    var tipSub = document.getElementById('subtitle');
    if(tipSub) tipSub.textContent = '数据加载失败 · 请刷新页面重试';
    return;
  }
  var FUNDS = CFG.funds;
  var SERIES = CFG.series;

  /* ====== 颜色（按规模排序） ====== */
  var COLORS = ['#c0392b','#3498db','#27ae60','#9b59b6','#e67e22','#1abc9c','#f39c12','#34495e'];
  var fundCodes = Object.keys(FUNDS);
  fundCodes.sort(function(a,b){ return (FUNDS[b].scale||0)-(FUNDS[a].scale||0); });
  var fundColors = {};
  fundCodes.forEach(function(c,i){ fundColors[c] = COLORS[i % COLORS.length]; });

  function fmt(v,d){ if(v==null||isNaN(v)) return '—'; d=d||2; return (v>=0?'+':'')+v.toFixed(d); }

  /* ====== Banner Meta ====== */
  function renderBanner(){
    var b = CFG.banner || {};
    /* 数据里 banner 不带日期，回落到 config.latest（避免 banner 永远缺日期） */
    var d = b.latestDate || (CFG.config && CFG.config.latest);
    var el = document.getElementById('bannerMeta'); if(!el) return;
    var h = '';
    if(d) h += d;
    if(b.totalShare!=null) h += ' · 份额 '+b.totalShare.toFixed(0)+'亿';
    if(b.totalScale!=null) h += ' · 规模 '+b.totalScale.toFixed(0)+'亿';
    el.textContent = h;
    /* 标题里的 TOP3 占比改为按数据实时计算，避免硬编码过时 */
    var t = document.getElementById('bannerTitle');
    if(t && b.scaleTop3!=null){
      t.textContent = '纳指 ETF · 规模前五（TOP3 占 '+b.scaleTop3.toFixed(1)+'%）';
    }
  }

  /* ====== 主表 fundTable ====== */
  function renderTable(){
    var h = '<thead><tr>';
    h += '<th style="width:22%">代码 / 名称</th>';
    h += '<th>净值</th><th>价格</th><th>涨跌幅</th>';
    h += '<th>份额(亿)</th><th>变化</th><th>净流入</th>';
    h += '<th>溢价率</th>';
    h += '</tr></thead><tbody>';
    fundCodes.forEach(function(c){
      var f = FUNDS[c];
      var rows = SERIES[c]||[];
      var shareLast = rows.filter(function(r){return r.share!=null}).slice(-1)[0];
      var sharePrev = rows.filter(function(r){return r.share!=null}).slice(-2)[0];
      var share = f.latest || (shareLast ? shareLast.share : null);
      var chg = f.chg != null ? f.chg : (shareLast && sharePrev ? shareLast.share - sharePrev.share : null);
      var flow = f.flow != null ? f.flow : (shareLast ? shareLast.flow : null);
      /* close 取最新有值的 */
      var closeRow = rows.filter(function(r){return r.close!=null}).slice(-1)[0];
      var close = closeRow ? closeRow.close : null;
      /* prevClose 取 closeRow 前一个有 close 的 */
      var closeIdx = rows.indexOf(closeRow);
      var prevClose = null;
      for(var i=closeIdx-1;i>=0;i--){ if(rows[i].close!=null){ prevClose=rows[i].close; break; } }
      var pct = (close&&prevClose) ? ((close-prevClose)/prevClose*100) : null;
      var premium = f.premium;
      var nav = (close!=null && premium!=null) ? close/(1+premium/100) : null;
      var pctCls = pct!=null?(pct>0?'c-up':pct<0?'c-down':'c-flat'):'';
      var chgCls = chg!=null?(chg>0?'c-up':chg<0?'c-down':''):'';
      var flowCls = flow!=null?(flow>0?'c-up':flow<0?'c-down':''):'';
      var premCls = premium!=null?(premium>0?'c-up':'c-down'):'';
      h += '<tr class="fund" data-code="'+c+'">';
      h += '<td class="ft-name"><span class="ft-dot" style="background:'+fundColors[c]+'"></span>'+f.name+'<span class="ft-code">'+c+'</span></td>';
      h += '<td>'+(nav!=null?'$'+nav.toFixed(4):'—')+'</td>';
      h += '<td>'+(close!=null?'¥'+close.toFixed(3):'—')+'</td>';
      h += '<td class="'+pctCls+'">'+(pct!=null?fmt(pct,2)+'%':'—')+'</td>';
      h += '<td>'+(share!=null?share.toFixed(1):'—')+'</td>';
      h += '<td class="'+chgCls+'">'+(chg!=null?fmt(chg,2):'—')+'</td>';
      h += '<td class="'+flowCls+'">'+(flow!=null?fmt(flow,2):'—')+'</td>';
      h += '<td class="'+premCls+'">'+(premium!=null?fmt(premium,2)+'%':'—')+'</td>';
      h += '</tr>';
    });
    /* 合计行 */
    h += '<tr class="total-row"><td>合计 / TOTAL</td><td>—</td><td>—</td><td>—</td>';
    var totShare=0,totChg=0,totFlow=0; var hasAny=false;
    fundCodes.forEach(function(c){ var f=FUNDS[c]; if(f.latest!=null){ totShare+=f.latest; hasAny=true; } });
    var totRows = SERIES['TOTAL']||[];
    var totLast = totRows.filter(function(r){return r.share!=null}).slice(-1)[0];
    var totPrev = totRows.filter(function(r){return r.share!=null}).slice(-2)[0];
    if(totLast&&totPrev) totChg = totLast.share - totPrev.share;
    if(totLast&&totLast.flow!=null) totFlow = totLast.flow;
    h += '<td>'+(totShare?totShare.toFixed(1):'—')+'</td>';
    h += '<td class="'+(totChg>0?'c-up':totChg<0?'c-down':'')+'">'+(hasAny?fmt(totChg,2):'—')+'</td>';
    h += '<td class="'+(totFlow>0?'c-up':totFlow<0?'c-down':'')+' net-col">'+(hasAny?fmt(totFlow,2):'—')+'</td>';
    h += '<td>—</td></tr>';
    h += '</tbody>';
    var el = document.getElementById('fundTable'); if(el) el.innerHTML = h;
  }

  /* ====== 月度份额表（合计：份额起止 + 净流入 + 涨跌幅） ====== */
  function renderMonthly(){
    var h = '<thead><tr><th>月份</th><th title="仅统计当天五只 ETF 份额数据均齐全的交易日">完整数据日</th><th>份额起点</th><th>份额终点</th><th>份额变化</th><th>净流入(亿)</th><th>涨跌幅</th></tr></thead><tbody>';
    var mt = CFG.monthlyTable || [];
    var curYear = null;
    mt.forEach(function(m){
      var isYear = (m.period||'').indexOf('▸')===0;
      var pctCls = m.chgPct!=null?(m.chgPct>0?'c-up':m.chgPct<0?'c-down':''):'';
      if(isYear){
        /* 年份行：去掉数据里的 ▸ 前缀，改用可点击的折叠箭头 */
        curYear = (m.period||'').replace(/[▸\s]/g,'').slice(0,4) || null;
        h += '<tr class="year-row" data-year="'+curYear+'">';
        h += '<td><b><span class="caret">▾</span>'+(m.period||'').replace('▸','')+'</b></td>';
      }else{
        h += '<tr class="month-row" data-year="'+(curYear||'')+'">';
        h += '<td><b>'+(m.period||'—')+'</b></td>';
      }
      h += '<td>'+(m.days!=null?m.days:'—')+'</td>';
      h += '<td>'+(m.shareStart!=null?m.shareStart.toFixed(1):'—')+'</td>';
      h += '<td>'+(m.shareEnd!=null?m.shareEnd.toFixed(1):'—')+'</td>';
      h += '<td class="'+(m.shareChg!=null?(m.shareChg>0?'c-up':'c-down'):'')+'">'+(m.shareChg!=null?fmt(m.shareChg,2):'—')+'</td>';
      h += '<td class="'+(m.flow!=null?(m.flow>0?'c-up':'c-down'):'')+'">'+(m.flow!=null?fmt(m.flow,2):'—')+'</td>';
      h += '<td class="'+pctCls+'">'+(m.chgPct!=null?fmt(m.chgPct,2)+'%':'—')+'</td>';
      h += '</tr>';
    });
    h += '</tbody>';
    var el = document.getElementById('monthlyTable'); if(!el) return;
    el.innerHTML = h;
    /* 年份行可折叠（CSS 已给 .year-row cursor:pointer，之前没有绑定逻辑，点了没反应） */
    Array.prototype.forEach.call(el.querySelectorAll('.year-row'), function(tr){
      tr.addEventListener('click', function(){
        var y = tr.dataset.year;
        var closed = tr.dataset.closed==='1';
        tr.dataset.closed = closed ? '0' : '1';
        var caret = tr.querySelector('.caret');
        if(caret) caret.textContent = closed ? '▾' : '▸';
        Array.prototype.forEach.call(el.querySelectorAll('.month-row'), function(mr){
          if(mr.dataset.year===y) mr.style.display = closed ? '' : 'none';
        });
      });
    });
  }

  /* ====== 溢价率基金 Chips ====== */
  /* ====== 构建 legend.selected（只开规模最大那只） ====== */
  function buildSelected(onlyTop){
    var sel = {};
    fundCodes.forEach(function(c,i){
      var nm = (FUNDS[c]&&FUNDS[c].name)||c;
      sel[nm] = onlyTop ? (i===0) : true;  // onlyTop=true 时只开规模最大那只
    });
    return sel;
  }

  function renderPremChips(){
    var el = document.getElementById('premChips'); if(!el) return;
    /* 默认选中规模最大那只：标题里的基金名同步成数据值，不再依赖 HTML 里写死的名字 */
    var nameEl0 = document.getElementById('premFundName');
    if(nameEl0 && FUNDS[fundCodes[0]]) nameEl0.textContent = '（'+FUNDS[fundCodes[0]].name+'）';
    var h = '';
    fundCodes.forEach(function(c,i){
      var nm = FUNDS[c] ? FUNDS[c].name : c;
      h += '<span data-code="'+c+'" class="'+(i===0?'on':'')+'"><i style="display:inline-block;width:8px;height:8px;background:'+fundColors[c]+';border-radius:50%;margin-right:4px;"></i>'+nm+'</span>';
    });
    el.innerHTML = h;
    el.querySelectorAll('span').forEach(function(span){
      span.addEventListener('click', function(ev){
        /* 标题行现在是可折叠的 .fold-head，点 chip 必须阻止冒泡，否则会顺带收起面板 */
        ev.stopPropagation();
        el.querySelectorAll('span').forEach(function(s){s.classList.remove('on');});
        span.classList.add('on');
        var code = span.dataset.code;
        var name = FUNDS[code] ? FUNDS[code].name : code;
        var nameEl = document.getElementById('premFundName'); if(nameEl) nameEl.textContent = '（'+name+'）';
        /* 联动 premium 图 legend：只显示当前 chip */
        var sel = {};
        fundCodes.forEach(function(c){
          var nm = FUNDS[c] ? FUNDS[c].name : c;
          sel[nm] = (c===code);
        });
        chartPremium.setOption({legend:{selected:sel}});
      });
    });
  }

  /* ====== ECharts ====== */
  var chartMain = echarts.init(document.getElementById('chartMain'));
  var chartDaily = echarts.init(document.getElementById('chartDaily'));
  var chartPremium = echarts.init(document.getElementById('chartPremium'));

  /* 生成某字段多线 series */
  function buildMultiSeries(codes, filteredDates, field){
    var series = [];
    codes.forEach(function(c){
      var rows = SERIES[c]||[];
      var map = {}; rows.forEach(function(r){ map[r.date] = r[field]; });
      var data = filteredDates.map(function(d){ var v = map[d]; return (v==null||isNaN(v))?null:v; });
      series.push({
        name: (FUNDS[c]&&FUNDS[c].name)||c, _code:c, type: 'line', data: data, smooth: true, connectNulls: true,
        itemStyle:{ color: fundColors[c] }, lineStyle:{ width: 1.8 },
        showSymbol: false
      });
    });
    return series;
  }

  /* 份额多线 + 净申购柱：给定范围（按 shareDates 过滤） */
  var curShareRange='all';   // shareRanges 按钮默认 "所有"
  var curFlowRange='1y';    // flowRanges 按钮默认 "近一年"

  function getDateRange(rangeKey, anchorDate){
    var daysMap={'3m':90,'6m':180,'1y':365,'2y':730};
    if(rangeKey==='all') return null;
    var days = daysMap[rangeKey] || 365;
    var dt=new Date(anchorDate); dt.setDate(dt.getDate()-days);
    return dt.toISOString().slice(0,10);
  }

  function filterAllByShareDates(startDate){
    /* 取 startDate 之后，所有 fund 都有 share 的日期交集 */
    var set = {};
    fundCodes.forEach(function(c){
      (SERIES[c]||[]).forEach(function(r){
        if(r.share!=null && (!startDate || r.date>=startDate)) set[r.date]=1;
      });
    });
    return Object.keys(set).sort();
  }

  function renderShares(){
    var allDates = filterAllByShareDates(null);
    if(!allDates.length) return;
    var s0 = getDateRange(curShareRange, allDates[allDates.length-1]);
    var dates = s0 ? allDates.filter(function(d){return d>=s0;}) : allDates;
    var series = buildMultiSeries(fundCodes, dates, 'share');

    chartMain.setOption({
      animation:false,
      /* 合计份额是多线对比图：图例必须显示且默认全部打开，
         否则只画规模最大一只，跟下方「显示 5/5 只基金」自相矛盾 */
      legend:{data:fundCodes.map(function(c){return (FUNDS[c]&&FUNDS[c].name)||c;}), selected:buildSelected(false), show:true, top:22},
      grid:{left:60,right:20,top:58,bottom:40,containLabel:true},
      tooltip:{trigger:'axis', axisPointer:{type:'cross'},
        backgroundColor:'rgba(255,255,255,0.98)', borderColor:'rgb(224,229,236)',
        borderWidth:1, textStyle:{color:'#1f2733', fontSize:12, fontFamily:'Microsoft YaHei'},
        padding:[10,12], extraCssText:'border-radius:4px;box-shadow:0 2px 10px rgba(0,0,0,0.15);',
        formatter:function(ps){
          var d = ps[0].axisValue;
          var rows = ps.map(function(p){
            var v = p.value; if(v==null) return '';
            var color = p.color || p.itemStyle.color;
            var code = p.series && p.series._code || fundCodes[p.seriesIndex] || p.seriesName;
            var name = FUNDS[code] ? FUNDS[code].name : p.seriesName;
            return '<div style="margin-top:3px;"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:'+color+';margin-right:6px;"></span>'
              + '<span style="color:#5b6675;">'+name+'</span>'
              + '<span style="float:right;font-weight:700;margin-left:16px;">'+Number(v).toFixed(2)+' 亿份</span></div>';
          }).filter(function(s){return s;}).join('');
          return '<div style="font-weight:700;margin-bottom:4px;">'+d+'</div>'+rows;
        }
      },
      xAxis:{type:'category',data:dates,axisLabel:{rotate:30,fontSize:10}},
      yAxis:{type:'value',name:'亿份',nameTextStyle:{fontSize:11}},
      series: series
    }, false);
    /* 单独设置 selected（notMerge 会清空 legend.selected） */
    chartMain.setOption({legend:{selected:buildSelected(false)}});

    /* zoom-info */
    var info = document.getElementById('rangeInfo');
    var cnt = document.getElementById('rangeCount');
    if(info) info.textContent = dates[0]+' ~ '+dates[dates.length-1];
    if(cnt) cnt.textContent = '· 当前范围 '+dates.length+' 个交易日 · 显示 '+fundCodes.length+'/' + fundCodes.length + ' 只基金';
  }

  function renderFlows(){
    var total = SERIES['TOTAL']||[]; if(!total.length) return;
    var end = total[total.length-1].date;
    var s0 = getDateRange(curFlowRange, end);
    var dates = s0 ? total.filter(function(r){return r.date>=s0}).map(function(r){return r.date;}) : total.map(function(r){return r.date;});
    var tMap = {}; total.forEach(function(r){ tMap[r.date]=r; });
    var flows = dates.map(function(d){
      var r = tMap[d]; if(!r || r.flow==null) return null;
      return {value:r.flow, itemStyle:{color:r.flow>=0?'#c0392b':'#27ae60'}};
    });

    chartDaily.setOption({
      animation:false,
      grid:{left:50,right:20,top:32,bottom:40,containLabel:true},
      tooltip:{trigger:'axis', axisPointer:{type:'shadow'},
        backgroundColor:'rgba(255,255,255,0.98)', borderColor:'rgb(224,229,236)',
        borderWidth:1, textStyle:{color:'#1f2733', fontSize:12, fontFamily:'Microsoft YaHei'},
        padding:[10,12], extraCssText:'border-radius:4px;box-shadow:0 2px 10px rgba(0,0,0,0.15);',
        formatter:function(ps){
          var d = ps[0].axisValue; var p = ps[0];
          if(p.value == null) return '<div style="font-weight:700;">'+d+'</div><div>净流入 —</div>';
          var v = p.value.value != null ? p.value.value : p.value;
          var sign = v>=0?'+':'';
          return '<div style="font-weight:700;margin-bottom:4px;">'+d+'</div>'
            + '<b>净流入 '+sign+Number(v).toFixed(2)+' 亿元</b>';
        }
      },
      xAxis:{type:'category',data:dates,axisLabel:{rotate:30,fontSize:10}},
      yAxis:{type:'value',name:'亿元',nameTextStyle:{fontSize:11}},
      series:[{type:'bar',data:flows,barMaxWidth:6}]
    }, true);

    var info = document.getElementById('flowRangeInfo');
    if(info) info.textContent = dates[0]+' ~ '+dates[dates.length-1]+' · 当前视野 '+dates.length+' 个交易日';
  }

  /* 溢价率图：读 premMap（逐日真溢价率），5 只全画 */
  var PREM = CFG.premMap || {};
  function buildPremiumMultiSeries(dates){
    var series = [];
    fundCodes.forEach(function(c){
      var prem = PREM[c] || {};
      var data = dates.map(function(d){
        var v = prem[d]; return (v==null||isNaN(v))?null:v;
      });
      series.push({
        name: (FUNDS[c]&&FUNDS[c].name)||c, _code:c, type: 'line', data: data, smooth: true, connectNulls: true,
        itemStyle:{ color: fundColors[c] }, lineStyle:{ width: 1.8 },
        showSymbol: false, areaStyle:{opacity:0.08}
      });
    });
    return series;
  }

  function renderPremium(){
    /* 取 5 只都有 prem 的日期交集，近 6 个月 */
    var set = {};
    fundCodes.forEach(function(c){
      (Object.keys(PREM[c]||{})).forEach(function(d){ set[d]=1; });
    });
    var allDates = Object.keys(set).sort();
    if(!allDates.length){ chartPremium.setOption({title:{text:'溢价率数据加载中...'}}); return; }
    var endD = allDates[allDates.length-1];
    var dt = new Date(endD); dt.setDate(dt.getDate()-180);
    var s = dt.toISOString().slice(0,10);
    var dates = allDates.filter(function(d){return d>=s;});
    if(dates.length < 30) dates = allDates.slice(-180);

    var premSeries = buildPremiumMultiSeries(dates);
    chartPremium.setOption({
      animation:false,
      legend:{data:fundCodes.map(function(c){return (FUNDS[c]&&FUNDS[c].name)||c;}), selected:buildSelected(true), show:false, top:24},
      grid:{left:45,right:20,top:32,bottom:30,containLabel:true},
      tooltip:{trigger:'axis', axisPointer:{type:'cross'},
        backgroundColor:'rgba(255,255,255,0.98)', borderColor:'rgb(224,229,236)',
        borderWidth:1, textStyle:{color:'#1f2733', fontSize:12, fontFamily:'Microsoft YaHei'},
        padding:[10,12], extraCssText:'border-radius:4px;box-shadow:0 2px 10px rgba(0,0,0,0.15);',
        formatter:function(ps){
          var d = ps[0].axisValue;
          var rows = ps.map(function(p){
            var v = p.value; if(v==null) return '';
            var color = p.color || p.itemStyle.color;
            var code = p.series && p.series._code || fundCodes[p.seriesIndex] || p.seriesName;
            var name = FUNDS[code] ? FUNDS[code].name : p.seriesName;
            var sign = v>=0?'+':'';
            var status = v>=0?'<span style="color:#d43f3f;">（溢价）</span>':'<span style="color:#18a058;">（折价）</span>';
            return '<div style="margin-top:3px;"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:'+color+';margin-right:6px;"></span>'
              + '<span style="color:#5b6675;">'+name+'</span>'
              + '<span style="float:right;font-weight:700;margin-left:12px;">溢价率 '+sign+Number(v).toFixed(2)+'%'+status+'</span></div>';
          }).filter(function(s){return s;}).join('');
          return '<div style="font-weight:700;margin-bottom:4px;">'+d+'</div>'+rows;
        }
      },
      xAxis:{type:'category',data:dates,axisLabel:{rotate:30,fontSize:9}},
      yAxis:{type:'value',name:'%',nameTextStyle:{fontSize:11}, axisLabel:{formatter:'{value}%'}},
      series: premSeries
    }, false);
    chartPremium.setOption({legend:{selected:buildSelected(true)}});
  }

  /* ====== 按钮事件 ====== */
  document.querySelectorAll('#shareRanges button').forEach(function(b){
    b.addEventListener('click', function(e){
      e.stopPropagation();
      document.querySelectorAll('#shareRanges button').forEach(function(x){x.classList.remove('on');});
      b.classList.add('on'); curShareRange = b.dataset.r; renderShares();
    });
  });
  document.querySelectorAll('#flowRanges button').forEach(function(b){
    b.addEventListener('click', function(e){
      e.stopPropagation();
      document.querySelectorAll('#flowRanges button').forEach(function(x){x.classList.remove('on');});
      b.classList.add('on'); curFlowRange = b.dataset.r; renderFlows();
    });
  });
  /* ====== Init ====== */
  renderBanner();
  renderTable();
  renderMonthly();
  renderPremChips();
  renderShares();
  renderFlows();
  renderPremium();

  window.addEventListener('resize', function(){
    chartMain.resize(); chartDaily.resize(); chartPremium.resize();
  });

})();
