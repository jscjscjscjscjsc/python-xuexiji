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
 const points=[...document.querySelectorAll('.point')];
 function reveal(p){
   if(!p)return;
   if(!p.dataset.locked)p.querySelector('details').open=true;
   p.scrollIntoView({block:'start'});
 }
 points.forEach((p,i)=>{
   const btn=p.querySelector('.complete'),done=read('passed'+i);
   if(done&&data.user==='guest')p.querySelector('summary span').textContent='已掌握';
   btn.onclick=async()=>{
     if(data.user!=='guest'){
       try{const r=await post('complete-kp',{chapter_id:data.id,kp_index:i});if(!r.success)throw Error()}
       catch{btn.textContent='进度未保存，点击重试';return}
     }
     save('passed'+i,'1');p.querySelector('summary span').textContent='已掌握';
     if(points[i+1]){delete points[i+1].dataset.locked;document.querySelectorAll('.leaves a')[i+1].classList.remove('locked');reveal(points[i+1])}
     else $('questions').scrollIntoView();
   };
 });
 document.querySelectorAll('.leaves a').forEach((a,i)=>a.onclick=()=>reveal(points[i]));
 if(/^#kp-\d+$/.test(location.hash))reveal($(location.hash.slice(1)));
 document.querySelectorAll('.assess').forEach((btn,i)=>{
   const field=btn.previousElementSibling,status=btn.nextElementSibling;
   field.value=read('text'+i)||'';field.oninput=()=>save('text'+i,field.value);
   btn.onclick=async()=>{
     const input=field.value.trim();if(!input){status.textContent='请先写下自己的答案。';return}
     const prompt=btn.parentElement.querySelector('p,.md-content').innerText;
     btn.disabled=true;status.textContent='正在核对…';
     try{const r=await post('studio',{action:'answer',title:document.title,profile:'结合这道随堂练习给出依据与改进建议',body:prompt,question:prompt,rubric:btn.parentElement.querySelector('details')?.textContent||prompt,answer:input});if(field.value.trim()===input)status.textContent=r.feedback+'\n'+r.question}
     catch{status.textContent='当前 AI 不可用。回答已保留，可对照讲解自查。'}finally{btn.disabled=false}
   };
 });
 let editor,lab,key,worker,runTimer,lintTimer,version=0,last='';
 function current(){return editor?editor.getValue():$('editor').value}
 function set(value){if(editor)editor.setValue(value);else{$('editor').value=value;changed()}}
 function closeWorker(){worker?.terminate();worker=null;clearTimeout(runTimer);$('execute').disabled=false}
 function prepare(){
   if(worker)return;
   worker=new Worker('/static/js/lesson_worker.js');
   worker.onerror=()=>{closeWorker();$('result').textContent='本地内核启动失败，可直接点 AI 诊断。'};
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
     const mismatch=lab.expect!=null&&last.trim()!==lab.expect.trim();
     $('result').textContent=d.error?last:(last||'无输出')+(lab.expect==null?'\n已运行，请核对题意。':mismatch?'\n预期输出\n'+lab.expect:'\n✓ 输出符合预期');
     if(d.error||mismatch)$('help').click();
   };
   worker.postMessage({language:'python',isolated:true,code:current()});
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