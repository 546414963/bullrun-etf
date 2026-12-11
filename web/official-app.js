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
  /* 异常区间识别参数（抄原站：10日均 + 端点确认 + 边缘扩展） */
  var SEG={W:10, GAP:3, MINLEN:3, MINNET:1000, ABSMIN:60, EDGEGAP:2, WIN:3};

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
      series:[{type:'bar',barMaxWidth:16,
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
    drawAreaBands();
    renderSegments();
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
  var segThr=null, segList=[];
  function allSegments(thr){
    if(segThr===thr) return segList;
    segThr=thr; segList=detectSegments(TOTAL, thr);
    return segList;
  }

  /* 取真实绘图区矩形。grid 配了 containLabel:true，left/right 表示"含坐标轴标签"的外边界，
     实际绘图区要再让出 y 轴标签宽度（约 40px）；直接用 58/18 手算会让色带整体偏左。 */
  function gridRect(){
    try{
      var cs=chart.getModel().getComponent('grid').coordinateSystem;
      var r=cs.getRect();
      if(r && r.width>0 && r.height>0) return r;
    }catch(e){}
    return {x:0,y:0,width:chart.getWidth(),height:chart.getHeight()};
  }

  function drawAreaBands(){
    var rows=visibleRows();
    if(!rows.length) return;
    var thr=+document.getElementById('segThreshold').value||80;
    var bands=allSegments(thr);
    var rect=gridRect();
    var xMin=rect.x, xMax=rect.x+rect.width;
    /* 半个类目宽：让色带正好盖住首尾柱子的外边缘，而不是停在柱子中心 */
    var half=rows.length>1?(rect.width/rows.length)/2:0;

    /* 类目索引 → 像素，交给 ECharts 换算（会自动考虑 dataZoom 与 boundaryGap），
       不再用 i/(n-1) 手算：柱状图 boundaryGap 默认 true，类目中心是 (i+0.5)/n */
    var idx={};
    chartRows.forEach(function(r,i){ idx[r.date]=i; });
    function px(date){
      var i=idx[date];
      if(i==null) return null;
      var v=chart.convertToPixel({xAxisIndex:0}, i);
      return (v==null||isNaN(v))?null:v;
    }

    var items=[];
    bands.forEach(function(b){
      if(b.endDate<rows[0].date || b.startDate>rows[rows.length-1].date) return;  /* 整段在视野外 */
      var p0=px(b.startDate), p1=px(b.endDate);
      if(p0==null||p1==null) return;
      /* 段可能跨出视野：夹到绘图区边界 */
      var x0=Math.max(xMin, p0-half);
      var x1=Math.min(xMax, p1+half);
      if(x1<=x0) return;
      var col=b.dir>0?'rgba(217,75,58,.07)':'rgba(58,168,120,.07)';
      /* silent:true 必须给：graphic 默认会参与命中测试，色带盖在柱子上会挡住 hover，
         导致鼠标落在区间色带内时 tooltip 不显示（柱子上移入色带即无净申购金额） */
      items.push({type:'rect',x:x0,y:rect.y,z:1,silent:true,
        shape:{width:x1-x0,height:rect.height},
        style:{fill:col,stroke:'transparent'}});
    });
    chart.setOption({graphic:items}, {replaceMerge:['graphic']});
  }

  /* ====== 异常区间识别（抄原站完整算法：10日均 + 端点确认 + extendEdge） ====== */
  function detectSegments(rows, T){
    var n=rows.length, f=rows.map(function(r){return r.flow||0;});
    if(n<SEG.W+SEG.MINLEN) return [];
    /* 1) 算 N 日滚动均值 ma */
    var ma=new Array(n), i, k;
    for(i=0;i<n;i++){
      if(i+1<SEG.W){ ma[i]=null; continue; }
      var acc=0; for(k=i-SEG.W+1;k<=i;k++) acc+=f[k];
      ma[i]=acc/SEG.W;
    }
    /* 2) 滚动均值映射为状态 st */
    var st=new Array(n).fill(0);
    for(i=0;i<n;i++){
      if(ma[i]==null) continue;
      if(ma[i]>=T) st[i]=1; else if(ma[i]<=-T) st[i]=-1;
    }
    /* 3) 同态相邻聚段，允许中间 ≤GAP 个平静日不断 */
    var raw=[]; i=0;
    while(i<n){
      if(st[i]===0){ i++; continue; }
      var d0=st[i], start=i, last=i, j=i+1;
      while(j<n){
        if(st[j]===d0){ last=j; j++; }
        else if(st[j]===0 && j-last<=SEG.GAP){ j++; }
        else break;
      }
      if(last-start+1>=SEG.MINLEN) raw.push([start,last,d0]);
      i=Math.max(j,last+1);
    }
    /* 端点确认：同向、当日与相邻日均 ≥60 亿，且 3 日累计 ≥3×阈值 */
    function enough(k,dir,leftward){
      if(k<0||k>=n||Math.abs(f[k])<SEG.ABSMIN||((f[k]>0)!==dir)) return false;
      var near=leftward?k+1:k-1;
      if(near<0||near>=n||Math.abs(f[near])<SEG.ABSMIN||((f[near]>0)!==dir)) return false;
      var acc=0, t;
      for(t=leftward?k:k-SEG.WIN+1;t<=(leftward?k+SEG.WIN-1:k);t++){
        if(t<0||t>=n) return false;
        acc+=f[t];
      }
      return ((acc>0)===dir) && Math.abs(acc)>=SEG.WIN*T;
    }
    function avgOk(idx,dir){
      if(!idx.length) return false;
      var s=0; for(var t=0;t<idx.length;t++) s+=f[idx[t]];
      return (s>0)===dir && Math.abs(s)/idx.length>=T*0.5;
    }
    function extendEdge(a,b,dir,leftward){
      var edge=leftward?a:b, k=leftward?edge-1:edge+1, miss=0, buf=[];
      while(leftward?k>=0:k<n){
        if(enough(k,dir,leftward)){
          if(leftward) buf.unshift(k); else buf.push(k);
          if(!avgOk([edge].concat(buf),dir)) break;
          edge=k; buf=[]; miss=0;
        }else{
          miss++; if(miss>SEG.EDGEGAP) break;
          if(leftward) buf.unshift(k); else buf.push(k);
        }
        k+=leftward?-1:1;
      }
      return edge;
    }
    /* 4) 端点确认 + 扩展 + 累计净额校验 */
    var segs=[];
    raw.forEach(function(sg){
      var a=sg[0], b=sg[1], d0=sg[2], dir=d0>0;
      while(a<=b && !enough(a,dir,true)) a++;
      while(b>=a && !enough(b,dir,false)) b--;
      if(b-a+1<SEG.MINLEN) return;
      a=extendEdge(a,b,dir,true);
      b=extendEdge(a,b,dir,false);
      var inflow=0, outflow=0, peak=0;
      for(k=a;k<=b;k++){
        if(f[k]>0) inflow+=f[k]; else outflow-=f[k];
        if(Math.abs(f[k])>Math.abs(peak)) peak=f[k];
      }
      var net=inflow-outflow;
      if((net>0)!==dir || Math.abs(net)<SEG.MINNET) return;
      segs.push({idx0:a, idx1:b, dir:net>0?1:-1,
        startDate:rows[a].date, endDate:rows[b].date,
        inflow:inflow, outflow:outflow, net:net, days:b-a+1, avg:net/(b-a+1), peak:peak,
        ongoing:b===n-1});
    });
    return segs;
  }

  function renderSegments(){
    var thr=+document.getElementById('segThreshold').value||80;
    var all=allSegments(thr);
    var vis=visibleRows();
    var d0=vis.length?vis[0].date:'', d1=vis.length?vis[vis.length-1].date:'';
    /* 只展示与当前视野有交集的段；段本身的起止日期与净额始终取全段，不随缩放截断 */
    var segs=vis.length?all.filter(function(s){ return s.endDate>=d0 && s.startDate<=d1; }):all;
    document.getElementById('segCount').textContent='（共 '+segs.length+' 段）';
    var t=document.getElementById('stageTable');
    if(!t) return;
    /* 始终复用同一个 <table> 元素：之前把 #stageTable 整体换成 <p>，
       之后再调整阈值时 getElementById 取不到 t，会直接抛错且表格永久消失 */
    var head='<thead><tr><th style="width:22%;">异常区间（单位：亿元）</th><th>方向</th><th>交易日</th><th>净额</th><th>日均净额</th><th>累计流入</th><th>累计流出</th><th>单日峰值</th></tr></thead>';
    if(!segs.length){
      t.innerHTML=head+'<tbody><tr><td colspan="8" style="text-align:center;color:#93a0b0;font-weight:400;">当前区间未检测到异常区间，可调整阈值或切换时间范围。</td></tr></tbody>';
      return;
    }
    var html=head+'<tbody>';
    segs.forEach(function(s){
      var sub=TOTAL.slice(s.idx0, s.idx1+1);
      var tradeDays=sub.length;
      var net=sub.reduce(function(a,r){return a+(r.flow||0);},0);
      var avg=net/tradeDays;
      var inflow=sub.reduce(function(a,r){return a+Math.max(0,r.flow||0);},0);
      var outflow=sub.reduce(function(a,r){return a+Math.max(0,-(r.flow||0));},0);
      var peak=s.dir>0?Math.max.apply(null, sub.map(function(r){return r.flow||0;})):Math.min.apply(null, sub.map(function(r){return r.flow||0;}));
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

  /* ========== 事件 ========== */
  document.querySelectorAll('#offRanges button').forEach(function(b){
    b.addEventListener('click',function(e){
      e.stopPropagation();
      document.querySelectorAll('#offRanges button').forEach(function(x){x.classList.remove('on');});
      b.classList.add('on'); cur=b.dataset.r; hoverDate=null; renderChart();
    });
  });
  /* 阈值变化后的完整重算：色带 + 表格必须一起刷新。
     之前按钮只绑了 renderSegments，改阈值后表格变了而图上色带不动，看起来"点了没反应"。 */
  function recalcSegments(){ drawAreaBands(); renderSegments(); }

  document.getElementById('segRecalc').addEventListener('click', recalcSegments);
  /* 阈值输入框实时重算 */
  var thrInput=document.getElementById('segThreshold');
  thrInput.addEventListener('input', recalcSegments);

  chart.on('dataZoom', function(){ hoverDate=null; recalcSegments(); });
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
  /* 窗口/导航栏宽度变化后，graphic 色带不会跟着 ECharts 自己重排，需要按新绘图区重画 */
  var rzTimer=null;
  window.addEventListener('resize', function(){
    chart.resize();
    clearTimeout(rzTimer);
    rzTimer=setTimeout(drawAreaBands, 60);
  });

  renderChart(); renderTable(); renderSegments();
})();
