'use strict';
document.querySelectorAll('a[href="#create-course"]').forEach(a=>a.addEventListener('click',()=>{
 if(location.hash==='#create-course')routeCampus();
}));
function showPersonal(){
 const own=books.filter(b=>b!==python&&!seeds.includes(b));
 $('myVolumes').innerHTML=own.length?own.slice().reverse().slice(0,5).map(b=>'<button data-own="'+books.indexOf(b)+'">'+esc(b.title)+'<small>'+(b.pages||[]).filter(Boolean).length+' / '+Number(b.count)+' 节</small></button>').join(''):'<p>还没有自建课件。可以导入一份资料，或让 AI 根据你的目标编写第一本。</p>';
 $('myVolumes').querySelectorAll('button').forEach(el=>el.onclick=()=>openAt(+el.dataset.own));
}
showPersonal();
document.querySelectorAll('[data-series]').forEach(el=>el.onclick=()=>{
 const series=course.chapters.filter(c=>c.stage_id===+el.dataset.series);
 popup(series[0].stage,'<div class="lessonList">'+series.map(c=>'<a href="/chapter/'+c.id+'"><small>'+(c.stage_id===3?'DAY ':'')+String(c.stage_order).padStart(2,'0')+'</small>'+esc(c.title)+icon('right')+'</a>').join('')+'</div>');
});
api('/api/setup/status').then(d=>{
 $('modelState').textContent=d.configured?'已配置 · '+d.model:'未配置模型 · 立即接入';
}).catch(()=>{$('modelState').textContent='检查模型配置'});
function coreHistory(){
 try{return JSON.parse(localStorage.getItem('pymaster.progress:'+course.user)||'{}')||{}}catch{return {}}
}
function coreReview(){
 const logs=coreHistory(),list=[];
 for(const c of course.chapters){
  for(const [k,v] of Object.entries(logs[c.id]?.items||{})){
   if(v.error||v.due<=Date.now())list.push({c,k,...v});
  }
 }
 return list.sort((a,b)=>Number(!!b.error)-Number(!!a.error)||b.time-a.time);
}
function reviewLink(item){
 const a=document.createElement('a');
 a.href='/chapter/'+item.c.id+'#'+encodeURIComponent(item.k);
 a.className='row';a.textContent=(item.error?item.error+' · ':'到期复习 · ')+item.title;
 return a;
}
function resumeCore(){
 const logs=coreHistory(),last=course.chapters.find(c=>c.id===logs.last);
 const link=$('resumeCore');
 if(last){
   link.href='/chapter/'+last.id+'#'+encodeURIComponent(logs[last.id]?.anchor||'');
   link.innerHTML='继续学习 '+icon('arrow');link.title=last.title;
 }
 const target=coreReview()[0];
 $('suggestion').hidden=!target;
 if(target)$('suggestion').replaceChildren(reviewLink(target));
}
window.addEventListener('pageshow',resumeCore);
resumeCore();