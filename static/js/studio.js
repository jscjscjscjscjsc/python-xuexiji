'use strict';
const $=id=>document.getElementById(id);
const paths={
  play:'M6 4l13 8-13 8z',code:'M7 6l-6 6 6 6m10-12 6 6-6 6M14 3l-4 18',
  orbit:'M2 12a10 4 0 1 0 20 0 10 4 0 1 0-20 0M12 2a4 10 0 1 0 0 20 4 10 0 1 0 0-20M12 11v2',
  board:'M3 4h18v13H3zM8 21l4-4 4 4M7 13l3-4 3 2 4-4',
  bars:'M4 19V9m8 10V4m8 15v-7',check:'M5 3h14v18H5zM8 8h8m-8 5 3 3 5-5',
  down:'M6 9l6 6 6-6',left:'M15 6l-6 6 6 6',right:'M9 6l6 6-6 6',arrow:'M4 12h16m-7-7 7 7-7 7',
  user:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21a8 7 0 0 1 16 0',
  settings:'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  spark:'M10 3Q11 12 20 13Q11 14 10 23Q9 14 0 13Q9 12 10 3M19 1v7m-3.5-3.5h7',
  compass:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M16 8l-2.5 5.5L8 16l2.5-5.5z',
  time:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
  book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  refresh:'M20 10a8 8 0 0 0-14-4L3 9m0-5v5h5m-4 5a8 8 0 0 0 14 4l3-3m0 5v-5h-5'
};
const icon=k=>'<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[k]+'"/></svg>';
document.querySelectorAll('[data-i]').forEach(i=>i.innerHTML=icon(i.dataset.i));
const course=JSON.parse($('courseData').textContent);
const key='pymaster.studio.v1:'+course.user;
const store=JSON.parse(localStorage.getItem(key)||'null')||{books:[],notes:{}};
function save(){try{localStorage.setItem(key,JSON.stringify(store))}catch{notice('浏览器存储已满，本次修改暂未保存。')}}
let timer;
function notice(s){clearTimeout(timer);$('toast').textContent=s;$('toast').hidden=false;timer=setTimeout(()=>$('toast').hidden=true,5500)}
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const seeds=[['mind','神经网络入门','人工智能',6,'#3bdfff'],['orbit','行星与引力','天文学',4,'#ffaa64'],['wave','声音的波形','数学与物理',4,'#c29aff']].map(([id,title,subject,count,accent])=>({id,title,subject,count,accent}));
const python={id:'python',title:'从 Python 到 Agent 开发',count:course.chapters.length,subject:'三阶段 · LangChain 与 LangGraph'};
const books=[python,...store.books,...seeds];
const volume=makeVolume($('stage'));
let current=0;
function select(i){
  current=(i+books.length)%books.length;
  const b=books[current];
  volume.set({...b,no:String(current+1).padStart(2,'0')});
  $('stage').setAttribute('aria-label','翻开 '+b.title);
  $('openBook').innerHTML=(store.notes[b.id]?'继续学习':'翻开课本')+icon('book');
}
select(0);
$('prevBook').onclick=()=>select(current-1);
$('nextBook').onclick=()=>select(current+1);
function popup(title,html){
  $('popTitle').textContent=title;$('content').innerHTML=html;
  if(!$('popup').open)$('popup').showModal();
}
const defaults=['零基础','图解优先','引导式学习','15 分钟',''];
function sync(){
  const p=store.profile||defaults;
  $('mode').textContent=p[2];$('duration').value=p[3];
}
sync();
function preferences(next){
  const p=store.profile||defaults;
  const groups=[['当前基础','零基础','略有了解','进阶提升'],['学习习惯','图解优先','生活类比','实践操作'],['学习方式','引导式学习','自主阅读','费曼复述','项目实战','考试冲刺','模拟面试']];
  popup('定制学习方式','<form id="person">'+groups.map(([label,...opts],i)=>'<fieldset><legend>'+label+'</legend>'+opts.map(opt=>'<label><input type="radio" name="p'+i+'" value="'+opt+'" '+(p[i]===opt?'checked':'')+'><span>'+opt+'</span></label>').join('')+'</fieldset>').join('')+
  '<label>每次学习 <select name="time">'+['5 分钟','15 分钟','30 分钟'].map(s=>'<option '+(s===$('duration').value?'selected':'')+'>'+s+'</option>').join('')+'</select></label><textarea name="goal" maxlength="120" placeholder="还有什么习惯或目标？例如，先让我猜，再用反例解释。">'+esc(p[4])+'</textarea><small>新课件保存在本机服务，偏好和练习记录保存在当前浏览器。生成与答疑会将学习内容和偏好发给已配置的模型。</small><button class="primary">'+(next?'开始学习':'保存偏好')+'</button></form>');
  $('person').onsubmit=e=>{
    e.preventDefault();const f=new FormData(e.target);
    store.profile=['p0','p1','p2','time','goal'].map(k=>f.get(k));save();sync();$('popup').close();next?.();
  };
}
$('prefs').onclick=$('styleBtn').onclick=()=>preferences();
$('duration').onchange=()=>{if(store.profile){store.profile[3]=$('duration').value;save()}};
function ready(fn){if(store.profile)fn();else preferences(fn)}
function shelf(){if(location.hash==='#shelf')routeCampus();else location.hash='shelf'}
$('all').onclick=()=>location.hash='shelf';
$('cards').innerHTML=seeds.map(b=>'<button style="background-image:linear-gradient(90deg,#050d20f2,transparent 90%),url(/static/img/studio/'+b.id+'.webp);--accent:'+b.accent+'"><small>'+b.subject+'</small><strong>'+b.title+'</strong><span>'+icon('book')+b.count+' 节</span></button>').join('');
[...$('cards').children].forEach((el,i)=>el.onclick=()=>{select(books.indexOf(seeds[i]));start()});
let round=0;
const suggestions=[['机器学习','量子力学','经济学原理'],['线性代数','摄影构图','英语面试'],['微积分','宇宙起源','唐诗鉴赏']];
const ideas=[...document.querySelectorAll('.ideas button')].slice(0,3);
ideas.forEach(el=>el.onclick=()=>{$('topic').value=el.textContent;$('topic').focus()});
$('shuffle').onclick=()=>{round=(round+1)%suggestions.length;ideas.forEach((el,i)=>el.textContent=suggestions[round][i])};
async function ask(data,signal){
  const res=await fetch('/api/studio',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...data,profile:teachingProfile()}),signal:AbortSignal.any([signal,AbortSignal.timeout(155000)])});
  if(res.redirected)throw Error('请在学习工具中配置模型。');
  const value=await res.json();
  if(!res.ok)throw Error(value.error||'生成失败，请重试');
  return value;
}
function failure(err){return err.name==='TimeoutError'?'响应超时，请缩短要求后重试':err.name==='TypeError'?'连接失败，请检查服务。':err.message}
$('compose').onsubmit=e=>{
  e.preventDefault();
  if(!$('topic').value.trim())return notice('请输入学习目标');
  ready(()=>createCourse().catch(e=>notice(e.message)));
};
function start(){
  const b=books[current];if(b===python)return volume.open(()=>readVolume(b));ready(()=>volume.open(()=>readVolume(b)));
}
$('stage').onclick=$('openBook').onclick=start;
function diagram(art){
  const colors={blue:'#569aff',white:'#f1f6ff',gold:'#ffc564',mint:'#5fe6c4',violet:'#b495ff'};
  return '<svg viewBox="0 0 400 240" aria-label="教学图解">'+art.map(row=>{
    const [kind,a,b,c,d]=row,color=colors[row.at(-2)],fx=row.at(-1);
    const attrs={circle:'cx="'+a+'" cy="'+b+'" r="'+c+'"',line:'x1="'+a+'" y1="'+b+'" x2="'+c+'" y2="'+d+'"',rect:'x="'+a+'" y="'+b+'" width="'+c+'" height="'+d+'" rx="5"',path:'d="'+esc(a)+'"'};
    if(kind==='text')return '<text x="'+a+'" y="'+b+'" text-anchor="middle" dominant-baseline="central" fill="'+color+'" font-size="13">'+esc(c)+'</text>';
    return '<'+kind+' '+attrs[kind]+' class="'+fx+'" pathLength="1" stroke="'+color+'" stroke-width="2" fill="'+(['rect','circle'].includes(kind)?color+'50':'none')+'"/>';
  }).join('')+'</svg>';
}
let active,request;
$('reader').onclose=()=>{request?.abort();select(0)};
function exitReader(){$('reader').close();if(location.hash==='#course')location.hash='home'}
async function readVolume(b){
  active=b;
  if(b!==python&&!b.pages){
    try{const res=await fetch('/static/img/studio/'+b.id+'.json');b.pages=(await res.json()).pages}
    catch{return notice('课件读取失败，请重新打开')}
  }
  if(active!==b)return;
  store.last=b.id;store.notes[b.id]??={at:0,log:{}};save();
  $('reader').showModal();$('reader').scrollTop=0;render();
}
function render(){
  request?.abort();
  const b=active,n=store.notes[b.id],root=$('reading');
  root.innerHTML='<div class="readerBar"><button id="back">'+icon('left')+' 返回空间</button><strong>'+esc(b.title)+'</strong><button id="shelf">我的书架</button></div><div id="spread"></div>';
  $('back').onclick=exitReader;$('shelf').onclick=()=>{exitReader();shelf()};
  if(b===python){
    $('spread').innerHTML='<section class="toc"><small>PYMASTER &nbsp; / &nbsp; VOL. 01</small><h2>从 Python 到 Agent 开发</h2><p>'+b.count+' 章 · '+course.chapters.reduce((s,c)=>s+c.knowledge_count,0)+' 个知识点</p>'+course.chapters.map((c,i)=>(c.stage_order===1?'<h3 class="stageHeader" id="phase'+c.stage_id+'">0'+c.stage_id+'　'+esc(c.stage)+'</h3>':'')+'<div class="row"><span>'+(c.stage_id===3?'Day ':'')+String(c.stage_order).padStart(2,'0')+'</span><strong>'+esc(c.title)+'</strong>'+(course.unlocked[c.id]?'<button data-python="'+i+'">AI 扩展课</button><a href="/chapter/'+c.id+'">'+(c.progress?c.progress+'%':'进入学习')+icon('right')+'</a>':'<small>待解锁</small>')+'</div>').join('')+'</section>';
    root.querySelector('.toc p').insertAdjacentHTML('afterend','<div class="jumpSteps"><button>Python 基础</button><button>后端基础</button><button>Agent 16 天</button></div>');
    root.querySelectorAll('.jumpSteps button').forEach((e,i)=>e.onclick=()=>$('phase'+(i+1)).scrollIntoView({block:'start'}));
    pythonVideos(root);
    root.querySelectorAll('[data-python]').forEach(btn=>btn.onclick=()=>{
      const c=course.chapters[+btn.dataset.python];exitReader();location.hash='create-course';
      $('topic').value=c.stage+' · '+c.title+'。'+c.description+(c.stage_id===2?'。用日常类比和故障案例讲解，尽量不写代码。':'。结合订单售后 Agent 的实例和图解讲授。');$('topic').focus();
    });
    return;
  }
  const i=n.at,p=b.pages[i];
  if(!p){pendingPage(b,i);return}
  const log=n.log[i]??={turns:[]};
  $('spread').innerHTML='<aside>'+(b.plan||b.pages).map((pg,j)=>'<button data-go="'+j+'" class="'+(i===j?'selected':'')+'">'+(n.log[j]?.passed?'✓ ':String(j+1).padStart(2,'0')+' ')+esc(pg.title)+'</button>').join('')+'</aside>'+
  '<article><small>LESSON &nbsp; '+(i+1)+' / '+b.count+'</small><h2>'+esc(p.title)+'</h2><p>'+esc(p.body)+'</p><figure>'+diagram(p.art)+'<figcaption>'+esc(p.caption)+'</figcaption></figure><h3>实例</h3><pre>'+esc(p.example)+'</pre>'+
  '<div class="pageNav"><button id="prev" '+(!i?'disabled':'')+'>上一节</button><button id="next">'+(i===b.count-1?'查看小结':'下一节')+icon('right')+'</button></div></article>'+
  '<section class="mentor"><h3>'+icon('spark')+' 随堂导师</h3><p>'+esc(p.question)+'</p><div id="turns"></div><form id="answer"><textarea aria-label="你的回答" maxlength="700" required placeholder="说说你的思路，或告诉我卡在哪里…"></textarea><div class="controls"><button type="button" id="hint">给我提示</button><button class="primary">提交回答</button></div></form><p id="help" hidden>'+esc(p.hint)+'</p><p id="err" role="status"></p>'+(store.profile?.[2]==='自主阅读'?'<details><summary>查看解析</summary><p>'+esc(p.rubric)+'</p></details>':'')+'</section>';
  if(i===0 && seeds.includes(b)){
    const lab=document.createElement('section');
    lab.className='experiment';
    root.querySelector('figure').after(lab);
    experiment(b.id,lab);
  }
  if(b.goal && i===0){
    const goal=document.createElement('p');
    goal.className='goal';
    goal.textContent='学习目标 · '+b.goal;
    root.querySelector('article h2').after(goal);
  }
  enrich(b,i,p);
  const selected=root.querySelector('aside .selected');
  selected.parentElement.scrollLeft=selected.offsetLeft-selected.parentElement.offsetLeft-12;
  function go(j){n.at=j;save();render();$('reader').scrollTop=0}
  root.querySelectorAll('[data-go]').forEach(el=>el.onclick=()=>go(+el.dataset.go));
  $('prev').onclick=()=>go(i-1);
  $('next').onclick=()=>{
    if(i<b.count-1)return go(i+1);
    popup('学习小结','<p>已通过 '+Object.values(n.log).filter(v=>v.passed).length+' / '+b.count+' 个理解检查</p>'+(b.plan||b.pages).map((pg,j)=>'<button class="row" data-review="'+j+'"><strong>'+esc(pg.title)+'</strong>'+(n.log[j]?.passed?'已通过':'去练习')+'</button>').join('')+'<button id="finish" class="primary">返回学习空间</button>');
    $('finish').onclick=()=>{$('popup').close();exitReader()};
    $('content').querySelectorAll('[data-review]').forEach(el=>el.onclick=()=>{$('popup').close();go(+el.dataset.review)});
  };
  function turns(){
    $('turns').innerHTML=log.turns.map(t=>'<p class="mine">'+esc(t.answer)+'</p><p>'+(t.passed?'✓ 已理解 · ':'')+esc(t.feedback)+'</p><strong>'+esc(t.question)+'</strong>').join('');
    $('turns').scrollTop=$('turns').scrollHeight;
  }
  turns();
  $('hint').onclick=()=>{$('help').hidden=!$('help').hidden};
  $('answer').onsubmit=async e=>{
    e.preventDefault();
    const form=e.target,answer=form.elements[0].value.trim();
    if(!answer||form.querySelector('.primary').disabled)return;
    const ctrl=request=new AbortController();
    form.querySelector('.primary').disabled=true;$('err').textContent='导师正在读你的回答…';
    try{
      const t=await ask({action:'answer',title:p.title,body:p.body+'\n'+p.example,question:p.question,rubric:p.rubric,history:log.turns.slice(-5),answer},ctrl.signal);
      if(ctrl.signal.aborted)return;
      log.turns.push({...t,answer});log.passed=t.passed;
      if(t.passed){const step=log.step||0;log.due=Date.now()+[1,3,7,14,30][Math.min(4,step)]*86400000;log.step=step+1}
      else{log.step=0;log.due=0}
      if(b.status==='running')command(b,'feedback',i,{note:p.title+'：'+t.feedback}).catch(()=>{});
      form.reset();save();turns();$('err').textContent='';
      root.querySelector('.selected').textContent=(log.passed?'✓ ':'')+p.title;
    }catch(err){if(!ctrl.signal.aborted)$('err').textContent=failure(err)}
    finally{form.querySelector('.primary').disabled=false}
  };
}
document.addEventListener('click',e=>{if(!e.target.closest('details'))document.querySelector('nav details').open=false});
