// 图表、明细、CSV 共用一套交易日均线，原始 CNN 存档保持不变。
function fearGreedSeries(data) {
  const dates = data.tradingDays || [];
  const indicators = {...data.indicators};
  const index = new Map(dates.map((date, i) => [date, i]));
  for (const [key, average, period, source] of [
    ['market_momentum_sp500', 'market_momentum_sp125', 125, 'FRED:SP500'],
    ['market_volatility_vix', 'market_volatility_vix_50', 50, 'FRED:VIXCLS']
  ]) {
    const rows = indicators[key]?.series, means = indicators[average]?.series;
    if (!means || !rows?.some(row => row.source === source)) continue;
    const prices = new Map(rows.map(row => [row.date, row]));
    const series = means.map(row => {
      const end = index.get(row.date);
      if (end == null || end < period || row.source || !Number.isFinite(row.value)) return row;
      // 同时复算最近 N 个交易日和跳过补源日的最近 N 个 CNN 报价。
      // 只纠正确实吻合后者的均线，保留其他口径、未满窗口和价格缺失的原值。
      let full = 0, cnn = 0, count = 0;
      for (let i = end; i >= 0 && count < period; i--) {
        const quote = prices.get(dates[i]);
        if (!Number.isFinite(quote?.value)) return row;
        if (i > end-period) full += quote.value;
        if (quote.source === source) continue;
        cnn += quote.value;
        count++;
      }
      const rounded = sum => Number((sum / period).toFixed(4));
      if (count !== period || row.value !== rounded(cnn) || row.value === rounded(full)) return row;
      return {...row, value:rounded(full), source:'SMA'+period};
    });
    indicators[average] = {...indicators[average], series};
  }
  return {...data, indicators};
}

if (typeof module !== 'undefined') module.exports = fearGreedSeries;
