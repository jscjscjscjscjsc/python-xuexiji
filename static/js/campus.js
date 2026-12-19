'use strict';
const space=$('space');
async function api(url,data){
  const r=await fetch(url,{method:data===undefined?'GET':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(125000)});
  const j=await r.json().catch(()=>null);
  if(!r.ok||!j||j.error)throw Error(j?.error||'请求未完成，请检查登录状态和服务连接。');
  return j;
}
function bind(id,fn){
  const el=$(id);if(!el)return;
  el.onclick=async e=>{e.preventDefault();el.disabled=true;try{await fn(e)}catch(error){notice(error.message)}finally{el.disabled=false}};
}
function view(label,title,body,tools=''){
  space.innerHTML='<div class="spaceHead"><div><small>'+label+'</small><h2>'+title+'</h2></div><div class="actions">'+tools+'</div></div>'+body;
}
function openAt(index,at){
  const book=books[index];select(index);
  if(Number.isInteger(at)){store.notes[book.id]??={log:{}};store.notes[book.id].at=at;save()}
  if(book===python)return readVolume(book);
  ready(()=>readVolume(book));
}
function library(){
  view('LIBRARY &nbsp; / &nbsp; '+books.length+' 本','我的书架','<div class="shelves">'+books.map((b,i)=>{
    const n=store.notes[b.id],done=Object.values(n?.log||{}).filter(t=>t.passed).length;
    return '<button class="tome" data-id="'+i+'" style="--ink:'+b.accent+';--art:url(/static/img/studio/'+(seeds.includes(b)?b.id:'dawn')+'.webp)"><div class="jacket"><small>PYMASTER &nbsp; / &nbsp; '+String(i+1).padStart(2,'0')+'</small><strong>'+esc(b.title)+'</strong><span>'+esc(b.subject)+'</span></div><span class="bookFoot">'+(b===python?b.count+' 章':(b.plan?b.pages.filter(Boolean).length+' / ':'')+b.count+' 节 · 已通过 '+done)+' '+icon('right')+'</span></button>';
  }).join('')+'</div>','<button id="importBook">导入课件</button><a href="#create-course" class="primary">＋ 新建课件</a>');
  space.querySelectorAll('.tome').forEach(el=>el.onclick=()=>openAt(+el.dataset.id));
  bind('importBook',importCourse);
}
function review(){
  let rows=[],passed=0;
  books.forEach((b,i)=>Object.entries(store.notes[b.id]?.log||{}).forEach(([j,l])=>{
    if(l.passed)passed++;
    if(!l.passed || !l.due || l.due<Date.now())rows.push([b,i,+j,l]);
  }));
  view('STUDY PLAN','今日复习','<div class="sheet"><h3>'+passed+' 个自建课知识点已通过 · '+rows.length+' 个待复习</h3><p>通过后按 1、3、7、14、30 天安排复习。答错的内容优先回顾。</p>'+rows.sort((a,b)=>Number(!!a[3].passed)-Number(!!b[3].passed)).map(([b,i,j,l])=>'<button class="row" data-book="'+i+'" data-at="'+j+'"><strong>'+esc(b.title)+' · '+esc(b.pages?.[j]?.title||'第 '+(j+1)+' 节')+'</strong>'+(l.passed?'到期复习':'继续练习')+icon('right')+'</button>').join('')+'</div>','<a href="#shelf" class="primary">打开书架</a>');
  const due=coreReview();
  if(due.length){
    const box=document.createElement('section');box.className='sheet';
    const title=document.createElement('h3');title.textContent='从 Python 到 Agent 开发 · '+due.length+' 项待练';
    box.append(title,...due.map(reviewLink));space.querySelector('.sheet').before(box);
  }
  space.querySelectorAll('[data-at]').forEach(el=>el.onclick=()=>openAt(+el.dataset.book,+el.dataset.at));
}
function starMap(){
  view('KNOWLEDGE ATLAS','知识星图','<div class="sheet universe"><label>选择课程<select id="mapBook">'+books.map((b,i)=>'<option value="'+i+'">'+esc(b.title)+'</option>').join('')+'</select></label><div id="stars"></div></div>');
  const list=$('mapBook');list.value=0;
  list.onchange=async()=>{
    const i=+list.value,b=books[i];
    if(i===0){
      $('stars').innerHTML='<iframe title="从 Python 到 Agent 开发 · 3D 星图" src="/stars?embed=1"></iframe>';
      return;
    }
    if(seeds.includes(b)&&!b.pages)b.pages=(await api('/static/img/studio/'+b.id+'.json')).pages;
    const nodes=b===python?course.chapters:b.plan||b.pages;
    if(!nodes||!$('stars'))return;
    if(+list.value!==i)return;
    const id='orbit-'+Date.now().toString(36);
    const frames=nodes.map((pt,j)=>({title:pt.title,desc:b.pages[j]?.body?.slice(0,180)||'待生成',done:!!store.notes[b.id]?.log[j]?.passed}));
    sessionStorage.setItem(id,JSON.stringify({title:b.title,frames}));
    const f=document.createElement('iframe');f.src='/stars?embed=1&book='+id;f.title=b.title+' · 3D 星图';
    $('stars').replaceChildren(f);
    f.onload=()=>{sessionStorage.removeItem(id)};
    window.onmessage=e=>{
      if(e.origin===location.origin&&e.source===f.contentWindow&&f.isConnected&&Number.isInteger(e.data?.point)&&nodes[e.data.point])openAt(i,e.data.point);
    };
  };list.onchange();
}
async function account(){
  const u=await api('/api/user');
  if(!location.hash.startsWith('#account'))return;
  view('PERSONAL SPACE','账户与设置','<div class="split"><section class="sheet"><h3>'+esc(course.user==='guest'?'访客':course.user)+'</h3><p>Python 已学 '+u.completed_kps.length+' 个知识点</p><button class="row" id="profileSettings">学习偏好 '+icon('right')+'</button><a href="/setup" class="row">模型配置 '+icon('right')+'</a><a href="/intro" class="row">重看开场动画 '+icon('right')+'</a>'+(course.student?'<button id="unlock" class="row">'+(u.mode==='explore'?'解锁全部章节':'使用探索模式')+'</button><label class="row">修改头像<input id="avatar" type="file" accept="image/png,image/jpeg,image/webp"></label>':'')+'</section><section class="sheet"><h3>学习记录</h3><a class="row" href="#review">复习计划</a><a class="row" href="#progress">Python 学习进度</a><details><summary class="row">我的收藏 · '+u.favorites.length+'</summary><div id="favorites"></div></details><details><summary class="row">错题本 · '+u.wrong_answers.length+'</summary><div id="mistakes"></div></details><a class="row" href="#glossary">Python 专业术语</a></section></div>','<a class="primary" href="'+(course.user==='guest'?'/login':'/logout')+'">'+(course.user==='guest'?'登录':'退出登录')+'</a>');
  for(const [target,items] of [['favorites',u.favorites],['mistakes',u.wrong_answers]]){
    $(target).innerHTML=items.map(v=>{
      const num=parseInt(v.chapter_id||v.chapter||v)||1;
      return '<a class="row" href="/chapter/'+num+'">'+esc(v.title||v.question||course.chapters.find(c=>c.id===num)?.title||'章节 '+num)+'</a>';
    }).join('')||'<small>暂无记录</small>';
  }
  bind('profileSettings',()=>preferences());
  bind('unlock',async()=>{await api('/api/set-mode',{mode:u.mode==='explore'?'all_unlocked':'explore'});location.reload()});
  if($('avatar'))$('avatar').onchange=async e=>{
    const f=e.target.files[0];if(!f)return;
    if(f.size>2097152)return notice('请选择小于 2 MB 的图片');
    const reader=new FileReader();
    reader.onload=async()=>{try{const r=await api('/api/avatar',{image:reader.result});notice(r.success?'已更新头像':r.message)}catch(err){notice(err.message)}};
    reader.readAsDataURL(f);
  };
}
function mentor(){
  view('AI TUTOR','AI 导师','<div class="sheet tutor"><div id="conversation"></div><textarea id="askText" placeholder="哪里没听懂？也可以让我画图、解释代码或出一道随堂题。" maxlength="1400"></textarea><div class="actions"><button id="clearChat">清空对话</button><button class="primary" id="askSend">发送 '+icon('arrow')+'</button></div></div>','<a href="#board">打开教学画布 ↗</a>');
  const paint=()=>{$('conversation').innerHTML=(store.chat||[]).map(t=>'<p class="mine">'+esc(t.q)+'</p><p>'+esc(t.a)+'</p>').join('');$('conversation').scrollTop=$('conversation').scrollHeight};
  paint();bind('clearChat',()=>{store.chat=[];save();paint()});
  bind('askSend',async()=>{
    const q=$('askText').value.trim();if(!q)return;
    $('askSend').textContent='思考中…';
    try{
      const d=await api('/api/guga/chat',{question:q,previous:store.chat?.at(-1)?.a||''});
      (store.chat??=[]).push({q,a:d.reply+(d.quiz?'\n'+d.quiz.stem+'\n'+(d.quiz.choices||[]).join(' / '):'')});
      store.chat=store.chat.slice(-20);save();
      if($('conversation')){
        paint();$('askText').value='';
        const act=d.action,route={shelf:'shelf',classroom:'classroom',canvas:'board',training:'training',playground:'lab',progress:'progress',stars:'map',account:'account',favorites:'account',wrongbook:'account',glossary:'glossary',coach:'review'};
        if(act?.target==='python')openAt(0);
        else if(act?.target==='chapter'&&course.unlocked[Number(act.query)])location.href='/chapter/'+Number(act.query);
        else if(act?.target==='setup')location.href='/setup';
        else if(act&&route[act.target]){
          if(act.target==='canvas'&&act.query)sessionStorage.setItem('lesson-board',act.query);
          location.hash=route[act.target];
        }
      }
    }finally{if($('askSend'))$('askSend').textContent='发送'}
  });
}
async function classroomView(){
  const code=location.hash.split('/')[1]||'';
  view('LIVE CLASSROOM','互动课堂','<div class="split"><div class="sheet"><h3>我的课堂</h3><div id="rooms"></div>'+(course.student?'<input id="invite" maxlength="8" placeholder="输入 8 位邀请码"><button class="primary" id="joinRoom">加入课堂</button>':'')+(course.teacher?'<input id="newRoom" placeholder="新课堂名称" maxlength="70"><button class="primary" id="createRoom">创建课堂</button>':'')+'</div><div class="sheet" id="room"><h3>随堂练习</h3><p>选择课堂，查看作业与反馈。</p></div></div>','<a class="primary" href="/homework">AI 出卷</a><a href="#board">教学画布 ↗</a>');
  if(!course.student&&!course.teacher){
    if(/^[A-Z2-9]{8}$/i.test(code))sessionStorage.setItem('join-after-login',code);
    $('rooms').innerHTML='<p>学生可登录后通过邀请码加入课堂。出卷请点击「AI 出卷」。</p><a class="primary" href="/login">登录 PyMaster</a>';
    return;
  }
  const base='/api/classrooms';
  async function refresh(id){
    const {rooms}=await api(base);
    if(!$('rooms'))return;
    $('rooms').innerHTML=rooms.map(r=>'<button class="row" data-room="'+esc(r.id)+'"><strong>'+esc(r.title)+'</strong>'+(r.role==='teacher'?'讲师':r.pending+' 待交')+'</button>').join('')||'<p>暂时没有课堂</p>';
    space.querySelectorAll('[data-room]').forEach(el=>el.onclick=()=>room(el.dataset.room).catch(e=>notice(e.message)));
    if(id||rooms.length)await room(id||rooms[0].id);
  }
  async function room(id){
    const {room:r}=await api(base+'/'+id);if(!$('room'))return;
    const teach=r.role==='teacher';
    $('room').innerHTML='<div class="heading"><h3>'+esc(r.title)+'</h3><button id="reloadRoom">刷新</button></div>'+(teach?'<p>邀请码 '+esc(r.code)+' · '+r.members+' 位学员</p><button id="copyRoom">复制邀请链接</button><textarea id="quizText" placeholder="输入考查重点，AI 将生成一道随堂题"></textarea><button class="primary" id="makeQuiz">生成题目</button><div id="draft"></div>':'')+
      (r.assignments.map((a,i)=>{
        const s=a.submission,q=a.quiz;
        return '<section class="assignment"><h3>'+esc(q.stem)+'</h3>'+(teach?'<small>'+a.submitted+' 人提交 · '+a.graded+' 已批改 · 均分 '+(a.average??'—')+'</small><button id="report'+i+'">查看明细</button>':s?.status==='graded'?'<p>'+s.score+' 分 · '+esc(s.feedback)+'</p>':(q.kind==='choice'?q.choices.map((v,j)=>'<label><input type="radio" name="answer'+i+'" value="'+j+'">'+esc(v)+'</label>').join(''):'<textarea id="response'+i+'" placeholder="你的答案"></textarea>')+'<button id="submit'+i+'" class="primary">'+(s?'重试批改':'提交作业')+'</button>')+'</section>';
      }).join('')||'<p>暂时没有发布练习。</p>');
    bind('reloadRoom',()=>refresh(id));
    bind('copyRoom',async()=>{await navigator.clipboard.writeText(location.origin+'/dashboard#classroom/'+r.code);notice('已复制课堂链接')});
    bind('makeQuiz',async()=>{
      const text=$('quizText').value.trim();if(!text)return;
      $('draft').textContent='正在设计题目…';
      const {quiz}=await api('/api/guga/chat',{question:'请只生成一道随堂测验选择题，考查：'+text});
      if(!quiz?.draft){$('draft').textContent='未获得有效题目，请调整要求重试。';return}
      $('draft').innerHTML='<p>'+esc(quiz.stem)+'<br>'+esc((quiz.choices||[]).join(' / '))+'</p><button id="publish" class="primary">确认发布</button>';
      bind('publish',async()=>{await api(base+'/'+id+'/publish',{draft:quiz.draft});await room(id)});
    });
    r.assignments.forEach((a,i)=>{
      bind('report'+i,async()=>{const d=await api(base+'/'+id+'/assignments/'+a.id+'/report');popup('作答明细',d.submissions.map(s=>'<p>'+esc(s.student)+' · '+(s.score??'待批改')+'<br>'+esc(a.quiz.kind==='choice'?a.quiz.choices[Number(s.answer)]:s.answer)+'<br>'+esc(s.feedback)+'</p>').join('')||'暂无提交')});
      bind('submit'+i,async()=>{
        const answer=a.quiz.kind==='choice'?Number(document.querySelector('[name=answer'+i+']:checked')?.value):$('response'+i).value;
        await api(base+'/assignments/'+a.id+'/submit',{answer});await refresh(id);
      });
    });
  }
  if($('invite'))$('invite').value=code;
  bind('joinRoom',async()=>refresh((await api(base+'/join',{code:$('invite').value})).room.id));
  bind('createRoom',async()=>refresh((await api(base,{title:$('newRoom').value})).room.id));
  await refresh();
}
async function routeCampus(){
  if($('cells'))releaseLab();
  if($('reader').open)exitReader();
  $('popup').close();document.querySelector('nav details').open=false;
  const path=location.hash.slice(1).split('/')[0]||'home';
  document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('active',a.hash==='#'+path));
  $('homeView').hidden=path!=='home';space.hidden=path==='home';space.replaceChildren();scrollTo(0,0);
  if(path==='create-course'){
    $('homeView').hidden=false;space.hidden=true;
    $('creator').scrollIntoView({block:'start'});$('topic').focus({preventScroll:true});return;
  }
  if(path==='home')return;
  if(path==='course'){library();openAt(0);return}
  const page={shelf:library,review,map:starMap,account,mentor,classroom:classroomView,lab:()=>mountLab(),glossary:async()=>{
    const data=await api('/api/glossary');view('GLOSSARY','专业术语','<div class="sheet" id="terms"></div>');
    const terms=data.terms||data;
    $('terms').innerHTML=Object.entries(terms).map(([k,v])=>'<p><strong>'+esc(v.term||k)+'</strong> '+esc(v.definition||v.desc||v.meaning||v)+'</p>').join('');
  }};
  if(page[path]){try{await page[path]()}catch(e){notice(e.message)}return}
  const frame={training:'/training?embed=1',progress:'/progress?embed=1',board:'/canvas?embed=1'}[path];
  if(frame){space.innerHTML='<iframe title="学习工具" class="toolFrame" src="'+frame+'"></iframe>';
    const iframe=space.firstChild;
    iframe.onload=()=>{
      const q=sessionStorage.getItem('lesson-board');
      if(path==='board'&&q){sessionStorage.removeItem('lesson-board');iframe.contentWindow.postMessage({type:'pymaster.canvas.compose',question:'画图讲解 '+q},location.origin)}
    };
    return}
  location.hash='home';
}
if(location.search.includes('classic='))history.replaceState(null,'',location.pathname+location.hash);
window.addEventListener('hashchange',routeCampus);
if(course.student&&sessionStorage.getItem('join-after-login')){
  const invite=sessionStorage.getItem('join-after-login');sessionStorage.removeItem('join-after-login');
  history.replaceState(null,'',location.pathname+'#classroom/'+invite);
}
window.addEventListener('DOMContentLoaded',routeCampus);
