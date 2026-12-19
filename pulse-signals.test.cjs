const test = require('node:test');
const assert = require('node:assert/strict');
const {prepare, evaluate} = require('./web/pulse-signals.js');

function point(j, ratio, prev, dir=1) {
  return {j, ratio, amount:ratio*100, prev, prevLimit:3, dir};
}

test('双条件含等号，重复达标只延续一次，断开后需重新触发', () => {
  const a = [point(1,4,3), point(2,10,3), point(3,30,3), point(4,12,.4),
    point(5,1,.1), point(6,11,2), point(7,44,4)];
  const r = evaluate({a}, () => 10, true);
  assert.deepEqual(r.funds.a.map(x => x.kind),
    ['ordinary','start','continued','continued','quiet','history','start']);
  assert.deepEqual(r.events.map(x => x.cumulative), [1000,4000,5200,4400]);
  assert.deepEqual(r.events.map(x => x.start), [2,2,2,7]);
  assert.equal(r.starts,2);
  assert.equal(r.total,9600);
  assert.equal(r.watch.length,2);
  const old = evaluate({a}, () => 10, false);
  assert.deepEqual(old.events.map(x => x.j), [2,3,4,6,7]);
  assert.equal(old.watch.length,0);
});

test('早盘、午休、前段为零时不比较，午后不可继承上午信号', () => {
  const a = [point(0,20,null), point(23,20,5), point(24,15,null),
    point(25,12,1), point(26,10,null)];
  const r = evaluate({a}, () => 10, true);
  assert.deepEqual(r.watch.map(x => x.kind), ['opening','opening','history','history']);
  assert.deepEqual(r.events.map(x => x.j), [23]);
});

test('同一时段分别按涨跌聚合，剔除平价，两个方向各有共振仍只计一个时段', () => {
  const rows = {};
  for (const [c,dir] of Object.entries({a:1, b:1, c:-1, d:-1, e:0, f:0})) {
    rows[c] = [point(1,10,4,dir),point(2,10,2,c==='a'?1:c==='b'?-1:0)];
  }
  const r = evaluate(rows, () => 10, true);
  assert.equal(r.simultaneous,1);
  assert.deepEqual(r.byDir,[3,6,3]);
  assert.deepEqual(r.events.map(x => x.peers),[2,0,2,0,2,0,2,0,0,0,0,0]);
});

test('每只基金独立计算过去 40 日环比 P95，排除跨市段、零分母及当日和未来数据', () => {
  const days = Array.from({length:62},(_,i)=>i);
  function sample(factor) {
    return days.map(i=>{
      const a = Array(48).fill(100);
      a[0]=a[24]=100000;
      a[4]=a[10]=a[14]=i<20 || i>=60 ? 50000 : 100*factor;
      if (i===60) a[22]=0;
      return {a,p:Array(49).fill(10)};
    });
  }
  const series={a:sample(4),b:sample(8)};
  const data=prepare({days,series,warmup:60,lookback:20,calibration:40},['a','b'])[60];
  assert.equal(data.a[1].prevLimit,4);
  assert.equal(data.b[1].prevLimit,8);
  assert.equal(data.a[4].base,400);
  assert.equal(data.a[4].ratio,125);
  assert.equal(data.a[0].prev,null);
  assert.equal(data.a[22].prev,0);
  assert.equal(data.a[23].prev,null);
  assert.equal(data.a[24].prev,null);
  assert.equal(data.a[25].prev,.001);
});

test('环比分位线性插值，空样本不触发', () => {
  const row = a => ({a,p:Array(a.length+1).fill(1)});
  const series={a:[row([1,2,8]),row([1,2,8]),row([1,2,50])]};
  const r=prepare({days:[0,1,2],series,warmup:2,lookback:2,calibration:1},['a'])[2];
  assert.equal(r.a[1].prevLimit,3.9);
  const x={...point(1,10,4),prevLimit:null};
  assert.equal(evaluate({a:[x]}, () => 10, true).events.length,0);
});

test('缺少基金或基准为零时不能产生无穷大倍数或误报', () => {
  const row = amount=>({a:[amount],p:[10,10]});
  const data={days:[0,1,2],series:{a:[row(0),row(0),row(12)]},warmup:2,lookback:2,calibration:1};
  assert.throws(()=>prepare(data,['b']),/分时记录不完整/);
  assert.throws(()=>prepare(data,['a']),/分时基准成交额不足/);
});
