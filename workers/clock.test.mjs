import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import clock from './clock.mjs';

test('simulate one week of Cloudflare UTC ticks without calling GitHub', async t => {
  const config = JSON.parse(readFileSync(new URL('./clock.json', import.meta.url)));
  assert.equal(config.triggers.crons.length, 1);
  const [minutes,hours,,,weekdays] = config.triggers.crons[0].split(' ').map(x => x.split(',').map(Number));
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(new URL(url).host, 'api.github.com');
    calls.push(JSON.parse(opts.body).inputs.trigger);
    return {ok:true};
  });
  const expected = [];
  for (const [month,season] of [[11,'winter'],[6,'summer']]) for (let i=0; i<7*1440; i++) {
    const date = new Date(Date.UTC(2026,month,13,0,i));
    const local = new Date(+date+8*3600000);
    const due = config.vars.TIMES.filter(t => (!t.season || t.season === season) && t.days.includes(local.getUTCDay()||7)
      && t.hour === local.getUTCHours() && t.minute === local.getUTCMinutes());
    expected.push(...new Set(due.map(t=>t.cron)));
    if (weekdays.includes(date.getUTCDay()+1) && hours.includes(date.getUTCHours())
        && minutes.includes(date.getUTCMinutes())) {
      await clock.scheduled({scheduledTime:+date}, config.vars);
    }
  }
  assert.ok(expected.length);
  assert.deepEqual(calls,expected);
});
