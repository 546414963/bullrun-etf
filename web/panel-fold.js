/* 主图表面板折叠：与纳指页「每日溢价率」同款
   标题行 .fold-head 单击切换 ▾/▸，并把紧随其后的 .fold-body 整体收起/展开。
   展开后派发 resize 事件，让各页 app.js 已注册的 chart.resize() 重新测量容器。 */
(function(){
  var heads = document.querySelectorAll('.fold-head');
  for(var i=0;i<heads.length;i++){
    (function(head){
      var body = head.nextElementSibling;
      if(!body || !body.classList || !body.classList.contains('fold-body')) return;
      var open = true;
      head.style.cursor = 'pointer';
      head.style.userSelect = 'none';
      var caret = head.querySelector('.fold-caret');
      if (caret) {
        caret.tabIndex = 0;
        caret.setAttribute('role','button');
        caret.setAttribute('aria-label','展开或折叠'+head.textContent.split('▾').pop().trim().split(/\s+/)[0]);
        caret.setAttribute('aria-expanded','true');
        caret.addEventListener('keydown', function(e){
          if(e.key!=='Enter' && e.key!==' ') return;
          e.preventDefault();
          caret.click();
        });
      }
      head.addEventListener('click', function(e){
        if(e.target.closest('button,a,input,select,.off-ranges,.legend-inline')) return;
        open = !open;
        /* 实时查找 caret：有的页面 JS 会重写标题 innerHTML，缓存引用会失效 */
        var caret = head.querySelector('.fold-caret');
        if(caret){
          caret.textContent = open ? '▾' : '▸';
          caret.setAttribute('aria-expanded',String(open));
        }
        body.style.display = open ? '' : 'none';
        if(open){
          /* 等 display 切换后的布局重排完成，再让 ECharts 重新测量尺寸 */
          setTimeout(function(){ window.dispatchEvent(new Event('resize')); }, 30);
        }
      });
    })(heads[i]);
  }
})();
