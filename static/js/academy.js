'use strict';
let material='',sourceStream=null;
const previews=new Map();
const baseBooks='/api/academy/books';
function importCourse(){
  const f=document.createElement('input');f.type='file';f.accept='.pdf,.docx,.pptx,.txt,.md,.py,.js,.csv';
  f.onchange=async()=>{
    const file=f.files[0];if(!file)return;
    const form=new FormData();form.append('file',file);
    try{
      const r=await fetch('/api/academy/extract',{method:'POST',body:form}),d=await r.json();
      if(!r.ok)throw Error(d.error);
      material=d.text;
      location.hash='create-course';$('attachment').hidden=false;
      $('attachment').innerHTML='<span>'+esc(file.name)+' · '+material.length+' 字'+(d.truncated?'（已截取）':'')+' · 生成时发给模型</span><button id="detach">移除</button>';
      $('detach').onclick=()=>{material='';$('attachment').hidden=true};
      if(!$('topic').value)$('topic').value='根据导入资料制作一门循序渐进的课程';
      $('online').checked=false;
    }catch(e){notice(e.message)}
  };
  f.click();
}
$('upload').onclick=importCourse;
function syncBook(doc){
  let b=books.find(x=>x.id===doc.id);
  if(!b){
    b={subject:'AI 课程',accent:'#71d8f5'};books.push(b);
  }
  Object.assign(b,doc);
  if(typeof showPersonal==='function')showPersonal();
  if(location.hash==='#shelf')library();
  return b;
}
function stateLine(b){
  return (b.error||({running:'生成中',paused:'已暂停',done:'已完成'}[b.status]))+' · '+b.pages.filter(Boolean).length+' / '+b.count+' 节';
}
async function command(b,cmd,index,extra={}){
  const r=await api(baseBooks+'/'+b.id,{cmd,index,...extra});
  if(['priority','resume','redo'].includes(cmd)){
    if(cmd==='redo'){b.pages[index]=null;delete store.notes[b.id]?.log[index];save()}
    connectCourse(r.id,false);
  }
  if(cmd==='pause')notice('正在暂停，完成的内容会保留');
}
function jobControls(b){
  return '<span>'+esc(stateLine(b))+'</span>'+(b.status==='done'?'':'<button class="smallBtn" data-work="'+(b.status==='running'?'pause':'resume')+'">'+(b.status==='running'?'暂停':'继续生成')+'</button>');
}
function updateJob(b){
  const bar=$('jobBar');
  bar.hidden=false;
  bar.innerHTML='<button id="openJob">'+esc(b.title)+'</button>'+jobControls(b);
  $('openJob').onclick=()=>openAt(books.indexOf(b));
  if(active===b&&$('reader').open){
    if($('jobState'))$('jobState').innerHTML=jobControls(b);
    if($('redo'))$('redo').hidden=b.status==='running';
    document.querySelectorAll('[data-go]').forEach(el=>el.classList.toggle('waiting',!b.pages[+el.dataset.go]));
  }
  for(const el of [bar.querySelector('[data-work]'),active===b&&$('jobState')?.querySelector('[data-work]')]){
    if(el)el.onclick=()=>command(b,el.dataset.work).catch(e=>notice(e.message));
  }
}
function connectCourse(id,auto){
  sourceStream?.close();
  const stream=sourceStream=new EventSource(baseBooks+'/'+id+'/stream');
  let opened=false;
  stream.onmessage=e=>{
    const event=JSON.parse(e.data);
    if(event.book){
      const b=syncBook(event.book);
      if(auto&&!opened&&b.plan.length){
        opened=true;select(books.indexOf(b));
        if(!$('reader').open&&!$('popup').open&&!$('homeView').hidden)readVolume(b);
      }else if(active===b&&$('reader').open&&$('pendingText')){
        if(b.pages[store.notes[b.id].at]||!$('outlineItems')?.children.length||b.status!=='running')render();else paintPreview(b,store.notes[b.id].at);
      }
      updateJob(b);
      if(b.status!=='running'){stream.close();previews.delete(id)}
    }else{
      previews.set(id,event);
      if(active?.id===id&&$('pendingText'))paintPreview(active,store.notes[id].at);
    }
  };
  stream.onerror=()=>{if(stream.readyState===2)notice('进度连接已关闭，刷新书架可重新连接。')};
}
async function createCourse(){
  const button=$('create');button.disabled=true;
  try{
    const topic=$('topic').value.trim();
    const res=await api(baseBooks,{topic,profile:teachingProfile(),size:$('scale').value,online:$('online').checked,material});
    $('topic').value='';material='';$('attachment').hidden=true;
    if($('homeView').hidden)location.hash='home';
    connectCourse(res.id,true);
  }finally{button.disabled=false}
}
function paintPreview(b,i){
  const info=previews.get(b.id);
  $('pendingText').textContent=b.status!=='running'?(b.error||'生成已暂停，可从上一节继续。'):info?.at===i?(info.preview||info.stage):'本节在队列中。可以先学习已完成的内容，或将本节调到下一位。';
}
function outline(b,i){
  const root=$('reading').querySelector('aside');
  root.innerHTML='<div id="outlineItems">'+b.plan.map((pt,j)=>(!j||pt.number!==b.plan[j-1].number?'<h4>第 '+pt.number+' 章 · '+esc(pt.chapter)+'</h4>':'')+'<button data-go="'+j+'" class="'+(j===i?'selected':'')+(!b.pages[j]?' waiting':'')+'">'+(store.notes[b.id].log[j]?.passed?'✓ ':String(j+1).padStart(2,'0')+' ')+esc(pt.title)+'</button>').join('')+'</div>';
  root.querySelectorAll('[data-go]').forEach(el=>el.onclick=()=>openAt(books.indexOf(b),+el.dataset.go));
  const status=document.createElement('div');status.id='jobState';
  $('spread').before(status);updateJob(b);
}
function pendingPage(b,i){
  $('spread').innerHTML='<aside></aside><article class="writing"><small>LESSON &nbsp; '+(i+1)+' / '+b.count+'</small><h2>'+esc(b.plan[i]?.title||'规划课程目录')+'</h2>'+(b.status==='running'?'<div class="loader"></div>':'')+'<p id="pendingText"></p>'+(b.plan.length?'<button class="smallBtn" id="prioritize">优先生成本节</button>':'')+'</article>';
  outline(b,i);paintPreview(b,i);
  bind('prioritize',async()=>{await command(b,'priority',i);$('prioritize').textContent='已优先安排'});
}
function media(target,assets,question){
  const {images=[],videos=[],source={},query=''}=assets;
  const links='<a class="inlineLink" target="_blank" rel="noopener noreferrer" href="https://search.bilibili.com/all?keyword='+encodeURIComponent(query+' 完整课程 实战')+'&duration=4">在 B 站找本节长课 ↗</a>';
  target.innerHTML=(images.length?'<figure class="photo"></figure>':'')+(source.url?'<a class="inlineLink" href="'+esc(source.url)+'" rel="noopener noreferrer" target="_blank">延伸阅读 · '+esc(source.name)+' ↗</a>':'')+
  '<div class="video"><h3>视频导学 · 优先长课</h3><p>带着问题看 · '+esc(question)+'</p><div class="screen"></div>'+videos.map(([bv,title],i)=>'<button class="row" data-clip="'+i+'">▷ '+esc(title)+'</button>').join('')+links+'<details><summary>指定视频或时间点</summary><div class="line"><input class="assetInput" placeholder="BV 号或视频网址"><input class="assetInput" type="number" min="0" placeholder="起始秒数"><button class="smallBtn">播放</button></div></details></div>';
  let pic=0;
  function showPic(){
    const img=images[pic],box=target.querySelector('.photo');
    box.innerHTML='<img loading="lazy" alt="'+esc(img.title)+'" referrerpolicy="no-referrer"><figcaption><a target="_blank" rel="noopener noreferrer" href="'+esc(img.source)+'">'+esc(img.title)+' ↗</a>'+esc(img.author)+' · '+(img.license_url?'<a target="_blank" rel="noopener noreferrer" href="'+esc(img.license_url)+'">'+esc(img.license)+'</a>':esc(img.license))+'</figcaption>'+(images.length>1?'<button>换一张</button>':'');
    const el=box.querySelector('img');
    el.onerror=()=>{if(img.fallback&&el.src!==img.fallback)el.src=img.fallback;else el.hidden=true};
    el.src=img.url;
    if(box.querySelector('button'))box.querySelector('button').onclick=()=>{pic=(pic+1)%images.length;showPic()};
  }
  if(images.length)showPic();
  function play(id,t=0,page=1){
    if(!/^BV[0-9A-Za-z]{10}$/.test(id))return;
    const params=new URLSearchParams({bvid:id,p:page,autoplay:0,danmaku:0,t});
    target.querySelector('.screen').innerHTML='<iframe src="https://player.bilibili.com/player.html?'+params+'" title="哔哩哔哩视频" allowfullscreen></iframe><a target="_blank" rel="noopener noreferrer" class="inlineLink" href="https://www.bilibili.com/video/'+id+'/?p='+page+'&t='+t+'">原视频 ↗</a>';
  }
  target.querySelectorAll('[data-clip]').forEach(el=>el.onclick=()=>play(videos[+el.dataset.clip][0],0,Number(videos[+el.dataset.clip][2])||(videos[+el.dataset.clip][0]==='BV1c3BeBtEm9'?2:1)));
  target.querySelector('details button').onclick=e=>{
    const [input,start]=target.querySelectorAll('input'),id=input.value.match(/BV[0-9A-Za-z]{10}/)?.[0];
    if(!id){input.setCustomValidity('请输入正确的 BV 号');input.reportValidity();input.oninput=()=>input.setCustomValidity('');return}
    play(id,Math.max(0,parseInt(start.value)||0),parseInt(input.value.match(/[?&]p=(\d+)/)?.[1])||1);
  };
}
function mediaSearch(target,query,subject,term){
  target.textContent='正在查找参考图片与课程视频…';
  api('/api/academy/materials',{query,subject,term}).then(d=>media(target,d,query)).catch(()=>media(target,{query},query));
}
function pythonVideos(root){
  root.querySelectorAll('[data-python]').forEach(el=>{
    const c=course.chapters[+el.dataset.python],btn=document.createElement('button');
    btn.textContent='配套视频';el.before(btn);
    btn.onclick=()=>{popup(c.stage+' · '+c.title,'<div id="pythonMedia"></div>');mediaSearch($('pythonMedia'),c.title+' 教程',c.stage,c.title)};
  });
}
function enrich(b,i,p){
  if(b.plan)outline(b,i);
  const article=$('spread').querySelector('article'),extra=document.createElement('section');
  article.querySelector('.pageNav').before(extra);
  extra.innerHTML=('<div class="actions"><button class="smallBtn" id="tryLab">在实验室打开</button><button class="smallBtn" id="boardBtn">画布推演</button></div>')+
    (p.pitfall?'<h3>易错点</h3><p>'+esc(p.pitfall)+'</p><h3>动手任务</h3><p>'+esc(p.practice)+'</p>':'')+
    '<section id="resources"></section>'+(b.plan?'<button class="smallBtn" id="redo" '+(b.status==='running'?'hidden':'')+'>重新制作本节</button>':'');
  lessonTools(article,p,b,i);
  const exportBtn=document.createElement('button');
  exportBtn.textContent='导出讲义';
  exportBtn.onclick=()=>exportLessons(b);
  extra.querySelector('.actions').append(exportBtn);
  bind('tryLab',()=>{queueLab(p);exitReader();location.hash='lab'});
  bind('boardBtn',()=>{sessionStorage.setItem('lesson-board',p.title);exitReader();location.hash='board'});
  bind('redo',async()=>{if(confirm('重新制作会替换本节内容。继续吗？')){await command(b,'redo',i);render()}});
  const target=$('resources');
  if(p.assets?.query){
    media(target,p.assets,p.question);
    if(!p.assets.videoVersion){
      const refresh=document.createElement('button');
      refresh.className='smallBtn';refresh.textContent='重新筛选本节长课';
      refresh.onclick=()=>mediaSearch(target,p.assets.query,b.title,b.plan?.[i]?.term);
      target.prepend(refresh);
    }
  }
  else{
    target.innerHTML='<button class="row" id="findMedia">'+icon('spark')+' 联网查找配图与 B 站导学视频</button>';
    bind('findMedia',()=>mediaSearch(target,b.title+' '+p.title,b.title,{mind:'Artificial neural network',orbit:'Orbit',wave:'Sound wave'}[b.id]||b.plan?.[i].term));
  }
}
async function loadAcademy(){
  const {books:docs}=await api(baseBooks);
  for(const d of docs){
    const b=syncBook(d);
    if(d.status==='running')connectCourse(d.id,false);
    // The hero always starts on the bundled textbook, regardless of the last generated course.
  }
  const latest=docs.find(b=>b.status==='running')||docs[0];
  if(latest)updateJob(books.find(b=>b.id===latest.id));
}
loadAcademy().catch(e=>notice(e.message));function lessonTools(article,p,b,i){
  const chart=article.querySelector('figure'),svg=chart.querySelector('svg');
  const controls=document.createElement('div');controls.className='line diagramControls';
  controls.innerHTML='<button id="motion">暂停动画</button><input type="range" aria-label="图解步骤" min="1" max="'+p.art.length+'" value="'+p.art.length+'"><button id="replay">重播</button>';
  chart.append(controls);
  const slider=controls.querySelector('input');
  slider.oninput=()=>[...svg.children].forEach((el,j)=>el.style.visibility=j>=+slider.value?'hidden':'visible');
  bind('motion',()=>{
    const paused=chart.classList.toggle('paused');
    $('motion').textContent=paused?'继续动画':'暂停动画';
  });
  bind('replay',()=>{
    slider.value=p.art.length;slider.oninput();chart.classList.remove('paused');$('motion').textContent='暂停动画';
    svg.getAnimations({subtree:true}).forEach(a=>{a.currentTime=0;a.play()});
  });
  for(const para of article.querySelectorAll('p:not(.goal)')){
    const pieces=para.textContent.split(/(\$[^$\n]{1,280}\$)/g);
    if(pieces.length<2)continue;
    para.replaceChildren();
    pieces.forEach((v,k)=>{
      if(k%2){const span=document.createElement('span');katex.render(v.slice(1,-1),span,{throwOnError:false,trust:false,maxSize:12,maxExpand:300});para.append(span)}
      else para.append(v);
    });
  }
  if(['python','sql','javascript'].includes(p.language)){
    const run=document.createElement('button'),output=document.createElement('pre');
    run.className='smallBtn';run.textContent='▷ 运行示例';output.hidden=true;
    $('tryLab').before(run);$('tryLab').parentElement.after(output);
    run.onclick=async()=>{
      output.hidden=false;output.textContent='启动独立内核…';run.disabled=true;
      const w=new Worker('/static/js/lesson_worker.js');
      let timer;
      const stop=message=>{clearTimeout(timer);w.terminate();run.disabled=false;output.textContent=message};
      timer=setTimeout(()=>stop('已超时，内核停止'),30000);
      w.onmessage=e=>stop(e.data.error||e.data.output);
      w.onerror=()=>stop('内核启动失败');
      w.postMessage({language:p.language,code:p.example});
    };
  }
  const note=document.createElement('details');note.className='notes';
  note.innerHTML='<summary>本节笔记</summary><textarea maxlength="3000" placeholder="写下自己的理解，自动保存到本浏览器"></textarea>';
  const field=note.querySelector('textarea'),log=store.notes[b.id].log[i];
  field.value=log.note||'';field.oninput=()=>{log.note=field.value;save()};
  article.querySelector('.pageNav').before(note);
}
function teachingProfile(){
  const p=store.profile||defaults;
  const strategy={'费曼复述':'请我像老师一样用自己的话复述，针对漏洞追问。','项目实战':'课课推进同一个作品，以交付物检验掌握情况。','考试冲刺':'讲解考点并用易混淆题逐项检查。','模拟面试':'扮演面试官，从基础递进到实际场景，每轮一问。'};
  return p.join('，')+'。'+(strategy[p[2]]||'');
}
function exportLessons(b){
  const text=['# '+b.title,b.goal||''];
  let chapter='';
  b.pages.forEach((p,i)=>{
    if(!p)return;
    const name=b.plan?.[i].chapter;
    if(name&&chapter!==name){chapter=name;text.push('## '+name)}
    text.push('### '+(i+1)+' · '+p.title,p.body,'**实例**',p.example,'**练习**',p.question,p.practice||'',p.pitfall?'**易错点** '+p.pitfall:'');
    if(p.assets?.source?.url)text.push('阅读资料 '+p.assets.source.url);
    for(const [id,title,part] of p.assets?.videos||[])text.push(title+' https://www.bilibili.com/video/'+id+'/?p='+(part||1));
    for(const img of p.assets?.images||[])text.push('配图来源 '+img.title+' · '+img.author+' · '+img.license+' '+img.source);
  });
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text.join('\n\n')],{type:'text/markdown;charset=utf-8'}));
  a.download=b.title.replace(/[\\/:*?"<>|]/g,'_')+'-已完成讲义.md';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500);
}
$('scale').onchange=()=>{
  let label=$('scaleInfo');
  if(!label){label=document.createElement('small');label.id='scaleInfo';$('attachment').before(label)}
  label.textContent=['full','deep'].includes($('scale').value)?'大课按节调用模型，每批约 15 分钟，可在书架继续生成。':'';
};
