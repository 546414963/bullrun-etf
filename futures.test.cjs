const {test} = require('node:test');
const assert = require('node:assert/strict');
const M = require('./web/futures-model.js');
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
          }
        });
      }
    }
  }
});
