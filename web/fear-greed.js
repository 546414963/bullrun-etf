(function(){
  "use strict";
  var data=window.CNN_FNG_DATA||{}, chart, momentumChart, factorCharts=[], historyDates=[], momentumDates=[], factorHistoryMode="raw", factorHistoryDays=90, factorHistoryGroups=[], factorHistoryIndicators={}, fullHistoryRendered=false;
  var thresholdVisibility={25:true,45:false,55:true,75:false};
  var words={"extreme fear":"极度恐慌",fear:"恐慌",neutral:"中性",greed:"贪婪","extreme greed":"极度贪婪"};
  function valid(v){return v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v));}
  function roundInt(v){return v<0?-Math.round(-v):Math.round(v);}
  function rating(v){return v<25?"极度恐慌":v<45?"恐慌":v<55?"中性":v<75?"贪婪":"极度贪婪";}
  function label(v){return words[String(v||"").toLowerCase()]||v||"—";}
  function color(v){v=Number(v)||0;return v<25?"#c0392b":v<45?"#e67e22":v<55?"#b38a35":v<75?"#6caa66":"#16874a";}
  function rollingPercentiles(rows){
    var ordered=(rows||[]).filter(function(p){return p&&p.date&&valid(p.value);}).slice().sort(function(a,b){return a.date.localeCompare(b.date);}),out={},windowSize=252;
    for(var i=windowSize;i<ordered.length;i++){
      var current=Number(ordered[i].value),count=0;
      for(var j=i-windowSize;j<i;j++)if(Number(ordered[j].value)<current)count++;
      out[ordered[i].date]=count*100/windowSize;
    }
    return out;
  }
  function datesForRange(dates,days){
    if(!dates.length||!days)return dates.slice();
    var last=new Date(dates[dates.length-1]+"T00:00:00Z"),cutoff=new Date(last.getTime()-days*86400000).toISOString().slice(0,10);
    return dates.filter(function(date){return date>=cutoff;});
  }
  function thresholdMarkLines(){
    var bands=[
      {value:25,name:"25  极度恐慌",color:"#c0392b"},
      {value:45,name:"45  恐慌",color:"#e67e22"},
      {value:55,name:"55  贪婪",color:"#9b7b22"},
      {value:75,name:"75  极度贪婪",color:"#16874a"}
    ];
    return bands.filter(function(item){return thresholdVisibility[item.value];}).map(function(item){return {yAxis:item.value,name:item.name,lineStyle:{type:"solid",width:2.2,color:item.color},label:{formatter:item.name,color:item.color}};});
  }
  function updateThresholdButtons(){
    var host=document.getElementById("thresholds");if(!host)return;
    host.querySelectorAll("button[data-threshold]").forEach(function(button){var active=!!thresholdVisibility[Number(button.dataset.threshold)];button.classList.toggle("active",active);button.setAttribute("aria-pressed",String(active));});
  }
  function initGauge(value){
    var el=document.getElementById("gauge"), cx=220, cy=236, radius=178;
    function point(v,r){var a=Math.PI*(1-v/100);return {x:cx+Math.cos(a)*r,y:cy-Math.sin(a)*r};}
    function arc(a,b,r){var p1=point(a,r),p2=point(b,r);return "M "+p1.x.toFixed(2)+" "+p1.y.toFixed(2)+" A "+r+" "+r+" 0 0 1 "+p2.x.toFixed(2)+" "+p2.y.toFixed(2);}
    var bands=[
      {a:0,b:25,color:"#c0392b",label:"极度恐慌"},
      {a:25,b:45,color:"#e67e22",label:"恐慌"},
      {a:45,b:55,color:"#c49a32",label:"中性"},
      {a:55,b:75,color:"#75aa65",label:"贪婪"},
      {a:75,b:100,color:"#16874a",label:"极度贪婪"}
    ];
    var svg='<svg viewBox="0 0 440 285" role="img" aria-label="0 到 100 的恐慌与贪婪指数，当前 '+roundInt(value)+'" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="dialCenter" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#f4f7fb"/></linearGradient><filter id="needleShadow" x="-100%" y="-100%" width="300%" height="300%"><feDropShadow dx="0" dy="2" stdDeviation="2" flood-color="#263449" flood-opacity=".25"/></filter></defs>';
    svg+='<path d="'+arc(0,100,radius)+'" fill="none" stroke="#edf1f5" stroke-width="36" stroke-linecap="round"/>';
    bands.forEach(function(z,i){var d=arc(z.a+.55,z.b-.55,radius);svg+='<path id="zoneArc'+i+'" d="'+d+'" fill="none" stroke="'+z.color+'" stroke-width="25" stroke-linecap="round"/>';});
    bands.forEach(function(z,i){var textColor=i===2?'#584717':'#fff';svg+='<text fill="'+textColor+'" font-size="10.5" font-weight="750" letter-spacing=".2"><textPath href="#zoneArc'+i+'" startOffset="50%" text-anchor="middle">'+z.label+'</textPath></text>';});
    for(var v=0;v<=100;v+=5){
      var major=v%25===0, p1=point(v,major?142:150), p2=point(v,162);
      var tickColor=major?(v===25?"#c0392b":v===50?"#92711e":v===75?"#16874a":"#566273"):"#9aa6b5";
      svg+='<path d="M '+p1.x.toFixed(1)+' '+p1.y.toFixed(1)+' L '+p2.x.toFixed(1)+' '+p2.y.toFixed(1)+'" stroke="'+tickColor+'" stroke-width="'+(major?2:1)+'" stroke-linecap="round"/>';
      if(major){var t=point(v,219),anchor=v===0?'start':v===100?'end':'middle',labelColor=(v===25?'#c0392b':v===50?'#92711e':v===75?'#16874a':'#667386');svg+='<text x="'+t.x.toFixed(1)+'" y="'+(t.y+4).toFixed(1)+'" text-anchor="'+anchor+'" fill="'+labelColor+'" font-size="12" font-weight="750">'+v+'</text>';}
    }
    var a=Math.PI*(1-value/100),tip=point(value,158),nx=Math.cos(a+Math.PI/2)*4,ny=-Math.sin(a+Math.PI/2)*4;
    svg+='<path d="M '+(cx+nx).toFixed(2)+' '+(cy+ny).toFixed(2)+' L '+tip.x.toFixed(2)+' '+tip.y.toFixed(2)+' L '+(cx-nx).toFixed(2)+' '+(cy-ny).toFixed(2)+' Q '+cx+' '+(cy+7)+' '+(cx+nx).toFixed(2)+' '+(cy+ny).toFixed(2)+' Z" fill="#263449" filter="url(#needleShadow)"/>';
    svg+='<circle cx="'+cx+'" cy="'+cy+'" r="13" fill="url(#dialCenter)" stroke="#dce3eb" stroke-width="2"/><circle cx="'+cx+'" cy="'+cy+'" r="4.5" fill="#263449"/></svg>';
    el.innerHTML=svg;
  }
  function render(){
    var h=data.headline, rows=data.history||[];
    if(!h||!valid(h.score)){document.getElementById("score").textContent="—";document.getElementById("rating").textContent="数据尚未采集";document.getElementById("updated").textContent="将在定时数据采集后显示";document.getElementById("history").innerHTML='<div class="error">CNN 指数数据文件尚未生成，请等待定时采集。</div>';return;}
    var value=Number(h.score);document.getElementById("score").textContent=roundInt(value);document.getElementById("score").style.color=color(value);document.getElementById("rating").textContent=label(h.rating);document.getElementById("rating").style.color=color(value);
    var dt=h.timestamp?new Date(h.timestamp):null, fetched=data.updated?new Date(data.updated):null, age=fetched&&!isNaN(fetched)?Math.max(0,Date.now()-fetched.getTime()):null, stale=age!==null&&age>96*3600000;document.getElementById("updated").textContent="指数日期："+(data.asOf||"—")+(dt&&!isNaN(dt)?" · CNN 更新 "+dt.toLocaleString("zh-CN",{timeZone:"America/New_York"})+" ET":"")+(fetched&&!isNaN(fetched)?" · 本站采集 "+fetched.toLocaleString("zh-CN",{timeZone:"Asia/Shanghai"})+(stale?"（数据可能过期）":""):" · 缺少本站采集时间");document.getElementById("updated").classList.toggle("stale",stale);
    initGauge(value);
    renderMomentum(90);
    var comps=[["前一收盘",h.previous_close],["一周前",h.previous_1_week],["一月前",h.previous_1_month],["一年前",h.previous_1_year]];
    document.getElementById("comparisons").innerHTML=comps.map(function(x){var n=valid(x[1])?Number(x[1]):NaN,score=Number.isFinite(n)?roundInt(n):null,zone=Number.isFinite(n)?rating(n):"数据缺失";return '<div class="compare"><span class="compare-title">'+x[0]+'</span><b>'+(score===null?"—":score)+'</b><span class="sentiment-chip" style="--sentiment-color:'+(score===null?"#8993a1":color(n))+'">'+(score===null?"":'<i></i>')+zone+'</span></div>';}).join("");
    renderChart(90);
    var inds=data.indicators||{},groups=[
      ["股价强度","stock_price_strength"],["市场宽度","stock_price_breadth"],
      ["看跌/看涨期权","put_call_options"],["市场波动率","market_volatility_vix"],
      ["高收益债需求","junk_bond_demand"],["避险需求","safe_haven_demand"]
    ];
    document.getElementById("factors").innerHTML=groups.map(function(g){var item=inds[g[1]]||{},n=valid(item.score)?Number(item.score):null;return '<article class="factor"><div class="factor-top"><span>'+g[0]+'</span><span>'+(n===null?"—":label(item.rating))+'</span></div><div class="factor-score">'+(n===null?"—":n.toFixed(1))+'</div><div class="track">'+(n===null?"":'<i class="marker" style="left:'+Math.max(0,Math.min(100,n))+'%"></i>')+'</div></article>';}).join("");
    var historyGroups=[
      ["股价强度",["stock_price_strength"]],["市场宽度",["stock_price_breadth"]],
      ["看跌/看涨期权",["put_call_options"]],["市场波动率",["market_volatility_vix","market_volatility_vix_50"]],
      ["高收益债需求",["junk_bond_demand"]],["避险需求",["safe_haven_demand"]]
    ];
    renderIndicatorHistory(historyGroups,inds);
    renderHistoryDataSummary();
  }
  function renderIndicatorHistory(groups,inds){
    factorHistoryGroups=groups;factorHistoryIndicators=inds;
    factorCharts.forEach(function(c){if(c&&!c.isDisposed())c.dispose();});factorCharts=[];
    var percentileMode=factorHistoryMode==="percentile";
    document.getElementById("history-factors").innerHTML=groups.map(function(g,i){
      var latest=g[1].map(function(key){var rows=(inds[key]||{}).series||[],p=rows.length?rows[rows.length-1]:null;if(!p||!valid(p.value))return "";var text=INDICATOR_CHART_NAMES[key]+"："+Number(p.value).toLocaleString("zh-CN",{maximumFractionDigits:4});if(percentileMode){var rank=rollingPercentiles(rows)[p.date];text+=" · "+(valid(rank)?Number(rank).toFixed(1)+"%":"不足252日");}return '<span>'+text+'</span>';}).filter(Boolean).join("　·　");
      return '<article class="history-factor"><div class="history-factor-head"><b>'+g[0]+'</b></div><div class="history-factor-latest">最新原始值：'+(latest||"—")+'</div><div class="history-factor-chart" id="history-factor-chart-'+i+'"></div><div class="history-factor-dates" id="history-factor-dates-'+i+'"></div></article>';
    }).join("");
    groups.forEach(function(g,i){
      var sets=g[1].map(function(key){var rows=(inds[key]||{}).series||[];return {key:key,rows:rows};});
      var byDate={};sets.forEach(function(set){set.rows.forEach(function(p){if(!valid(p.value))return;byDate[p.date]=byDate[p.date]||{};byDate[p.date][set.key]=Number(p.value);});});
      var percentiles={};if(percentileMode)sets.forEach(function(set){percentiles[set.key]=rollingPercentiles(set.rows);});
      var dates=datesForRange(Object.keys(byDate).sort(),factorHistoryDays);if(percentileMode)dates=dates.filter(function(date){return sets.some(function(set){return valid(percentiles[set.key][date]);});});
      var host=document.getElementById("history-factor-chart-"+i),range=document.getElementById("history-factor-dates-"+i);
      if(!dates.length){host.style.display="none";return;}
      range.innerHTML="<span>"+dates[0]+"</span><span>"+dates[dates.length-1]+"</span>";
      var c=echarts.init(host);factorCharts.push(c);
      c.setOption({color:["#397aa8","#e87524"],tooltip:{trigger:"axis",axisPointer:{type:"line",lineStyle:{color:"#9aa6b5",type:"dashed"}},formatter:function(items){var html=items[0].axisValue;items.forEach(function(it){if(valid(it.data))html+="<br>"+it.marker+it.seriesName+"：<b>"+Number(it.data).toLocaleString("zh-CN",{maximumFractionDigits:percentileMode?1:4})+(percentileMode?"%":"")+"</b>";});return html;}},legend:sets.length>1?{top:0,left:4,textStyle:{color:"#5b6675",fontSize:9},itemWidth:8,itemHeight:8}:undefined,grid:{left:40,right:8,top:sets.length>1?24:8,bottom:24,containLabel:true},xAxis:{type:"category",boundaryGap:false,data:dates,axisLabel:{color:"#8993a1",fontSize:8,hideOverlap:true},axisLine:{lineStyle:{color:"#d8dee7"}},axisTick:{show:false}},yAxis:percentileMode?{type:"value",min:0,max:100,splitNumber:4,axisLabel:{color:"#8993a1",fontSize:8,formatter:function(v){return Math.round(v)+"%";}},splitLine:{lineStyle:{color:"#edf0f4",type:"dashed"}}}:{type:"value",scale:true,splitNumber:3,axisLabel:{color:"#8993a1",fontSize:8,formatter:function(v){return Number(v).toLocaleString("en-US",{maximumFractionDigits:2});}},splitLine:{lineStyle:{color:"#edf0f4",type:"dashed"}}},series:sets.map(function(set){return {name:(INDICATOR_CHART_NAMES[set.key]||set.key)+(percentileMode?" 百分位":""),type:"line",data:dates.map(function(d){return percentileMode?(valid(percentiles[set.key][d])?percentiles[set.key][d]:null):(byDate[d]&&valid(byDate[d][set.key])?byDate[d][set.key]:null);}),showSymbol:false,smooth:false,connectNulls:false,lineStyle:{width:1.8},areaStyle:sets.length===1?{opacity:.08}:undefined};})},true);
    });
  }
  var INDICATOR_CHART_NAMES={stock_price_strength:"新高/新低",stock_price_breadth:"市场宽度",put_call_options:"看跌/看涨",market_volatility_vix:"VIX",market_volatility_vix_50:"VIX 50日均线",junk_bond_demand:"高收益债利差",safe_haven_demand:"股债表现差"};
  var HISTORY_DATA_SPECS=[
    {key:"headline",name:"恐慌与贪婪综合指数"},
    {key:"market_momentum_sp500",name:"S&P 500"},{key:"market_momentum_sp125",name:"S&P 500 125日均线"},
    {key:"stock_price_strength",name:"股价强度（新高/新低）"},{key:"stock_price_breadth",name:"市场宽度"},
    {key:"put_call_options",name:"看跌/看涨期权"},{key:"market_volatility_vix",name:"VIX"},
    {key:"market_volatility_vix_50",name:"VIX 50日均线"},{key:"junk_bond_demand",name:"高收益债利差"},
    {key:"safe_haven_demand",name:"股债表现差（避险需求）"}
  ];
  function rowsForHistorySpec(spec){return spec.key==="headline"?(data.history||[]):((data.indicators||{})[spec.key]||{}).series||[];}
  function historyValueText(value){return valid(value)?Number(value).toLocaleString("zh-CN",{maximumFractionDigits:4}):"—";}
  function historySeriesStats(rows){
    var validRows=(rows||[]).filter(function(p){return p&&p.date&&valid(p.value);});if(!validRows.length)return null;
    var min=validRows[0],max=validRows[0];validRows.forEach(function(p){if(Number(p.value)<Number(min.value))min=p;if(Number(p.value)>Number(max.value))max=p;});
    return {count:validRows.length,first:validRows[0].date,last:validRows[validRows.length-1].date,min:min,max:max};
  }
  function renderHistoryDataSummary(){
    var summary=document.getElementById("history-data-summary");if(summary)summary.innerHTML=HISTORY_DATA_SPECS.map(function(spec){var stats=historySeriesStats(rowsForHistorySpec(spec));return '<article class="history-stat"><b>'+spec.name+'</b><span>有效点数：'+(stats?stats.count.toLocaleString("zh-CN"):"0")+'</span><span>范围：'+(stats?stats.first+" — "+stats.last:"—")+'</span><small>最低 '+(stats?historyValueText(stats.min.value)+"（"+stats.min.date+"）":"—")+' · 最高 '+(stats?historyValueText(stats.max.value)+"（"+stats.max.date+"）":"—")+'</small></article>';}).join("");
    var momentumMeta=document.getElementById("momentum-history-coverage");if(momentumMeta){var sp=historySeriesStats(rowsForHistorySpec(HISTORY_DATA_SPECS[1])),ma=historySeriesStats(rowsForHistorySpec(HISTORY_DATA_SPECS[2]));momentumMeta.textContent="CNN 未提供市场动能分项的逐日历史分数；图中是原始指标。数据范围："+(sp?sp.first+" — "+sp.last:"—")+"。S&P 500："+(sp?sp.count+" 点，最低 "+historyValueText(sp.min.value)+"，最高 "+historyValueText(sp.max.value):"无数据")+"；125 日均线："+(ma?ma.count+" 点，最低 "+historyValueText(ma.min.value)+"，最高 "+historyValueText(ma.max.value):"无数据")+"。";}
  }
  function renderFullHistoryTable(){
    if(fullHistoryRendered)return;
    var rowsByDate={};HISTORY_DATA_SPECS.forEach(function(spec){rowsForHistorySpec(spec).forEach(function(p){if(!p||!p.date||!valid(p.value))return;rowsByDate[p.date]=rowsByDate[p.date]||{};rowsByDate[p.date][spec.key]=p.value;if(spec.key==="headline")rowsByDate[p.date].rating=p.rating;});});
    var dates=Object.keys(rowsByDate).sort(),head='<tr><th>日期</th><th>综合指数</th><th>档位</th>'+HISTORY_DATA_SPECS.slice(1).map(function(spec){return '<th>'+spec.name+'</th>';}).join("")+'</tr>',body=dates.map(function(date){var row=rowsByDate[date];return '<tr><td>'+date+'</td><td>'+historyValueText(row.headline)+'</td><td>'+label(row.rating)+'</td>'+HISTORY_DATA_SPECS.slice(1).map(function(spec){return '<td>'+historyValueText(row[spec.key])+'</td>';}).join("")+'</tr>';}).join("");
    var table=document.getElementById("all-history-table");if(table)table.innerHTML='<thead>'+head+'</thead><tbody>'+body+'</tbody>';
    var note=document.getElementById("history-full-table-note");if(note)note.textContent="共 "+dates.length.toLocaleString("zh-CN")+" 个日期；各列缺少的原始观测显示为 —。CNN 未提供历史子指标 0–100 分数，此表列出的是各子指标原始历史值。";
    fullHistoryRendered=true;
  }
  function downloadHistoryCsv(){
    var rowsByDate={};HISTORY_DATA_SPECS.forEach(function(spec){rowsForHistorySpec(spec).forEach(function(p){if(!p||!p.date||!valid(p.value))return;rowsByDate[p.date]=rowsByDate[p.date]||{};rowsByDate[p.date][spec.key]=p.value;if(spec.key==="headline")rowsByDate[p.date].rating=p.rating;});});
    var headers=["日期","恐慌与贪婪综合指数","综合档位"].concat(HISTORY_DATA_SPECS.slice(1).map(function(spec){return spec.name;})),lines=[headers.join(",")];
    Object.keys(rowsByDate).sort().forEach(function(date){var row=rowsByDate[date],cells=[date,valid(row.headline)?row.headline:"",row.rating||""];HISTORY_DATA_SPECS.slice(1).forEach(function(spec){cells.push(valid(row[spec.key])?row[spec.key]:"");});lines.push(cells.map(function(value){var text=String(value);return /[",\r\n]/.test(text)?'"'+text.replace(/"/g,'""')+'"':text;}).join(","));});
    var blob=new Blob(["\ufeff"+lines.join("\r\n")],{type:"text/csv;charset=utf-8"}),url=URL.createObjectURL(blob),link=document.createElement("a");link.href=url;link.download="cnn-fear-greed-history.csv";document.body.appendChild(link);link.click();link.remove();setTimeout(function(){URL.revokeObjectURL(url);},1000);
  }
  function zoomWindow(dates,days){
    if(!dates.length||!days)return {start:0,end:100};
    var last=new Date(dates[dates.length-1]+"T00:00:00Z"),cutoff=new Date(last.getTime()-days*86400000).toISOString().slice(0,10),first=0;
    while(first<dates.length&&dates[first]<cutoff)first++;
    return {start:Math.max(0,Math.min(100,first*100/Math.max(1,dates.length-1))),end:100};
  }
  function historyLayout(host,top){
    var compact=host.clientWidth<560,left=compact?46:58,right=compact?92:120;
    return {grid:{left:left,right:right,top:top,bottom:60},slider:{left:left,right:right}};
  }
  function dateSlider(dates,windowRange,layout,id){
    return {id:id,type:"slider",xAxisIndex:0,left:layout.slider.left,right:layout.slider.right,start:windowRange.start,end:windowRange.end,height:26,bottom:3,filterMode:"filter",backgroundColor:"rgba(234,239,245,.8)",dataBackground:{lineStyle:{color:"#b8c7d6",width:.7},areaStyle:{color:"rgba(157,177,198,.14)"}},selectedDataBackground:{lineStyle:{color:"#397aa8",width:1},areaStyle:{color:"rgba(57,122,168,.22)"}},fillerColor:"rgba(57,122,168,.18)",borderColor:"#cbd5df",handleSize:18,handleStyle:{color:"#fff",borderColor:"#397aa8",borderWidth:2,shadowBlur:2,shadowColor:"rgba(32,58,78,.2)"},moveHandleSize:12,showDetail:true,showDataShadow:"auto",textStyle:{color:"#667386",fontSize:9},labelFormatter:function(value,valueStr){var index=Number(value),date=Number.isFinite(index)?dates[Math.round(index)]:null;return date||valueStr||String(value);}};
  }
  function resizeHistoryChart(instance,host,top,insideId,sliderId){
    if(!instance)return;
    instance.resize();
    var layout=historyLayout(host,top);
    instance.setOption({grid:layout.grid,dataZoom:[{id:insideId},{id:sliderId,left:layout.slider.left,right:layout.slider.right}]});
  }
  function syncRangeButtons(instance,dates,elementId){
    if(!instance||!dates.length)return;
    var zooms=instance.getOption().dataZoom||[],zoom=zooms.filter(function(item){return item.type==="slider";})[0]||zooms[0];
    if(!zoom)return;
    var last=dates.length-1,start=valid(zoom.startValue)?Number(zoom.startValue):Number(zoom.start||0)*last/100,end=valid(zoom.endValue)?Number(zoom.endValue):Number(zoom.end===undefined?100:zoom.end)*last/100;
    start=Math.max(0,Math.min(last,Math.round(start)));end=Math.max(start,Math.min(last,Math.round(end)));
    var span=(new Date(dates[end]+"T00:00:00Z")-new Date(dates[start]+"T00:00:00Z"))/86400000,buttons=document.getElementById(elementId).querySelectorAll("button[data-days]"),matched=0;
    buttons.forEach(function(button){var days=Number(button.dataset.days),isMatch=days===0?start===0&&end>=last-1:Math.abs(span-days)<=Math.max(7,days*.08);button.classList.toggle("active",isMatch);if(isMatch)matched++;});
    if(matched>1)buttons.forEach(function(button){if(Number(button.dataset.days)===0)button.classList.remove("active");});
  }
  function renderMomentum(days){
    if(days===undefined)days=90;
    var inds=data.indicators||{},sp=inds.market_momentum_sp500||{},ma=inds.market_momentum_sp125||{},s1=sp.series||[],s2=ma.series||[];
    var badge=document.getElementById("momentum-rating");
    if(valid(sp.score)){document.getElementById("momentum-score").textContent=Number(sp.score).toFixed(1);badge.textContent=label(sp.rating);badge.style.color=color(sp.score);badge.style.background=color(sp.score)+"14";}
    var latest1=s1.length?s1[s1.length-1].value:null,latest2=s2.length?s2[s2.length-1].value:null;
    document.getElementById("sp500-value").textContent=valid(latest1)?Math.round(latest1).toLocaleString("en-US"):"—";
    document.getElementById("sp125-value").textContent=valid(latest2)?Math.round(latest2).toLocaleString("en-US"):"—";
    var oneYear=s1.slice(-260),peak=oneYear.reduce(function(best,p){return !best||Number(p.value)>Number(best.value)?p:best;},null),current=s1[s1.length-1];
    var drawdown=peak&&current&&Number(peak.value)>0?(Number(current.value)/Number(peak.value)-1)*100:null;
    document.getElementById("sp500-drawdown").textContent=drawdown===null?"—":(drawdown<-.05?"−"+Math.abs(drawdown).toFixed(1):"0.0")+"%";
    document.getElementById("sp500-peak").textContent=peak?"高点 "+Math.round(peak.value).toLocaleString("en-US")+" · "+peak.date:"高点：—";
    var updated=data.updated?new Date(data.updated):null;
    document.getElementById("momentum-updated").textContent="数据更新时间："+(updated&&!isNaN(updated)?updated.toLocaleString("zh-CN",{timeZone:"Asia/Shanghai"}):"—");
    var byDate={};s1.forEach(function(p){byDate[p.date]=byDate[p.date]||{};byDate[p.date].sp=p.value;});s2.forEach(function(p){byDate[p.date]=byDate[p.date]||{};byDate[p.date].ma=p.value;});
    var dates=Object.keys(byDate).filter(function(d){return valid(byDate[d].sp)||valid(byDate[d].ma);}).sort(),windowRange=zoomWindow(dates,days);momentumDates=dates;
    var host=document.getElementById("momentum-chart");
    if(!dates.length){host.className="momentum-empty";host.textContent="价格历史将在下一次 CNN 数据采集后显示。";return;}
    host.className="momentum-chart";
    if(!momentumChart)momentumChart=echarts.init(host);
    var layout=historyLayout(host,36);
    momentumChart.setOption({color:["#1677b8","#e87524"],tooltip:{trigger:"axis",formatter:function(items){var html=items[0].axisValue;items.forEach(function(it){if(valid(it.data))html+="<br>"+it.marker+it.seriesName+"：<b>"+Math.round(it.data).toLocaleString("en-US")+"</b>";});return html;}},legend:{top:0,right:8,textStyle:{color:"#5b6675",fontSize:11},itemWidth:9,itemHeight:9},grid:layout.grid,xAxis:{type:"category",boundaryGap:false,data:dates,axisLabel:{color:"#8993a1",fontSize:10,hideOverlap:true,margin:8},axisLine:{lineStyle:{color:"#d8dee7"}},splitLine:{show:true,lineStyle:{color:"#edf0f4"}}},yAxis:{type:"value",scale:true,splitNumber:4,axisLabel:{color:"#8993a1",fontSize:10,formatter:function(v){return Number(v).toLocaleString("en-US");}},splitLine:{lineStyle:{color:"#edf0f4",type:"dashed"}}},dataZoom:[{id:"momentum-inside",type:"inside",xAxisIndex:0,start:windowRange.start,end:windowRange.end,filterMode:"filter",zoomOnMouseWheel:true,moveOnMouseMove:true,moveOnMouseWheel:false},dateSlider(dates,windowRange,layout,"momentum-slider")],series:[{name:"S&P 500",type:"line",data:dates.map(function(d){return valid(byDate[d].sp)?byDate[d].sp:null;}),showSymbol:false,smooth:false,lineStyle:{width:2.2},connectNulls:false,markPoint:{symbol:"circle",symbolSize:10,label:{show:true,fontSize:10,color:"#344054",backgroundColor:"rgba(255,255,255,.9)",padding:[3,5],borderRadius:4},data:(function(){var points=[];if(peak&&dates.indexOf(peak.date)>=0)points.push({name:"近一年高点",coord:[peak.date,peak.value],itemStyle:{color:"#e87524"},label:{formatter:"近一年高点",position:"top"}});if(current&&dates.indexOf(current.date)>=0&&(!peak||current.date!==peak.date))points.push({name:"当前",coord:[current.date,current.value],itemStyle:{color:"#1677b8"},label:{show:false}});return points;})()}},{name:"125 日移动均线",type:"line",data:dates.map(function(d){return valid(byDate[d].ma)?byDate[d].ma:null;}),showSymbol:false,smooth:false,lineStyle:{width:2.2},connectNulls:false}]},true);
    if(!momentumChart.__rangeSyncBound){momentumChart.on("datazoom",function(){syncRangeButtons(momentumChart,momentumDates,"momentum-ranges");});momentumChart.__rangeSyncBound=true;}
  }
  function renderChart(days,preserveZoom){
    var rows=data.history||[];if(!rows.length)return;
    if(days===undefined)days=90;
    var dates=rows.map(function(r){return r.date;}),byDate={};rows.forEach(function(r){byDate[r.date]=r;});historyDates=dates;
    var windowRange=zoomWindow(dates,days);
    if(preserveZoom&&chart){var zooms=chart.getOption().dataZoom||[],old=zooms.filter(function(item){return item.type==="slider";})[0]||zooms[0];if(old){if(valid(old.start))windowRange.start=Number(old.start);if(valid(old.end))windowRange.end=Number(old.end);if(valid(old.startValue))windowRange.startValue=old.startValue;if(valid(old.endValue))windowRange.endValue=old.endValue;}}
    if(!chart)chart=echarts.init(document.getElementById("history"));
    var layout=historyLayout(document.getElementById("history"),24);
    var zoomConfig={id:"fng-inside",type:"inside",xAxisIndex:0,start:windowRange.start,end:windowRange.end,filterMode:"filter",zoomOnMouseWheel:true,moveOnMouseMove:true,moveOnMouseWheel:false};if(valid(windowRange.startValue))zoomConfig.startValue=windowRange.startValue;if(valid(windowRange.endValue))zoomConfig.endValue=windowRange.endValue;
    var sliderConfig=dateSlider(dates,windowRange,layout,"fng-slider");if(valid(windowRange.startValue))sliderConfig.startValue=windowRange.startValue;if(valid(windowRange.endValue))sliderConfig.endValue=windowRange.endValue;
    chart.setOption({tooltip:{trigger:"axis",formatter:function(params){var x=params[0],r=byDate[x.axisValue];return r?r.date+"<br>指数：<b>"+roundInt(Number(r.value))+"</b>（"+label(r.rating)+"）":"";}},grid:layout.grid,xAxis:{type:"category",boundaryGap:false,data:dates,axisLabel:{color:"#8993a1",hideOverlap:true,margin:8}},yAxis:{type:"value",min:0,max:100,splitNumber:4,axisLabel:{color:"#8993a1"},splitLine:{lineStyle:{color:"#edf0f4"}}},dataZoom:[zoomConfig,sliderConfig],series:[{id:"fng-main",type:"line",name:"Fear & Greed",data:rows.map(function(r){return r.value;}),smooth:.25,symbol:"none",lineStyle:{width:2,color:"#5b708b"},areaStyle:{color:"rgba(120,145,174,.12)"},markLine:{silent:true,symbol:"none",label:{show:true,position:"end",fontSize:12,fontWeight:700,distance:7},data:thresholdMarkLines()}}]},true);
    updateThresholdButtons();
    if(!chart.__rangeSyncBound){chart.on("datazoom",function(){syncRangeButtons(chart,historyDates,"ranges");});chart.__rangeSyncBound=true;}
  }
  document.getElementById("ranges").addEventListener("click",function(e){var b=e.target.closest("button[data-days]");if(!b)return;this.querySelectorAll("button").forEach(function(x){x.classList.toggle("active",x===b);});renderChart(Number(b.dataset.days));});
  document.getElementById("momentum-ranges").addEventListener("click",function(e){var b=e.target.closest("button[data-days]");if(!b)return;this.querySelectorAll("button").forEach(function(x){x.classList.toggle("active",x===b);});renderMomentum(Number(b.dataset.days));});
  document.getElementById("thresholds").addEventListener("click",function(e){var b=e.target.closest("button[data-threshold]");if(!b)return;var value=Number(b.dataset.threshold);thresholdVisibility[value]=!thresholdVisibility[value];updateThresholdButtons();renderChart(90,true);});
  document.getElementById("factor-history-mode").addEventListener("click",function(e){var b=e.target.closest("button[data-mode]");if(!b||factorHistoryMode===b.dataset.mode)return;factorHistoryMode=b.dataset.mode;this.querySelectorAll("button[data-mode]").forEach(function(x){var active=x===b;x.classList.toggle("active",active);x.setAttribute("aria-pressed",String(active));});renderIndicatorHistory(factorHistoryGroups,factorHistoryIndicators);});
  document.getElementById("factor-history-ranges").addEventListener("click",function(e){var b=e.target.closest("button[data-days]");if(!b)return;factorHistoryDays=Number(b.dataset.days);this.querySelectorAll("button[data-days]").forEach(function(x){x.classList.toggle("active",x===b);});renderIndicatorHistory(factorHistoryGroups,factorHistoryIndicators);});
  document.getElementById("history-data-details").addEventListener("toggle",function(){if(this.open)renderFullHistoryTable();});
  document.getElementById("download-history-csv").addEventListener("click",downloadHistoryCsv);
  window.addEventListener("resize",function(){resizeHistoryChart(chart,document.getElementById("history"),24,"fng-inside","fng-slider");resizeHistoryChart(momentumChart,document.getElementById("momentum-chart"),36,"momentum-inside","momentum-slider");factorCharts.forEach(function(c){if(c&&!c.isDisposed())c.resize();});});render();
})();
