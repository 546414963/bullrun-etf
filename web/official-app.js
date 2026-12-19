/* 官军资金监控页 · 跨指数宽基篮子份额净申购方向观察 */
(function(){
  "use strict";
  var CFG=window.ETF_OFFICIAL_CONFIG;
  if(!CFG || !CFG.config || !CFG.series || !CFG.funds){
    console.error('[official] 数据未加载：window.ETF_OFFICIAL_CONFIG 缺失（data_etf_official.js）');
    var tipSub=document.getElementById('subtitle');
    if(tipSub) tipSub.textContent='数据加载失败 · 请刷新页面重试';
    var tipTable=document.getElementById('indexTable');
    if(tipTable) tipTable.innerHTML='<tbody><tr><td style="padding:26px 10px;">数据文件加载失败，请刷新页面重试</td></tr></tbody>';
    return;
  }
  var C=CFG.config, SERIES=CFG.series, FUNDS=CFG.funds;
  var TOTAL=SERIES.TOTAL||[], IGS=C.indexGroups||[];
  var UP='#d73940', DOWN='#07866c';

  function fmt(n,d){ return n==null?'—':Number(n).toLocaleString('zh-CN',{minimumFractionDigits:d==null?2:d,maximumFractionDigits:d==null?2:d}); }
  function sgn(n,d){ return (n>0?'+':'')+fmt(n,n && Math.abs(n)<.005?4:d); }
  function cls(n){ return n>0?'c-up':n<0?'c-down':'c-flat'; }
  function pad2(n){ return n<10?'0'+n:''+n; }

  var pctByDate={};
  // 使用 510300 未复权收盘价，相邻交易日缺价时不计算涨跌。
  (SERIES['510300']||[]).forEach(function(r,i,rows){
    var prev=i && rows[i-1].close;
    pctByDate[r.date]=prev>0 && r.close!=null ? (r.close-prev)*100/prev : null;
  });
  var RANGES={'6m':6,'1y':12,'2y':24,'all':null};
  var cur='1y';  /* 默认近一年（与原站一致） */
  var hoverDate=null;

  console.log('[official] build v1.33');
  DashboardDates.show(activeDate());
  document.getElementById('subtitle').textContent='交易所每日清算后份额 · 自 '+C.start+' 起，共 '+C.tradingDays+' 个交易日';
  function activeDate(){
    return hoverDate || C.latest || (TOTAL[TOTAL.length-1]||{}).date;
  }
  var FLOW={}, SHARE={}, SCALE={}, adjustments={};
  Object.keys(SERIES).forEach(function(c){
    var m1={}, m2={}, m3={};
    (SERIES[c]||[]).forEach(function(r){
      m1[r.date]=r.flow;
      m2[r.date]=r.share;
      m3[r.date]=r.share!=null && r.close!=null ? (r.scaleShare ?? r.share)*r.close : null;
      if(r.scaleShare!=null) adjustments[r.date]=c+' 合并日，份额按合并后登记，规模与净申购按合并前计算';
    });
    FLOW[c]=m1; SHARE[c]=m2; SCALE[c]=m3;
  });

  function groupFlow(groupCodes, d){
    var values=groupCodes.map(function(c){return FLOW[c] && FLOW[c][d];});
    return values.every(function(v){return v!=null;}) ? +values.reduce(function(a,b){return a+b;},0).toFixed(4) : null;
  }

  function computeTotals(d){
    var share=0,scale=0,cov=0,priced=0,fcov=0,total=C.codes.length;
    C.codes.forEach(function(c){
      var s=SHARE[c][d],value=SCALE[c][d];
      if(s!=null){
        share+=s; cov++;
        if(value!=null){scale+=value; priced++;}
      }
      if(FLOW[c][d]!=null) fcov++;
    });
    var note=[];
    if(cov<total) note.push('份额 '+cov+'/'+total);
    if(priced<cov) note.push('规模 '+priced+'/'+total);
    if(fcov<total) note.push('净申购 '+fcov+'/'+total);
    return {share:cov===total?share:null,scale:priced===total?scale:null,
      flow:groupFlow(C.codes,d),note:note.join(' · ')};
  }

  /* ========== 顶部合计摘要卡（随悬停日期联动） ========== */
  function renderSummary(d){
    var t=computeTotals(d);
    var flows=C.codes.map(function(c){return FLOW[c][d];}).filter(function(v){return v!=null;});
    var up=flows.filter(function(v){return v>0;}).length, down=flows.filter(function(v){return v<0;}).length;
    document.getElementById('subBar').style.width=(flows.length?up*100/flows.length:0)+'%';
    document.getElementById('redBar').style.width=(flows.length?down*100/flows.length:0)+'%';
    document.getElementById('fundBreadth').innerHTML=flows.length
      ? '<span class="c-up">申购 '+up+'</span>持平 '+(flows.length-up-down)+'<span class="c-down">赎回 '+down+'</span>'
      : '—';
    var cnt=document.getElementById('sumCount');
    if(cnt) cnt.textContent=C.codes.length;
    var dt=document.getElementById('sumDate');
    var covNote=t.note?' · '+t.note:'';
    if(dt) dt.textContent='截至 '+d+covNote+(hoverDate?' · 鼠标悬停':'');
    var s=document.getElementById('sumShare');
    if(s) s.textContent=t.share!=null?fmt(t.share,2):'—';
    var sc=document.getElementById('sumScale');
    if(sc) sc.textContent=t.scale!=null?fmt(t.scale,2):'—';
    var f=document.getElementById('sumFlow');
    if(f){
      f.textContent=t.flow!=null?sgn(t.flow,2):'—';
      f.className='sum-val '+(t.flow>0?'c-up':t.flow<0?'c-down':'');
    }
  }

  /* ========== ETF 汇总表 ========== */
  function renderTable(){
    var d=activeDate();
    var maxFlow=Math.max(.0001,...C.codes.map(function(c){return Math.abs(FLOW[c][d]||0);}));
    var html='';
    html+='<thead><tr><th>指数</th><th>基金名称 / 代码</th><th>份额（亿份）</th><th>规模（亿元）</th><th class="net-col">净申购（亿元）</th></tr></thead><tbody>';

    IGS.forEach(function(ig){
      var rows=ig.codes.map(function(c){ return FUNDS[c]; });
      /* 所有 ETF 都渲染，activeDate 没数据的单元格填 "—"（不整行 filter 掉） */
      rows.forEach(function(f, i){
        var c=i===0?' rowspan="'+rows.length+'"':'';
        var idxHTML='';
        if(i===0){
          var gf=groupFlow(ig.codes, d);
          idxHTML='<td class="idx-cell"'+c+'>'+ig.name+'<div class="idx-date '+cls(gf)+'">合计 <span>'+(gf!=null?sgn(gf,2)+' 亿':'—')+'</span></div></td>';
        }
        var shareVal=SHARE[f.code]&&SHARE[f.code][d]!=null?SHARE[f.code][d]:null;
        var scaleVal=SCALE[f.code][d];
        var flowVal=FLOW[f.code]&&FLOW[f.code][d]!=null?FLOW[f.code][d]:null;
        html+='<tr>'+idxHTML+
          '<td class="etf-cell"><span>'+f.name+'</span><small>'+f.code+'</small></td>'+
          '<td class="num-cell">'+(shareVal!=null?fmt(shareVal,2):'—')+'</td>'+
          '<td class="num-cell">'+(scaleVal!=null?fmt(scaleVal,2):'—')+'</td>'+
          '<td class="num-cell net-col '+cls(flowVal)+'" style="--weight:'+(Math.abs(flowVal||0)*100/maxFlow)+'%">'+(flowVal!=null?sgn(flowVal,2):'—')+'</td>'+
          '</tr>';
      });
    });

    /* 合计行：与顶部摘要卡共用 computeTotals，数字必然一致 */
    var tot=computeTotals(d);
    html+='<tr class="total-row"><td><b>合计</b></td><td><b>'+C.codes.length+' 只宽基 ETF'+
      (tot.note?'<br><small>'+tot.note+'</small>':'')+'</b></td>'+
      '<td class="num-cell">'+(tot.share!=null?fmt(tot.share,2):'—')+'</td>'+
      '<td class="num-cell">'+(tot.scale!=null?fmt(tot.scale,2):'—')+'</td>'+
      '<td class="num-cell net-col '+cls(tot.flow)+'">'+(tot.flow!=null?sgn(tot.flow,2):'—')+'</td></tr>';
    document.getElementById('indexTable').innerHTML=html+'</tbody>';
    renderSummary(d);
  }

  /* ========== ECharts ========== */
  var chart=echarts.init(document.getElementById('chartOfficial'));
  var chartRows=[];

  function sliceMonths(rows, months){
    if(!rows.length||!months) return rows;
    var cut=DashboardDates.cutoff(rows[rows.length-1].date,months);
    return rows.filter(function(r){return r.date>=cut;});
  }

  function isDrop(r){return pctByDate[r.date]!=null && pctByDate[r.date]<=-2+1e-9;}

  function renderChart(){
    hoverDate=null;   /* 换区间/换视野后旧悬停日期可能不在范围内，清掉避免表格全部显示 "—" */
    var rows=sliceMonths(TOTAL, RANGES[cur]||null);
    chartRows=rows;
    var bigRows=rows.filter(function(r){return r.flow!=null && isDrop(r);});
    chart.setOption({
      animationDuration:400,
      grid:{left:4,right:10,top:32,bottom:55,containLabel:true},
      tooltip:{trigger:'axis',axisPointer:{type:'shadow'},confine:true,
        backgroundColor:'rgba(255,255,255,0.98)',borderColor:'rgb(224,229,236)',borderWidth:1,
        textStyle:{color:'#1f2733',fontSize:12,fontFamily:'Microsoft YaHei'},
        padding:[10,12], extraCssText:'border-radius:4px;box-shadow:0 2px 10px rgba(0,0,0,0.15);',
        formatter:function(ps){
          if(!ps.length) return '';
          var p=ps[0], v=p.data.value;
          if(v==null) return p.data.date+'<br>净申购 —';
          return '<div style="font-weight:700;margin-bottom:4px;">'+p.data.date+'</div>'
            + '<b>净申购 '+sgn(v,2)+' 亿元</b>'
            + (adjustments[p.data.date]?'<br>'+adjustments[p.data.date]:'');
        }},
      xAxis:{type:'category',data:rows.map(function(r){return r.date;}),boundaryGap:true,
        axisLine:{lineStyle:{color:'#d9dfe8'}},axisTick:{show:false},
        axisLabel:{color:'#7c8796',fontSize:10,hideOverlap:true,interval:Math.max(0,Math.floor(rows.length/8)-1),
          formatter:function(v){return v.slice(0,7);}}},
      yAxis:{type:'value',name:'亿元',nameTextStyle:{color:'#7c8796',fontSize:10},
        axisLine:{show:false},axisTick:{show:false},axisLabel:{color:'#7c8796',fontSize:10},
        splitLine:{lineStyle:{color:'#eef1f5',type:'dashed'}}},
      dataZoom:[{type:'slider',height:24,bottom:10,showDetail:false,borderColor:'#e6e9ef',
        fillerColor:'#285bdb18',handleSize:'110%',
        handleStyle:{color:'#285bdb',borderColor:'#285bdb'},moveHandleStyle:{color:'#285bdb'},
        moveHandleSize:5,brushSelect:false,showDataShadow:false,start:0,end:100}],
      series:[{id:'flow',type:'bar',barMaxWidth:16,
        data:rows.map(function(r){ return {value:r.flow,date:r.date,big:pctByDate[r.date]!=null&&pctByDate[r.date]<=-2,
          itemStyle:{color:(r.flow||0)>0?UP:(r.flow||0)<0?DOWN:'#c7ced8'}}; }),
        markPoint:{symbol:'circle',symbolSize:7,silent:true,label:{show:false},
          itemStyle:{color:'#f59042'},
          data:bigRows.map(function(r){return {coord:[r.date,r.flow]};})}}]
    },true);
    updateView();
  }

  function visibleRows(){
    var dz=chart.getOption().dataZoom[0], last=chartRows.length-1;
    var first=dz.startValue==null?Math.round(dz.start*last/100):dz.startValue;
    var end=dz.endValue==null?Math.round(dz.end*last/100):dz.endValue;
    return chartRows.slice(first,end+1);
  }

  function updateView(){
    var vis=visibleRows(),known=vis.filter(function(r){return r.flow!=null;});
    var cum=+known.reduce(function(a,r){return a+r.flow;},0).toFixed(4);
    var period=vis.length?vis[0].date+' ~ '+vis[vis.length-1].date:'—';
    document.getElementById('offRange').textContent=period+' · '+vis.length+' 个交易日';
    var coverage=known.length===vis.length?'累计净申购':'有数据的 '+known.length+' 天净申购';
    document.getElementById('offSignal').textContent=coverage+' '+(known.length?sgn(cum,2)+' 亿元':'—')
      +' · 沪深300指数 ETF 收盘跌幅 ≥ 2% 且有净申购数据的交易日 '+known.filter(isDrop).length+' 天（橙点）';
    renderTable();
    renderSegments();
    drawBands();
  }

  /* 异常区间固定用全历史识别一次（结果只随阈值变，不随缩放/区间按钮变）：
     ① 10 日均线需要视野左侧的历史，否则窗口开头 9 天永远判不出来；
     ② 若按视野识别，同一段行情会因缩放被截短，起点和净额都对不上。 */
  /* 异常区间已在采集端算好（data 里的 segments，按阈值分档），前端只按输入阈值取最近档，
     不再自己识别：避免缩放/切换区间改变结果，也避免前端算法与后端口径不一致。 */
  var SEGMAP=CFG.segments||{};
  var SEGKEYS=Object.keys(SEGMAP).map(Number).sort(function(a,b){return a-b;});
  var appliedThr=80;
  function nearestThr(thr){
    if(!SEGKEYS.length) return null;
    var best=SEGKEYS[0], bd=Math.abs(thr-best);
    SEGKEYS.forEach(function(k){ var d=Math.abs(thr-k); if(d<bd){ bd=d; best=k; } });
    return best;
  }
  function allSegments(thr){
    var k=nearestThr(thr);
    return k==null?[]:(SEGMAP[String(k)]||[]);
  }

  /* 色带用 graphic 矩形直接画：series.markArea 在 900+ 天视图下窄段不渲染、和表格对不上，
     改用 convertToPixel 取像素 + 最小宽度，见下方 bandGraphics()。 */
  /* 色带透明度：区间较长视图下色带只有几个像素宽，太淡会看不见，这里取 0.18 保证窄段可见 */
  function bandColor(dir){ return dir>0?'rgba(217,75,58,.18)':'rgba(58,168,120,.18)'; }
  var BAND_MIN_W=3;

  /* 只保留与当前时间区间有交集的段，端点换算成 chartRows 里的索引，便于做半格偏移 */
  function currentBands(){
    var segs=allSegments(appliedThr);
    if(!chartRows.length) return [];
    var d0=chartRows[0].date, d1=chartRows[chartRows.length-1].date;
    var pos={};
    chartRows.forEach(function(r,i){ pos[r.date]=i; });
    var last=chartRows.length-1, out=[];
    segs.forEach(function(s){
      if(s.endDate<d0 || s.startDate>d1) return;
      var i0=pos[s.startDate], i1=pos[s.endDate];
      if(i0==null) i0=0;
      if(i1==null) i1=last;
      out.push({dir:s.dir, i0:i0, i1:i1});
    });
    return out;
  }

  function bandGraphics(){
    if(!chart||!chartRows.length) return [];
    var grid=chart.getModel().getComponent('grid');
    var cs=grid&&grid.coordinateSystem;
    if(!cs) return [];
    var rect=cs.getRect();
    var xL=rect.x, xR=rect.x+rect.width, items=[];
    var n=chartRows.length;
    currentBands().forEach(function(b){
      /* category 轴的 convertToPixel 会把小数索引四舍五入，所以不能传 i±0.5 取类目边界
         （会退化成 i 本身的类目中心，把色带边缘切在柱子中间，也就是"半柱"）。
         这里先取两端类目中心，再按类目宽度各外扩半格。 */
      var c0=chart.convertToPixel({xAxisIndex:0}, b.i0);
      var c1=chart.convertToPixel({xAxisIndex:0}, b.i1);
      if(c0==null||c1==null||isNaN(c0)||isNaN(c1)) return;
      var unit=0;
      if(b.i1>b.i0){ unit=(c1-c0)/(b.i1-b.i0); }
      else{
        var pv=b.i0>0?chart.convertToPixel({xAxisIndex:0}, b.i0-1):null;
        var nx=b.i0<n-1?chart.convertToPixel({xAxisIndex:0}, b.i0+1):null;
        if(pv!=null&&nx!=null) unit=Math.abs(nx-pv)/2;
        else if(pv!=null) unit=Math.abs(c0-pv);
        else if(nx!=null) unit=Math.abs(nx-c0);
      }
      var x0=c0-unit/2, x1=c1+unit/2;
      if(x1<x0){ var t=x0; x0=x1; x1=t; }
      if(x1<=xL+1e-6||x0>=xR-1e-6) return;
      var left=Math.max(x0,xL), right=Math.min(x1,xR);
      var w=Math.min(rect.width,Math.max(right-left,BAND_MIN_W));
      left=Math.min(left,xR-w);
      /* silent:true 让色带不参与鼠标命中，保证柱子 tooltip 正常 */
      items.push({type:'rect', silent:true, z:10,
        shape:{x:+left.toFixed(1), y:+rect.y.toFixed(1), width:+w.toFixed(1), height:+rect.height.toFixed(1)},
        style:{fill:bandColor(b.dir)}});
    });
    return items;
  }

  /* 只重画色带，不动 series 数据；replaceMerge 保证段数变少时旧矩形被清掉 */
  var bandBusy=false;
  function drawBands(){
    if(!chart||bandBusy) return;
    bandBusy=true;
    try{ chart.setOption({graphic:bandGraphics()},{replaceMerge:['graphic']}); }
    finally{ bandBusy=false; }
  }


  function renderSegments(){
    var all=allSegments(appliedThr);
    var vis=visibleRows();
    var d0=vis.length?vis[0].date:'', d1=vis.length?vis[vis.length-1].date:'';
    /* 只展示与当前视野有交集的段；段本身的起止日期与净额始终取全段，不随缩放截断 */
    var segs=vis.length?all.filter(function(s){ return s.endDate>=d0 && s.startDate<=d1; }):all;
    var k=nearestThr(appliedThr);
    document.getElementById('segCount').textContent='（共 '+segs.length+' 段'+(k!=null?' · '+k+' 亿档':'')+'）';
    var t=document.getElementById('stageTable');
    if(!t) return;
    /* 始终复用同一个 <table> 元素：之前把 #stageTable 整体换成 <p>，
       之后再调整阈值时 getElementById 取不到 t，会直接抛错且表格永久消失 */
    var head='<thead><tr><th style="width:22%;">异常区间（单位：亿元）</th><th>方向</th><th>交易日</th><th>净额</th><th>日均净额</th><th title="区间内所有净申购日的净额之和（只累加正值）">累计流入</th><th title="区间内所有净赎回日的净额绝对值之和（显示为正数）">累计流出</th><th>单日峰值</th></tr></thead>';
    if(!segs.length){
      t.innerHTML=head+'<tbody><tr><td colspan="8" style="text-align:center;color:#93a0b0;font-weight:400;">当前区间未检测到异常区间，可调整阈值或切换时间范围。</td></tr></tbody>';
      return;
    }
    var html=head+'<tbody>';
    segs.forEach(function(s){
      /* 直接使用后端算好的统计值，前端不再切片重算，避免两端口径不一致 */
      var tradeDays=s.days, net=s.net, avg=s.avg, inflow=s.inflow, outflow=s.outflow, peak=s.peak;
      var ongoing = (s.endDate===(TOTAL[TOTAL.length-1]||{}).date);
      html+='<tr class="'+(s.dir>0?'seg-in':'seg-flow')+(ongoing?' ongoing':'')+'">'
        +'<td>'+s.startDate+' ~ '+s.endDate+'</td>'
        +'<td class="'+(s.dir>0?'c-up':'c-down')+'">'+(s.dir>0?'持续流入':'持续流出')+'</td>'
        +'<td>'+tradeDays+'</td>'
        +'<td class="'+(net>=0?'c-up':'c-down')+'"><b>'+(net>=0?'+':'')+fmt(net,2)+'</b></td>'
        +'<td>'+sgn(avg,2)+'</td>'
        +'<td>'+fmt(inflow,2)+'</td>'
        +'<td>'+fmt(outflow,2)+'</td>'
        +'<td class="'+(peak>=0?'c-up':'c-down')+'">'+sgn(peak,2)+'</td></tr>';
    });
    html+='</tbody>';
    t.innerHTML=html;
    var labels=['','','交易日','净额','日均净额','累计流入','累计流出','单日峰值'];
    Array.from(t.tBodies[0].rows).forEach(function(row){
      Array.from(row.cells).forEach(function(cell,i){cell.dataset.label=labels[i];});
    });
  }

  /* 异常区间口径说明：累计流入/流出怎么算 + 后端实际能识别到的区间。
     SEG_W 必须与 etf_official.py 里 SEG["W"] 一致（滚动均值窗口）。 */
  var SEG_W=10;
  function initSegNote(){
    var el=document.getElementById('segNote');
    if(!el||!TOTAL.length) return;
    var first=TOTAL[0].date, last=TOTAL[TOTAL.length-1].date;
    el.innerHTML='<b>口径：</b>累计流入 = 区间内所有净申购日的净额之和；累计流出 = 区间内所有净赎回日的净额绝对值之和；净额 = 累计流入 − 累计流出。'
      +'<br><b>可计算区间：</b>'+first+' ~ '+last+'（共 '+TOTAL.length+' 个交易日）。'
      +'按 '+SEG_W+' 个交易日的日均净申购识别。图表缩放只筛选区间，净额按整个区间统计。';
    /* 输入框旁的极简说明：档数 + 就近取档；各档段数放 title，鼠标悬停可看明细 */
    var hint=document.getElementById('segThrHint');
    if(hint&&SEGKEYS.length){
      var lo=SEGKEYS[0], hi=SEGKEYS[SEGKEYS.length-1];
      hint.textContent='共 '+SEGKEYS.length+' 档（'+lo+'~'+hi+'），其他值自动取最近档';
      hint.title='各档段数（亿元/日 → 段）：'+SEGKEYS.map(function(k){ return k+'→'+((SEGMAP[String(k)]||[]).length); }).join(' · ');
    }
  }

  /* ========== 事件 ========== */
  document.querySelectorAll('#offRanges button').forEach(function(b){
    b.addEventListener('click',function(e){
      e.stopPropagation();
      document.querySelectorAll('#offRanges button').forEach(function(x){x.classList.remove('on');});
      b.classList.add('on'); cur=b.dataset.r; hoverDate=null; renderChart();
    });
  });
  /* 输入只编辑草稿；点击按钮或按 Enter 后才同步更新表格与色带。 */
  var thrInput=document.getElementById('segThreshold');
  function recalcSegments(){
    var value=Number(thrInput.value);
    if(!Number.isFinite(value)||value<=0){ value=80; thrInput.value='80'; }
    appliedThr=nearestThr(value) ?? value;
    thrInput.value=String(appliedThr);
    renderSegments();
    drawBands();
  }
  document.getElementById('segRecalc').addEventListener('click', recalcSegments);
  thrInput.addEventListener('keydown',function(e){
    if(e.key==='Enter'){ e.preventDefault(); recalcSegments(); }
  });

  chart.on('dataZoom', function(){ hoverDate=null; updateView(); });
  chart.on('updateAxisPointer', function(p){
    var info=p&&p.axesInfo&&p.axesInfo[0];
    if(!info) return;
    var v=info.value;
    /* category 轴可能给索引（数字）也可能给类目名（日期字符串），两种都要兼容 */
    var row=(typeof v==='number')?chartRows[v]:chartRows.filter(function(r){return r.date===v;})[0];
    /* 只有日期真的变了才重建表格，否则鼠标每移动一次都会整表重绘 */
    if(row && row.date!==hoverDate){ hoverDate=row.date; renderTable(); }
  });
  /* 鼠标离开 chart 区域时，hoverDate 清空 → 显示最新数据（activeDate 兜底） */
  function resetHoverDate(){
    if(hoverDate){ hoverDate=null; renderTable(); }
  }
  chart.getZr().on('globalout', resetHoverDate);
  document.getElementById('chartOfficial').addEventListener('mouseleave', resetHoverDate);
  /* 色带是 graphic 矩形，窗口变化要 resize 后按新像素重画 */
  window.addEventListener('resize', function(){ chart.resize(); drawBands(); });

  renderChart(); initSegNote();
})();
