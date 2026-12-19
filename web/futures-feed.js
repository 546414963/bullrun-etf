/* 期现行情成对查询。同一浏览器只共享最近一个交易日，不写入盘后归档。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./futures-model.js'));
  else root.FuturesFeed = factory(root.FuturesModel);
})(globalThis, function (M) {
  'use strict';
  const key = 'basis-feed-v2';
  const futuresUrl = 'https://futsseapi.eastmoney.com/list/220?orderBy=dm&sort=asc&pageIndex=0&pageSize=';
  const indexUrl = 'https://web.ifzq.gtimg.cn/appstock/app/';
  const sources = {east:'东方财富', qq:'腾讯指数'};

  function pauseFor(source, status, header, now, previous) {
    const step = status===429 && previous?.source===source && previous.status===429 ? Math.min(previous.step+1,2) : 0;
    const text = header?.trim() || '';
    const until = /^\d+$/.test(text) ? now + Number(text)*1000 : Date.parse(text);
    // 跨域未开放 Retry-After 时，前端只能读到 null。
    const fallback = status === 403 ? 0 : now + [1,2,5][step]*60000;
    return {source,status,step,until:Number.isSafeInteger(until) && until>now && until<8.64e15 ? until : fallback};
  }

  function validFrame(frame) {
    return M.codes.every(c => Array.isArray(frame?.[c]) && frame[c].length <= 240 &&
      frame[c].every((r,i,rows) => Array.isArray(r) && r.length === 6 && M.minutes.includes(r[0]) &&
        (!i || rows[i-1][0]<r[0]) && r[1]!=null && r.slice(2).some(n => n!=null) &&
        r.slice(1).every(n => n===null || (Number.isFinite(n) && n>0 && n<1e6))));
  }

  function create(archive, env=globalThis) {
    const spots = new Map();
    let pageSize = 40, memory = null, lastIndex = 0;
    function read() {
      try {
        const data = JSON.parse(env.localStorage.getItem(key));
        if (data && archive.contracts[data.day] && Number.isSafeInteger(data.at) &&
            Number.isSafeInteger(data.started) && data.at >= data.started &&
            (!data.frame || validFrame(data.frame)) && (!data.pause ||
              (Object.hasOwn(sources,data.pause.source) && [403,429].includes(data.pause.status) &&
              [0,1,2].includes(data.pause.step) && Number.isSafeInteger(data.pause.until) &&
              data.pause.until>=0 && data.pause.until<8.64e15))) {
          if (!memory || data.at>=memory.at) memory=data;
        }
      } catch { /* 浏览器未开放存储时仍可单页运行。 */ }
      return memory;
    }
    async function get(source,url,previous) {
      if (source==='qq') {
        // 同一来源串行发送，主备接口共用间隔。
        const wait = lastIndex + 1000 - Date.now();
        if (wait>0) await new Promise(resolve=>setTimeout(resolve,wait));
        lastIndex = Date.now();
      }
      const abort = new AbortController();
      const timeout = setTimeout(()=>abort.abort(),9000);
      try {
        const response = await env.fetch(url,{cache:'no-store',credentials:'omit',signal:abort.signal});
        if (response.status===429 || response.status===403) {
          const error = new Error('暂停查询');
          error.pause = pauseFor(source,response.status,response.headers.get('Retry-After'),Date.now(),previous);
          throw error;
        }
        if (!response.ok) throw new Error('行情不可用');
        return await response.json();
      } finally { clearTimeout(timeout); }
    }
    async function collect(day,manual) {
      // 取得跨标签锁后重新读一次，避免同时打开、切回前台和手动点击重复请求。
      const last = read(), previous = last?.pause;
      const started = Date.now();
      if (previous && (started < previous.until || (previous.status===403 && !manual))) return last;
      if (sameMinute(last,day,started)) return last;
      const months = archive.contracts[day];
      const close = day<=archive.config.latest ? archive.daily[day] : null;
      const result = {day,started,total:0,matching:0,frame:close ? null : {}};
      const frame = last?.day===day ? last.frame : null;
      const pairs = new Map(), indexes = new Map();
      try {
        let json = await get('east',futuresUrl+pageSize,previous);
        // 挂牌变化导致小页未包含全部合约时才取整页。
        if (pageSize<500 && !M.coversContracts(json,months)) {
          pageSize = 500;
          json = await get('east',futuresUrl+pageSize,previous);
        }
        const now = M.beijing(Date.now());
        const ticks = M.futuresRows(json,day,months,day===now.day ? now.time : '23:59');
        for (const c of M.codes) {
          const times = months.map(m=>ticks.get(c+m)?.time).filter(Boolean);
          if (!times.length) continue;
          let cache = spots.get(c);
          if (manual || !M.canReuse(cache,day,times)) {
            const load = async path => M.spotRows(await get('qq',indexUrl+path+'/query?code='+M.indexes[c],previous),c,day);
            let rows = await load('minute');
            // 只有成功响应中没有目标交易日才补查。限流、拒绝和网络错误均终止本轮。
            if (!rows.size) rows = await load('day');
            cache = {day,before:day<now.day ? '23:59' : now.time,rows};
            if (rows.size) spots.set(c,cache);
          }
          indexes.set(c,cache.rows);
          months.forEach((month,j)=>{
            const tick = ticks.get(c+month);
            if (!tick || !cache.rows.has(tick.time)) return;
            pairs.set(c+month,[[tick.time,tick.price]]);
            result.total++;
            if (close && tick.time==='15:00' && close[c][0]===cache.rows.get(tick.time) &&
                close[c][j+1]===tick.price) result.matching++;
          });
        }
      } catch (error) {
        if (error.pause) {
          result.pause = error.pause;
          // 即使服务器给的等待时间很短，也不加快每分钟一次的查询节奏。
          if (result.pause.status===429) result.pause.until = Math.max(started+60000,result.pause.until);
        }
        else result.failed = true;
      }
      // 若第二、三个指数遇限，已成功配对的报价仍要保留。
      if (!close) for (const c of M.codes) {
        result.frame[c] = M.join(c,months,indexes.get(c) || new Map(),pairs,frame?.[c]);
      }
      result.at = Date.now();
      memory = result;
      try { env.localStorage.setItem(key,JSON.stringify(result)); } catch { /* 退回本页内存。 */ }
      return result;
    }
    function update(day,manual=false) {
      const run = ()=>collect(day,manual);
      // 不排队。跨进程存储变更可能稍晚于锁释放，排队者会误读旧值并重复请求。
      // 同时打开时仅持锁页发请求，其他页通过 storage 事件接收结果。
      return env.navigator?.locks ?
        env.navigator.locks.request(key,{ifAvailable:true},lock=>lock ? run() : null) : run();
    }
    return {read,update};
  }
  function sameMinute(data,day,now) {
    return !data?.pause && data?.day===day && Math.floor(data.started/60000)===Math.floor(now/60000);
  }
  return {create,key,sources,pauseFor,sameMinute};
});
