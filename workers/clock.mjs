// One UTC cron, no HTTP route or storage. GitHub runs the actual collectors.
const endpoint = 'https://api.github.com/repos/546414963/bullrun-etf/actions/workflows/schedule.yml';

export default {
  async scheduled(event, env) {
    const stamp = event.scheduledTime;
    const minute = Math.floor(stamp / 60000);
    const jobs = [];
    if (env.PROBE?.minutes.includes(minute)) {
      jobs.push(send(env, 'check', env.PROBE.id, env.PROBE.minutes[0] !== minute));
    }
    for (const delay of [0, 5]) {
      const start = stamp - delay * 60000;
      const now = new Date(start + 8 * 3600000);
      const day = now.getUTCDay() || 7;
      const due = env.TIMES.filter(t => now.getUTCHours() === t.hour &&
        now.getUTCMinutes() === t.minute && t.days.includes(day) &&
        (!t.season || t.season === nySeason(start)));
      for (const cron of new Set(due.map(t => t.cron))) {
        jobs.push(send(env, cron, String(minute-delay), delay > 0));
      }
    }
    // A failed request for one market must not cancel another market's tick.
    const results = await Promise.allSettled(jobs);
    for (const r of results) if (r.status === 'rejected') {
      console.error(r.reason.message);
    }
    if (results.some(r => r.status === 'rejected')) throw Error('Clock dispatch failed');
  }
};

async function send(env, trigger, id, verify) {
  if (!env.DISPATCH_TOKEN) throw Error('Missing dispatch credential');
  // This Workers compatibility date supports manual/follow only. Never forward the
  // bearer token to a redirect target. Both requests reject 3xx via response.ok.
  const redirect = 'manual';
  const headers = {
    'User-Agent':'bullrun-clock', Accept:'application/vnd.github+json',
    Authorization:'Bearer '+env.DISPATCH_TOKEN
  };
  if (verify) {
    // Verify the exact scheduled slot, not an unrelated push, retry or configuration check.
    const r = await fetch(endpoint+'/runs?event=workflow_dispatch&per_page=20',
      {headers,redirect});
    if (!r.ok) throw Error('GitHub run lookup HTTP '+r.status);
    const {workflow_runs} = await r.json();
    if (workflow_runs.some(run => run.display_title === 'clock '+id &&
        (!run.conclusion || run.conclusion === 'success'))) return;
    console.warn('Missing or failed dispatch', id);
  }
  const r = await fetch(endpoint+'/dispatches', {
    method:'POST', redirect,
    headers:{...headers,'Content-Type':'application/json'},
    body:JSON.stringify({ref:'main',inputs:{trigger,clock_id:id}})
  });
  if (!r.ok) throw Error('GitHub dispatch HTTP '+r.status+' for '+id);
  console.log('Dispatched',trigger,id);
}

function nySeason(time) {
  const hour = new Intl.DateTimeFormat('en-US', {
    timeZone:'America/New_York',hour:'2-digit',hourCycle:'h23'
  }).format(time);
  return (new Date(time).getUTCHours() - Number(hour) + 24) % 24 === 4 ? 'summer' : 'winter';
}
