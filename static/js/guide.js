'use strict';
(()=>{
 const $=id=>document.getElementById(id),data=JSON.parse($('lessonData').textContent);
 const prefix='pymaster.guide.v2:'+data.user+':'+data.id+':';
 const save=(key,text)=>{try{localStorage.setItem(prefix+key,text)}catch{}};
 const read=key=>localStorage.getItem(prefix+key);
 async function post(path,body){
   const r=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(65000)});
   const d=await r.json();if(!r.ok)throw Error(d.error||'请求失败');return d;
 }
 if($('journal')){
   const bookKey='pymaster.journal:'+data.user+':';
   const update=()=>{
     const records=[];
     for(let i=1;i<=16;i++){
       const s=localStorage.getItem(bookKey+i);
       if(s?.trim())records.push('## Day '+i+'\n\n'+s);
     }
     $('entries').textContent='本机已记录 '+records.length+' / 16 天';
     return records;
   };
   const slot=bookKey+(Number(data.id)-200);
   $('journal').value=localStorage.getItem(slot)||'';update();
   $('journal').oninput=()=>{try{localStorage.setItem(slot,$('journal').value);update()}catch{$('entries').textContent='保存失败，请先复制内容'}};
   $('journalExport').onclick=()=>{
     const a=document.createElement('a');
     a.href=URL.createObjectURL(new Blob(['# 订单售后智能体 · 项目手册\n\n'+update().join('\n\n')],{type:'text/markdown;charset=utf-8'}));
     a.download='Agent-项目手册.md';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500);
   };
 }
 const cases=[
   ['非本人订单','False, False, 3','stop'],['非本人定制单','False, True, 2','stop'],
   ['定制商品','True, True, 3','human'],['签收当天','True, False, 0','review'],
   ['刚好七天','True, False, 7','review'],['超过七天','True, False, 8','human'],
   ['异常日期','True, False, -1','human']
 ];
 function verify(output){
   const results=output.trim().split('\n');
   let score=0;
   const report=cases.map(([label,args,expect],i)=>{
     const got=results[i]?.trim();
     if(got===expect){score++;return '✓ '+label}
     return '× '+label+' · 得到 '+(got||'空')+'，应为 '+expect;
   });
   const ok=score===cases.length&&results.length===cases.length;
   if(results.length>cases.length)report.push('请删掉函数外多余的打印。');
   const msg='路由测试 '+score+' / '+cases.length+'\n'+report.join('\n');
   $('checks').textContent=$('result').textContent=msg;
   track('acceptance',ok?'pass':'路由待修正','最终验收 · 条件路由');
   return ok;
 }
 const historyKey='pymaster.progress:'+data.user;
 function track(anchor,state,title){
   try{
     const log=JSON.parse(localStorage.getItem(historyKey)||'{}');
     const ch=log[data.id]??={items:{}};
     log.last=data.id;ch.anchor=anchor;
     if(state){
       const prev=ch.items[anchor],ok=state==='pass';
       const streak=ok?Math.min(5,(prev?.streak||0)+1):0;
       const time=Date.now();
       ch.items[anchor]={time,title,streak,error:ok?'':state,due:time+[0,1,3,7,14,30][streak]*86400000};
     }
     localStorage.setItem(historyKey,JSON.stringify(log));
   }catch{}
 }
 const pointTitle=p=>p.querySelector('details>summary').childNodes[1]?.textContent.trim()||document.title;
 const points=[...document.querySelectorAll('.point')];
 function reveal(p){
   if(!p)return;
   if(!p.dataset.locked)p.querySelector('details').open=true;
   p.scrollIntoView({block:'start'});
 }
 track(location.hash.slice(1)||'kp-1');
 if(location.hash==='#acceptance')$('acceptance')?.scrollIntoView();
 points.forEach((p,i)=>{
   p.querySelector('details').addEventListener('toggle',e=>{if(e.target.open&&(!location.hash||e.target.matches(':focus-within')))track(p.id)});
   const btn=p.querySelector('.complete'),done=read('passed'+i);
   if(done&&data.user==='guest')p.querySelector('summary span').textContent='已掌握';
   btn.onclick=async()=>{
     if(data.user!=='guest'){
       try{const r=await post('complete-kp',{chapter_id:data.id,kp_index:i});if(!r.success)throw Error()}
       catch{btn.textContent='进度未保存，点击重试';return}
     }
     track(p.id,'pass',pointTitle(p));
     save('passed'+i,'1');p.querySelector('summary span').textContent='已掌握';
     if(points[i+1]){track(points[i+1].id);delete points[i+1].dataset.locked;document.querySelectorAll('.leaves a')[i+1].classList.remove('locked');reveal(points[i+1])}
     else $('questions').scrollIntoView();
   };
 });
 document.querySelectorAll('.leaves a').forEach((a,i)=>a.onclick=()=>reveal(points[i]));
 if(/^#kp-\d+$/.test(location.hash))reveal($(location.hash.slice(1)));
 document.querySelectorAll('.assess').forEach((btn,i)=>{
   const field=btn.previousElementSibling,status=btn.nextElementSibling;
   const point=btn.closest('.point'),exam=btn.closest('.exam');
   const stage=Number(data.id)>=200?3:Number(data.id)>=100?2:1;
   const oldPoints=3,questionIndex=exam?[...document.querySelectorAll('.exam')].indexOf(exam):-1;
   const previous=point?(+point.dataset.index<oldPoints?i:null):
     questionIndex<(stage===3?3:2)?oldPoints+questionIndex-(stage===3?1:0):null;
   const key=stage===1?'text'+i:point?'pointText'+point.dataset.index:'examText'+questionIndex;
   field.value=read(key)??(previous==null?'':read('text'+previous))??'';
   field.oninput=()=>save(key,field.value);
   btn.onclick=async()=>{
     const input=field.value.trim();if(!input){status.textContent='请先写下自己的答案。';return}
     const prompt=btn.parentElement.querySelector('p,.md-content').innerText;
     btn.disabled=true;status.textContent='正在核对…';
     try{const r=await post('studio',{action:'answer',title:document.title,profile:'结合这道随堂练习给出依据与改进建议',body:prompt,question:prompt,rubric:btn.parentElement.querySelector('details')?.textContent||prompt,answer:input});if(field.value.trim()===input)status.textContent=r.feedback+'\n'+r.question}
     catch{status.textContent='当前 AI 不可用。回答已保留，可对照讲解自查。'}finally{btn.disabled=false}
   };
 });
 function recordLab(state){
   const p=key?.startsWith('k')?points[Number(key.slice(1))]:null;
   track(p?.id||'questions',state,p?pointTitle(p):document.title.split(' · ')[0]+' 章末题');
 }
 let editor,lab,key,worker,runTimer,lintTimer,version=0,last='';
 function current(){return editor?editor.getValue():$('editor').value}
 function set(value){if(editor)editor.setValue(value);else{$('editor').value=value;changed()}}
 function closeWorker(){worker?.terminate();worker=null;clearTimeout(runTimer);$('execute').disabled=false}
 function prepare(){
   if(worker)return;
   worker=new Worker('/static/js/lesson_worker.js');
   worker.onerror=()=>{closeWorker();$('result').textContent=last='本地内核启动失败，正在检查代码。';if($('runner').open)$('help').click()};
   worker.postMessage({warm:true});
 }
 function changed(){
   const code=current(),v=++version;save(key,code);clearTimeout(lintTimer);
   $('advice').textContent=$('result').textContent=last='';
   $('lint').textContent=code.includes('____')?'请替换横线中的空缺。':'';
   if(!code.trim()||code.includes('____'))return;
   lintTimer=setTimeout(async()=>{
     try{const r=await post('course/check',{code});if(v===version)$('lint').textContent=r.line?'第 '+r.line+' 行 · '+r.message:'语法检查通过，运行以验证结果。'}catch{}
   },240);
 }
 document.querySelectorAll('[data-lab]').forEach(btn=>btn.onclick=()=>{
   key=btn.dataset.lab;lab=data.labs[key];$('problem').textContent=lab.question;
   $('runner').showModal();
   if(!editor&&window.CodeMirror){
     editor=CodeMirror.fromTextArea($('editor'),{mode:'python',lineNumbers:true,theme:'material-darker',lineWrapping:true,extraKeys:{'Ctrl-Enter':()=>$('execute').click()}});
     editor.on('change',changed);
   }
   set(read(key)??lab.code_starter??'');editor?.clearHistory();editor?.refresh();prepare();
 });
 $('dismiss').onclick=()=>$('runner').close();
 $('runner').onclose=()=>{version++;closeWorker();clearTimeout(lintTimer)};
 $('reset').onclick=()=>set(lab.code_starter||'');
 $('help').onclick=async()=>{
   const v=version;$('advice').textContent='正在分析…';
   try{const d=await post('academy/explain',{task:lab.question,language:'python',code:current(),result:last});if(version===v)$('advice').textContent=(d.source==='ai'?'AI 诊断':'本地分析')+'\n'+d.text}
   catch{if(version===v)$('advice').textContent='模型连接失败，先按错误行检查变量和边界。'}
 };
 $('execute').onclick=()=>{
   if(current().includes('____')){$('result').textContent='先补全 ____ 对应的表达式。';return}
   const v=++version;prepare();$('execute').disabled=true;$('result').textContent='正在运行…';
   runTimer=setTimeout(()=>{closeWorker();if(v===version){$('result').textContent=last='运行超时，请检查循环边界。';$('help').click()}},15000);
   worker.onmessage=({data:d})=>{
     if(d.ready)return;
     clearTimeout(runTimer);$('execute').disabled=false;
     if(v!==version)return;
     last=d.error||d.output||'';
     if(key==='project'){
       if(d.error){$('result').textContent=last;track('acceptance','运行报错','最终验收 · 条件路由');$('help').click()}
       else if(!verify(last)){last=$('result').textContent;$('help').click()}
       return;
     }
     const mismatch=lab.expect!=null&&last.trim()!==lab.expect.trim();
     $('result').textContent=d.error?last:(last||'无输出')+(lab.expect==null?'\n已运行，请核对题意。':mismatch?'\n预期输出\n'+lab.expect:'\n✓ 输出符合预期');
     if(d.error||mismatch){
       recordLab(d.error?'运行报错':'输出不符');$('help').click();
     }else if(lab.expect!=null)recordLab('pass');
   };
   const tests=key==='project'?'\n'+cases.map(c=>'print(route('+c[1]+'))').join('\n'):'';
   worker.postMessage({language:'python',isolated:true,code:current()+tests});
 };
 async function simulate(body){
   const trace=$('trace');trace.textContent='执行中…';$('simulate').disabled=true;
   try{
     const d=await post('course/order',body);
     trace.textContent=d.trace.join('\n↓\n')+'\n模拟写入 '+d.writes+' 次';
     if(d.proposal){
       trace.append('\n'+d.proposal.order_id+' · '+(d.proposal.cents/100).toFixed(2)+' 元');
       for(const ok of [true,false]){const b=document.createElement('button');b.textContent=ok?'批准模拟申请':'拒绝';b.onclick=()=>simulate({approve:ok});trace.append(b)}
     }
   }catch(e){trace.textContent=e.message}finally{$('simulate').disabled=false}
 }
 if($('simulate'))$('simulate').onclick=()=>simulate({query:$('query').value,model:$('model').checked});
})();