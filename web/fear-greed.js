(function(){
  "use strict";
  var data=fearGreedSeries(window.CNN_FNG_DATA||{}), chart, factorCharts=[], historyDates=[], factorHistoryMode="raw", factorHistoryDays=90, factorHistoryGroups=[], factorHistoryIndicators={};
  var sessions=data.tradingDays&&data.tradingDays.length?new Set(data.tradingDays):null;
  function tradingRows(rows){
    return sessions?(rows||[]).filter(function(row){return sessions.has(row.date);}):(rows||[]);
  }
  var thresholdVisibility={25:true,45:false,55:true,75:false};
  var words={"extreme fear":"极度恐慌",fear:"恐慌",neutral:"中性",greed:"贪婪","extreme greed":"极度贪婪"};
  function valid(v){return v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v));}
  function roundInt(v){return v<0?-Math.round(-v):Math.round(v);}
  function rating(v){return v<25?"极度恐慌":v<45?"恐慌":v<55?"中性":v<75?"贪婪":"极度贪婪";}
  function label(v){return words[String(v||"").toLowerCase()]||v||"—";}
  function color(v){v=Number(v)||0;return v<25?"#c13237":v<45?"#ba5414":v<55?"#886413":v<75?"#477c42":"#08775e";}
  function rangeCutoff(date,days){
    return DashboardDates.cutoff(date,{30:1,90:3,180:6,365:12,1095:36}[days]);
  }
  function intervalPercentiles(rows,days,endDate){
    var ordered=(rows||[]).filter(function(p){return p&&p.date&&valid(p.value);}).slice().sort(function(a,b){return a.date.localeCompare(b.date);}),out={};
    if(!ordered.length)return out;
    var end=endDate||ordered[ordered.length-1].date,start=days?rangeCutoff(end,days):ordered[0].date;
    var sample=ordered.filter(function(p){return p.date>=start&&p.date<=end;});if(!sample.length)return out;
    var sorted=sample.slice().sort(function(a,b){return Number(a.value)-Number(b.value)||a.date.localeCompare(b.date);});
    if(sorted.length===1){out[sorted[0].date]=50;return out;}
    var groups=[],i=0;while(i<sorted.length){var j=i+1,value=Number(sorted[i].value);while(j<sorted.length&&Number(sorted[j].value)===value)j++;groups.push({value:value,first:i,last:j-1});i=j;}
    if(groups.length===1){sample.forEach(function(p){out[p.date]=50;});return out;}
    groups.forEach(function(group,index){var rank;if(index===0)rank=0;else if(index===groups.length-1)rank=100;else rank=((group.first+group.last)/2)/(sorted.length-1)*100;for(var k=group.first;k<=group.last;k++)out[sorted[k].date]=rank;});
    return out;
  }
  function intervalQuantiles(rows,days,endDate){
    var ordered=(rows||[]).filter(function(p){return p&&p.date&&valid(p.value);}).slice().sort(function(a,b){return a.date.localeCompare(b.date);});if(!ordered.length)return null;
    var end=endDate||ordered[ordered.length-1].date,start=days?rangeCutoff(end,days):ordered[0].date;
    var values=ordered.filter(function(p){return p.date>=start&&p.date<=end;}).map(function(p){return Number(p.value);}).sort(function(a,b){return a-b;});if(!values.length)return null;
    function quantile(p){var position=(values.length-1)*p,lower=Math.floor(position),upper=Math.ceil(position),fraction=position-lower;return values[lower]+(values[upper]-values[lower])*fraction;}
    return {p30:quantile(.3),median:quantile(.5),p70:quantile(.7),count:values.length};
  }
  function datesForRange(dates,days){
    if(!dates.length||!days)return dates.slice();
    var cutoff=rangeCutoff(dates[dates.length-1],days);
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
    var el=document.getElementById("gauge"), cx=220, cy=228, radius=178;
    function point(v,r){var a=Math.PI*(1-v/100);return {x:cx+Math.cos(a)*r,y:cy-Math.sin(a)*r};}
    function arc(a,b,r){var p1=point(a,r),p2=point(b,r);return "M "+p1.x.toFixed(2)+" "+p1.y.toFixed(2)+" A "+r+" "+r+" 0 0 1 "+p2.x.toFixed(2)+" "+p2.y.toFixed(2);}
    var bands=[
      {a:0,b:25,color:"#c0392b",label:"极度恐慌"},
      {a:25,b:45,color:"#d87523",label:"恐慌"},
      {a:45,b:55,color:"#c49a32",label:"中性"},
      {a:55,b:75,color:"#5e965f",label:"贪婪"},
      {a:75,b:100,color:"#07866c",label:"极度贪婪"}
    ];
    var svg='<svg viewBox="0 0 440 302" role="img" aria-label="0 到 100 的恐慌与贪婪指数，当前 '+roundInt(value)+'" xmlns="http://www.w3.org/2000/svg"><defs><filter id="needleShadow" x="-100%" y="-100%" width="300%" height="300%"><feDropShadow dx="0" dy="2" stdDeviation="2" flood-color="#263449" flood-opacity=".25"/></filter></defs>';
    svg+='<path d="'+arc(0,100,radius)+'" fill="none" stroke="#edf1f5" stroke-width="33" stroke-linecap="round"/>';
    // 只有总弧的首尾需要圆角，内部分段使用平头，避免圆角互相覆盖分界线。
    bands.forEach(function(z,i){var d=arc(z.a,z.b,radius);svg+='<path id="zoneArc'+i+'" d="'+d+'" fill="none" stroke="'+z.color+'" stroke-width="25"/>';});
    [0,100].forEach(function(edge){var p=point(edge,radius);svg+='<circle cx="'+p.x+'" cy="'+p.y+'" r="12.5" fill="'+bands[edge?4:0].color+'"/>';});
    bands.forEach(function(z,i){var textColor=i===2?'#584717':'#fff';svg+='<text fill="'+textColor+'" font-size="12.5" font-weight="750" letter-spacing=".2" dy="4"><textPath href="#zoneArc'+i+'" startOffset="50%" text-anchor="middle">'+z.label+'</textPath></text>';});
    for(var v=0;v<=100;v+=5){
      var major=v%25===0, p1=point(v,major?142:150), p2=point(v,162);
      var tickColor=major?(v===25?"#c0392b":v===50?"#92711e":v===75?"#16874a":"#566273"):"#9aa6b5";
      svg+='<path d="M '+p1.x.toFixed(1)+' '+p1.y.toFixed(1)+' L '+p2.x.toFixed(1)+' '+p2.y.toFixed(1)+'" stroke="'+tickColor+'" stroke-width="'+(major?2:1)+'" stroke-linecap="round"/>';
      if(major){var t=point(v,v===100?218:212),anchor=v===0?'start':v===100?'end':'middle',labelColor=(v===25?'#c0392b':v===50?'#92711e':v===75?'#16874a':'#667386');svg+='<text x="'+t.x.toFixed(1)+'" y="'+(t.y+4).toFixed(1)+'" text-anchor="'+anchor+'" fill="'+labelColor+'" font-size="12" font-weight="750">'+v+'</text>';}
    }
    var a=Math.PI*(1-value/100),tip=point(value,162),nx=Math.cos(a+Math.PI/2)*6,ny=-Math.sin(a+Math.PI/2)*6;
    svg+='<path d="M '+(cx+nx).toFixed(2)+' '+(cy+ny).toFixed(2)+' L '+tip.x.toFixed(2)+' '+tip.y.toFixed(2)+' L '+(cx-nx).toFixed(2)+' '+(cy-ny).toFixed(2)+' Q '+cx+' '+(cy+7)+' '+(cx+nx).toFixed(2)+' '+(cy+ny).toFixed(2)+' Z" fill="#263449" filter="url(#needleShadow)"/>';
    svg+='</svg>';
    el.innerHTML=svg;
  }
  function render(){
    var h=data.headline;
    if(!h||!valid(h.score)){document.getElementById("score").textContent="—";document.getElementById("rating").textContent="数据尚未采集";document.getElementById("updated").textContent="将在定时数据采集后显示";document.getElementById("history").innerHTML='<div class="error">CNN 指数数据文件尚未生成，请等待定时采集。</div>';return;}
    var value=Number(h.score);document.getElementById("score").textContent=roundInt(value);document.getElementById("score").style.color=color(value);document.getElementById("rating").textContent=label(h.rating);document.getElementById("rating").style.color=color(value);
    DashboardDates.show(data.asOf);
    var dt=h.timestamp?new Date(h.timestamp):null, fetched=data.updated?new Date(data.updated):null, age=fetched&&!isNaN(fetched)?Math.max(0,Date.now()-fetched.getTime()):null, stale=age!==null&&age>96*3600000;document.getElementById("updated").textContent=(dt&&!isNaN(dt)?"CNN 更新 "+dt.toLocaleString("zh-CN",{timeZone:"America/New_York"})+" ET":"")+(fetched&&!isNaN(fetched)?" · 本站采集 "+fetched.toLocaleString("zh-CN",{timeZone:"Asia/Shanghai"})+(stale?"（数据可能过期）":""):" · 缺少本站采集时间");document.getElementById("updated").classList.toggle("stale",stale);
    initGauge(value);
    renderLinkedHistory();
    // CNN 的前收字段与历史序列可能分别修订。仅在显示值不一致时标明两种读数。
    var priorDate=(data.tradingDays||[]).filter(function(d){return d<data.asOf;}).pop();
    var prior=priorDate && (data.history||[]).find(function(row){return row.date===priorDate;});
    if(prior && valid(prior.value) && valid(h.previous_close) && roundInt(prior.value)!==roundInt(h.previous_close)){
      var diff=document.getElementById("close-difference");
      diff.textContent="CNN 前收 "+roundInt(h.previous_close)+" · "+priorDate.slice(5)+" 历史值 "+roundInt(prior.value)+" ↗";
      diff.hidden=false;
    }
    var comps=[["前一收盘",h.previous_close],["一周前",h.previous_1_week],["一月前",h.previous_1_month],["一年前",h.previous_1_year]];
    document.getElementById("comparisons").innerHTML=comps.map(function(x){var n=valid(x[1])?Number(x[1]):NaN,score=Number.isFinite(n)?roundInt(n):null,zone=Number.isFinite(n)?rating(n):"数据缺失";return '<div class="compare"><span class="compare-title">'+x[0]+'</span><b>'+(score===null?"—":score)+'</b><span class="sentiment-chip" style="--sentiment-color:'+(score===null?"#60748c":color(n))+'">'+(score===null?"":'<i></i>')+zone+'</span></div>';}).join("");
    var inds=data.indicators||{},groups=[
      ["股价强度","stock_price_strength"],["市场宽度","stock_price_breadth"],
      ["看跌/看涨期权","put_call_options"],["市场波动率","market_volatility_vix"],
      ["高收益债需求","junk_bond_demand"],["避险需求","safe_haven_demand"]
    ];
    document.getElementById("factors").innerHTML=groups.map(function(g){var item=inds[g[1]]||{},n=valid(item.score)?Number(item.score):null;return '<article class="factor"><div class="factor-top"><span>'+g[0]+'</span><span class="factor-rating" style="--tone:'+(n===null?"#667085":color(n))+'">'+(n===null?"—":label(item.rating))+'</span></div><div class="factor-score">'+(n===null?"—":n.toFixed(1))+'</div><div class="track">'+(n===null?"":'<i class="marker" style="left:'+Math.max(0,Math.min(100,n))+'%"></i>')+'</div></article>';}).join("");
    var historyGroups=[
      ["股价强度",["stock_price_strength"]],["市场宽度",["stock_price_breadth"]],
      ["看跌/看涨期权",["put_call_options"]],["市场波动率",["market_volatility_vix","market_volatility_vix_50"]],
      ["高收益债需求",["junk_bond_demand"]],["避险需求",["safe_haven_demand"]]
    ];
    renderIndicatorHistory(historyGroups,inds);
  }
  function renderIndicatorHistory(groups,inds){
    factorHistoryGroups=groups;factorHistoryIndicators=inds;
    factorCharts.forEach(function(c){if(c&&!c.isDisposed())c.dispose();});factorCharts=[];
    var percentileMode=factorHistoryMode==="percentile";
    document.getElementById("history-factors").innerHTML=groups.map(function(g,i){
      return '<article class="history-factor"><div class="history-factor-head"><b>'+g[0]+'</b></div><div class="history-factor-latest"></div><div class="factor-plot"><div class="history-factor-chart" id="history-factor-chart-'+i+'"></div></div><div class="history-factor-dates" id="history-factor-dates-'+i+'"></div></article>';
    }).join("");
    groups.forEach(function(g,i){
      var sets=g[1].map(function(key){return {key:key,rows:tradingRows((inds[key]||{}).series)};});
      var byDate={};sets.forEach(function(set){set.rows.forEach(function(p){if(!valid(p.value))return;byDate[p.date]=byDate[p.date]||{};byDate[p.date][set.key]=Number(p.value);});});
      var available=Object.keys(byDate).sort();
      // 统一按同一交易日截取区间，单项发布延迟不能让整张小图向前移一天。
      var timeline=sessions?historyDates.filter(function(d){return d>=available[0];}):available;
      var dates=datesForRange(timeline,factorHistoryDays),chartEnd=dates.length?dates[dates.length-1]:null;
      var percentiles={};if(percentileMode)sets.forEach(function(set){percentiles[set.key]=intervalPercentiles(set.rows,factorHistoryDays,chartEnd);});
      var host=document.getElementById("history-factor-chart-"+i),range=document.getElementById("history-factor-dates-"+i);
      var latest=sets.map(function(set){
        var value=byDate[chartEnd] && byDate[chartEnd][set.key];
        var text=INDICATOR_CHART_NAMES[set.key]+" "+(valid(value)?value.toLocaleString("zh-CN",{maximumFractionDigits:4}):"—");
        var rank=percentileMode && percentiles[set.key][chartEnd];
        if(percentileMode && valid(rank))text+=" · "+Number(rank).toFixed(1)+"%";
        return text;
      });
      host.closest(".history-factor").querySelector(".history-factor-latest").textContent=latest.join("　");
      if(!dates.length){host.style.display="none";return;}
      range.innerHTML="<span>"+dates[0]+"</span><span>"+dates[dates.length-1]+"</span>";
      var q=percentileMode?null:intervalQuantiles(sets[0].rows,factorHistoryDays,chartEnd);
      var values=percentileMode?[30,50,70]:q?[q.p30,q.median,q.p70]:[];
      var key=document.createElement("div");
      key.className="quantile-row";
      host.before(key);
      var referenceLines=values.map(function(value,index){
        var name=["30分位值","中位值","70分位值"][index];
        var color=["#059447","#646970","#e33232"][index];
        var item=document.createElement("span");
        item.style.color=color;
        item.textContent=name+" ";
        var number=document.createElement("b");
        number.textContent=(percentileMode?value+"%":value.toLocaleString("zh-CN",{
          minimumFractionDigits:2,maximumFractionDigits:Math.abs(value)<10?4:2
        }));
        item.appendChild(number);
        key.appendChild(item);
        return {name:name,yAxis:value,lineStyle:{color:color,type:[4,4],width:1.2}};
      });
      var c=echarts.init(host);factorCharts.push(c);
      c.on("legendselectchanged",function(event){
        key.style.visibility=event.selected[c.getOption().series[0].name]===false?"hidden":"visible";
      });
      c.setOption({color:["#ee5151","#397aa8"],tooltip:{trigger:"axis",confine:true,transitionDuration:0,textStyle:{fontSize:11},extraCssText:"max-width:95%;white-space:normal;overflow-wrap:anywhere;box-sizing:border-box;",axisPointer:{type:"line",lineStyle:{color:"#9aa6b5",type:"dashed"}},formatter:function(items){var html=items[0].axisValue;items.forEach(function(it){if(valid(it.data))html+="<br>"+it.marker+it.seriesName+"：<b>"+Number(it.data).toLocaleString("zh-CN",{maximumFractionDigits:percentileMode?1:4})+(percentileMode?"%":"")+"</b>";});return html;}},legend:sets.length>1?{top:0,left:4,textStyle:{color:"#5b6675",fontSize:10},itemWidth:8,itemHeight:8}:undefined,grid:{left:4,right:8,top:sets.length>1?31:12,bottom:8,containLabel:true},xAxis:{type:"category",boundaryGap:false,data:dates,axisLabel:{color:"#60748c",fontSize:10,hideOverlap:true,showMinLabel:false,showMaxLabel:false,align:"right",formatter:function(d){return factorHistoryDays&&factorHistoryDays<365?d.slice(5):d.slice(0,7);}},axisLine:{lineStyle:{color:"#d8dee7"}},axisTick:{show:false}},yAxis:percentileMode?{type:"value",min:0,max:100,splitNumber:4,axisLabel:{color:"#60748c",fontSize:10,formatter:function(v){return Math.round(v)+"%";}},splitLine:{lineStyle:{color:"#eef1f5",type:"solid"}}}:{type:"value",scale:true,splitNumber:3,axisLabel:{color:"#60748c",fontSize:10,formatter:function(v){return Number(v).toLocaleString("en-US",{maximumFractionDigits:2});}},splitLine:{lineStyle:{color:"#eef1f5",type:"solid"}}},series:sets.map(function(set,index){return {name:(INDICATOR_CHART_NAMES[set.key]||set.key)+(percentileMode?" 百分位":""),type:"line",data:dates.map(function(d){return percentileMode?(valid(percentiles[set.key][d])?percentiles[set.key][d]:null):(byDate[d]&&valid(byDate[d][set.key])?byDate[d][set.key]:null);}),showSymbol:false,smooth:false,connectNulls:false,lineStyle:{width:1.8},areaStyle:sets.length===1?{color:"#ffb44a",opacity:.08,origin:"start"}:undefined,markLine:index===0&&referenceLines.length?{silent:true,symbol:"none",label:{show:false},data:referenceLines}:undefined};})},true);

    });
  }
  var INDICATOR_CHART_NAMES={stock_price_strength:"新高/新低",stock_price_breadth:"市场宽度",put_call_options:"看跌/看涨",market_volatility_vix:"VIX",market_volatility_vix_50:"VIX 50日均线",junk_bond_demand:"高收益债利差",safe_haven_demand:"股债表现差"};
  function zoomWindow(dates,days){
    if(!dates.length||!days)return {start:0,end:100};
    var cutoff=rangeCutoff(dates[dates.length-1],days),first=0;
    while(first<dates.length&&dates[first]<cutoff)first++;
    return {start:Math.max(0,Math.min(100,first*100/Math.max(1,dates.length-1))),end:100};
  }
  function historyLayout(host){
    var compact=host.clientWidth<560,stackLegend=host.clientWidth<250;
    var left=compact?42:58,right=compact?12:120;
    var top=18,gap=compact?(stackLegend?123:100):78,bottom=90;
    var height=Math.floor((host.clientHeight-top-bottom-gap)/2);
    var divider=top+height+(compact?57:34);
    host.parentElement.style.setProperty("--plot-left",left+"px");
    host.parentElement.style.setProperty("--plot-right",right+"px");
    return {
      compact:compact,
      tooltip:compact?{
        position:[0,top+height+3],padding:[4,3],textStyle:{fontSize:11},
        extraCssText:"width:100%;box-sizing:border-box;text-align:center;line-height:17px;"
      }:{position:null,padding:10,textStyle:{fontSize:12},extraCssText:""},
      grid:[{left:left,right:right,top:top,height:height},{left:left,right:right,top:top+height+gap,height:height}],
      title:{text:"市场动能",left:0,top:divider,padding:0,textStyle:{fontSize:14,color:"#192a43"}},
      legend:{data:["S&P 500","125 日移动均线"],top:divider+(stackLegend?23:0),padding:0,
        right:stackLegend?"auto":0,left:stackLegend?0:"auto",textStyle:{color:"#5b6675",fontSize:11},itemWidth:9,itemHeight:9},
      slider:{left:left,right:right}
    };
  }
  function dateSlider(windowRange,layout){
    return {id:"history-slider",type:"slider",xAxisIndex:[0,1],left:layout.slider.left,right:layout.slider.right,start:windowRange.start,end:windowRange.end,height:26,bottom:22,filterMode:"filter",backgroundColor:"rgba(234,239,245,.8)",dataBackground:{lineStyle:{color:"#b8c7d6",width:.7},areaStyle:{color:"rgba(157,177,198,.14)"}},selectedDataBackground:{lineStyle:{color:"#397aa8",width:1},areaStyle:{color:"rgba(57,122,168,.22)"}},fillerColor:"rgba(57,122,168,.18)",borderColor:"#cbd5df",handleSize:18,handleStyle:{color:"#fff",borderColor:"#397aa8",borderWidth:2,shadowBlur:2,shadowColor:"rgba(32,58,78,.2)"},moveHandleSize:9,showDetail:false,showDataShadow:"auto",};
  }
  function historyDateAxis(layout){
    var narrow=layout.compact;
    return {color:"#60748c",fontSize:10,hideOverlap:true,margin:8,align:narrow?"right":"center",formatter:function(date){
      return narrow?date.slice(2):date;
    }};
  }
  function thresholdLabel(layout){
    var narrow=layout.compact;
    return {show:true,position:narrow?"insideEndTop":"end",fontSize:narrow?10:12,fontWeight:700,distance:narrow?2:7,backgroundColor:"rgba(255,255,255,.86)",padding:[1,2]};
  }
  function resizeHistoryChart(){
    if(!chart)return;
    chart.resize();
    var layout=historyLayout(chart.getDom());
    chart.setOption({
      grid:layout.grid,title:layout.title,legend:layout.legend,tooltip:layout.tooltip,
      xAxis:[{axisLabel:historyDateAxis(layout)},{axisLabel:historyDateAxis(layout)}],
      series:[{id:"fng-main",markLine:{label:thresholdLabel(layout)}}],
      dataZoom:[{id:"history-inside"},{id:"history-slider",left:layout.slider.left,right:layout.slider.right}]
    });
  }
  function syncRangeButtons(){
    var dates=historyDates;
    if(!chart||!dates.length)return;
    var zooms=chart.getOption().dataZoom||[],zoom=zooms.filter(function(item){return item.type==="slider";})[0]||zooms[0];
    if(!zoom)return;
    var last=dates.length-1,start=valid(zoom.startValue)?Number(zoom.startValue):Number(zoom.start||0)*last/100,end=valid(zoom.endValue)?Number(zoom.endValue):Number(zoom.end===undefined?100:zoom.end)*last/100;
    start=Math.max(0,Math.min(last,Math.round(start)));end=Math.max(start,Math.min(last,Math.round(end)));
    var labels=document.getElementById("ranges-dates");
    if(!labels.children.length)labels.append(document.createElement("time"),document.createElement("time"));
    labels.firstElementChild.textContent=dates[start];
    labels.lastElementChild.textContent=dates[end];
    document.getElementById("ranges").querySelectorAll("button[data-days]").forEach(function(button){
      var days=Number(button.dataset.days);
      var expected=Math.round(zoomWindow(dates,days).start*last/100);
      var active=end===last && start===expected && (start>0 || !days);
      button.classList.toggle("active",active);
      button.setAttribute("aria-pressed",String(active));
    });
  }
  // 两个来源的日期可能不同，缺值保留空位，避免用相邻交易日的数据对齐。
  function indexHistory(rows){
    var result=new Map();
    (rows||[]).forEach(function(row){
      if(row&&row.date&&valid(row.value))result.set(row.date,row);
    });
    return result;
  }
  function renderMomentumSummary(sp,averages){
    var s1=tradingRows(sp.series);
    var badge=document.getElementById("momentum-rating");
    if(valid(sp.score)){document.getElementById("momentum-score").textContent=Number(sp.score).toFixed(1);badge.textContent=label(sp.rating);badge.style.color=color(sp.score);badge.style.background=color(sp.score)+"14";}
    var current=s1[s1.length-1],latest1=current&&current.value;
    var average=current && averages.get(current.date);
    var latest2=average && average.value;
    document.getElementById("sp500-value").textContent=valid(latest1)?Math.round(latest1).toLocaleString("en-US"):"—";
    document.getElementById("sp125-value").textContent=valid(latest2)?Math.round(latest2).toLocaleString("en-US"):"—";
    var cutoff=current && rangeCutoff(current.date,365);
    var peak=s1.reduce(function(best,p){
      if(!valid(p.value)||p.date<cutoff||p.date>current.date)return best;
      return !best||Number(p.value)>=Number(best.value)?p:best;
    },null);
    var drawdown=peak&&current&&valid(current.value)&&Number(peak.value)>0?(Number(current.value)/Number(peak.value)-1)*100:null;
    document.getElementById("sp500-drawdown").textContent=drawdown===null?"—":(drawdown<-.05?"−"+Math.abs(drawdown).toFixed(1):"0.0")+"%";
    var peakInfo=document.getElementById("sp500-peak");
    peakInfo.textContent=peak?"高点 "+Math.round(peak.value).toLocaleString("en-US"):"高点：—";
    if(peak){var date=document.createElement("time");date.textContent=peak.date;peakInfo.append(date);}
    var updated=data.updated?new Date(data.updated):null;
    document.getElementById("momentum-updated").textContent="行情日期 "+(current?current.date:"—")+" · 本站采集 "+(updated&&!isNaN(updated)?updated.toLocaleString("zh-CN",{timeZone:"Asia/Shanghai"}):"—");
    var points=[];
    if(peak)points.push({name:"近一年高点",coord:[peak.date,peak.value],itemStyle:{color:"#e87524"},label:{formatter:"近一年高点",position:"top"}});
    if(current&&valid(current.value)&&(!peak||current.date!==peak.date))points.push({name:"当前",coord:[current.date,current.value],itemStyle:{color:"#1677b8"},label:{show:false}});
    return points;
  }
  function dateSeries(rows){
    return historyDates.map(function(date){return rows.has(date)?rows.get(date).value:null;});
  }
  function renderLinkedHistory(){
    var inds=data.indicators||{},sp=inds.market_momentum_sp500||{};
    var scores=indexHistory(data.history),prices=indexHistory(sp.series);
    var averages=indexHistory((inds.market_momentum_sp125||{}).series);
    var points=renderMomentumSummary(sp,averages);
    historyDates=sessions?data.tradingDays:Array.from(new Set([...scores.keys(),...prices.keys(),...averages.keys()])).sort();
    var host=document.getElementById("history");
    if(!historyDates.length){host.textContent="暂无历史数据";return;}
    var layout=historyLayout(host),windowRange=zoomWindow(historyDates,90);
    function tooltip(items){
      if(!items.length)return "";
      var date=items[0].axisValue,r=scores.get(date);
      function price(rows){
        return rows.has(date)?Math.round(rows.get(date).value).toLocaleString("en-US"):"—";
      }
      var compact=host.clientWidth<560,separator=compact?"　":"<br>";
      var score=r?"<b>"+roundInt(Number(r.value))+"</b>（"+label(r.rating)+"）":"—";
      return "<b>"+date+"</b>"+separator+(compact?"恐贪 ":"恐贪指数　")+score+
        "<br>S&P 500 <b style='color:#1677b8'>"+price(prices)+"</b>"+separator+
        "125 日均线 <b style='color:#b95510'>"+price(averages)+"</b>";
    }
    chart=echarts.init(host);
    chart.setOption({
      color:["#285bdb","#1677b8","#e87524"],grid:layout.grid,title:layout.title,legend:layout.legend,
      axisPointer:{link:[{xAxisIndex:[0,1]}]},
      tooltip:Object.assign(layout.tooltip,{trigger:"axis",confine:true,transitionDuration:0,hideDelay:0,
        axisPointer:{type:"line",snap:true,animation:false,lineStyle:{color:"#db5852",type:"dashed",width:1.5}},
        formatter:tooltip}),
      xAxis:[0,1].map(function(i){
        return {type:"category",gridIndex:i,boundaryGap:false,data:historyDates,axisLabel:historyDateAxis(layout),
          axisLine:{lineStyle:{color:"#d8dee7"}},splitLine:{show:i===1,lineStyle:{color:"#edf0f4"}}};
      }),
      yAxis:[
        {type:"value",gridIndex:0,min:0,max:100,splitNumber:4,axisLabel:{color:"#60748c"},splitLine:{lineStyle:{color:"#edf0f4"}}},
        {type:"value",gridIndex:1,scale:true,splitNumber:4,axisLabel:{color:"#60748c",fontSize:10,formatter:function(v){return Number(v).toLocaleString("en-US");}},splitLine:{lineStyle:{color:"#eef1f5"}}}
      ],
      dataZoom:[{id:"history-inside",type:"inside",xAxisIndex:[0,1],start:windowRange.start,end:windowRange.end,
        filterMode:"filter",zoomOnMouseWheel:true,moveOnMouseMove:true,preventDefaultMouseMove:false,moveOnMouseWheel:false},
        dateSlider(windowRange,layout)],
      series:[
        {id:"fng-main",type:"line",name:"恐贪指数",data:dateSeries(scores),smooth:.25,showSymbol:false,
          lineStyle:{width:2,color:"#285bdb"},areaStyle:{color:"rgba(40,91,219,.08)"},
          markLine:{silent:true,symbol:"none",label:thresholdLabel(layout),data:thresholdMarkLines()}},
        {name:"S&P 500",type:"line",xAxisIndex:1,yAxisIndex:1,data:dateSeries(prices),showSymbol:false,lineStyle:{width:2.2},
          markPoint:{symbol:"circle",symbolSize:10,label:{show:true,fontSize:10,color:"#344054",backgroundColor:"rgba(255,255,255,.9)",padding:[3,5],borderRadius:4},data:points}},
        {name:"125 日移动均线",type:"line",xAxisIndex:1,yAxisIndex:1,data:dateSeries(averages),showSymbol:false,lineStyle:{width:2.2}}
      ]
    });
    updateThresholdButtons();
    syncRangeButtons();
    chart.on("datazoom",syncRangeButtons);
  }
  document.getElementById("ranges").addEventListener("click",function(e){
    var b=e.target.closest("button[data-days]");
    if(!b||!chart)return;
    var range=zoomWindow(historyDates,Number(b.dataset.days));
    chart.dispatchAction({type:"dataZoom",start:range.start,end:range.end});
  });
  document.getElementById("thresholds").addEventListener("click",function(e){
    var b=e.target.closest("button[data-threshold]");
    if(!b||!chart)return;
    var value=Number(b.dataset.threshold);
    thresholdVisibility[value]=!thresholdVisibility[value];
    updateThresholdButtons();
    chart.setOption({series:[{id:"fng-main",markLine:{data:thresholdMarkLines()}}]});
  });
  document.getElementById("factor-history-mode").addEventListener("click",function(e){var b=e.target.closest("button[data-mode]");if(!b||factorHistoryMode===b.dataset.mode)return;factorHistoryMode=b.dataset.mode;this.querySelectorAll("button[data-mode]").forEach(function(x){var active=x===b;x.classList.toggle("active",active);x.setAttribute("aria-pressed",String(active));});renderIndicatorHistory(factorHistoryGroups,factorHistoryIndicators);});
  document.getElementById("factor-history-ranges").addEventListener("click",function(e){var b=e.target.closest("button[data-days]");if(!b)return;factorHistoryDays=Number(b.dataset.days);this.querySelectorAll("button[data-days]").forEach(function(x){x.classList.toggle("active",x===b);});renderIndicatorHistory(factorHistoryGroups,factorHistoryIndicators);});
  function resizeCharts(){
    resizeHistoryChart();
    factorCharts.forEach(function(c){if(c&&!c.isDisposed())c.resize();});
  }
  render();
  if(window.ResizeObserver){
    var observer=new ResizeObserver(resizeCharts);
    observer.observe(document.getElementById("history"));
    observer.observe(document.getElementById("history-factors"));
  }else{
    window.addEventListener("resize",resizeCharts);
  }
})();
