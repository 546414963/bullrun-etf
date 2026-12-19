// 分时监控只读取已归档的成交额。历史倍数沿用采集器的阈值，环比单独校准。
const PulseSignals = (() => {
  'use strict';

  function previousRatio(amounts, j) {
    if (j === 0 || j === 24 || !(amounts[j-1] > 0)) return null;
    return amounts[j] / amounts[j-1];
  }

  function p95(history) {
    const ordered = Float64Array.from(history.flat().filter(Number.isFinite)).sort();
    if (!ordered.length) return null;
    const at = (ordered.length - 1) * .95;
    const lo = Math.floor(at);
    return ordered[lo] + (ordered[Math.ceil(at)] - ordered[lo]) * (at - lo);
  }

  function prepare({days, series, warmup, lookback, calibration}, codes) {
    if (!(lookback>0 && calibration>0 && warmup>=Math.max(calibration,lookback) && days.length>warmup)) {
      throw new Error('分时样本或窗口不足');
    }
    const analysis = days.map(() => ({}));
    for (const c of codes) {
      const rows = series[c];
      if (!rows || rows.length!==days.length) throw new Error('分时记录不完整');
      const adjacent = rows.map(r => r.a.map((_, j) => previousRatio(r.a, j)));
      for (let i = warmup; i < days.length; i++) {
        const r = rows[i], history = rows.slice(i - lookback, i);
        const prevLimit = p95(adjacent.slice(i - calibration, i));
        analysis[i][c] = r.a.map((amount, j) => {
          const values = history.map(v => v.a[j]).sort((a,b) => a-b);
          const base = (values[Math.floor((lookback-1)/2)] + values[Math.floor(lookback/2)]) / 2;
          if (!(base>0)) throw new Error('分时基准成交额不足');
          return {c, j, amount, base, ratio: amount/base, prev: adjacent[i][j], prevLimit,
            dir: Math.sign(r.p[j+1] - r.p[j]), change: (r.p[j+1]/r.p[j] - 1)*100};
        });
      }
    }
    return analysis;
  }

  function evaluate(points, limit, dual) {
    const funds = {}, events = [], watch = [], byDir = [0,0,0];
    const groups = new Map();
    let starts = 0, total = 0;
    for (const [c, row] of Object.entries(points)) {
      const threshold = limit(c);
      let run = null;
      funds[c] = row.map(x => {
        const high = x.ratio >= threshold;
        const jump = x.prev !== null && x.prevLimit !== null && x.prev >= x.prevLimit;
        const first = x.j === 0 || x.j === 24;
        // 断档、午休、换日均不延续上一段。连续达标时只标一次起点。
        if (!high || first || x.prev === null) run = null;
        let kind = 'quiet';
        if (!dual) kind = high ? 'single' : 'quiet';
        else if (run) kind = 'continued';
        else if (high && jump) {
          kind = 'start';
          run = {amount:0, start:x.j};
          starts++;
        } else if (high) kind = first ? 'opening' : 'history';
        else if (jump) kind = 'ordinary';

        const hit = dual ? !!run : high;
        if (run) run.amount += x.amount;
        const point = {...x, threshold, kind, hit, cumulative:run?.amount ?? null,
          start:run?.start ?? null, peers:0};
        if (hit) {
          events.push(point);
          byDir[x.dir+1]++;
          total += x.amount;
          if (x.dir) {
            const key = (x.j + 1) * x.dir;
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(point);
          }
        } else if (kind !== 'quiet') watch.push(point);
        return point;
      });
    }
    const syncSlots = new Set();
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      syncSlots.add(group[0].j);
      for (const point of group) point.peers = group.length;
    }
    return {funds, events, watch, byDir, starts, total, simultaneous:syncSlots.size};
  }
  return {prepare, evaluate};
})();

if (typeof module !== 'undefined') module.exports = PulseSignals;
