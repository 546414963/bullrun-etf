(function(){
  "use strict";
  var data=fearGreedSeries(window.CNN_FNG_DATA||{});
  var words={"extreme fear":"极度恐慌",fear:"恐慌",neutral:"中性",greed:"贪婪","extreme greed":"极度贪婪"};
  function valid(v){return v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v));}
  function label(v){return words[String(v||"").toLowerCase()]||v||"—";}
  var HISTORY_DATA_SPECS=[
    {key:"headline",name:"恐慌与贪婪综合指数"},
    {key:"market_momentum_sp500",name:"S&P 500"},{key:"market_momentum_sp125",name:"S&P 500 125日均线"},
    {key:"stock_price_strength",name:"股价强度（新高/新低）"},{key:"stock_price_breadth",name:"市场宽度"},
    {key:"put_call_options",name:"看跌/看涨期权"},{key:"market_volatility_vix",name:"VIX"},
    {key:"market_volatility_vix_50",name:"VIX 50日均线"},{key:"junk_bond_demand",name:"高收益债利差"},
    {key:"safe_haven_demand",name:"股债表现差（避险需求）"}
  ];
  var sessions=data.tradingDays&&data.tradingDays.length?new Set(data.tradingDays):null;
  function rowsForHistorySpec(spec){
    var rows=spec.key==="headline"?(data.history||[]):((data.indicators||{})[spec.key]||{}).series||[];
    return sessions?rows.filter(function(r){return sessions.has(r.date);}):rows;
  }
  function historyValueText(value){return valid(value)?Number(value).toLocaleString("zh-CN",{maximumFractionDigits:4}):"—";}
  function historySeriesStats(rows){
    var validRows=(rows||[]).filter(function(p){return p&&p.date&&valid(p.value);});if(!validRows.length)return null;
    var min=validRows[0],max=validRows[0];validRows.forEach(function(p){if(Number(p.value)<Number(min.value))min=p;if(Number(p.value)>Number(max.value))max=p;});
    return {count:validRows.length,first:validRows[0].date,last:validRows[validRows.length-1].date,min:min,max:max};
  }
  function renderHistoryDataSummary(){
    var summary=document.getElementById("history-data-summary");
    if(!summary)return;
    function bound(title,point){
      return '<span class="stat-bound"><small>'+title+'</small><b>'+historyValueText(point?.value)+'</b><time>'+(point?.date||'—')+'</time></span>';
    }
    summary.innerHTML=HISTORY_DATA_SPECS.map(function(spec){
      var stats=historySeriesStats(rowsForHistorySpec(spec));
      return '<article class="history-stat"><b>'+spec.name+'</b><span class="stat-count">'+
        (stats?stats.count.toLocaleString("zh-CN"):"0")+' 个有效点</span><span class="stat-range">'+
        (stats?stats.first+" — "+stats.last:"—")+'</span>'+bound("最低",stats?.min)+bound("最高",stats?.max)+'</article>';
    }).join("");

  }
  function renderFullHistoryTable(){

    var rowsByDate=historyRows();
    var dates=Object.keys(rowsByDate).sort(),head='<tr><th>日期</th><th>综合指数</th><th>档位</th>'+HISTORY_DATA_SPECS.slice(1).map(function(spec){return '<th>'+spec.name+'</th>';}).join("")+'</tr>',body=dates.slice().reverse().map(function(date){var row=rowsByDate[date];return '<tr><td>'+date+'</td><td>'+historyValueText(row.headline)+'</td><td>'+label(row.rating)+'</td>'+HISTORY_DATA_SPECS.slice(1).map(function(spec){return '<td>'+historyValueText(row[spec.key])+'</td>';}).join("")+'</tr>';}).join("");
    var table=document.getElementById("all-history-table");if(table)table.innerHTML='<thead>'+head+'</thead><tbody>'+body+'</tbody>';
    var count=document.getElementById("history-row-count");if(count)count.textContent="共 "+dates.length.toLocaleString("zh-CN")+" 个日期";

  }
  function historyRows(){
    // 所有指标都缺失的交易日仍保留一行，与主图的日期轴一致。
    var rowsByDate=Object.fromEntries((data.tradingDays||[]).map(date=>[date,{}]));
    HISTORY_DATA_SPECS.forEach(function(spec){
      rowsForHistorySpec(spec).forEach(function(p){
        if(!p||!p.date||!valid(p.value))return;
        var row=rowsByDate[p.date]||(rowsByDate[p.date]={});
        row[spec.key]=p.value;
        if(spec.key==="headline")row.rating=p.rating;
      });
    });
    return rowsByDate;
  }
  function downloadHistoryCsv(){
    var rowsByDate=historyRows();
    var headers=["日期","恐慌与贪婪综合指数","综合档位"].concat(HISTORY_DATA_SPECS.slice(1).map(function(spec){return spec.name;})),lines=[headers.join(",")];
    Object.keys(rowsByDate).sort().forEach(function(date){var row=rowsByDate[date],cells=[date,valid(row.headline)?row.headline:"",row.rating||""];HISTORY_DATA_SPECS.slice(1).forEach(function(spec){cells.push(valid(row[spec.key])?row[spec.key]:"");});lines.push(cells.map(function(value){var text=String(value);return /[",\r\n]/.test(text)?'"'+text.replace(/"/g,'""')+'"':text;}).join(","));});
    var blob=new Blob(["\ufeff"+lines.join("\r\n")],{type:"text/csv;charset=utf-8"}),url=URL.createObjectURL(blob),link=document.createElement("a");link.href=url;link.download="cnn-fear-greed-history.csv";document.body.appendChild(link);link.click();link.remove();setTimeout(function(){URL.revokeObjectURL(url);},1000);
  }

  renderHistoryDataSummary();
  renderFullHistoryTable();
  if(window.DashboardDates) DashboardDates.show(data.asOf);
  document.getElementById("download-history-csv").addEventListener("click",downloadHistoryCsv);
})();
