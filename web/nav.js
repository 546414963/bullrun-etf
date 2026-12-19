/* 共享左侧导航 · 配置驱动（支持二级子菜单）
   扩展方法：在 NAV_CONFIG 里加一项即可，无需改任何 HTML/JS 逻辑。
   字段：id / label / color(图标主题色) / icon(SVG) 或 img(图片) / route / match
         children:[{id,label,route,match}] —— 有 children 的项渲染为可折叠分组 */
(function(){
  "use strict";

  /* 注：原站遗留的百度统计注入已移除。
     原因：① 页面 CSP 为 script-src 'self'，外链脚本会被拦截并在控制台报错；
           ② 该统计 ID 属于原站账号，会把本站访客数据上报到他人后台。 */

  /* 内嵌 SVG 图标（零外部资源依赖）。stroke="currentColor" 继承父级 var(--nav-item-color) 配色 */
  var ICONS={
    gauge:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 18a9.5 9.5 0 1 1 18 0M12 15l5-6M5 11l1 .5M12 6v1.5M19 12l-1 .5"/><circle cx="12" cy="15" r="1.5"/></svg>',
    cta:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h18M6 9V4m6 11v5m6-11V2"/><path d="m3 6 3-3 3 3m0 12 3 3 3-3"/></svg>',
    chip:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><rect x="5" y="5" width="14" height="14" rx="3"/><path d="M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3M9 9h6v6H9z"/></svg>',
    etf:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18.5h18"/><path d="m4.5 14.5 4.7-5 3.5 2.8L20 5.5"/><path d="M15.4 5.5H20V10"/></svg>',
    nasdaq:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17"/><path d="M12 3.5c2.3 2.4 3.4 5.3 3.4 8.5s-1.1 6.1-3.4 8.5c-2.3-2.4-3.4-5.3-3.4-8.5S9.7 5.9 12 3.5Z"/></svg>',
    futures:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5l6 4 6-2 6 4M3 13l6 4 6-2 6 4"/><path d="M3 8v2m18 4v2"/></svg>',
    aluminum:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8.6 12 4l8 4.6-8 4.5-8-4.5Z"/><path d="m4 13.1 8 4.5 8-4.5"/><path d="m4 17.5 8 4.5 8-4.5"/></svg>',
    coal:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 20 7.6v8.8L12 21l-8-4.6V7.6L12 3Z"/><path d="m8.2 9.4 3.8-2.3 3.8 2.3L12 16.7l-3.8-7.3Z"/><path d="m8.2 9.4 3.8 2 3.8-2"/></svg>',
    ludinggong:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.5 15 8l6.5.8-4.9 4.5 1.5 6.4L12 16l-6.1 3.7 1.5-6.4L2.5 8.8 9 8Z"/></svg>',
    weibo:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8 12c2 0 3 1 3 2.5S10 17 8 17s-3-1.5-3-2.5S6 12 8 12Z"/><path d="M15 7c1.5.5 2.5 1.8 2.5 3.3"/></svg>'
  };

  var NAV_CONFIG = [
    {id:'etf',      label:'官军资金监控', short:'官军资金', color:'#8b7cff', icon:ICONS.etf, route:'official.html',
     match:['official.html','official-v2.html','etf.html','csi500.html','csi1000.html','chinext.html','star50.html']},
    {id:'futures', label:'滚IC贴水', short:'滚IC贴水', color:'#336acf', icon:ICONS.futures, route:'futures.html', match:['futures.html']},
    {id:'nasdaq',   label:'纳指ETF溢价率', short:'纳指溢价', color:'#1fc7b0', icon:ICONS.nasdaq, route:'nasdaq.html',
     match:['nasdaq.html']},
    {id:'semis', label:'美股半导体', short:'半导体', color:'#3b68da', icon:ICONS.chip, route:'semis.html', match:['semis.html','buybacks.html']},
    {id:'cta', label:'CTA资金趋势仓位', short:'CTA仓位', color:'#0b8b83', icon:ICONS.cta, route:'cta.html', match:['cta.html']},
    {id:'feargreed', label:'恐慌与贪婪', short:'恐慌贪婪', color:'#f59042', icon:ICONS.gauge, route:'fear-greed.html',
     match:['fear-greed.html','fear-greed-history.html']},
  ];

  var KEY_COLLAPSE='sideNav.collapsed';
  function lsGet(k){ try{return localStorage.getItem(k);}catch(e){return null;} }
  function lsSet(k,v){ try{localStorage.setItem(k,v);}catch(e){} }
  /* 当前页面名。注意 Cloudflare Pages 会做干净 URL 重写：/official.html 实际跑在 /official 上，
     所以统一去掉 .html 后缀再比较（match 配置里两种写法都兼容），否则导航高亮在全站都失效。 */
  function file(){ return (location.pathname.split('/').pop()||'index').replace(/\.html$/,'')||'index'; }
  function normRoute(s){ return String(s||'').replace(/\.html$/,''); }
  function rgba(hex,a){
    var h=(hex||'#8ea0b8').replace('#','');
    if(h.length===3) h=h.split('').map(function(c){return c+c;}).join('');
    var n=parseInt(h,16);
    return 'rgba('+((n>>16)&255)+','+((n>>8)&255)+','+(n&255)+','+a+')';
  }
  function toggleSvg(){
    return collapsed
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/><path d="m14 6 6 6-6 6"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6"/><path d="m10 6-6 6 6 6"/></svg>';
  }

  var legacyLayout = document.body.classList.contains('pulse');
  var narrow = window.matchMedia(legacyLayout ? '(max-width:860px)' : '(max-width:1024px)');
  var collapsed = narrow.matches || lsGet(KEY_COLLAPSE)==='1';

  function currentId(){
    var f=file(), found=null;
    NAV_CONFIG.forEach(function(it){
      if((it.match||[]).map(normRoute).indexOf(f)>=0) found=it.id;
      (it.children||[]).forEach(function(ch){ if((ch.match||[]).map(normRoute).indexOf(f)>=0) found=ch.id; });
    });
    return found;
  }

  function buildNav(){
    var nav=document.createElement('aside'); nav.id='sideNav';
    nav.setAttribute('role','navigation');
    nav.setAttribute('aria-label','主导航');
    var cur=currentId();
    var activeItem=null;
    NAV_CONFIG.forEach(function(it){ if(it.id===cur) activeItem=it; });
    if(!activeItem) activeItem=NAV_CONFIG[0];

    /* 浏览器标签页图标跟随当前一级菜单。 */
    var favicon=document.createElement('link');
    favicon.rel='icon';
    favicon.type='image/svg+xml';
    favicon.href='data:image/svg+xml,'+encodeURIComponent(
        activeItem.icon
          .replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" ')
          .replace('stroke="currentColor"','stroke="'+activeItem.color+'"')
          .replace('><path','><rect x="0" y="0" width="24" height="24" rx="7" fill="'
            +activeItem.color+'" fill-opacity=".14"/><path'));
    document.head.appendChild(favicon);

    var head='<div class="nav-head">'
      + '<div class="nav-logo"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:22px;height:22px;color:#fff;"><path d="M3 18.5h18"/><path d="m4.5 14.5 4.7-5 3.5 2.8L20 5.5"/><path d="M15.4 5.5H20V10"/></svg></div>'
      + '<div class="nav-brand"><b>市场周期监控</b></div>'
      + '<button type="button" class="nav-toggle" id="navToggle" title="收起 / 展开导航" aria-label="收起 / 展开导航">'+toggleSvg()+'</button>'
      + '</div>';
    var scroll='<div class="nav-scroll">';
    var menu=NAV_CONFIG;
    if(!legacyLayout){
      var order=['feargreed','cta','semis','etf','futures','nasdaq'];
      menu=order.map(function(id){return NAV_CONFIG.find(function(it){return it.id===id;});});
    }
    menu.forEach(function(it){
      if(!legacyLayout && (it.id==='feargreed'||it.id==='etf')){
        scroll+='<div class="nav-section">'+(it.id==='feargreed'?'美股市场':'境内市场')+'</div>';
      }
      var icon=legacyLayout && it.id==='feargreed' ? ICONS.etf : it.icon||'';
      var style=' style="--nav-item-color:'+it.color+';--nav-item-bg:'+rgba(it.color,.14)+'"';
      if(it.children && it.children.length){
        /* 可折叠分组：子项命中时父项高亮，默认展开 */
        var childActive=it.children.some(function(ch){ return ch.id===cur; });
        var groupActive=childActive||it.id===cur;
        scroll+='<div class="nav-group'+(childActive?' open':'')+'" data-group="'+it.id+'">';
        scroll+='<a class="nav-item nav-group-head'+(groupActive?' active':'')+'" href="javascript:void(0)"'
          + ' data-id="'+it.id+'" data-toggle="1" title="展开/收起 '+it.label+'"'+style+'>'
          + '<span class="nav-icon">'+icon+'</span>'
          + '<span class="nav-label">'+it.label+'</span>'
          + '<span class="nav-caret">▾</span></a>';
        scroll+='<div class="nav-children">';
        it.children.forEach(function(ch){
          var ca=(ch.id===cur);
          var chref=ch.route?ch.route:'javascript:void(0)';
          scroll+='<a class="nav-child'+(ca?' active':'')+'" href="'+chref+'" data-id="'+ch.id+'"'
            + (ch.route?'':' data-placeholder="1"')+' title="'+ch.label+'"'
            + (ca?' style="--nav-item-color:'+it.color+';--nav-item-bg:'+rgba(it.color,.14)+'"':'')+'>'
            + '<span class="nav-child-dot"></span><span class="nav-label">'+ch.label+'</span></a>';
        });
        scroll+='</div></div>';
        return;
      }
      var active=(it.id===cur);
      var href=it.route ? it.route : 'javascript:void(0)';
      var title=it.label;
      scroll+='<a class="nav-item'+(active?' active':'')+(it.highlight?' nav-highlight':'')+'" href="'+href+'" data-id="'+it.id+'"'
        + ' data-short="'+(it.short||it.label)+'" aria-label="'+title+'"'+(active?' aria-current="'+(file()===normRoute(href)?'page':'location')+'"':'')
        + (it.external?' target="_blank" rel="noopener noreferrer"':'')
        + (it.route?'':' data-placeholder="1"')+' title="'+title+'"'+style+'>'
        + '<span class="nav-icon">'+icon+'</span>'
        + '<span class="nav-label">'+it.label+'</span></a>';
    });
    if(!legacyLayout){
      scroll+='<div class="nav-shortcuts"><div class="nav-section">快捷访问</div>';
      [['fear-greed-history','恐贪历史数据'],['buybacks','半导体股票回购'],['official-v2','分时监控 V2.1']].forEach(function(item){
        scroll+='<a href="'+item[0]+'.html"'+(file()===item[0]?' aria-current="page"':'')+'>'+item[1]
          +'<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 12 12 4M4 4h8v8"/></svg></a>';
      });
      scroll+='</div>';
    }
    scroll+='</div>';
    nav.innerHTML=head+scroll;
    if(!legacyLayout){
      var logo=document.createElement('a');
      logo.href='fear-greed.html';
      logo.className='home-link';
      logo.setAttribute('aria-label','市场周期监控首页');
      var brand=nav.querySelector('.nav-brand');
      brand.before(logo);
      logo.append(nav.querySelector('.nav-logo'),brand);
    }
    document.body.insertBefore(nav, document.body.firstChild);

    var toast=document.createElement('div'); toast.id='navToast'; document.body.appendChild(toast);

    /* 全站斜向网址水印（样式在 nav.css，只覆盖右侧内容区）
       已开启：暂不需要时把 WATERMARK_ENABLED 改为 false 即可，注入代码和样式均保留 */
    var WATERMARK_ENABLED = true;
    if(WATERMARK_ENABLED){
      var wm=document.createElement('div'); wm.className='wm'; wm.setAttribute('aria-hidden','true');
      document.body.appendChild(wm);
    }
  }

  /* 窄屏表格横滑：给未包 .tbl-scroll 的表格自动套滚动容器，避免手机端列被压缩。
     已有容器的页面（price/index 等）不动；只处理 fund-table/data-table/pcf-table 等动态表。 */
  function wrapTables(){
    document.querySelectorAll('table').forEach(function(t){
      if(t.closest('.tbl-scroll,.history-data-table-wrap')) return;
      var box=document.createElement('div');
      box.className='tbl-scroll';
      t.parentNode.insertBefore(box,t);
      box.appendChild(t);
    });
  }

  /* 窄屏表格自适应：按内容最小列宽决定铺满还是横滑。
     每次都先把上一次的样式完整还原（含容器 overflow），再按当前容器宽度重算，
     避免「表格已被固定宽度 -> 误判已能完整显示 -> 容器变宽后留白」。 */
  function fitTables(){
    var tables=document.querySelectorAll('table');
    for(var ti=0;ti<tables.length;ti++){
      var t=tables[ti];
      if(t.hasAttribute('data-responsive-cards')) continue;
      if(!t.offsetParent) continue;                 /* 折叠面板内隐藏表格跳过，展开时由 click/resize 再算 */
      var box=t.parentNode;
      while(box && box!==document.body && !(box.classList && box.classList.contains('tbl-scroll'))) box=box.parentNode;
      if(!box || box===document.body) continue;
      var avail=Math.floor(box.clientWidth);
      if(avail<=0) continue;

      var row=t.tBodies.length?t.tBodies[0].rows[0]:(t.rows[0]||null);
      if(!row || !row.cells.length) continue;
      var n=row.cells.length;

      /* 还原上一次自适应前的样式，避免累积和误判 */
      if(t._fitOrig){
        var o=t._fitOrig;
        t.style.width=o.width; t.style.minWidth=o.minWidth; t.style.tableLayout=o.tableLayout;
        (o.cells||[]).forEach(function(p){ if(p.el && p.el.isConnected) p.el.style.width=p.width; });
        delete t._fitOrig;
      }
      delete t.dataset.fitApplied;
      box.style.overflowX='';

      /* 宽屏保持页面原始版式，不干预；自适应只在手机窄屏生效 */
      if(window.innerWidth>680) continue;

      /* 还原后原版式已能完整显示就不动，保持各页原有版式 */
      if(t.scrollWidth<=avail+1) continue;

      /* 保存原始行内样式（含首行单元格宽度） */
      t._fitOrig={width:t.style.width,minWidth:t.style.minWidth,tableLayout:t.style.tableLayout,
        cells:Array.prototype.map.call(row.cells,function(c){return {el:c,width:c.style.width};})};

      /* 临时自然布局，测量每列最小宽度 */
      t.style.tableLayout='auto'; t.style.width='max-content'; t.style.minWidth='0';
      void t.offsetWidth;
      var mins=[],total=0;
      for(var i=0;i<n;i++){
        var m=0;
        for(var r=0;r<t.rows.length;r++){
          var tr=t.rows[r];
          if(tr.cells.length!==n) continue;          /* 跳过 colspan 行，避免误测 */
          var c=tr.cells[i];
          if(!c || !c.offsetParent) continue;
          var w=c.getBoundingClientRect().width;
          if(w>m) m=w;
        }
        m=Math.ceil(m);
        mins.push(m); total+=m;
      }
      if(total<=0) continue;

      if(total<=avail-2){
        /* 放得下：固定布局铺满容器，按最小宽度比例分配剩余空间，绝不留下空白 */
        t.style.tableLayout='fixed'; t.style.width='100%'; t.style.minWidth='0';
        for(var j=0;j<n;j++){
          row.cells[j].style.width=(mins[j]+(avail-total)*mins[j]/total).toFixed(1)+'px';
        }
        /* 复核：个别单元格若有溢出（行内元素/角标等测量盲区），按溢出量补足该列后重新分配 */
        var add=[],need=false;
        for(var q=0;q<n;q++) add.push(0);
        for(var s=0;s<t.rows.length;s++){
          var sc=t.rows[s].cells;
          for(var q2=0;q2<sc.length && q2<n;q2++){
            var cell=sc[q2]; if(!cell.offsetParent) continue;
            var ov=cell.scrollWidth-cell.clientWidth;
            if(ov>1 && ov>add[q2]){ add[q2]=ov; need=true; }
          }
        }
        if(need){
          var sum=0;
          for(var j2=0;j2<n;j2++){ mins[j2]+=add[j2]; sum+=mins[j2]; }
          if(sum<=avail-2){
            for(var j3=0;j3<n;j3++){
              row.cells[j3].style.width=(mins[j3]+(avail-sum)*mins[j3]/sum).toFixed(1)+'px';
            }
          }else{
            /* 补足后确实放不下：按补足宽度横滑 */
            t.style.tableLayout='auto'; t.style.width=sum+'px'; t.style.minWidth=sum+'px';
            box.style.overflowX='auto'; t.dataset.fitApplied='scroll';
            continue;
          }
        }
        box.style.overflowX='';
        t.dataset.fitApplied='full';
        continue;
      }
      /* 放不下：保持内容原宽并让外层横滑，列不再被挤压 */
      t.style.tableLayout='auto'; t.style.width=total+'px'; t.style.minWidth=total+'px';
      box.style.overflowX='auto';
      t.dataset.fitApplied='scroll';
    }
  }
  var fitTimer=null;
  function scheduleFit(){ clearTimeout(fitTimer); fitTimer=setTimeout(fitTables,80); }
  function bindTableFit(){
    window.addEventListener('resize',scheduleFit);
    document.addEventListener('click',function(){ setTimeout(fitTables,260); });
    if(document.fonts && document.fonts.ready) document.fonts.ready.then(scheduleFit);
    /* 容器宽度变化（导航折叠/窗口缩放）时立即重算，避免表格仍保持旧宽度而留白 */
    if(window.ResizeObserver){
      try{
        var ro=new ResizeObserver(function(){ scheduleFit(); });
        document.querySelectorAll('.tbl-scroll').forEach(function(b){ ro.observe(b); });
      }catch(e){}
    }
  }
  var tableMo=null;
  function watchTables(){
    if(!window.MutationObserver) return;
    tableMo=new MutationObserver(function(muts){
      for(var i=0;i<muts.length;i++){
        var n=muts[i].target;
        while(n && n.nodeType===1){
          var tag=n.tagName;
          if(tag==='TABLE'||tag==='TBODY'||tag==='THEAD'||tag==='TR'){ scheduleFit(); scheduleCenterRight(); return; }
          n=n.parentNode;
        }
      }
    });
    tableMo.observe(document.body,{childList:true,subtree:true});
  }

  /* ============ 居中右对齐（电解铝六页统计表：index/mysteel/smm/price/production/trade） ============
     数据列（第 1 列年份/时间除外）以本列最长可见文本为基准居中，其余各行右缘与之对齐。
     实现：ghost 隐藏基准文本撑宽 + td 居中该容器，实际文本绝对定位右缘对齐 ghost 右缘。
     price 展开季度、production 展开月度等动态行由 MutationObserver / click 自动重算；
     内容无变化时不写 DOM，避免观察循环。 */
  var CR_PAGES=['index','mysteel','smm','price','production','trade'];
  var CR_SELECTOR='#statBody,#spreadStatBody,#aluStatBody,#kpiCmpBody';
  var crApplying=false, crTimer=null;
  function escHtmlCr(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
  function centerRightTables(){
    if(CR_PAGES.indexOf(file())<0 || crApplying) return;
    crApplying=true;
    /* 处理期间断开表格观察器：探针/包裹自身的 DOM 写入会触发观察器，
       造成「调度 -> 处理 -> 再调度」死循环，且会不停重置 fitTables 的防抖定时器使其永不执行 */
    if(tableMo){ try{ tableMo.disconnect(); }catch(e){} }
    try{
      var bodies=document.querySelectorAll(CR_SELECTOR);
      for(var bi=0;bi<bodies.length;bi++){
        var tbody=bodies[bi];
        var rows=tbody.rows; if(!rows.length) continue;
        var cols=rows[0].cells.length; if(cols<2) continue;

        /* 还原各单元格原始 HTML，避免二次包裹 */
        var orig=[];
        for(var r=0;r<rows.length;r++){
          var row=rows[r];
          if(row.cells.length!==cols){ orig.push(null); continue; }
          var cs=[];
          for(var c=0;c<cols;c++){
            var td=row.cells[c];
            if(td._crOrig===undefined) td._crOrig=td.innerHTML;
            cs.push(td._crOrig);
          }
          orig.push(cs);
        }

        /* 每列（除第 1 列）取最长可见文本作 ghost 文字基准 */
        var ghosts=[];
        for(var g=0;g<cols;g++) ghosts.push('');
        for(var r2=0;r2<orig.length;r2++){
          if(!orig[r2]) continue;
          for(var c2=1;c2<cols;c2++){
            var probeEl=document.createElement('td'); probeEl.innerHTML=orig[r2][c2];
            var txt=(probeEl.textContent||'').replace(/\s+/g,' ').trim();
            if(txt.length>ghosts[c2].length) ghosts[c2]=txt;
          }
        }

        /* 实测每列最大内容宽度/高度（含大字号/混合字号），ghost 以此定宽高，保证最长内容恰好居中且行高不变。
           探针批量插入、批量测量、批量移除，避免逐个强制重排；
           隐藏行（折叠的季度/月度明细）无法测量，展开时由观察器重算自动修正。 */
        var widths=[],heights=[];
        for(var w=0;w<cols;w++){ widths.push(0); heights.push(0); }
        var probes=[];
        for(var r4=0;r4<rows.length;r4++){
          if(!orig[r4]) continue;
          for(var c5=1;c5<cols;c5++){
            var tdP=rows[r4].cells[c5];
            if(!tdP.offsetParent) continue;
            var sp=document.createElement('span');
            sp.className='cr-probe';
            sp.innerHTML=orig[r4][c5];
            tdP.appendChild(sp);
            probes.push({sp:sp,c:c5});
          }
        }
        for(var pi=0;pi<probes.length;pi++){
          var rect=probes[pi].sp.getBoundingClientRect();
          if(rect.width>widths[probes[pi].c]) widths[probes[pi].c]=rect.width;
          if(rect.height>heights[probes[pi].c]) heights[probes[pi].c]=rect.height;
        }
        for(var pj=0;pj<probes.length;pj++){
          var pp=probes[pj].sp.parentNode;
          if(pp) pp.removeChild(probes[pj].sp);
        }

        /* 包裹：td 加 cr-cell 居中 ghost 容器，实际文本右缘对齐 */
        for(var r3=0;r3<rows.length;r3++){
          if(!orig[r3]) continue;
          for(var c3=1;c3<cols;c3++){
            var td2=rows[r3].cells[c3];
            var gStyle=(widths[c3]>0?' width:'+Math.ceil(widths[c3])+'px;':'')+(heights[c3]>0?' height:'+Math.ceil(heights[c3])+'px;':'');
            var html='<span class="cr-align"><span class="cr-ghost"'+(gStyle?' style="'+gStyle+'"':'')+'>'+escHtmlCr(ghosts[c3])+'</span>'
              +'<span class="cr-text">'+orig[r3][c3]+'</span></span>';
            if(td2.innerHTML!==html){
              td2.innerHTML=html;
              td2.classList.add('cr-cell');
            }
          }
        }
      }
    }catch(e){}
    if(tableMo){ try{ tableMo.observe(document.body,{childList:true,subtree:true}); }catch(e){} }
    setTimeout(function(){ crApplying=false; },0);
  }
  function scheduleCenterRight(){ clearTimeout(crTimer); crTimer=setTimeout(centerRightTables,60); }
  function initCenterRight(){
    centerRightTables();
    /* 展开季度/月度明细等交互后重算（MutationObserver 已覆盖表结构变化，这里兜底） */
    document.addEventListener('click',scheduleCenterRight);
  }

  /* 伸缩动画期间持续通知图表重排，避免画布宽度滞后 */
  function fireResize(duration){
    var t0=Date.now();
    (function step(){
      window.dispatchEvent(new Event('resize'));
      if(Date.now()-t0<duration) requestAnimationFrame(step);
    })();
  }
  var transitionTimer;
  function applyCollapse(animate){
    var moving=animate && !narrow.matches && !window.matchMedia('(prefers-reduced-motion:reduce)').matches;
    clearTimeout(transitionTimer);
    document.body.classList.toggle('nav-animating',!!moving);
    if(moving) transitionTimer=setTimeout(function(){document.body.classList.remove('nav-animating');},260);
    document.body.classList.toggle('nav-collapsed', collapsed);
    var t=document.getElementById('navToggle');
    if(t){ t.innerHTML=toggleSvg(); t.setAttribute('aria-expanded',String(!collapsed)); }
    // 初始化和移动端覆盖式菜单不改变内容宽度动画，避免所有图表逐帧重绘。
    fireResize(moving ? 250 : 0);
  }

  function bind(){
    var toggle=document.getElementById('navToggle');
    if(toggle) toggle.addEventListener('click',function(){
      collapsed=!collapsed;
      if(!narrow.matches) lsSet(KEY_COLLAPSE, collapsed?'1':'0');
        applyCollapse(true);
    });
    narrow.addEventListener('change',function(){
      collapsed=narrow.matches || lsGet(KEY_COLLAPSE)==='1';
      applyCollapse();
    });
    function dismiss(){
      if(narrow.matches && !collapsed){ collapsed=true; applyCollapse(); }
    }
    document.addEventListener('click',function(e){
      if(!e.composedPath().includes(document.getElementById('sideNav'))) dismiss();
    });
    document.addEventListener('keydown',function(e){ if(e.key==='Escape') dismiss(); });

    /* 分组折叠：折叠态下先展开侧栏，再展开该分组 */
    document.querySelectorAll('.nav-group-head[data-toggle]').forEach(function(a){
      a.addEventListener('click',function(){
        var g=this.parentNode; if(!g) return;
        if(collapsed){ collapsed=false; lsSet(KEY_COLLAPSE,'0'); applyCollapse(); }
        g.classList.toggle('open');
      });
    });

    document.querySelectorAll('.nav-item[data-placeholder],.nav-child[data-placeholder]').forEach(function(a){
      a.addEventListener('click',function(e){
        e.preventDefault();
        var toast=document.getElementById('navToast'); if(!toast) return;
        toast.textContent='「'+this.querySelector('.nav-label').textContent.trim()+'」栏目数据建设中，敬请期待';
        toast.classList.add('show');
        clearTimeout(toast._t);
        toast._t=setTimeout(function(){toast.classList.remove('show');},2200);
      });
    });
  }

  function initialize(){
    buildNav();bind();applyCollapse(legacyLayout);wrapTables();bindTableFit();watchTables();scheduleFit();initCenterRight();
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',initialize);
  else initialize();
})();
