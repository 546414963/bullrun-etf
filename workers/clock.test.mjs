import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import clock from './clock.mjs';

test('simulate one week of Cloudflare UTC ticks without calling GitHub', async t => {
  const config = JSON.parse(readFileSync(new URL('./clock.json', import.meta.url)));
  assert.equal(config.triggers.crons.length, 1);
  const [minutes,hours] = config.triggers.crons[0].split(' ').map(x => x.split(',').map(Number));
  assert.ok(config.triggers.crons[0].endsWith(' * * *'));
  assert.ok(config.vars.TIMES.some(t=>t.days.includes(6)));
  const workflow_runs = [];
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(new URL(url).host, 'api.github.com');
    assert.equal(opts.redirect,'manual');
    if (!opts.body) return {ok:true,json:async()=>({workflow_runs})};
    const {trigger,clock_id} = JSON.parse(opts.body).inputs;
    calls.push(trigger);
    workflow_runs.push({display_title:'clock '+clock_id, conclusion:'success'});
    return {ok:true};
  });
  const expected = [];
  for (const [month,season] of [[11,'winter'],[6,'summer']]) for (let i=0; i<7*1440; i++) {
    const date = new Date(Date.UTC(2026,month,13,0,i));
    const local = new Date(+date+8*3600000);
    const due = config.vars.TIMES.filter(t => (!t.season || t.season === season) && t.days.includes(local.getUTCDay()||7)
      && t.hour === local.getUTCHours() && t.minute === local.getUTCMinutes());
    expected.push(...new Set(due.map(t=>t.cron)));
    if (hours.includes(date.getUTCHours())
        && minutes.includes(date.getUTCMinutes())) {
      await clock.scheduled({scheduledTime:+date}, {...config.vars,DISPATCH_TOKEN:'test'});
    }
  }
  assert.ok(expected.length);
  assert.deepEqual(calls,expected);
});

test('reject redirects on dispatch and verification without following them', async t => {
  const vars = {TIMES:[],DISPATCH_TOKEN:'test',PROBE:{minutes:[1,6],id:'probe-42'}};
  const requests = [];
  t.mock.method(globalThis,'fetch',async (url,opts) => {
    requests.push([new URL(url).host,opts.redirect]);
    return new Response(null,{status:302,headers:{Location:'https://example.invalid'}});
  });
  for (const m of [1,6]) {
    await assert.rejects(clock.scheduled({scheduledTime:m*60000},vars),/Clock dispatch failed/);
  }
  assert.deepEqual(requests,[['api.github.com','manual'],['api.github.com','manual']]);
});

test('replay a missing tick, skip an active run, retry failure and isolate probe', async t => {
  const vars = {TIMES:[{hour:20,minute:0,days:[5],cron:'0 20 * * 1-5'}]};
  const tick = Date.UTC(2026,11,18,12,0);
  const slot = String(tick/60000);
  const workflow_runs = [{display_title:'unrelated',conclusion:'success'}];
  const calls = [];
  t.mock.method(globalThis,'fetch', async (_, opts) => {
    if (!opts.body) return {ok:true,json:async()=>({workflow_runs})};
    calls.push(JSON.parse(opts.body).inputs);
    return {ok:true};
  });
  const env = {...vars,DISPATCH_TOKEN:'test'};
  const retry = () => clock.scheduled({scheduledTime:tick+300000},env);
  await retry();
  assert.deepEqual(calls,[{trigger:'0 20 * * 1-5',clock_id:slot}]);
  workflow_runs.push({display_title:'clock '+slot,conclusion:null});
  await retry();
  assert.equal(calls.length,1);
  workflow_runs.at(-1).conclusion='failure';
  await retry();
  assert.equal(calls.length,2);
  const minutes = [+slot+1,+slot+2];
  env.PROBE={minutes,id:'probe-42'};
  await clock.scheduled({scheduledTime:minutes[0]*60000},env);
  workflow_runs.push({display_title:'clock probe-42',conclusion:'success'});
  await clock.scheduled({scheduledTime:minutes[1]*60000},env);
  assert.deepEqual(calls.slice(2),[{trigger:'check',clock_id:'probe-42'}]);
});
