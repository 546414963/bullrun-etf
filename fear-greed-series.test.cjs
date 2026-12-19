const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const seriesForDisplay = require('./web/fear-greed-series');

function snapshot() {
  const dates = Array.from({length:54}, (_, i) => String(i));
  const quotes = dates.map(date => ({date, value:10}));
  quotes[50] = {date:'50', value:60, source:'FRED:VIXCLS'};
  return {tradingDays:dates, indicators:{
    market_volatility_vix:{series:quotes},
    market_volatility_vix_50:{series:[
      {date:'49',value:10}, {date:'50',value:11,source:'SMA50'},
      {date:'51',value:10}, {date:'52',value:11}, {date:'53',value:99}
    ]}
  }};
}

test('只纠正能复现漏日的均线，保留其他来源、已正确的均线及原始归档', () => {
  const input = snapshot();
  const original = structuredClone(input);
  const result = seriesForDisplay(input);
  const rows = result.indicators.market_volatility_vix_50.series;
  assert.deepEqual(rows.map(r=>r.value), [10,11,11,11,99]);
  assert.equal(rows[2].source,'SMA50');
  assert.deepEqual(input,original);
  assert.deepEqual(seriesForDisplay(result),result);
});

test('未满完整窗口、交易日价格缺失、无补源记录均不改原值', () => {
  for (const remove of [1,2,50]) {
    const data = snapshot();
    data.indicators.market_volatility_vix.series.splice(remove,1);
    const out = seriesForDisplay(data);
    assert.deepEqual(out,data);
  }
});

test('两页均线与独立复算一致，跳过休市日并保留无法补回的恐贪指数空缺', () => {
  const context={window:{}};
  vm.runInNewContext(fs.readFileSync('web/data_fear_greed.js','utf8'),context);
  const input=context.window.CNN_FNG_DATA, out=seriesForDisplay(input);
  const dates=out.tradingDays;
  assert.ok(!dates.includes('2026-11-26'));
  assert.ok(dates.includes('2026-03-12'));
  assert.equal(out.history,input.history);
  for (const [raw,ma,n] of [['market_momentum_sp500','market_momentum_sp125',125],
                            ['market_volatility_vix','market_volatility_vix_50',50]]) {
    const prices = new Map(out.indicators[raw].series.map(p=>[p.date,p.value]));
    const means = new Map(out.indicators[ma].series.map(p=>[p.date,p.value]));
    for (let i=n-1;i<dates.length && dates[i]<='2026-12-17';i++) {
      const values=dates.slice(i-n+1,i+1).map(d=>prices.get(d));
      const expected=values.reduce((sum,x)=>sum+x,0)/n;
      assert.ok(Math.abs(expected-means.get(dates[i]))<.000051, ma+' '+dates[i]);
    }
  }
});

test('历史表和下载数据使用相同日历，单日全部缺失不能被误当作休市', () => {
  const data = {tradingDays:['2026-11-24','2026-11-25','2026-11-27'],history:[
    {date:'2026-11-24',value:0},{date:'2026-11-26',value:21},{date:'2026-11-27',value:35}
  ]};
  const elements = {};
  let csv, download;
  const document={
    getElementById(id){return elements[id]??={addEventListener(_,handler){download=handler;}};},
    createElement(){return {click(){},remove(){}};},body:{appendChild(){}}
  };
  vm.runInNewContext(fs.readFileSync('web/fear-greed-history.js','utf8'),{
    window:{CNN_FNG_DATA:data},document, fearGreedSeries:seriesForDisplay,
    Blob:class {constructor(parts){csv=parts[0];}},URL:{createObjectURL(){}},setTimeout(){}
  });
  download();
  const html=elements['all-history-table'].innerHTML;
  assert.match(html,/2026-11-25<\/td><td>—/);
  assert.match(html,/2026-11-24<\/td><td>0/);
  assert.match(csv,/2026-11-25,,,/);
  assert.match(csv,/2026-11-24,0,/);
  assert.doesNotMatch(html+csv,/2026-11-26/);
});
