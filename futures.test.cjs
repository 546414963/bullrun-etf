const {test} = require('node:test');
const assert = require('node:assert/strict');
const M = require('./web/futures-model.js');
const F = require('./web/futures-feed.js');
const archive = JSON.parse(require('node:fs').readFileSync('web/data_etf_futures.js','utf8')
  .replace(/^window\.FUTURES_ARCHIVE\s*=\s*/, '').replace(/;\s*$/, ''));
const day = '2026-12-18', months = ['2612','2701','2703','2706'];
const stamp = (d,t) => Date.parse(d+'T'+t+':00+08:00');

test('近月交割日不做年化，升水为负，平水为零', () => {
  const x = M.basis(3990.7,3983,day,day);
  assert.equal(x.points,7.7);
  assert.equal(x.annual,null);
  assert.equal(x.rate.toFixed(2),'0.19');
  assert.equal(M.basis(6130.16,6138,day,day).points,-7.84);
  const y = M.basis(3990.70,3965.8,day,'2027-01-15');
  assert.equal(y.left,28);
  assert.equal(y.annual.toFixed(2),'8.13');
  assert.equal(M.basis(4,4,day,day).points,0);
  for (const n of [0, Infinity, -1, null, undefined, NaN]) assert.equal(M.basis(n,2,day,day),null);
  assert.equal(M.basis(4,5,day,'2026-12-17'),null);
});

test('年化按报价日到最后交易日的自然日数计算，保留升水方向和原始精度', () => {
  // 年化之前不把 0.76% 等表面值截到两位小数。周末、跨年、闰日照常计天。
  assert.equal(M.daysLeft('2024-02-28','2024-03-01'),2);
  assert.equal(M.daysLeft('2026-12-18','2027-01-15'),28);
  assert.equal(M.basis(6477.87,6428.4,day,'2027-01-15').annual.toFixed(2),'9.96');
  assert.equal(M.basis(6130.16,6091,day,'2027-01-15').annual.toFixed(2),'8.33');
  assert.equal(M.basis(4000,4004,day,'2026-12-21').annual.toFixed(2),'-12.17');
  assert.equal(M.basis(4000,4000,day,'2026-12-21').annual,0);
  assert.equal(M.basis(4000,3990,day,'bad-date'),null);
});

test('精简行情与多日备用行情返回同日结果，只允许复用已结束且齐全的分钟', () => {
  const quote = {date:'20261218',data:['1001 3990.7', '1002 3991.0', '1131 1234', '1003 0']};
  const single = M.spotRows({data:{sh000300:{data:quote}}},'IF',day);
  const backup = M.spotRows({data:{sh000300:{data:[{...quote,date:'20261217'},quote]}}},'IF',day);
  assert.deepEqual([...single],[['10:01',3990.7],['10:02',3991]]);
  assert.deepEqual(single,backup);
  assert.equal(M.spotRows({data:{sh000300:{data:quote}}},'IM',day).size,0);
  assert.equal(M.spotRows({data:{sh000300:{data:quote}}},'IF','2026-12-21').size,0);
  const cache={day,before:'10:02',rows:single};
  assert(M.canReuse(cache,day,['10:01']));
  assert(!M.canReuse(cache,day,['10:01','10:02']));
  assert(!M.canReuse(cache,day,['10:00']));
  assert(!M.canReuse(cache,'2026-12-21',['10:01']));
  assert(!M.canReuse(undefined,day,['10:01']));
});

test('期指快照必须覆盖按交易日挂牌的十二份实际合约', () => {
  const list = M.codes.flatMap(c=>months.map(m=>({sc:220,dm:c+m})));
  assert(M.coversContracts({list},months));
  assert(!M.coversContracts({list},['2701','2702','2703','2706']));
  assert(!M.coversContracts({list:list.slice(1)},months));
  assert(!M.coversContracts({list:[...list.slice(1),{sc:220,dm:'ICM'}]},months));
});

test('北京时间盘中每分钟检查，午休及收市有延迟窗口，假日不请求', () => {
  const calendar = {calendarEnd:'2027-12-31', contracts:{'2026-12-18':months,'2026-12-21':['2701','2702','2703','2706']}};
  for(const time of ['09:30','11:29','11:50','13:00','14:59','15:20'])
    assert(M.market(calendar,stamp(day,time)).poll,time);
  for(const time of ['09:29','11:51','12:59','15:21'])
    assert(!M.market(calendar,stamp(day,time)).poll,time);
  assert.equal(M.market(calendar,stamp('2026-12-19','10:00')).target,day);
  assert.equal(M.market(calendar,stamp('2026-12-21','09:29')).target,day);
  assert.equal(M.market(calendar,stamp('2026-12-21','09:31')).target,'2026-12-21');
  assert(!M.market(calendar,stamp('2027-01-01','09:31')).poll);
  assert.equal(M.market(calendar,stamp('2028-01-04','09:31')).label,'交易日历待更新');
  assert.equal(M.startDate('2024-03-31',1),'2024-02-29');
});

test('标出实际配对时间差，休市完成报价、跨日和未配对值不报延迟', () => {
  assert.equal(M.lagMinutes(day,'10:01',stamp(day,'10:16')),15);
  assert.equal(M.lagMinutes(day,'11:30',stamp(day,'12:10')),0);
  assert.equal(M.lagMinutes(day,'15:00',stamp(day,'15:20')),0);
  assert.equal(M.lagMinutes(day,'14:58',stamp(day,'15:10')),12);
  assert.equal(M.lagMinutes(day,'—',stamp(day,'10:16')),null);
  assert.equal(M.lagMinutes(day,'10:17',stamp(day,'10:16')),null);
  assert.equal(M.lagMinutes(day,'10:01',stamp('2026-12-21','10:16')),null);
});

test('限流等待兼容秒数、HTTP 日期和未公开响应头，分来源递增并封顶', () => {
  const now = stamp(day,'10:01');
  assert.equal(F.pauseFor('east',429,'90',now).until,now+90000);
  assert.equal(F.pauseFor('qq',429,new Date(now+432000).toUTCString(),now).until,now+432000);
  let previous;
  for (const minutes of [1,2,5,5]) {
    previous = F.pauseFor('qq',429,null,now,previous);
    assert.equal(previous.until,now+minutes*60000);
  }
  assert.equal(F.pauseFor('east',429,'bad',now,previous).until,now+60000);
  assert.equal(F.pauseFor('qq',403,null,now,previous).until,0);
});

function sampleFeed(t,fetch) {
  t.mock.timers.enable({apis:['Date'],now:stamp(day,'10:16')});
  const cache = new Map();
  const env = {fetch,localStorage:{getItem:k=>cache.get(k),setItem:(k,v)=>cache.set(k,v)}};
  const model = {contracts:{[day]:months},config:{latest:'2026-12-17'},daily:{}};
  return () => F.create(model,env);
}
const ok = data=>({ok:true,status:200,json:async()=>data});
const httpError = (status,delay=null)=>({ok:false,status,headers:{get:name=>name==='Retry-After'?delay:null}});
const ticks = () => ok({list:M.codes.flatMap(c=>months.map(m=>({
  sc:220,dm:c+m,p:4100,utime:stamp(day,'10:01')/1000
})))});

test('两个标签和手动刷新遵守同一份 429 等待，403 停止自动请求直至手动恢复',async t=>{
  const calls = [];
  const responses = [httpError(429,'95'),httpError(403),ticks(),httpError(429)];
  const open = sampleFeed(t,async url=>{ calls.push(url); return responses.shift(); });
  const first=open(), second=open();
  assert.equal((await first.update(day)).pause.until,Date.now()+95000);
  t.mock.timers.tick(94000);
  await second.update(day,true);
  assert.equal(calls.length,1);
  t.mock.timers.tick(1000);
  assert.equal((await second.update(day)).pause.status,403);
  t.mock.timers.tick(600000);
  await first.update(day);
  assert.equal(calls.length,2);
  const result = await open().update(day,true);
  assert.equal(result.pause.source,'qq');
  assert.equal(calls.length,4);
  assert(calls.at(-1).includes('/minute/'));
  assert(!calls.some(s=>s.includes('/day/')));
});

test('同时打开两页时不排队重复取数，等待另一页共享结果',async ()=>{
  const cache = new Map();
  let locked=false, calls=0;
  const env = {
    navigator:{locks:{async request(name,opts,run) {
      assert.equal(name,F.key);
      assert.equal(opts.ifAvailable,true);
      if (locked) return run(null);
      locked=true;
      try { return await run({name}); } finally { locked=false; }
    }}},
    localStorage:{getItem:k=>cache.get(k),setItem:(k,v)=>cache.set(k,v)},
    fetch:async()=>{ calls++;return httpError(429,'3'); }
  };
  const a = F.create(archive,env), b = F.create(archive,env);
  const [result,other] = await Promise.all([a.update(day),b.update(day)]);
  assert.equal(other,null);
  assert.equal(result.pause.until-result.started,60000);
  assert.deepEqual(b.read(),result);
  assert.equal(calls,1);
});

test('部分成功时保留同分钟数据，遇限即停，恢复后多页共享同一轮结果',async t=>{
  const calls=[];
  let limit=true;
  const open = sampleFeed(t,async url=>{
    calls.push(url);
    t.mock.timers.tick(1001);
    if (url.includes('eastmoney')) return ticks();
    const id = new URL(url).searchParams.get('code');
    if (id==='sh000852' && limit) return httpError(429);
    return ok({data:{[id]:{data:{date:'20261218',data:['1001 4050']}}}});
  });
  const a = open(), b = open();
  const partial = await a.update(day);
  assert.equal(partial.total,4);
  assert.deepEqual(partial.frame.IC,[['10:01',4050,4100,4100,4100,4100]]);
  assert.deepEqual(partial.frame.IF,[]);
  assert.deepEqual(b.read(),partial);
  assert.equal(calls.length,3);
  limit=false;
  t.mock.timers.tick(60000);
  const restored = await a.update(day);
  assert.equal(restored.total,12);
  assert(!restored.pause);
  assert.equal(calls.length,6);
  assert.deepEqual(await b.update(day),restored);
  assert.equal(calls.length,6);
});

test('同日同分钟匹配，拒绝未来、错月、缺失及上一日行情，使用成交价而非结算价', () => {
  const ticks = M.futuresRows({list:[
    {sc:220,dm:'IF2612',p:3983,jjsj:3983.12,utime:stamp(day,'10:01')/1000},
    {sc:220,dm:'IF2701',p:3991,utime:stamp(day,'10:02')/1000},
    {sc:220,dm:'IF2703',p:3890,utime:stamp(day,'10:25')/1000},
    {sc:220,dm:'IF2706',p:3780,utime:stamp('2026-12-17','10:01')/1000},
    {sc:220,dm:'IF2702',p:3880,utime:stamp(day,'10:01')/1000}
  ]},day,months,'10:16');
  assert.deepEqual([...ticks.keys()],['IF2612','IF2701']);
  const spot = M.spotRows({data:{sh000300:{data:[
    {date:'20261218',data:['1001 3990.70 0 0','1016 4100 0 0']},
    {date:'20261217',data:['1002 4500 0 0']}
  ]}}}, 'IF',day);
  const futures = new Map([...ticks].map(([key,t])=>[key,[[t.time,t.price]]]));
  const joined = M.join('IF',months,spot,futures);
  assert.deepEqual(joined,[['10:01',3990.7,3983,null,null,null]]);
  assert.deepEqual(M.join('IF',months,spot,futures,joined),joined);
  assert.deepEqual(M.futuresRows({list:[{sc:220,dm:'IF2612',p:3983,utime:stamp(day,'15:32')/1000}]},
    day,months,'16:00').get('IF2612'),{time:'15:00',price:3983});
});

test('全量存档分时和日线可复算，同日收盘价一致', () => {
  assert.equal(M.minutes.length,240);
  assert.equal(M.minutes[119],'11:30');
  assert.equal(M.minutes[120],'13:01');
  for (const d of archive.days) {
    for (const code of M.codes) {
      const rows = archive.minutes[d]?.[code];
      const daily = archive.daily[d][code];
      if (rows) {
        assert.deepEqual(rows.at(-1).slice(1),daily);
        assert.deepEqual(rows.map(r=>r[0]),M.minutes);
      }
      for (const v of [daily,...(rows||[]).map(r=>r.slice(1))]) {
        archive.contracts[d].forEach((m,i)=>{
          const x=M.basis(v[0],v[i+1],d,archive.expiries[m]);
          if(v[0]==null || v[i+1]==null) assert.equal(x,null);
          else {
            assert(Math.abs(x.rate-(1-v[i+1]/v[0])*100)<1e-8);
            assert.equal(x.annual==null,d===archive.expiries[m]);
            if (x.annual!=null) {
              const days=(Date.parse(archive.expiries[m])-Date.parse(d))/86400000;
              assert(Math.abs(x.annual-(1-v[i+1]/v[0])*36500/days)<1e-8);
            }
          }
        });
      }
    }
  }
});
