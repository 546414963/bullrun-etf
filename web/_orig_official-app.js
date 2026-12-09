/* 官军资金监控页 · 跨指数宽基篮子份额净申购方向观察（数据 2023 年起，默认近一年）
   口径：当日净申购 = (当日份额 − 上一交易日份额) × 当日收盘价；正为流入、负为流出。
   定位：方向仪表盘，不确认主体；持有人以季报/年报为准。 */
(function(){
  "use strict";
  var CFG=window.ETF_OFFICIAL_CONFIG;
  if(!CFG){ console.error('官军资金监控数据未加载'); return; }
  var C=CFG.config, SERIES=CFG.series, FUNDS=CFG.funds;
  var TOTAL=SERIES.TOTAL||[], IGS=C.indexGroups||[];
  var UP='#d94b3a', DOWN='#3aa778';

  function fmt(n,d){ return n==null?'—':Number(n).toLocaleString('zh-CN',{minimumFractionDigits:d==null?2:d,maximumFractionDigits:d==null?2:d}); }
  function sgn(n,d){ return (n>0?'+':'')+fmt(n,d); }
  function cls(n){ return n>0?'c-up':n<0?'c-down':'c-flat'; }
  function sum(a){ return a.reduce(function(x,y){return x+(y||0);},0); }
  function pad2(n){ return n<10?'0'+n:''+n; }
  /* 以最新数据日为基准向前推 N 个自然日，而非依赖浏览器当日 */
  function sliceDays(rows, days){
    if(!rows.length||!days) return rows;
    var p=rows[rows.length-1].date.split('-');
    var d=new Date(+p[0],+p[1]-1,+p[2]-days);
    var cut=d.getFullYear()+'-'+pad2(d.getMonth()+1)+'-'+pad2(d.getDate());
    return rows.filter(function(r){ return r.date>=cut; });
  }
  var pctByDate={}; (SERIES['510300']||[]).forEach(function(r){ pctByDate[r.date]=r.pct; });
  function isBig(r){ return pctByDate[r.date]!=null && pctByDate[r.date]<=-2; }

  var RANGES={
    '6m': {label:'近半年', days:180},
    '1y': {label:'近一年', days:365},
    '2y': {label:'近两年', days:730},
    'all':{label:'所有', days:null}
  };
  var cur='1y';

  document.getElementById('subtitle').innerHTML='交易所每日清算后份额 · 数据区间：'+C.start+' ~ '+C.latest+'（共 '+C.tradingDays+' 个交易日）';
  document.getElementById('bannerMeta').textContent='10 只宽基 ETF · 最新 '+C.latest;

  var chart=echarts.init(document.getElementById('chartOfficial'));
  var chartRows=[];   /* 当前区间数据，供滑条拖动后刷新区间信息 */
  /* 分指数表按日期取数：默认最新交易日，鼠标悬停每日净申购图时跟随悬停日 */
  var FLOW={}, TOTAL_FLOW={}, SHARE={}, SCALE={};
  Object.keys(SERIES).forEach(function(c){
    var m={}, ms={}, mc={};
    (SERIES[c]||[]).forEach(function(r){
      m[r.date]=r.flow||0;
      ms[r.date]=r.share;
      mc[r.date]=(r.share!=null&&r.close!=null)?r.share*r.close:null;   /* 规模=份额×当日收盘价 */
    });
    FLOW[c]=m; SHARE[c]=ms; SCALE[c]=mc;
  });
  TOTAL.forEach(function(r){ TOTAL_FLOW[r.date]=r.flow||0; });
  var hoverDate=null;
  function activeDate(){ return hoverDate||(TOTAL[TOTAL.length-1]||{}).date; }

  function renderChart(rows){
    chartRows=rows;
    var bigRows=rows.filter(isBig);
    /* 异常色带改用 graphic 按类目索引绘制，避免 ECharts markArea 在 category 轴上
       把日期字符串映射错位（多个段宽度变 0、切范围后位置漂移） */
    chart.setOption({
      animationDuration:400,
      grid:{left:58,right:18,top:18,bottom:38},
      tooltip:{trigger:'axis',axisPointer:{type:'shadow'},confine:true,
        backgroundColor:'rgba(255,255,255,.98)',borderColor:'#e0e5ec',borderWidth:1,
        textStyle:{color:'#1f2733',fontSize:12},
        formatter:function(ps){
          var p=ps[0], d=p.data, v=(d.value==null?0:d.value);
          var h=d.date+'<br><b>'+(v>=0?'净申购 +':'净赎回 ')+fmt(Math.abs(v),2)+' 亿元</b>';
          if(d.big) h+='<br><span style="color:#e87f2c;">大跌日 沪深300 '+fmt(pctByDate[d.date],2)+'%</span>';
          return h;
        }},
      xAxis:{type:'category',data:rows.map(function(r){return r.date;}),boundaryGap:true,
        axisLine:{lineStyle:{color:'#d9dfe8'}},axisTick:{show:false},
        axisLabel:{color:'#7c8796',fontSize:10,hideOverlap:true,interval:Math.max(0,Math.floor(rows.length/8)-1),
          formatter:function(v){return v.slice(0,7);}}},
      yAxis:{type:'value',name:'亿元',nameTextStyle:{color:'#7c8796',fontSize:10},
        axisLine:{show:false},axisTick:{show:false},axisLabel:{color:'#7c8796',fontSize:10},
        splitLine:{lineStyle:{color:'#eef1f5',type:'dashed'}}},
      /* 与沪深300 ETF「总份额变化曲线（全部）」下方一致的时间范围选择条 */
      dataZoom:[{type:'slider',height:8,bottom:4,borderColor:'#e6e9ef',
        fillerColor:'rgba(192,57,43,.12)',handleSize:'187.5%',
        handleStyle:{color:'#c0392b',borderColor:'#a93226'},moveHandleStyle:{color:'#c0392b'},moveHandleSize:5,
        brushSelect:false,showDataShadow:false,start:0,end:100}],
      series:[{type:'bar',barMaxWidth:16,
        data:rows.map(function(r){ return {value:r.flow==null?0:r.flow,date:r.date,big:isBig(r),
          itemStyle:{color:(r.flow||0)>0?UP:(r.flow||0)<0?DOWN:'#c7ced8'}}; }),
        markPoint:{symbol:'circle',symbolSize:7,silent:true,label:{show:false},
          itemStyle:{color:'#f59042'},
          data:bigRows.map(function(r){return {coord:[r.date,r.flow||0]};})}}]
    },true);
    drawAreaBands();
    updateZoomInfo();
  }

  /* 按当前视野的类目索引计算色带像素位置，随 dataZoom 重绘；红=持续流入、绿=持续流出。
     注意：setOption 的 graphic 默认按 id 合并，拖出视野的旧色带会残留；
     必须 replaceMerge:['graphic'] 整体替换，才能随滑条正确增删。 */
  function drawAreaBands(){
    if(!chartRows.length) return;
    var W=chart.getWidth(), H=chart.getHeight(), L=58, R=18, T=18, B=38;
    var opt=chart.getOption(), dz=opt.dataZoom&&opt.dataZoom[0];
    var s=(dz&&dz.start||0)/100, e=(dz&&dz.end||100)/100;
    var i0=Math.floor(s*(chartRows.length-1)), i1=Math.ceil(e*(chartRows.length-1));
    var short=function(d){ return d.slice(5).replace('-','/'); };
    var els=[];
    segs.forEach(function(sg,idx){
      var a=TOTAL[sg.a].date, b=TOTAL[sg.b].date;
      var ia=chartRows.findIndex(function(r){return r.date===a;});
      var ib=chartRows.findIndex(function(r){return r.date===b;});
      if(ia<0||ib<0||ib<i0||ia>i1) return;   // 不在当前视野
      var xa=chart.convertToPixel({xAxisIndex:0},ia), xb=chart.convertToPixel({xAxisIndex:0},ib);
      if(!isFinite(xa)||!isFinite(xb)) return;
      var x=Math.max(L,Math.min(xa,xb)), x2=Math.min(W-R,Math.max(xa,xb));
      if(x2-x<2) return;
      var col=sg.dir>0?'#d94b3a':'#3aa778';
      var rid='ab'+idx, tid='at'+idx;
      els.push({id:rid,type:'rect',silent:true,
        shape:{x:x,y:T,width:x2-x,height:Math.max(1,H-T-B)},
        style:{fill:sg.dir>0?'rgba(217,75,58,.11)':'rgba(58,167,120,.13)'}});
      els.push({id:tid,type:'text',silent:true,
        style:{text:short(a)+'~'+short(b),x:(x+x2)/2,y:T+2,fill:col,
          font:'600 9px "PingFang SC","Microsoft YaHei",sans-serif',textAlign:'center',textVerticalAlign:'top'}});
    });
    /* 整体替换 graphic：视野外的旧色带/旧标注一并移除 */
    chart.setOption({graphic:els},{replaceMerge:['graphic']});
  }

  function updateZoomInfo(){
    if(!chartRows.length) return;
    var opt=chart.getOption(), dz=opt.dataZoom&&opt.dataZoom[0];
    var s=(dz&&dz.start||0)/100, e=(dz&&dz.end||100)/100;
    var i0=Math.floor(s*(chartRows.length-1)), i1=Math.ceil(e*(chartRows.length-1));
    var vis=chartRows.slice(i0,i1+1);
    document.getElementById('offRange').textContent=(vis[0]?vis[0].date:'—')+' ~ '+(vis[vis.length-1]?vis[vis.length-1].date:'—');
    var cum=sum(vis.map(function(r){return r.flow||0;}));
    document.getElementById('offSignal').innerHTML='· 当前视野 '+vis.length+' 个交易日，累计净申购 '
      +'<span class="'+cls(cum)+'">'+sgn(cum,2)+'</span> 亿元，大跌 '+vis.filter(isBig).length+' 天（橙点标记）';
  }
  chart.on('datazoom',function(){ updateZoomInfo(); drawAreaBands(); });

  /* 分指数表：纵向按指数逐只 ETF 展开（沪深300 四只、科创50 两只分开统计），
     列=指数 / 代表 ETF / 份额（亿份）/ 规模（亿元，=份额×当日收盘价）/ 净申购（亿元）；
     日期随每日净申购图的 axisPointer 联动，移出图表恢复最新交易日。 */
  /* 居中右对齐通用结构：以 ghost（最长字符串）撑宽并居中，实际文本在容器内右对齐 */
  function crCell(ghost, txt, cellCls){
    return '<td class="'+(cellCls||'')+'"><span class="etf-align"><span class="etf-ghost">'+ghost+'</span>'
      +'<span class="etf-text">'+txt+'</span></span></td>';
  }
  var ETF_GHOST='沪深300ETF华泰柏瑞（510300）';
  function etfCell(txt){ return crCell(ETF_GHOST, txt, 'etf-cell'); }
  function longest(vals){ return vals.reduce(function(a,b){ return String(b).length>String(a).length?b:a; },''); }
  function numCell(ghost, txt, v){
    /* 净申购列为重点列：基准与实际文本同为粗体，保证隐藏基准撑出的宽度精确 */
    return crCell('<b>'+ghost+'</b>', '<b class="'+cls(v)+'">'+txt+'</b>', 'num-cell');
  }
  function renderIndexTable(){
    var d=activeDate(), basket=TOTAL_FLOW[d]||0;
    var codes=(C.codes||[]).length?C.codes:Object.keys(SHARE);
    var base=(TOTAL[TOTAL.length-1]||{}).date;
    /* 各金额列以最新数据日（含合计行）最长文本为基准，悬停时列宽不跳动 */
    function totAt(map,dt){ return sum(codes.map(function(c){ return (map[c]||{})[dt]||0; })); }
    var G={
      share: longest(codes.map(function(c){ return fmt((SHARE[c]||{})[base],2); }).concat([fmt(totAt(SHARE,base),2)])),
      scale: longest(codes.map(function(c){ return fmt((SCALE[c]||{})[base],2); }).concat([fmt(totAt(SCALE,base),2)])),
      flow:  longest(codes.map(function(c){ return sgn((FLOW[c]||{})[base]||0,2); }).concat([sgn(totAt(FLOW,base),2)]))
    };
    var h='<thead><tr><th>指数</th><th>代表 ETF <span class="idx-date" id="indexDate">—</span></th>'
      +'<th>份额（亿份）</th><th>规模（亿元）</th><th>净申购（亿元）</th></tr></thead><tbody>';
    IGS.forEach(function(ig){
      ig.codes.forEach(function(c,ci){
        var v=(FLOW[c]||{})[d]||0, name=(FUNDS[c]||{}).name||c;
        var sh=(SHARE[c]||{})[d], sc=(SCALE[c]||{})[d];
        h+='<tr>';
        if(ci===0) h+='<td class="idx-cell" rowspan="'+ig.codes.length+'">'+ig.name+'</td>';
        h+=etfCell(name+'（'+c+'）')
          +crCell(G.share, fmt(sh,2), 'num-cell')
          +crCell(G.scale, fmt(sc,2), 'num-cell')
          +numCell(G.flow, sgn(v,2), v)+'</tr>';
      });
    });
    var totShare=totAt(SHARE,d), totScale=totAt(SCALE,d);
    h+='<tr class="total-row"><td class="idx-cell">合计</td>'+etfCell('10 只宽基 ETF')
      +crCell(G.share, fmt(totShare,2), 'num-cell')
      +crCell(G.scale, fmt(totScale,2), 'num-cell')
      +numCell(G.flow, sgn(basket,2), basket)+'</tr>';
    document.getElementById('indexTable').innerHTML=h+'</tbody>';
    document.getElementById('indexDate').textContent=d;
  }
  function resetHoverDate(){
    if(hoverDate){ hoverDate=null; renderIndexTable(); }
  }
  chart.on('updateAxisPointer',function(ev){
    var info=ev&&ev.axesInfo&&ev.axesInfo[0];
    if(!info) return;
    var v=info.value;
    var row=typeof v==='number'?chartRows[v]:chartRows.filter(function(r){return r.date===v;})[0];
    if(row&&row.date!==hoverDate){ hoverDate=row.date; renderIndexTable(); }
  });
  chart.getZr().on('globalout',resetHoverDate);
  document.getElementById('chartOfficial').addEventListener('mouseleave',resetHoverDate);

  /* 异常区间自动识别：滚动 N 日日均净申购衡量强度，连续同向超阈值的日聚成段。
     算法：1) 算 N 日滚动均值，≥+T 记流入态、≤-T 记流出态；
           2) 同态相邻聚段，允许中间 ≤3 个平静日不断段；
           3) 段两端必须「起量明确」：端点与相邻日同向且均 ≥60 亿，且端点起
              （或止于端点）的 3 日累计净额达到 3×阈值；只起量但不明显的
              7/7~7/10、9/28~10/14 不落在段内。先向段内收掉不达标端点，
              再向两端回溯，最多跨 2 个过渡日寻找下一个达标日，找到才把过渡日
              一并纳入并校验日均 ≥阈值一半，找不到就停、过渡日不落段。
           4) 以段内净额符号定方向，与滚动判定不符或净额绝对值 <1000 亿则丢弃。 */
  var SEG={W:10, GAP:3, MINLEN:3, MINNET:1000, ABSMIN:60, EDGEGAP:2, WIN:3};
  function detectSegments(T){
    var n=TOTAL.length, f=TOTAL.map(function(r){return r.flow||0;});
    var ma=new Array(n), i, k;
    for(i=0;i<n;i++){
      if(i+1<SEG.W){ ma[i]=null; continue; }
      var acc=0; for(k=i-SEG.W+1;k<=i;k++) acc+=f[k];
      ma[i]=acc/SEG.W;
    }
    var st=new Array(n).fill(0);
    for(i=0;i<n;i++){
      if(ma[i]==null) continue;
      if(ma[i]>=T) st[i]=1; else if(ma[i]<=-T) st[i]=-1;
    }
    var raw=[];
    i=0;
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
    /* 端点确认：同向、当日与相邻日均 ≥60 亿，且 3 日累计 ≥3×阈值（起量要明显） */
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
    function avgOk(idx,dir){   // idx 为段内索引数组，校验整体日均强度
      if(!idx.length) return false;
      var s=0; for(var t=0;t<idx.length;t++) s+=f[idx[t]];
      return (s>0)===dir && Math.abs(s)/idx.length>=T*0.5;
    }
    function extendEdge(a,b,dir,leftward){
      var edge=leftward?a:b, k=leftward?edge-1:edge+1, miss=0, buf=[];
      while(leftward?k>=0:k<n){
        if(enough(k,dir,leftward)){
          if(leftward) buf.unshift(k); else buf.push(k);
          if(!avgOk([edge].concat(buf),dir)) break;  // 吞入后日均跌破阈值一半 → 停止
          edge=k; buf=[]; miss=0;                    // 找到有效方向日，过渡日才正式落段
        }else{
          miss++; if(miss>SEG.EDGEGAP) break;
          if(leftward) buf.unshift(k); else buf.push(k);
        }
        k+=leftward?-1:1;
      }
      return edge;
    }
    var segs=[];
    raw.forEach(function(sg){
      var a=sg[0], b=sg[1], d0=sg[2], dir=d0>0;
      while(a<=b && !enough(a,dir,true)) a++;   // 收掉滚动窗口带来的起量不明显起始日
      while(b>=a && !enough(b,dir,false)) b--;  // 收掉反向/小额的结束日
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
      segs.push({a:a,b:b,dir:net>0?1:-1,inflow:inflow,outflow:outflow,net:net,
        days:b-a+1,avg:net/(b-a+1),peak:peak,ongoing:b===n-1});
    });
    return segs;
  }

  /* 广域温和段：10 日均常达不到阈值、但 5 日均持续同向的长期段（如 2024 年中）。
     单日份额折算造成的极端反向值（>300 亿且与相邻日方向相反）只在识别时置 0，
     不改图表与明细数据。 */
  var BG=(function(){
    var g=TOTAL.map(function(r){return r.flow||0;}), n=g.length;
    for(var i=1;i<n-1;i++){
      var nb=g[i-1]+g[i+1];
      if(Math.abs(g[i])>300 && nb!==0 && ((g[i]>0)!==(nb>0))) g[i]=0;
    }
    return g;
  })();
  var BROAD={W5:5, GAP:15, MINLEN:3, MINNET:1000, ABSMIN:60, STRONG:30, EDGEGAP:2};
  function detectBroadSegments(T){
    var n=TOTAL.length, g=BG, f=TOTAL.map(function(r){return r.flow||0;});
    var ma5=new Array(n), ma10=new Array(n), i, k, acc;
    for(i=0;i<n;i++){
      if(i+1>=BROAD.W5){ acc=0; for(k=i-BROAD.W5+1;k<=i;k++) acc+=g[k]; ma5[i]=acc/BROAD.W5; }
      else ma5[i]=null;
      if(i+1>=SEG.W){ acc=0; for(k=i-SEG.W+1;k<=i;k++) acc+=g[k]; ma10[i]=acc/SEG.W; }
      else ma10[i]=null;
    }
    var st=new Array(n).fill(0);
    for(i=0;i<n;i++){
      var up=(ma10[i]!=null&&ma10[i]>=T)||(ma5[i]!=null&&ma5[i]>=T*0.4);
      var dn=(ma10[i]!=null&&ma10[i]<=-T)||(ma5[i]!=null&&ma5[i]<=-T*0.4);
      if(up) st[i]=1; else if(dn) st[i]=-1;
    }
    var raw=[];
    i=0;
    while(i<n){
      if(st[i]===0){ i++; continue; }
      var d0=st[i], start=i, last=i, j=i+1;
      while(j<n){
        if(st[j]===d0){ last=j; j++; }
        else if(st[j]===0 && j-last<=BROAD.GAP){ j++; }
        else break;
      }
      if(last-start+1>=BROAD.MINLEN) raw.push([start,last,d0]);
      i=Math.max(j,last+1);
    }
    /* 端点确认：相邻两日 ≥60 亿，5 日内至少 4 日 ≥30 亿且无反向日，累计 ≥2×阈值 */
    function enough(k,dir,leftward){
      var near=leftward?k+1:k-1;
      if(k<0||k>=n||near<0||near>=n) return false;
      if(Math.abs(g[k])<BROAD.ABSMIN||((g[k]>0)!==dir)) return false;
      if(Math.abs(g[near])<BROAD.ABSMIN||((g[near]>0)!==dir)) return false;
      var acc=0, strong=0, t;
      for(t=0;t<BROAD.W5;t++){
        var q=leftward?k+t:k-t;
        if(q<0||q>=n) return false;
        if(g[q]!==0 && ((g[q]>0)!==dir)) return false;
        if(Math.abs(g[q])>=BROAD.STRONG) strong++;
        acc+=g[q];
      }
      return strong>=4 && Math.abs(acc)>=2*T;
    }
    function avgOk(idx,dir){
      if(!idx.length) return false;
      var s=0; for(var t=0;t<idx.length;t++) s+=g[idx[t]];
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
          miss++; if(miss>BROAD.EDGEGAP) break;
          if(leftward) buf.unshift(k); else buf.push(k);
        }
        k+=leftward?-1:1;
      }
      return edge;
    }
    var segs=[];
    raw.forEach(function(sg){
      var a=sg[0], b=sg[1], d0=sg[2], dir=d0>0;
      while(a<=b && !enough(a,dir,true)) a++;
      while(b>=a && !enough(b,dir,false)) b--;
      if(b-a+1<BROAD.MINLEN) return;
      a=extendEdge(a,b,dir,true);
      b=extendEdge(a,b,dir,false);
      var inflow=0, outflow=0, peak=0;
      for(k=a;k<=b;k++){
        if(f[k]>0) inflow+=f[k]; else outflow-=f[k];
        if(Math.abs(f[k])>Math.abs(peak)) peak=f[k];
      }
      var net=inflow-outflow;
      if((net>0)!==dir || Math.abs(net)<BROAD.MINNET) return;
      segs.push({a:a,b:b,dir:net>0?1:-1,inflow:inflow,outflow:outflow,net:net,
        days:b-a+1,avg:net/(b-a+1),peak:peak,ongoing:b===n-1});
    });
    return segs;
  }
  /* 用户指定的固定异常段：不参与自动识别与阈值过滤，始终显示在表格和图上 */
  var PINNED=[['2023-07-28','2023-08-29']];
  function pinnedSegments(){
    return PINNED.map(function(p){
      var a=TOTAL.findIndex(function(r){return r.date===p[0];});
      var b=TOTAL.findIndex(function(r){return r.date===p[1];});
      if(a<0||b<0||b<a) return null;
      var inflow=0,outflow=0,peak=0;
      for(var k=a;k<=b;k++){
        var v=TOTAL[k].flow||0;
        if(v>0) inflow+=v; else outflow-=v;
        if(Math.abs(v)>Math.abs(peak)) peak=v;
      }
      var net=inflow-outflow, days=b-a+1;
      return {a:a,b:b,dir:net>0?1:-1,inflow:inflow,outflow:outflow,net:net,
        days:days,avg:net/days,peak:peak,ongoing:b===TOTAL.length-1,pinned:true};
    }).filter(Boolean);
  }
  function collectSegments(){
    var base=detectSegments(segThreshold);
    pinnedSegments().forEach(function(s){
      if(!base.some(function(b){return b.a===s.a&&b.b===s.b;})) base.push(s);
    });
    function recalc(s){
      var inflow=0, outflow=0, peak=0;
      for(var k=s.a;k<=s.b;k++){
        var v=TOTAL[k].flow||0;
        if(v>0) inflow+=v; else outflow-=v;
        if(Math.abs(v)>Math.abs(peak)) peak=v;
      }
      var net=inflow-outflow;
      s.inflow=inflow; s.outflow=outflow; s.net=net; s.days=s.b-s.a+1;
      s.avg=net/s.days; s.peak=peak; s.ongoing=s.b===TOTAL.length-1;
    }
    detectBroadSegments(segThreshold).forEach(function(s){
      var hits=base.filter(function(b){ return !b.pinned && b.dir===s.dir && !(s.b<b.a || s.a>b.b); });
      if(!hits.length){ base.push(s); return; }   // 无重叠：新增广域段
      hits.sort(function(x,y){ return x.a-y.a; });
      var target=hits[0], changed=false;
      if(s.a<target.a){ target.a=s.a; changed=true; }   // 广域段起点更早 → 向左扩展强段
      if(changed) recalc(target);
    });
    return base;
  }
  var segThreshold=80, segs=[];
  function renderStageTable(){
    segs=collectSegments();
    segs.sort(function(x,y){ return y.a-x.a; });   // 近的在前
    document.getElementById('segCount').textContent='（共 '+segs.length+' 段）';
    var h='<thead><tr><th>异常区间（单位：亿元）</th><th>方向</th><th>交易日</th><th class="net-col">净额</th>'
      +'<th>日均净额</th><th>累计流入</th><th>累计流出</th><th>单日峰值</th></tr></thead><tbody>';
    if(!segs.length){
      h+='<tr><td colspan="8" style="text-align:center;color:var(--ink3);">当前阈值下未识别到异常区间，可调低阈值后重新识别</td></tr>';
    }
    /* 五列居中右对齐：各列取本列最长文本作基准（表头保持原样） */
    function lg(vals){ return vals.reduce(function(a,b){ return String(b).length>String(a).length?b:a; },''); }
    var G={
      date: lg(segs.map(function(s){ return TOTAL[s.a].date+' ~ '+TOTAL[s.b].date; })),
      net:  lg(segs.map(function(s){ return sgn(s.net,2); })),
      avg:  lg(segs.map(function(s){ return sgn(s.avg,2); })),
      in:   lg(segs.map(function(s){ return fmt(s.inflow,2); })),
      out:  lg(segs.map(function(s){ return fmt(s.outflow,2); })),
      peak: lg(segs.map(function(s){ return sgn(s.peak,2); }))
    };
    segs.forEach(function(s){
      h+='<tr class="'+(s.dir>0?'seg-in':'seg-flow')+(s.ongoing?' ongoing':'')+'">'
        +crCell(G.date, TOTAL[s.a].date+' ~ '+TOTAL[s.b].date, 'cr-cell')
        +'<td class="'+(s.dir>0?'c-up':'c-down')+'">'+(s.dir>0?'持续流入':'持续流出')+'</td>'
        +'<td>'+s.days+'</td>'
        +crCell(G.net, sgn(s.net,2), 'net-col cr-cell '+cls(s.net))
        +crCell(G.avg, sgn(s.avg,2), 'cr-cell '+cls(s.avg))
        +crCell(G.in, fmt(s.inflow,2), 'cr-cell c-up')
        +crCell(G.out, fmt(s.outflow,2), 'cr-cell c-down')
        +crCell(G.peak, sgn(s.peak,2), 'cr-cell '+cls(s.peak))+'</tr>';
    });
    document.getElementById('stageTable').innerHTML=h+'</tbody>';
  }

  function render(){
    var rows=RANGES[cur].days?sliceDays(TOTAL,RANGES[cur].days):TOTAL;
    renderChart(rows); renderIndexTable();
  }

  /* 区间切换：按钮在 .fold-head 内，阻止冒泡以免触发面板折叠 */
  Array.prototype.forEach.call(document.querySelectorAll('#offRanges button'),function(btn){
    btn.addEventListener('click',function(ev){
      ev.stopPropagation();
      cur=btn.dataset.r; hoverDate=null;
      Array.prototype.forEach.call(document.querySelectorAll('#offRanges button'),function(b){ b.classList.toggle('on',b===btn); });
      render();
    });
  });

  /* 异常阈值重算：只影响异常段表与图上色块，不改 KPI/分指数表 */
  document.getElementById('segRecalc').addEventListener('click',function(){
    var v=parseFloat(document.getElementById('segThreshold').value);
    if(!isFinite(v)||v<30||v>500){ alert('阈值请输入 30 ~ 500 之间的数值'); return; }
    segThreshold=v;
    renderStageTable(); renderChart(RANGES[cur].days?sliceDays(TOTAL,RANGES[cur].days):TOTAL);
  });
  document.getElementById('segThreshold').addEventListener('keydown',function(ev){
    if(ev.key==='Enter') document.getElementById('segRecalc').click();
  });

  renderStageTable();  // 先识别段，供图上 markArea 使用
  render();
  window.addEventListener('resize',function(){ chart.resize(); });
  document.title='官军资金监控';
})();
