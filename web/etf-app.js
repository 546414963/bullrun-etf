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
  var SERIES = {};

  /* ====== 颜色（按规模排序） ====== */
  var COLORS = ['#285bdb','#07866c','#9361d5','#de821f','#c74b73','#1abc9c','#f39c12','#34495e'];
  var fundCodes = Object.keys(FUNDS);
  // 旧档案可能把跨缺日的变化写进下一交易日，按交易日历校验后再汇总。
  var calendar=CFG.series.TOTAL.map(function(r){return r.date;});
  var asOf=calendar[calendar.length-1], snapshots={}, premiums={};
  var PREM={};
  fundCodes.forEach(function(c){
    var byDate={};
    (CFG.series[c]||[]).forEach(function(r){byDate[r.date]=r;});
    SERIES[c]=calendar.map(function(date,i){
      var row=byDate[date]||{},prior=byDate[calendar[i-1]];
      var adjacent=row.share!=null && prior && prior.share!=null;
      return {date:date,share:row.share,close:row.close,
        chg:adjacent?row.chg:null,flow:adjacent && row.close!=null?row.flow:null};
    });
    var last=byDate[asOf]||{};
    snapshots[c]=last.share!=null && last.close!=null?last.share*last.close:null;
    var source=(CFG.premMap||{})[c]||{},map=PREM[c]={};
    calendar.forEach(function(d){
      if(byDate[d]?.close>0 && Number.isFinite(source[d]) && source[d]>-100) map[d]=source[d];
    });
    var date=Object.keys(map).pop();
    if(date){
      var f=FUNDS[c], exact=f.navDate===date && f.nav!=null;
      premiums[c]={date:date,value:map[date],exact:exact,close:byDate[date].close,
        nav:exact?f.nav:byDate[date].close/(1+map[date]/100)};
    }
  });
  function totalAt(field,i){
    var sum=0;
    for(var j=0;j<fundCodes.length;j++){
      var value=SERIES[fundCodes[j]][i][field];
      if(value==null) return null;
      sum+=value;
    }
    return Math.round(sum*10000)/10000;
  }
  SERIES.TOTAL=calendar.map(function(date,i){
    return {date:date,share:totalAt('share',i),chg:totalAt('chg',i),flow:totalAt('flow',i)};
  });
  var today=SERIES.TOTAL[calendar.length-1]||{};
  var fullScale=fundCodes.every(function(c){return snapshots[c]!=null;});
  if(fullScale) fundCodes.sort(function(a,b){return snapshots[b]-snapshots[a];});

  var fundColors = {};
  fundCodes.forEach(function(c,i){ fundColors[c] = COLORS[i % COLORS.length]; });

  function fmt(v,d){
    if(!Number.isFinite(v)) return '—';
    v=+v.toFixed(4);
    return (v>0?'+':'')+v.toFixed(v && Math.abs(v)<.005?4:d||2);
  }

  /* ====== Banner Meta ====== */
  function renderBanner(){
    var scale=fullScale?fundCodes.reduce(function(sum,c){return sum+snapshots[c];},0):null;
    var top=scale?fundCodes.slice(0,3).reduce(function(sum,c){return sum+snapshots[c];},0)/scale:null;
    DashboardDates.show(asOf);
    var net = document.getElementById('nasFlow');
    net.textContent=fmt(today.flow,2);
    net.className=today.flow>0?'c-up':today.flow<0?'c-down':'';
    document.getElementById('subtitle').textContent=fundCodes.length+' 只纳指 ETF · 份额、净申购与溢价率';
    document.getElementById('nasShare').textContent=today.share==null?'—':today.share.toFixed(2);
    document.getElementById('nasScale').textContent=scale==null?'—':scale.toFixed(2);
    document.getElementById('nasTop').textContent=top==null?'—':(top*100).toFixed(1)+'%';
  }

  /* ====== 主表 fundTable ====== */
  function renderTable(){
    var h = '<thead><tr>';
    h += '<th>基金名称 / 代码</th>';
    h += '<th>净值（元）</th><th>收盘（元）</th><th>涨跌幅</th>';
    h += '<th>份额（亿份）</th><th>变化（亿份）</th><th>净申购（亿元）</th>';
    h += '<th>溢价率</th>';
    h += '</tr></thead><tbody>';
    fundCodes.forEach(function(c){
      var f = FUNDS[c];
      var rows = SERIES[c]||[];
      var row=rows[rows.length-1]||{},prev=rows[rows.length-2]||{};
      var share=row.share,chg=row.chg,flow=row.flow,close=row.close;
      var pct=close!=null && prev.close>0?(close/prev.close-1)*100:null;
      var pair=premiums[c]||{},premium=pair.value,nav=pair.nav;
      var pctCls = pct!=null?(pct>0?'c-up':pct<0?'c-down':'c-flat'):'';
      var chgCls = chg!=null?(chg>0?'c-up':chg<0?'c-down':''):'';
      var flowCls = flow!=null?(flow>0?'c-up':flow<0?'c-down':''):'';
      var premCls = premium!=null?(premium>0?'c-up':premium<0?'c-down':''):'';
      h += '<tr class="fund'+(c===fundCodes[0]?' active':'')+'" data-code="'+c+'">';
      h += '<td class="ft-name"><span class="ft-dot" style="background:'+fundColors[c]+'"></span>'+f.name+'<span class="ft-code">'+c+'</span></td>';
      h += '<td>'+(nav!=null?(pair.exact?'':'≈')+nav.toFixed(4)+'<small>'+pair.date+'</small>':'—')+'</td>';
      h += '<td>'+(close!=null?close.toFixed(3):'—')+'</td>';
      h += '<td class="'+pctCls+'">'+(pct!=null?fmt(pct,2)+'%':'—')+'</td>';
      h += '<td>'+(share!=null?share.toFixed(2):'—')+'</td>';
      h += '<td class="'+chgCls+'">'+(chg!=null?fmt(chg,2):'—')+'</td>';
      h += '<td class="'+flowCls+'">'+(flow!=null?fmt(flow,2):'—')+'</td>';
      h += '<td class="'+premCls+'">'+(premium!=null?fmt(premium,2)+'%<small>'+pair.date.slice(5)+' 收盘 '+pair.close.toFixed(3)+'</small>':'—')+'</td>';
      h += '</tr>';
    });
    /* 合计行 */
    h += '<tr class="total-row"><td>合计</td><td>—</td><td>—</td><td>—</td>';
    h += '<td>'+(today.share!=null?today.share.toFixed(2):'—')+'</td>';
    h += '<td>'+fmt(today.chg,2)+'</td>';
    h += '<td class="net-col">'+fmt(today.flow,2)+'</td>';
    h += '<td>—</td></tr>';
    h += '</tbody>';
    var el = document.getElementById('fundTable');
    el.innerHTML = h;
    var headings=['','净值（元）','收盘（元）','涨跌幅','份额（亿份）','变化（亿份）','净申购（亿元）','溢价率'];
    Array.from(el.tBodies[0].rows).forEach(function(tr){
      Array.from(tr.cells).forEach(function(cell,i){cell.dataset.label=headings[i];});
    });
  }

  // 区间首日的变化属于本期，基数为上一交易日收盘份额。
  function periodRows(){
    var rows=SERIES.TOTAL, periods=new Map();
    rows.forEach(function(r,i){
      [r.date.slice(0,4),r.date.slice(0,7)].forEach(function(key){
        if(!periods.has(key)) periods.set(key,{first:i,last:i});
        periods.get(key).last=i;
      });
    });
    return Array.from(periods.keys()).sort(function(a,b){
      return b.slice(0,4).localeCompare(a.slice(0,4)) || a.length-b.length || b.localeCompare(a);
    }).map(function(key){
      var p=periods.get(key),sample=rows.slice(p.first,p.last+1);
      var start=p.first?rows[p.first-1].share:null,end=rows[p.last].share;
      var change=start!=null && end!=null?end-start:null;
      var flows=sample.filter(function(r){return r.flow!=null;});
      return {period:key.length===4?'▸'+key+' 年':Number(key.slice(5))+' 月',
        days:sample.filter(function(r){return r.share!=null;}).length+'/'+sample.length,
        shareStart:start,shareEnd:end,shareChg:change,chgPct:start>0&&change!=null?change/start*100:null,
        flow:flows.length===sample.length?flows.reduce(function(sum,r){return sum+r.flow;},0):null};
    });
  }

  /* ====== 月度份额表（合计：份额起止 + 净申购 + 涨跌幅） ====== */
  function renderMonthly(){
    var h = '<thead><tr><th>月份</th><th title="仅统计当天五只 ETF 份额数据均齐全的交易日">份额齐全日 / 交易日</th><th>上期末份额</th><th>期末份额</th><th>份额变化</th><th>净申购（亿元）</th><th>份额变化率</th></tr></thead><tbody>';
    // 新版构建器输出完整交易日数，旧档案按相同规则从逐日数据恢复。
    var mt = CFG.monthlyTable || [];
    if(!mt.length || mt[0].tradingDays==null) mt=periodRows();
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
      h += '<td>'+m.days+(m.tradingDays!=null?'/'+m.tradingDays:'')+'</td>';
      h += '<td>'+(m.shareStart!=null?m.shareStart.toFixed(2):'—')+'</td>';
      h += '<td>'+(m.shareEnd!=null?m.shareEnd.toFixed(2):'—')+'</td>';
      h += '<td class="'+(m.shareChg!=null?(m.shareChg>0?'c-up':m.shareChg<0?'c-down':''):'')+'">'+(m.shareChg!=null?fmt(m.shareChg,2):'—')+'</td>';
      h += '<td class="'+(m.flow!=null?(m.flow>0?'c-up':m.flow<0?'c-down':''):'')+'">'+(m.flow!=null?fmt(m.flow,2):'—')+'</td>';
      h += '<td class="'+pctCls+'">'+(m.chgPct!=null?fmt(m.chgPct,2)+'%':'—')+'</td>';
      h += '</tr>';
    });
    h += '</tbody>';
    var el = document.getElementById('monthlyTable'); if(!el) return;
    el.innerHTML = h;
    var labels=['','份额齐全日','上期末份额','期末份额','份额变化','净申购 · 亿','份额变化率'];
    Array.from(el.tBodies[0].rows).forEach(function(row){
      Array.from(row.cells).forEach(function(cell,i){cell.dataset.label=labels[i];});
    });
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
      h += '<span role="button" tabindex="0" aria-pressed="'+(i===0)+'" data-code="'+c+'" class="'+(i===0?'on':'')+'"><i style="display:inline-block;width:8px;height:8px;background:'+fundColors[c]+';border-radius:50%;margin-right:4px;"></i>'+nm+'</span>';
    });
    el.innerHTML = h;
    el.querySelectorAll('span').forEach(function(span){
      span.addEventListener('keydown',function(e){
        if(e.key==='Enter'||e.key===' '){e.preventDefault(); span.click();}
      });
      span.addEventListener('click', function(ev){
        /* 标题行现在是可折叠的 .fold-head，点 chip 必须阻止冒泡，否则会顺带收起面板 */
        ev.stopPropagation();
        el.querySelectorAll('span').forEach(function(s){s.classList.remove('on');s.setAttribute('aria-pressed',String(s===span));});
        span.classList.add('on');
        var code = span.dataset.code;
        document.querySelectorAll('#fundTable tr.fund').forEach(function(tr){
          tr.classList.toggle('active',tr.dataset.code===code);
        });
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
        name: (FUNDS[c]&&FUNDS[c].name)||c, _code:c, type: 'line', data: data, smooth: false, connectNulls: false,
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
    return DashboardDates.cutoff(anchorDate,{'3m':3,'6m':6,'1y':12,'2y':24}[rangeKey]);
  }

  function filterAllByShareDates(startDate){
    /* 取 startDate 之后，至少有一只基金有份额的日期并集 */
    var set = {};
    fundCodes.forEach(function(c){
      (SERIES[c]||[]).forEach(function(r){
        if(r.share!=null && (!startDate || r.date>=startDate)) set[r.date]=1;
      });
    });
    return Object.keys(set).sort();
  }

  var shareSelected=buildSelected(false);
  function updateCount(){
    var count=fundCodes.filter(function(c){return shareSelected[FUNDS[c].name]!==false;}).length;
    document.getElementById('rangeCount').textContent='显示 '+count+'/'+fundCodes.length+' 只基金';
  }
  chartMain.on('legendselectchanged',function(event){shareSelected=event.selected;updateCount();});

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
      legend:{data:fundCodes.map(function(c){return (FUNDS[c]&&FUNDS[c].name)||c;}), selected:shareSelected, type:'scroll',show:true,top:8,itemWidth:16,textStyle:{fontSize:11}},
      grid:{left:10,right:16,top:58,bottom:14,containLabel:true},
      tooltip:{trigger:'axis',confine:true, axisPointer:{type:'cross'},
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
      xAxis:{type:'category',data:dates,axisLabel:{fontSize:10,hideOverlap:true,color:'#64748b',formatter:function(d){return d.slice(2).replaceAll('-','/');}}},
      yAxis:{type:'value',splitLine:{lineStyle:{type:'dashed',color:'#e3ebf4'}},name:'亿份',nameTextStyle:{fontSize:11}},
      series: series
    }, false);
    document.getElementById('rangeInfo').textContent=dates[0]+' ~ '+dates[dates.length-1]+' · '+dates.length+' 个交易日';
    updateCount();
  }

  function renderFlows(){
    var total = SERIES['TOTAL']||[]; if(!total.length) return;
    var end = total[total.length-1].date;
    var s0 = getDateRange(curFlowRange, end);
    var dates = s0 ? total.filter(function(r){return r.date>=s0}).map(function(r){return r.date;}) : total.map(function(r){return r.date;});
    var tMap = {}; total.forEach(function(r){ tMap[r.date]=r; });
    var flows = dates.map(function(d){
      var r = tMap[d]; if(!r || r.flow==null) return null;
      return {value:r.flow, itemStyle:{color:r.flow>=0?'#d73940':'#07866c'}};
    });

    chartDaily.setOption({
      animation:false,
      grid:{left:10,right:16,top:32,bottom:14,containLabel:true},
      tooltip:{trigger:'axis',confine:true, axisPointer:{type:'shadow'},
        backgroundColor:'rgba(255,255,255,0.98)', borderColor:'rgb(224,229,236)',
        borderWidth:1, textStyle:{color:'#1f2733', fontSize:12, fontFamily:'Microsoft YaHei'},
        padding:[10,12], extraCssText:'border-radius:4px;box-shadow:0 2px 10px rgba(0,0,0,0.15);',
        formatter:function(ps){
          var d = ps[0].axisValue; var p = ps[0];
          if(p.value == null) return '<div style="font-weight:700;">'+d+'</div><div>净申购 —</div>';
          var v = p.value.value != null ? p.value.value : p.value;
          return '<div style="font-weight:700;margin-bottom:4px;">'+d+'</div>'
            + '<b>净申购 '+fmt(v,2)+' 亿元</b>';
        }
      },
      xAxis:{type:'category',data:dates,axisLabel:{fontSize:10,hideOverlap:true,color:'#64748b',formatter:function(d){return d.slice(2).replaceAll('-','/');}}},
      yAxis:{type:'value',splitLine:{lineStyle:{type:'dashed',color:'#e3ebf4'}},name:'亿元',nameTextStyle:{fontSize:11}},
      series:[{type:'bar',data:flows,barMaxWidth:6}]
    }, true);

    var info = document.getElementById('flowRangeInfo');
    if(info) info.textContent = dates[0]+' ~ '+dates[dates.length-1]+' · 净申购数据 '+flows.filter(Boolean).length+'/'+dates.length+' 天';
  }

  /* 溢价率图：读 premMap（逐日真溢价率），5 只全画 */

  function buildPremiumMultiSeries(dates){
    var series = [];
    fundCodes.forEach(function(c){
      var prem = PREM[c] || {};
      var data = dates.map(function(d){
        var v = prem[d]; return (v==null||isNaN(v))?null:v;
      });
      series.push({
        name: (FUNDS[c]&&FUNDS[c].name)||c, _code:c, type: 'line', data: data, smooth: false, connectNulls: false,
        itemStyle:{ color: fundColors[c] }, lineStyle:{ width: 1.8 },
        showSymbol: false, areaStyle:{opacity:0.055}
      });
    });
    return series;
  }

  function renderPremium(){
    /* 取各基金溢价率日期并集，近 6 个月 */
    var set = {};
    fundCodes.forEach(function(c){
      (Object.keys(PREM[c]||{})).forEach(function(d){ set[d]=1; });
    });
    var allDates = Object.keys(set).sort();
    if(!allDates.length){ chartPremium.setOption({title:{text:'暂无同日净值与收盘价'}}); return; }
    var endD = allDates[allDates.length-1];
    var s = getDateRange('6m',endD);
    var dates = allDates.filter(function(d){return d>=s;});

    var premSeries = buildPremiumMultiSeries(dates);
    chartPremium.setOption({
      animation:false,
      legend:{data:fundCodes.map(function(c){return (FUNDS[c]&&FUNDS[c].name)||c;}), selected:buildSelected(true), show:false, top:24},
      grid:{left:10,right:16,top:32,bottom:14,containLabel:true},
      tooltip:{trigger:'axis',confine:true, axisPointer:{type:'cross'},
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
            var status = v===0?'（平价）':v>0?'<span style="color:#d43f3f;">（溢价）</span>':'<span style="color:#18a058;">（折价）</span>';
            return '<div style="margin-top:3px;"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:'+color+';margin-right:6px;"></span>'
              + '<span style="color:#5b6675;">'+name+'</span>'
              + '<span style="float:right;font-weight:700;margin-left:12px;">溢价率 '+fmt(v,2)+'%'+status+'</span></div>';
          }).filter(function(s){return s;}).join('');
          return '<div style="font-weight:700;margin-bottom:4px;">'+d+'</div>'+rows;
        }
      },
      xAxis:{type:'category',data:dates,axisLabel:{fontSize:10,hideOverlap:true,color:'#64748b',formatter:function(d){return d.slice(2).replaceAll('-','/');}}},
      yAxis:{type:'value',splitLine:{lineStyle:{type:'dashed',color:'#e3ebf4'}},name:'%',nameTextStyle:{fontSize:11}, axisLabel:{formatter:'{value}%'}},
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
  document.querySelectorAll('#fundTable tr.fund').forEach(function(tr){
    tr.addEventListener('click',function(){
      document.querySelector('#premChips [data-code="'+tr.dataset.code+'"]').click();
    });
  });
  renderShares();
  renderFlows();
  renderPremium();

  window.addEventListener('resize', function(){
    chartMain.resize(); chartDaily.resize(); chartPremium.resize();
  });

})();
