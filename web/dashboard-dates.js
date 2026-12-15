// 按自然月回溯，月末取目标月最后一天。只用 UTC，避免本地时区改变日期。
window.DashboardDates = {
  cutoff: function(date, months){
    if(!months) return null;
    var d=new Date(date+'T00:00:00Z'), day=d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth()-months);
    var last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();
    d.setUTCDate(Math.min(day,last));
    return d.toISOString().slice(0,10);
  }
};
