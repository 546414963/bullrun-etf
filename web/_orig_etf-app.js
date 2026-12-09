/* ETF 份额追踪页 · 交易所清算后份额 + 收盘价（纳指组含溢价率）
   八个页面（etf/dividend/csi500/chinext/nasdaq/industry_metal/industry_power/industry_coal）共用本脚本，按页面加载的数据文件自动选择配置 */
(function(){
  "use strict";
  var CFG=window.ETF_CONFIG||window.ETF_DIVIDEND_CONFIG||window.ETF_CSI500_CONFIG||window.ETF_CHINEXT_CONFIG||window.ETF_NASDAQ_CONFIG||window.ETF_METAL_CONFIG||window.ETF_POWER_CONFIG||window.ETF_COAL_CONFIG;
  if(!CFG){ console.error('ETF 数据文件未加载'); return; }
  var C=CFG.config, FUNDS=CFG.funds, SERIES=CFG.series;
  var CODES=(C.codes&&C.codes.length)?C.codes.slice():Object.keys(FUNDS);  /* 显式规模顺序，避免数字键重排 */
  var DATES=(SERIES[CODES[0]]||[]).map(function(r){return r.date;});
  var mainDates=DATES.slice();   /* 主图当前时间范围对应的日期，供悬停联动按索引取日 */
  var el=function(id){return document.getElementById(id);};
  function fmt(n,d){ return n==null?'—':Number(n).toLocaleString('zh-CN',{minimumFractionDigits:d==null?2:d,maximumFractionDigits:d==null?2:d}); }
  function sgn(n,d){ return (n>0?'+':'')+fmt(n,d); }
  function cls(n){ return n>0?'c-up':n<0?'c-down':'c-flat'; }

  /* ============ 标题 / 横幅 / KPI 卡 ============ */
  el('subtitle').innerHTML='交易所每日清算后份额 · 数据区间：'+C.start+' ~ '+C.latest+'（共 '+C.tradingDays+' 个交易日）';
  /* 横幅右侧：最近一个月（近30个自然日）5只合计资金净流入 */
  (function(){
    var rows=SERIES.TOTAL||[], recent=rows.length?sliceDays(rows,30):[];
    var sum=recent.reduce(function(a,r){return a+(r.flow||0);},0);
    el('bannerMeta').textContent='最近一个月资金净流入 '+sgn(sum,2)+' 亿元';
  })();

  var activeCode=CODES[0];
  var cardHighlight=null;   /* 表格高亮行：默认不选中，点选 ETF 后才显示 */
  var hoverDate=null;   /* 主图悬停日期；移出图表恢复最后一天 */
  function activeCardDate(){ return hoverDate||C.latest; }
  /* 居中右对齐通用单元格：隐藏基准文本撑宽并居中，实际文本在容器内右对齐 */
  function crCell(ghost, txt, cellCls){
    return '<td class="'+(cellCls||'')+'"><span class="etf-align"><span class="etf-ghost">'+ghost+'</span>'
      +'<span class="etf-text">'+txt+'</span></span></td>';
  }
  function longest(vals){ return vals.reduce(function(a,b){ return String(b).length>String(a).length?b:a; },''); }
  /* 净申购文本：流入「＋数字」/ 流出「－数字」（粗体由 <b> 实现） */
  function flowText(v){ return (v>=0?'＋':'－')+fmt(Math.abs(v),2); }
  /* 取某只 ETF 在指定日期的数值；该日无数据返回 null（不插值） */
  function fundAt(code, date){
    var f=FUNDS[code];
    if(!date || date===C.latest)
      return {share:f.latest, scale:f.scale, chg:f.chg, pctChange:f.pctChange,
        flow:f.flow, premium:f.premium, navDate:f.navDate};
    var rows=SERIES[code]||[], r=null;
    for(var i=rows.length-1;i>=0;i--){ if(rows[i].date===date){ r=rows[i]; break; } }
    if(!r) return null;
    var prev=r.share-(r.chg||0);
    var v={share:r.share, scale:(r.close!=null?r.share*r.close:null), chg:r.chg,
      pctChange:prev?(r.chg/prev*100):0, flow:r.flow, premium:null, navDate:null};
    var pts=(CFG.premiums||{})[code];
    if(pts){ for(var j=pts.length-1;j>=0;j--){ if(pts[j][0]===date){ v.premium=pts[j][1]; v.navDate=date; break; } } }
    return v;
  }
  function renderCards(){
    var box=el('fundCards'), date=activeCardDate();
    /* 各金额列基准固定取最后一天，避免悬停时列宽跳动 */
    var G={
      share: longest(CODES.map(function(c){ return fmt(FUNDS[c].latest,2); })),
      scale: longest(CODES.map(function(c){ return FUNDS[c].scale!=null?fmt(FUNDS[c].scale,2):'—'; })),
      chg:   longest(CODES.map(function(c){ return sgn(FUNDS[c].chg,2); })),
      pct:   longest(CODES.map(function(c){ return sgn(FUNDS[c].pctChange,2)+'%'; })),
      flow:  longest(CODES.map(function(c){ return flowText(FUNDS[c].flow); })),
      prem:  longest(CODES.filter(function(c){ return FUNDS[c].premium!=null; }).map(function(c){ return sgn(FUNDS[c].premium,2)+'%'; }))
    };
    var hasPrem=CODES.some(function(c){ return FUNDS[c].premium!=null; });
    var h='<table class="fund-table"><thead><tr><th>ETF <span class="idx-date">'+date+'</span></th>'
      +'<th>份额（亿份）</th><th>规模（亿元）</th><th>变化（亿份）</th><th>涨跌幅</th>'
      +'<th>净申购（亿元）</th>'+(hasPrem?'<th>溢价率</th>':'')+'</tr></thead><tbody>';
    CODES.forEach(function(code){
      var f=FUNDS[code], v=fundAt(code,date);
      var flowTxt=v&&v.flow!=null
        ? '<b class="'+cls(v.flow)+'">'+flowText(v.flow)+'</b>' : '—';
      h+='<tr class="fund'+(code===cardHighlight?' active':'')+'" data-code="'+code+'">'
        +'<td class="ft-name"><i class="ft-dot" style="background:'+f.color+'"></i>'+f.name+' <span class="ft-code">'+code+'</span></td>'
        +crCell(G.share, v?fmt(v.share,2):'—')
        +crCell(G.scale, v&&v.scale!=null?fmt(v.scale,2):'—')
        +crCell(G.chg, v?'<span class="'+cls(v.chg)+'">'+sgn(v.chg,2)+'</span>':'—')
        +crCell(G.pct, v?'<span class="'+cls(v.pctChange)+'">'+sgn(v.pctChange,2)+'%</span>':'—')
        +crCell(G.flow, flowTxt);
      if(hasPrem){
        h+= v&&v.premium!=null
          ? crCell(G.prem, '<span class="'+(v.premium>=0?'c-up':'c-down')+'" title="溢价率=收盘价/单位净值-1（净值日 '+v.navDate+'）">'+sgn(v.premium,2)+'%</span>')
          : '<td>—</td>';
      }
      h+='</tr>';
    });
    box.innerHTML=h+'</tbody></table>';
    Array.prototype.forEach.call(box.querySelectorAll('tr.fund'),function(tr){
      tr.addEventListener('click',function(){
        activeCode=tr.dataset.code; cardHighlight=activeCode; renderCards();
        if(premChart) setPremCode(activeCode);   /* 纳指页：点表格行同步切换溢价率图 */
      });
    });
  }

  /* ============ 主图：5 条总份额曲线 ============ */
  var main=echarts.init(el('chartMain'));
  var selected={}; CODES.forEach(function(c){ selected[FUNDS[c].name]=true; });
  var mainOpt={
    animationDuration:500,
    grid:{left:58,right:66,top:46,bottom:38},
    tooltip:{trigger:'axis',confine:true,
      axisPointer:{type:'line',lineStyle:{color:'#c9d1dc',type:'dashed'}},
      backgroundColor:'rgba(255,255,255,.98)',borderColor:'#e0e5ec',borderWidth:1,
      textStyle:{color:'#1f2733',fontSize:12},
      formatter:function(ps){
        if(!ps||!ps.length) return '';
        var h='<div style="font-weight:700;margin-bottom:5px;">'+ps[0].axisValue+'</div>';
        ps.forEach(function(p){
          var v=p.value;
          if(Array.isArray(v)) v=v[v.length-1];   /* data 为 [date, share]，取数值部分 */
          if(v==null||isNaN(v)) return;
          h+='<div style="display:flex;align-items:center;gap:6px;margin:3px 0;">'
            +'<span style="width:8px;height:8px;border-radius:50%;background:'+p.color+';"></span>'
            +'<span style="color:#5b6675;">'+p.seriesName+'</span>'
            +'<b style="margin-left:auto;">'+fmt(v,2)+' 亿份</b></div>';
        });
        return h;
      }
    },
    legend:{data:CODES.map(function(c){return FUNDS[c].name;}),selected:selected,
      top:6,left:'center',itemWidth:16,itemHeight:9,itemGap:12,
      textStyle:{color:'#5b6675',fontSize:11},inactiveColor:'#c7ced8'},
    xAxis:{type:'category',data:DATES,boundaryGap:false,
      axisLine:{lineStyle:{color:'#d9dfe8'}},axisTick:{show:false},
      axisLabel:{color:'#7c8796',fontSize:10,hideOverlap:true,
        formatter:function(v){return v.slice(0,7);}}},
    yAxis:{type:'value',name:'亿份',min:0,
      nameTextStyle:{color:'#7c8796',fontSize:10},
      axisLine:{show:false},axisTick:{show:false},
      axisLabel:{color:'#7c8796',fontSize:10,formatter:function(v){return v+'亿';}},
      splitLine:{lineStyle:{color:'#eef1f5',type:'dashed'}}},
    series:CODES.map(function(code){
      var f=FUNDS[code];
      return {name:f.name,type:'line',smooth:0.12,symbol:'none',
        lineStyle:{width:2.2,color:f.color},itemStyle:{color:f.color},
        emphasis:{focus:'series',lineStyle:{width:3}},
        endLabel:{show:true,color:f.color,fontSize:10,formatter:function(p){return fmt(p.value[1],2)+'亿';}},
        data:(SERIES[code]||[]).map(function(r){return [r.date,r.share];}),
        z:code===CODES[0]?10:3};
    })
  };
  main.setOption(mainOpt);

  /* 总份额曲线时间范围：近半年/近一年/近两年/所有（默认所有，保持原全量视图） */
  var MAIN_RANGES={'6m':{days:180},'1y':{days:365},'2y':{days:730},'all':{days:null}};
  var curMain='all';
  function renderMain(){
    var cfg=MAIN_RANGES[curMain];
    var rows=cfg.days?sliceDays(SERIES[CODES[0]]||[],cfg.days):(SERIES[CODES[0]]||[]);
    mainDates=rows.map(function(r){return r.date;});
    var inView={}; mainDates.forEach(function(d){ inView[d]=true; });
    /* 仅合并数据与类目，保留 tooltip / legend / 图例选中态等既有配置 */
    main.setOption({
      xAxis:{data:mainDates},
      series:CODES.map(function(code){
        return {data:(SERIES[code]||[]).filter(function(r){return inView[r.date];})
          .map(function(r){return [r.date,r.share];})};
      })
    });
    updateRange();
  }
  Array.prototype.forEach.call(document.querySelectorAll('#shareRanges button'),function(btn){
    btn.addEventListener('click',function(ev){
      ev.stopPropagation();                    /* 避免触发面板折叠 */
      curMain=btn.dataset.r;
      Array.prototype.forEach.call(document.querySelectorAll('#shareRanges button'),function(b){
        b.classList.toggle('on',b===btn);
      });
      resetHoverDate();
      renderMain();
    });
  });

  function visCount(){
    var n=0; CODES.forEach(function(c){ if(mainOpt.legend.selected[FUNDS[c].name]!==false) n++; }); return n;
  }
  var lastClick={name:null,t:0};
  main.on('legendselectchanged',function(p){
    if(p&&p.selected) mainOpt.legend.selected=p.selected;
    var now=Date.now();
    if(p&&p.name&&lastClick.name===p.name&&now-lastClick.t<400){
      CODES.forEach(function(c){ mainOpt.legend.selected[FUNDS[c].name]=(FUNDS[c].name===p.name); });
      main.setOption({legend:{selected:mainOpt.legend.selected}});
      lastClick={name:null,t:0};
    }else lastClick={name:p&&p.name,t:now};
    updateRange();
  });
  function updateRange(){
    el('rangeInfo').textContent=(mainDates[0]||'—')+' ~ '+(mainDates[mainDates.length-1]||'—');
    el('rangeCount').textContent='· 当前范围 '+mainDates.length+' 个数据点 · 显示 '+visCount()+'/'+CODES.length+' 只基金';
  }
  /* 主图悬停联动顶部 ETF 表格：显示悬停日数据；移出恢复最后一天 */
  function resetHoverDate(){
    if(hoverDate){ hoverDate=null; renderCards(); }
  }
  main.on('updateAxisPointer',function(ev){
    var info=ev&&ev.axesInfo&&ev.axesInfo[0];
    if(!info) return;
    var v=info.value, date;
    if(typeof v==='number') date=mainDates[v];
    else date=v;
    if(date && date!==hoverDate){ hoverDate=date; renderCards(); }
  });
  main.getZr().on('globalout',resetHoverDate);
  el('chartMain').addEventListener('mouseleave',resetHoverDate);
  window.addEventListener('resize',function(){ main.resize(); smallDaily.resize(); if(premChart) premChart.resize(); });

  /* ============ 合计净申购柱状图（5只合计口径，可切换时间区间） ============ */
  var smallDaily=echarts.init(el('chartDaily'));
  function pad2(n){ return n<10?'0'+n:''+n; }
  function sliceDays(rows, days){
    if(!rows.length) return [];
    var p=rows[rows.length-1].date.split('-');
    var d=new Date(+p[0],+p[1]-1,+p[2]-days);
    var cut=d.getFullYear()+'-'+pad2(d.getMonth()+1)+'-'+pad2(d.getDate());
    return rows.filter(function(r){ return r.date>=cut; });
  }
  function barOption(rows, valueKey, unit, barMax){
    valueKey=valueKey||'chg'; unit=unit||'亿份';
    var isFlow=(valueKey==='flow');
    return {
      animationDuration:400,
      grid:{left:52,right:16,top:18,bottom:36},
      tooltip:{trigger:'axis',axisPointer:{type:'shadow'},
        formatter:function(ps){
          var p=ps[0],d=p.data, v=(d.value==null?0:d.value);
          var lab=v>=0?(isFlow?'净流入 +':'净申购 +'):(isFlow?'净流出 ':'净赎回 ');
          return (d.fullDate||p.axisValue)+'<br><b>'+lab+fmt(Math.abs(v),2)+' '+unit+'</b>';
        }},
      xAxis:{type:'category',data:rows.map(function(r){return r.date.slice(5);}),
        axisLine:{lineStyle:{color:'#d9dfe8'}},axisTick:{show:false},
        axisLabel:{color:'#7c8796',fontSize:10,hideOverlap:true,interval:Math.max(0,Math.floor(rows.length/8)-1)}},
      yAxis:{type:'value',name:unit,nameTextStyle:{color:'#7c8796',fontSize:10},
        axisLine:{show:false},axisTick:{show:false},axisLabel:{color:'#7c8796',fontSize:10},
        splitLine:{lineStyle:{color:'#eef1f5',type:'dashed'}}},
      series:[{type:'bar',barMaxWidth:barMax||18,
        data:rows.map(function(r){
          var v=r[valueKey]==null?0:r[valueKey];
          return {value:v,fullDate:r.date,itemStyle:{color:v>0?'#d94b3a':v<0?'#3aa778':'#c7ced8'}};
        })}]
    };
  }
  var FLOW_RANGES={ '6m':{label:'近半年',days:180}, '1y':{label:'近一年',days:365},
    '2y':{label:'近两年',days:730}, 'all':{label:'所有',days:null} };
  var curFlow='1y', flowView=[];
  function renderSmall(){
    var rows=SERIES.TOTAL||[];                 /* 固定为5只合计口径 */
    var cfg=FLOW_RANGES[curFlow];
    var view=cfg.days?sliceDays(rows,cfg.days):rows;
    flowView=view;
    var flowSum=view.reduce(function(a,r){ return a+(r.flow||0); },0);
    el('flowRangeInfo').textContent=(view[0]?view[0].date:'—')+' ~ '+(view[view.length-1]?view[view.length-1].date:'—');
    /* 与官军资金监控同款：日期红色粗体，说明文字普通墨色，仅累计数字带涨跌色 */
    el('flowSignal').innerHTML='· 当前视野 '+view.length+' 个交易日，累计净申购 '
      +'<span class="'+cls(flowSum)+'">'+sgn(flowSum,2)+'</span> 亿元';
    smallDaily.setOption(barOption(view,'flow','亿元',18),true);
  }
  /* 合计净申购图悬停联动顶部 ETF 表格：显示悬停日数据；移出恢复最后一天 */
  smallDaily.on('updateAxisPointer',function(ev){
    var info=ev&&ev.axesInfo&&ev.axesInfo[0];
    if(!info) return;
    var v=info.value, date;
    if(typeof v==='number') date=(flowView[v]||{}).date;
    else date=v;
    if(date && date!==hoverDate){ hoverDate=date; renderCards(); }
  });
  smallDaily.getZr().on('globalout',resetHoverDate);
  el('chartDaily').addEventListener('mouseleave',resetHoverDate);
  /* 区间按钮：与官军页同款，阻止冒泡以免触发面板折叠 */
  Array.prototype.forEach.call(document.querySelectorAll('#flowRanges button'),function(btn){
    btn.addEventListener('click',function(ev){
      ev.stopPropagation();
      curFlow=btn.dataset.r;
      Array.prototype.forEach.call(document.querySelectorAll('#flowRanges button'),function(b){
        b.classList.toggle('on',b===btn);
      });
      resetHoverDate();
      renderSmall();
    });
  });

  /* ============ 每日溢价率图（仅纳指组：数据文件含 premiums 字段时渲染） ============ */
  var PREM=CFG.premiums||null;
  var premChart=null;
  function premYear(pts){
    /* 取近一年（最近365个自然日）的 [date,val] 序列 */
    var cut=new Date(Date.now()-365*86400000);
    return pts.filter(function(p){
      var q=p[0].split('-');
      return new Date(+q[0],+q[1]-1,+q[2])>=cut;
    });
  }
  function setPremCode(code, mark){
    activeCode=code;
    if(mark!==false) cardHighlight=code;
    renderCards();
    [].forEach.call(el('premChips').children,function(ch){ ch.classList.toggle('on', ch.dataset.code===code); });
    var f=FUNDS[code], pts=premYear(PREM[code]||[]);
    var company=f.name.replace(/^(纳指ETF|纳斯达克ETF)/,'');   /* 标题括号只显示公司名，如（广发） */
    el('premFundName').textContent='（'+company+'）';
    var last=pts.length?pts[pts.length-1][1]:null;
    premChart.setOption({
      animationDuration:400,
      grid:{left:56,right:20,top:20,bottom:36},
      tooltip:{trigger:'axis',confine:true,
        backgroundColor:'rgba(255,255,255,.98)',borderColor:'#e0e5ec',borderWidth:1,
        textStyle:{color:'#1f2733',fontSize:12},
        formatter:function(ps){
          if(!ps||!ps.length) return '';
          var p=ps[0], v=p.value;
          if(Array.isArray(v)) v=v[v.length-1];
          if(v==null||isNaN(v)) return '';
          return p.axisValue+'<br><b>溢价率 '+(v>=0?'+':'')+fmt(v,2)+'%</b>'
            +(v>=0?'<span style="color:#d43f3f;">（溢价）</span>':'<span style="color:#2e9e5b;">（折价）</span>');
        }},
      xAxis:{type:'category',data:pts.map(function(p){return p[0];}),boundaryGap:false,
        axisLine:{lineStyle:{color:'#d9dfe8'}},axisTick:{show:false},
        axisLabel:{color:'#7c8796',fontSize:10,hideOverlap:true,interval:Math.max(0,Math.floor(pts.length/8)-1)}},
      yAxis:{type:'value',name:'%',nameTextStyle:{color:'#7c8796',fontSize:10},
        axisLine:{show:false},axisTick:{show:false},axisLabel:{color:'#7c8796',fontSize:10,formatter:'{value}%'},
        splitLine:{lineStyle:{color:'#eef1f5',type:'dashed'}}},
      series:[{type:'line',name:'溢价率',showSymbol:false,smooth:false,
        lineStyle:{width:2,color:f.color},itemStyle:{color:f.color},
        areaStyle:{color:{type:'linear',x:0,y:0,x2:0,y2:1,
          colorStops:[{offset:0,color:'rgba(214,69,63,.20)'},{offset:1,color:'rgba(214,69,63,.02)'}]}},
        markLine:{symbol:'none',silent:true,label:{show:false},
          lineStyle:{color:'#9aa5b3',type:'dashed',width:1},data:[{yAxis:0}]},
        data:pts.map(function(p){return [p[0],p[1]];})}]
    },true);
    if(last!=null) el('premInfo').textContent='最新溢价率 '+(last>=0?'+':'')+fmt(last,2)+'% · 溢价率 = 收盘价 ÷ 单位净值 − 1，QDII 净值滞后 1-2 个交易日属正常';
  }
  function initPremium(){
    if(!PREM || !el('chartPremium')) return;   /* 其他四页无 premiums / 无容器，直接跳过 */
    premChart=echarts.init(el('chartPremium'));
    var box=el('premChips'); box.innerHTML='';
    CODES.forEach(function(code){
      var f=FUNDS[code];
      var chip=document.createElement('span');
      chip.className=(code===activeCode?'on':'');
      chip.dataset.code=code;
      chip.innerHTML='<i style="background:'+f.color+'"></i>'+f.name;   /* 与页面 .legend-inline 图例同模板：彩色圆点 + 名称，无代码 */
      chip.addEventListener('click',function(ev){ ev.stopPropagation(); setPremCode(code); });
      box.appendChild(chip);
    });
    /* 显示/隐藏开关：与月度表年份折叠同款（单击标题行切换，▾/▸ 指示） */
    var premOpen=true;
    el('premHeader').addEventListener('click',function(){
      premOpen=!premOpen;
      el('premCaret').textContent=premOpen?'▾':'▸';
      el('premBody').style.display=premOpen?'':'none';
      if(premOpen && premChart) premChart.resize();
    });
    setPremCode(activeCode, false);   /* 初始仅选中溢价率图数据，不高亮表格行 */
  }
  initPremium();

  /* ============ 月度环比统计表：5只合计，按年份折叠，默认展开最新年 ============ */
  var monthlyOpen={}, monthlyInit=false;
  function renderMonthly(){
    var rows=(CFG.monthly&&CFG.monthly.TOTAL)||[];
    var mt=el('monthlyTitle');
    mt.innerHTML='<span class="fold-caret">▾</span>月度份额变化 — <span class="hl" style="color:#c0392b">5只合计份额</span>';
    if(!document.getElementById('yearFlowBadge')){
      var badge=document.createElement('span');
      badge.id='yearFlowBadge';
      badge.style.cssText='font-size:11px;font-weight:500;color:#7c8796;margin-left:6px;';
      mt.appendChild(badge);
    }
    /* 近一年（最近12个月）合计份额变化与净流入 */
    var last12=rows.slice(-12), y1flow=last12.reduce(function(a,r){return a+(r.flow||0);},0);
    var prev=rows.length>last12.length ? rows[rows.length-last12.length-1] : null;
    var y1chg = prev ? (last12[last12.length-1].share - prev.share) : null;
    var badge=el('yearFlowBadge');
    if(badge) badge.innerHTML='近一年份额 <b class="'+cls(y1chg)+'">'+sgn(y1chg,2)+' 亿份</b>，净流入 <b class="'+cls(y1flow)+'">'+sgn(y1flow,2)+' 亿元</b>';
    var years=[];
    rows.forEach(function(r){ var y=r.month.slice(0,4); if(years.indexOf(y)<0) years.push(y); });
    years.sort().reverse();
    if(!monthlyInit){
      monthlyOpen={};
      years.forEach(function(y,i){ monthlyOpen[y]=(i===0); });
      monthlyInit=true;
    }
    /* 预计算年份聚合行，并以其与全部月份行共同作为居中右对齐基准（折叠时列宽不跳动） */
    var ys={};
    years.forEach(function(y){
      var yr=rows.filter(function(r){ return r.month.indexOf(y)===0; });
      var first=yr[0], last=yr[yr.length-1];
      var prev=rows[rows.indexOf(first)-1];
      var ychg=(prev&&first.chg!=null)?first.chg:(last.share-first.share);
      var ypct=(prev&&first.pct!=null)?first.pct:(first.share?ychg/first.share*100:null);
      var yflow=yr.reduce(function(a,r){return a+(r.flow||0);},0);
      ys[y]={yr:yr, share:last.share, chg:ychg, pct:ypct, flow:yflow};
    });
    var G={
      share: longest(rows.map(function(r){return fmt(r.share,2);}).concat(years.map(function(y){return fmt(ys[y].share,2);}))),
      chg:   longest(rows.map(function(r){return sgn(r.chg,2);}).concat(years.map(function(y){return sgn(ys[y].chg,2);}))),
      pct:   longest(rows.map(function(r){return sgn(r.pct,2)+'%';}).concat(years.map(function(y){return sgn(ys[y].pct,2)+'%';}))),
      flow:  longest(rows.map(function(r){return sgn(r.flow,2);}).concat(years.map(function(y){return sgn(ys[y].flow,2);})))
    };
    var h='<thead><tr><th>月份</th><th>月末份额（亿份）</th><th>较上月（亿份）</th><th>环比</th><th>净流入资金（亿元）</th></tr></thead><tbody>';
    years.forEach(function(y){
      var yd=ys[y];
      h+='<tr class="year-row '+(yd.flow>=0?'seg-in':'seg-flow')+'" data-year="'+y+'"><td><span class="caret">'+(monthlyOpen[y]?'▾':'▸')+'</span>'+y+' 年</td>'
        +crCell(G.share, fmt(yd.share,2), 'cr-cell')
        +crCell(G.chg, sgn(yd.chg,2), 'cr-cell '+cls(yd.chg))
        +crCell(G.pct, sgn(yd.pct,2)+'%', 'cr-cell '+cls(yd.pct))
        +crCell(G.flow, sgn(yd.flow,2), 'cr-cell '+cls(yd.flow))+'</tr>';
      if(monthlyOpen[y]){
        yd.yr.slice().reverse().forEach(function(r){
          h+='<tr class="month-row '+(r.flow>=0?'seg-in':'seg-flow')+'"><td style="padding-left:28px;">'+r.month.slice(5)+' 月 <span style="color:#a8b2c0;font-size:10px;">('+r.days+'个交易日)</span></td>'
            +crCell(G.share, fmt(r.share,2), 'cr-cell')
            +crCell(G.chg, sgn(r.chg,2), 'cr-cell '+cls(r.chg))
            +crCell(G.pct, sgn(r.pct,2)+'%', 'cr-cell '+cls(r.pct))
            +crCell(G.flow, sgn(r.flow,2), 'cr-cell '+cls(r.flow))+'</tr>';
        });
      }
    });
    h+='</tbody>';
    var table=el('monthlyTable');
    table.innerHTML=h;
    Array.prototype.forEach.call(table.querySelectorAll('.year-row'),function(tr){
      tr.addEventListener('click',function(){
        var y=tr.dataset.year; monthlyOpen[y]=!monthlyOpen[y]; renderMonthly();
      });
    });
  }

  renderCards(); renderSmall(); renderMonthly(); renderMain();
  document.title='ETF 份额追踪 · '+C.groupTitle;
})();
