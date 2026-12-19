/* 纯计算和行情解析。输入日期与分钟均为北京时间。 */
(function (root, create) {
  if (typeof module === 'object' && module.exports) module.exports = create();
  else root.FuturesModel = create();
})(globalThis, function () {
  'use strict';
  const indexes = {IC: 'sh000905', IM: 'sh000852', IF: 'sh000300'};
  const codes = Object.keys(indexes);
  const pad = n => String(n).padStart(2, '0');
  const minutes = [570, 780].flatMap(start => Array.from({length:120}, (_, i) => {
    const t = start + i + 1;
    return pad(Math.floor(t / 60)) + ':' + pad(t % 60);
  }));
  const valid = n => Number.isFinite(n) && n > 0 && n < 1e6;
  function daysLeft(day, expiry) {
    return (Date.parse(expiry) - Date.parse(day)) / 86400000;
  }
  function basis(spot, future, day, expiry) {
    const left = daysLeft(day, expiry);
    if (!Number.isInteger(left) || left < 0 || !valid(spot) || !valid(future)) return null;
    const points = (Math.round(spot * 100) - Math.round(future * 100)) / 100;
    const rate = points / spot * 100;
    return {points, rate, annual: left ? rate * 365 / left : null, left};
  }
  function beijing(epoch) {
    const iso = new Date(epoch + 28800000).toISOString();
    return {day: iso.slice(0,10), time:iso.slice(11,16)};
  }
  // 行情分钟与北京时间的差值。午间和盘后停在对应收盘点时，不把休市算成延迟。
  function lagMinutes(day, time, epoch) {
    const now = beijing(epoch);
    if (day!==now.day || !minutes.includes(time) || time>now.time) return null;
    if (time==='15:00' || (time==='11:30' && now.time<'13:01')) return 0;
    const minute = t => Number(t.slice(0,2))*60 + Number(t.slice(3));
    return minute(now.time)-minute(time);
  }
  function market(archive, epoch) {
    const {day, time} = beijing(epoch);
    let label = '休市', poll = false;
    if (day > archive.calendarEnd) label = '交易日历待更新';
    else if (archive.contracts[day]) {
      if (time < '09:30') label = '盘前';
      else if (time < '11:30' || (time >= '13:00' && time < '15:00')) label = '交易中';
      else label = time < '13:00' ? '午间休市' : '已收盘';
      // 含延时报价追赶窗口。午间不生成额外的分钟。
      poll = (time >= '09:30' && time < '11:51') || (time >= '13:00' && time < '15:21');
    }
    const target = Object.keys(archive.contracts).filter(d => d < day || (d === day && time >= '09:30')).at(-1);
    return {day, time, target, poll, label};
  }
  function spotRows(json, code, day) {
    const data = json?.data?.[indexes[code]]?.data;
    // 单日接口返回对象，备用多日接口返回数组。两个接口均校验标的和交易日。
    const group = (Array.isArray(data) ? data : [data]).find(d => d?.date === day.replaceAll('-', ''));
    const result = new Map();
    if (!Array.isArray(group?.data)) return result;
    for (const row of group.data) {
      if (typeof row !== 'string') continue;
      const [hhmm, price] = row.split(/\s+/);
      const time = hhmm.slice(0,2) + ':' + hhmm.slice(2);
      if (minutes.includes(time) && valid(+price)) result.set(time, +price);
    }
    return result;
  }
  function coversContracts(json, months) {
    const symbols = new Set(json?.list?.filter(q => q.sc === 220).map(q => q.dm));
    return codes.every(code => months.every(m => symbols.has(code+m)));
  }
  // 延迟的期指可复用已结束分钟的指数。当天尚未结束的那一分钟要重新查询。
  function canReuse(cache, day, times) {
    return cache?.day === day && times.length > 0 &&
      times.every(t => t < cache.before && cache.rows.has(t));
  }
  function futuresRows(json, day, months, at) {
    const results = new Map();
    for (const row of json?.list || []) {
      if (row.sc !== 220 || !/^(IC|IM|IF)\d{4}$/.test(row.dm) ||
          !months.includes(row.dm.slice(2)) || !valid(+row.p) || !Number.isSafeInteger(row.utime) ||
          row.utime < 1e9 || row.utime > 1e10) continue;
      const tick = beijing(row.utime * 1000);
      if (tick.day !== day || tick.time > at) continue;
      let time = tick.time;
      if (time > '15:00') time = '15:00';
      if (time > '11:30' && time < '13:00') time = '11:30';
      if (minutes.includes(time)) results.set(row.dm, {time, price:+row.p});
    }
    return results;
  }
  // 只让相同标的、交易日和分钟的价格进入同一行，不用前值补齐缺测。
  function join(code, months, spots, futures, previous = []) {
    const records = new Map(previous.map(row => [row[0], row.slice()]));
    for (let i = 0; i < months.length; i++) {
      const symbol = code + months[i];
      for (const [time, price] of futures.get(symbol) || []) {
        if (!valid(spots.get(time)) || !valid(price) || !minutes.includes(time)) continue;
        const row = records.get(time) || [time, null, null, null, null, null];
        row[1] = spots.get(time);
        row[i+2] = price;
        records.set(time, row);
      }
    }
    return minutes.filter(t => records.has(t)).map(t => records.get(t));
  }
  function startDate(day, months) {
    const d = new Date(day);
    const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth()-months, 1));
    const last = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth()+1, 0));
    start.setUTCDate(Math.min(d.getUTCDate(), last.getUTCDate()));
    return start.toISOString().slice(0,10);
  }
  return {indexes, codes, minutes, daysLeft, basis, beijing, lagMinutes, market, spotRows, coversContracts,
    canReuse, futuresRows, join, startDate};
});
