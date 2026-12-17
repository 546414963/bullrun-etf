// No HTTP route, storage, data collection or polling.
export default {
  async scheduled(event, env) {
    const now = new Date(event.scheduledTime + 8 * 3600000);
    const day = now.getUTCDay() || 7;
    const triggers = env.TIMES.filter(({hour, minute, days}) =>
      now.getUTCHours() === hour && now.getUTCMinutes() === minute && days.includes(day)
    );
    for (const cron of new Set(triggers.map(t => t.cron))) {
      const result = await fetch(
        'https://api.github.com/repos/546414963/bullrun-etf/actions/workflows/schedule.yml/dispatches',
        {
          method: 'POST', redirect: 'error',
          headers: {
            'User-Agent': 'bullrun-clock',
            'Content-Type': 'application/json',
            Accept: 'application/vnd.github+json',
            Authorization: 'Bearer ' + env.DISPATCH_TOKEN
          },
          body: JSON.stringify({ref: 'main', inputs: {trigger: cron}})
        }
      );
      if (!result.ok) throw new Error('GitHub dispatch HTTP ' + result.status);
      console.log('Dispatched', cron);
    }
  }
};
