(function () {
  const tabs = document.querySelector('nav.tabs');
  const current = location.pathname.split('/').pop().replace(/\.html$/, '');
  for (const [page, label] of [
    ['official', '官军资金监控'], ['official-v2', '分时监控 V2.1'],
    ['etf', '沪深300 ETF'], ['csi500', '中证500 ETF'],
    ['csi1000', '中证1000 ETF'], ['chinext', '创业板 ETF'], ['star50', '科创50 ETF']
  ]) {
    const link = document.createElement('a');
    link.href = page + '.html';
    link.textContent = label;
    link.dataset.short = label.replace(/ ETF$/, '');
    if (current === page) {
      link.className = 'active';
      link.setAttribute('aria-current', 'page');
    }
    tabs.appendChild(link);
  }
})();
