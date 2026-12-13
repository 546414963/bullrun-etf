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
  var UP='#d93025', DOWN='#18a058';

  function fmt(n,d){ return n==null?'—':Number(n).toLocaleString('zh-CN',{minimumFractionDigits:d==null?2:d,maximumFractionDigits:d==null?2:d}); }
  function sgn(n,d){ return (n>0?'+':'')+fmt(n,d); }
  function cls(n){ return n>0?'c-up':n<0?'c-down':'c-flat'; }
  function pad2(n){ return n<10?'0'+n:''+n; }

  var pctByDate={};
  (SERIES['510300']||[]).forEach(function(r){ pctByDate[r.date]=r.pct; });
  var RANGES={'6m':180,'1y':365,'2y':730,'all':null};
  var cur='1y';  /* 默认近一年（与原站一致） */
  var hoverDate=null;

  console.log('[official] build v1.27');
  document.getElementById('subtitle').textContent='交易所每日清算后份额 · 数据区间：'+C.start+' ~ '+C.latest+'（共 '+C.tradingDays+' 个交易日）';
  var bm=C.codes.length+' 只宽基 ETF · 最新 '+C.latest;
  document.getElementById('bannerMeta').textContent=bm;

  /* ========== activeDate：用 totalFund.latestDate（SSE 最新日），
   * SZSE T+2 清算滞后时，renderTable 里对应单元格填 "—" 即可（不整行 filter 掉） */
  function activeDate(){
    if(hoverDate) return hoverDate;
    var tf=CFG.totalFund||{};
    if(tf.latestDate) return tf.latestDate;
    for(var i=TOTAL.length-1;i>=0;i--){ if(TOTAL[i].share>0) return TOTAL[i].date; }
    return (TOTAL[TOTAL.length-1]||{}).date;
  }
  var FLOW={}, SHARE={}, CLOSE={};
  Object.keys(SERIES).forEach(function(c){
    var m1={}, m2={}, m3={};
    (SERIES[c]||[]).forEach(function(r){ m1[r.date]=r.flow; m2[r.date]=r.share; m3[r.date]=r.close; });
    FLOW[c]=m1; SHARE[c]=m2; CLOSE[c]=m3;
  });

  function groupFlow(groupCodes, d){
    var s=0, any=false;
    groupCodes.forEach(function(c){ var f=FLOW[c]&&FLOW[c][d]; if(f!=null){ s+=f; any=true; } });
    return any?Math.round(s*100)/100:null;
  }

  /* ========== 合计口径（表格合计行与顶部摘要卡共用，保证数字一致） ==========
     份额：TOTAL.share；规模：∑(份额×收盘价)；净申购：∑flow
     覆盖不全（深市缺快照）时份额/规模留空：份额是存量，少一只就会把合计拉低约 800 亿 */
  function computeTotals(d){
    var totShare=TOTAL.reduce(function(s,r){ return r.date===d?r.share:s; }, null);
    var totScale=0, totFlow=0, hasFlow=false, cov=0, fcov=0;
    Object.keys(SERIES).forEach(function(c){
      if(c==='TOTAL') return;
      var s=SHARE[c]&&SHARE[c][d]; var cl=CLOSE[c]&&CLOSE[c][d]; var f=FLOW[c]&&FLOW[c][d];
      if(s!=null){ cov++; if(cl!=null) totScale+=s*cl; }
      if(f!=null){ totFlow+=f; hasFlow=true; fcov++; }
    });
    var full=(cov===C.codes.length);
    return {share: full?totShare:null,
      scale: full?Math.round(totScale*100)/100:null,
      flow: hasFlow?Math.round(totFlow*100)/100:null,
      cov:cov, fcov:fcov, total:C.codes.length, full:full,
      flowFull:(fcov===C.codes.length)};
  }

  /* ========== 顶部合计摘要卡（随悬停日期联动） ========== */
  function renderSummary(d){
    var t=computeTotals(d);
    var cnt=document.getElementById('sumCount');
    if(cnt) cnt.textContent=C.codes.length;
    var dt=document.getElementById('sumDate');
    var covNote = !t.full ? ' · '+t.cov+'/'+t.total+' 只有份额' : (!t.flowFull ? ' · 净申购 '+t.fcov+'/'+t.total : '');
    if(dt) dt.textContent='截至 '+d+covNote+(hoverDate?' · 鼠标悬停':'');
    var s=document.getElementById('sumShare');
    if(s) s.textContent=t.share!=null?fmt(t.share,2):'—';
    var sc=document.getElementById('sumScale');
    if(sc) sc.textContent=t.scale!=null?fmt(t.scale,2):'—';
    var f=document.getElementById('sumFlow');
    if(f){
      f.textContent=t.flow!=null?(t.flowFull?'':'≈')+sgn(t.flow,2):'—';
      f.className='sum-val '+(t.flow>0?'c-up':t.flow<0?'c-down':'');
    }
  }

  /* ========== ETF 汇总表 ========== */
  function renderTable(){
    var d=activeDate();
    var html='<table class="fund-table idx-table" id="indexTable">';
    html+='<thead><tr><th>指数</th><th>代表 ETF '+d+'</th><th>份额（亿份）</th><th>规模（亿元）</th><th class="net-col">净申购（亿元）</th></tr></thead><tbody>';

    IGS.forEach(function(ig){
      var rows=ig.codes.map(function(c){ return FUNDS[c]; });
      /* 所有 ETF 都渲染，activeDate 没数据的单元格填 "—"（不整行 filter 掉） */
      rows.forEach(function(f, i){
        var c=i===0?' rowspan="'+rows.length+'"':'';
        var idxHTML='';
        if(i===0){
          var gf=groupFlow(ig.codes, d);
          idxHTML='<td class="idx-cell"'+c+'>'+ig.name+'<div class="idx-date">'+(gf!=null?'当日合计 '+sgn(gf,2)+' 亿':'')+'</div></td>';
        }
        var shareVal=SHARE[f.code]&&SHARE[f.code][d]!=null?SHARE[f.code][d]:null;
        var closeVal=CLOSE[f.code]&&CLOSE[f.code][d]!=null?CLOSE[f.code][d]:null;
        var scaleVal=(shareVal!=null&&closeVal!=null)?Math.round(shareVal*closeVal*100)/100:null;
        var flowVal=FLOW[f.code]&&FLOW[f.code][d]!=null?FLOW[f.code][d]:null;
        html+='<tr>'+idxHTML+
          '<td class="etf-cell"><span style="color:'+f.color+';font-weight:700;">'+f.name+'</span><br><small style="color:var(--ink3);">'+f.code+'</small></td>'+
          '<td class="num-cell">'+(shareVal!=null?fmt(shareVal,2):'—')+'</td>'+
          '<td class="num-cell">'+(scaleVal!=null?fmt(scaleVal,2):'—')+'</td>'+
          '<td class="num-cell net-col '+cls(flowVal)+'">'+(flowVal!=null?sgn(flowVal,2):'—')+'</td>'+
          '</tr>';
      });
    });

    /* 合计行：与顶部摘要卡共用 computeTotals，数字必然一致 */
    var tot=computeTotals(d);
    html+='<tr class="total-row"><td><b>合计</b></td><td><b>'+C.codes.length+' 只宽基 ETF'+
      (!tot.full?'<br><small style="font-weight:400;color:var(--ink3);">'+tot.cov+' 只有份额数据</small>'
        :(!tot.flowFull?'<br><small style="font-weight:400;color:var(--ink3);">净申购 '+tot.fcov+'/'+tot.total+' 只有数据</small>':''))+'</b></td>'+
      '<td class="num-cell">'+(tot.share!=null?fmt(tot.share,2):'—')+'</td>'+
      '<td class="num-cell">'+(tot.scale!=null?fmt(tot.scale,2):'—')+'</td>'+
      '<td class="num-cell net-col '+cls(tot.flow)+'">'+(tot.flow!=null?(tot.flowFull?'':'≈')+sgn(tot.flow,2):'—')+'</td></tr>';
    html+='</tbody></table>';
    var wrap=document.getElementById('indexTable');
    if(wrap) wrap.outerHTML=html; else document.querySelector('.wrap').insertAdjacentHTML('beforeend', html);
    renderSummary(d);
  }

  /* ========== ECharts ========== */
  var chart=echarts.init(document.getElementById('chartOfficial'));
  var chartRows=[];

  function sliceDays(rows, days){
    if(!rows.length||!days) return rows;
    var p=rows[rows.length-1].date.split('-');
    var d=new Date(+p[0],+p[1]-1,+p[2]-days);
    var cut=d.getFullYear()+'-'+pad2(d.getMonth()+1)+'-'+pad2(d.getDate());
    return rows.filter(function(r){ return r.date>=cut; });
  }

  function renderChart(){
    hoverDate=null;   /* 换区间/换视野后旧悬停日期可能不在范围内，清掉避免表格全部显示 "—" */
    var rows=sliceDays(TOTAL, RANGES[cur]||null);
    chartRows=rows;
    var bigRows=rows.filter(function(r){ return pctByDate[r.date]!=null && pctByDate[r.date]<=-2; });
    chart.setOption({
      animationDuration:400,
      grid:{left:58,right:18,top:32,bottom:38,containLabel:true},
      tooltip:{trigger:'axis',axisPointer:{type:'shadow'},confine:true,
        backgroundColor:'rgba(255,255,255,0.98)',borderColor:'rgb(224,229,236)',borderWidth:1,
        textStyle:{color:'#1f2733',fontSize:12,fontFamily:'Microsoft YaHei'},
        padding:[10,12], extraCssText:'border-radius:4px;box-shadow:0 2px 10px rgba(0,0,0,0.15);',
        formatter:function(ps){
          var p=ps[0], v=p.data.value==null?0:p.data.value;
          var sign = v>=0?'+':'';
          var label = v>=0?'净申购':'净赎回';
          return '<div style="font-weight:700;margin-bottom:4px;">'+p.data.date+'</div>'
            + '<b>'+label+' '+sign+fmt(Math.abs(v),2)+' 亿元</b>';
        }},
      xAxis:{type:'category',data:rows.map(function(r){return r.date;}),boundaryGap:true,
        axisLine:{lineStyle:{color:'#d9dfe8'}},axisTick:{show:false},
        axisLabel:{color:'#7c8796',fontSize:10,hideOverlap:true,interval:Math.max(0,Math.floor(rows.length/8)-1),
          formatter:function(v){return v.slice(0,7);}}},
      yAxis:{type:'value',name:'亿元',nameTextStyle:{color:'#7c8796',fontSize:10},
        axisLine:{show:false},axisTick:{show:false},axisLabel:{color:'#7c8796',fontSize:10},
        splitLine:{lineStyle:{color:'#eef1f5',type:'dashed'}}},
      dataZoom:[{type:'slider',height:8,bottom:4,borderColor:'#e6e9ef',
        fillerColor:'rgba(192,57,43,.12)',handleSize:'187.5%',
        handleStyle:{color:'#c0392b',borderColor:'#a93226'},moveHandleStyle:{color:'#c0392b'},
        moveHandleSize:5,brushSelect:false,showDataShadow:false,start:0,end:100}],
      series:[{id:'flow',type:'bar',barMaxWidth:16,
        data:rows.map(function(r){ return {value:r.flow==null?0:r.flow,date:r.date,big:pctByDate[r.date]!=null&&pctByDate[r.date]<=-2,
          itemStyle:{color:(r.flow||0)>0?UP:(r.flow||0)<0?DOWN:'#c7ced8'}}; }),
        markPoint:{symbol:'circle',symbolSize:7,silent:true,label:{show:false},
          itemStyle:{color:'#f59042'},
          data:bigRows.map(function(r){return {coord:[r.date,r.flow||0]};})}}]
    },true);
    /* zoom-info 统计 */
    var dz=chart.getOption().dataZoom[0];
    var s=(dz.start||0)/100, e=(dz.end||100)/100;
    var i0=Math.floor(s*(rows.length-1)), i1=Math.ceil(e*(rows.length-1));
    var vis=rows.slice(i0,i1+1);
    var vStart=vis.length?vis[0].date:'—', vEnd=vis.length?vis[vis.length-1].date:'—';
    document.getElementById('offRange').textContent=vStart+' ~ '+vEnd+' · 当前视野 '+vis.length+' 个交易日';
    var cum=vis.reduce(function(a,r){return a+(r.flow||0);},0);
    var bigCnt=bigRows.filter(function(r){ var idx=rows.findIndex(function(x){return x.date===r.date;}); return idx>=i0&&idx<=i1; }).length;
    document.getElementById('offSignal').textContent='累计净申购 '+sgn(cum,2)+' 亿元，大跌 '+bigCnt+' 天（橙点标记）';
    renderSegments();
    drawBands();
  }

  /* 色带 + 异常区间（按当前视野重算） */
  function visibleRows(){
    var opt=chart.getOption(), dz=opt.dataZoom&&opt.dataZoom[0];
    var s=(dz&&dz.start||0)/100, e=(dz&&dz.end||100)/100;
    var i0=Math.floor(s*(chartRows.length-1||0)), i1=Math.ceil(e*(chartRows.length-1||0));
    return chartRows.slice(i0, Math.max(i1+1,1));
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
      if(x1<xL||x0>xR) return;
      var left=Math.max(x0,xL), right=Math.min(x1,xR);
      var w=Math.max(right-left,BAND_MIN_W);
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
  }

  /* 异常区间口径说明：累计流入/流出怎么算 + 后端实际能识别到的区间。
     SEG_W 必须与 _quick_build.py 里 SEG["W"] 一致（滚动均值窗口）。 */
  var SEG_W=10;
  function initSegNote(){
    var el=document.getElementById('segNote');
    if(!el||!TOTAL.length) return;
    var first=TOTAL[0].date, last=TOTAL[TOTAL.length-1].date;
    var calcFrom=(TOTAL[SEG_W-1]||TOTAL[0]).date;
    el.innerHTML='<b>口径：</b>累计流入 = 区间内所有净申购日的净额之和；累计流出 = 区间内所有净赎回日的净额绝对值之和；净额 = 累计流入 − 累计流出。'
      +'<br><b>可计算区间：</b>'+first+' ~ '+last+'（共 '+TOTAL.length+' 个交易日）。'
      +'区间用 '+SEG_W+' 日滚动日均净申购识别，最早一段不会早于 '+calcFrom+'；更早的日期缺少 '+SEG_W+' 个交易日历史，算不出滚动均值，因此不出区间。'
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
    appliedThr=value;
    renderSegments();
    drawBands();
  }
  document.getElementById('segRecalc').addEventListener('click', recalcSegments);
  thrInput.addEventListener('keydown',function(e){
    if(e.key==='Enter'){ e.preventDefault(); recalcSegments(); }
  });

  chart.on('dataZoom', function(){ hoverDate=null; renderSegments(); drawBands(); });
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

  renderChart(); renderTable(); renderSegments(); initSegNote();
})();
