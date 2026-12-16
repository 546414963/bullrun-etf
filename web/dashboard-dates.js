// 按自然月回溯，月末取目标月最后一天。只用 UTC，避免本地时区改变日期。
window.DashboardDates = {
  show: function(date){
    var header=document.querySelector('.wrap > header');
    if(!header || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    var badge=document.createElement('div');
    badge.className='data-date';
    badge.textContent='数据日期';
    var value=document.createElement('time');
    value.dateTime=date;
    value.textContent=date;
    badge.appendChild(value);
    header.appendChild(badge);
  },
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
