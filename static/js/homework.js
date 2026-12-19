'use strict';
(()=>{
 const $=id=>document.getElementById(id);
 const node=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n};
 let timer;
 function toast(msg){clearTimeout(timer);$('toast').hidden=false;$('toast').textContent=msg;timer=setTimeout(()=>$('toast').hidden=true,5000)}
 async function api(url,data){
   if(!url.startsWith('/work/'))return requestJSON(url,data);
   // Repeat only transient failures, always with the same submission token.
   for(let n=0;n<3;n++){
     try{return await requestJSON(url,data)}
     catch(e){
       if(!e.transient&&e.name!=='TimeoutError'&&e.name!=='TypeError')throw e;
       if(n===2)throw Error('网络暂时中断，草稿已保留。');
       if(!data.read)$('grade').textContent='网络波动，正在核对并重试提交…';
       await new Promise(resolve=>setTimeout(resolve,1000*2**n+Math.random()*1600));
     }
   }
 }
 const interval=n=>Math.min(18000,1800+n*1000)+Math.random()*2500;
 async function requestJSON(url,data){
   const headers={'Content-Type':'application/json'};
   if($('publish')&&url.startsWith('/homework/')){
     const k='pymaster.publisher.v1';
     try{
       if(!localStorage.getItem(k))localStorage.setItem(k,Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join(''));
       headers['X-PyMaster-Publisher']=localStorage.getItem(k);
     }catch{throw Error('请允许浏览器保存本机发布凭据。')}
   }
   const r=await fetch(url,{headers,method:data?'POST':'GET',body:data?JSON.stringify(data):undefined,cache:'no-store',signal:AbortSignal.timeout(url.startsWith('/work/')?16000:160000)});
   const d=await r.json().catch(()=>null);
   if(!r.ok||!d){
     const err=Error(d?.error||'服务暂不可用，请刷新重试。');
     err.transient=r.status>=500||[408,429].includes(r.status)||r.ok&&!d;
     throw err;
   }
   return d;
 }
 function busy(btn,fn){
   return async e=>{
     e?.preventDefault();if(btn.disabled)return;btn.disabled=true;
     try{await fn()}catch(err){toast(err.message)}finally{btn.disabled=false}
   };
 }
 function action(parent,label,fn){
   const b=node('button',label);b.type='button';b.onclick=busy(b,fn);parent.append(b);
 }
 function result(d){
   if(d.status==='grading')return '已保存 · AI 正在评分…';
   if(d.status==='pending')return '已保存 · AI 暂未完成，等待老师重试。';
   const r=d.result;
   if(r.results)return '总分 '+r.score+' / '+r.total+' 分 · 逐题反馈见各题';
   return r.score+' / 100 分　·　正确性 '+r.marks[0]+'　边界 '+r.marks[1]+'　可读性 '+r.marks[2]+'\n'+r.comment;
 }
 function showMark(root,r,i){
   const block=node('div','');block.className='issue';
   block.append(node('strong','第 '+(i+1)+' 题 · '+r.score+' / '+r.points+' 分 '+(r.error||'')),node('p',(r.line?'第 '+r.line+' 行 · ':'')+r.comment));
   if(r.example)block.append(node('pre',r.example));
   root.append(block);
 }
 function explain(root,d){
   d.result?.results?.forEach((r,i)=>showMark(root,r,i));
   const issues=d.result?.issues||[d.diagnostic].filter(Boolean);
   for(const item of issues){
     const block=node('div','');block.className='issue';
     block.append(node('strong',(item.line?'第 '+item.line+' 行 · ':'')+item.kind),
       node('p',item.reason),node('p','修改建议　'+item.fix));
     if(item.example)block.append(node('pre',item.example));
     root.append(block);
   }
 }
 if($('publish')){
   const cloud=$('publish').dataset.cloud==='1';
   const primaryBase=cloud?'/homework/cloud/tasks':'/homework/tasks';
   let base=primaryBase;
   const pub=$('release'),generate=$('generate'),goal=$('goal'),msg=$('message');
   let paper,source='';
   function library(open){
     $('maker').hidden=open;$('history').hidden=!open;
     $('library').textContent=open?'返回出卷':'我的试卷';
     window.scrollTo(0,0);
   }
   $('library').onclick=busy($('library'),async()=>{
     library($('history').hidden);
     if(!$('history').hidden)await list();
   });
   function preview(show){
     $('preview').hidden=!show;$('composer').hidden=show;
     window.scrollTo(0,0);
     if(!show)goal.focus();
   }
   $('back').onclick=()=>preview(false);
   $('import').onclick=()=>$('file').click();
   $('file').onchange=()=>{if($('file').files.length)$('publish').requestSubmit()};
   $('publish').onsubmit=busy(generate,async()=>{
     if(!$('preview').hidden)return;
     const file=$('file').files[0];
     if(!file&&!goal.value.trim()&&!source){goal.focus();msg.textContent='写下出题要求，或导入已有试卷。';return}
     goal.readOnly=$('import').disabled=$('library').disabled=true;
     generate.textContent='生成中…';
     try{
       if(file){
         source='';$('attachment').hidden=true;
         msg.textContent='正在读取 '+file.name;
         const data=new FormData();data.append('file',file);
         const r=await fetch('/api/academy/extract',{method:'POST',body:data,signal:AbortSignal.timeout(30000)});
         const d=await r.json().catch(()=>null);
         if(!r.ok||!d?.text)throw Error(d?.error||'无法读取文件，请选择带文字的试卷。');
         if(d.truncated)throw Error('试卷超过 12000 字或 40 页，请拆分后导入。');
         source=d.text;$('attachment').textContent=file.name+'　×';$('attachment').hidden=false;
       }
       msg.textContent=source?'AI 正在整理原卷和评分要点…':'AI 正在编写题目和评分要点…';
       paper=await api('/homework/draft',{goal:goal.value.trim(),source});
       const root=$('paper');
       root.replaceChildren(node('h1',paper.title),node('small',paper.questions.length+' 题 · 满分 '+paper.total+' 分'));
       paper.questions.forEach((q,i)=>{
         const card=node('section','');card.className='question';
         card.append(node('small','第 '+(i+1)+' 题　'+q.kind+' · '+q.points+' 分'),node('h3',q.text));
         q.options.forEach((o,j)=>card.append(node('p','ABCDEFGHIJKL'[j]+'. '+o)));
         if(q.starter)card.append(node('pre',q.starter));
         const info=node('details','');info.append(node('summary','查看答案与评分要点'),node('p',q.rubric));
         card.append(info);root.append(card);
       });
       msg.textContent='';preview(true);
     }catch(e){msg.textContent=e.name==='TimeoutError'?'生成超时，要求已保留，请重试。':e.message}
     finally{
       $('file').value='';generate.textContent='✦　生成试卷';
       goal.readOnly=$('import').disabled=$('library').disabled=false;
     }
   });
   $('attachment').onclick=()=>{source='';$('attachment').hidden=true;msg.textContent=''};
   async function copyLink(url,input){
     try{await navigator.clipboard.writeText(url);return true}
     catch{
       if(!input)return false;
       input.focus();input.select();
       try{return document.execCommand('copy')}catch{return false}
     }
   }
   async function publishTask(id,enable){
     toast(enable?'正在建立并验证公网链接…':'正在撤回…');
     try{
       const d=await api(base+'/'+id+'/public',{enable});
       if(d.url){
         toast(await copyLink(d.url)?'公网发布成功，链接已复制。':'公网发布成功，请点击「复制公网链接」。')
       }else toast('已撤回公网访问，提交记录保留。');
     }finally{await list()}
   }
   pub.onclick=busy(pub,async()=>{
     $('back').disabled=$('library').disabled=true;
     try{
       base=primaryBase;
       if(cloud&&!paper.publish_id)paper.publish_id=Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
       const d=await api(base,paper);
       library(true);preview(false);goal.value='';$('attachment').click();paper=null;
       if(d.url){
         toast(await copyLink(d.url)?'已发布，学生链接已复制。':'已发布，请复制下方学生链接。');
         await list();
       }else if($('share'))await publishTask(d.id,true);else await list();
     }finally{$('back').disabled=$('library').disabled=false}
   });
   let selected;
   if($('archive'))$('archive').onclick=busy($('archive'),async()=>{
     base=base===primaryBase?'/homework/tasks':primaryBase;
     selected=null;$('report').hidden=true;
     await list();
   });
   async function report(t){
     selected=t;
     const path=base+'/'+t.id,d=await api(path);
     if(selected!==t)return;
     $('report').hidden=false;$('reportTitle').textContent=t.title;
     const opened=new Set([...$('answers').querySelectorAll('details[open]')].map(el=>el.dataset.id));
     $('answers').replaceChildren();
     const graded=d.answers.filter(a=>a.result);
     $('answers').append(node('p','已交 '+d.answers.length+' 人 · 已评 '+graded.length+' 人'+(graded.length?' · 均分 '+(graded.reduce((s,a)=>s+a.result.score,0)/graded.length).toFixed(1):'')));
     if(!d.answers.length)$('answers').append(node('p','还没有收到作业。'));
     for(const a of d.answers){
       const box=node('details','');
       box.dataset.id=a.id;box.open=opened.has(a.id);
       box.append(node('summary',a.student+'　·　'+(a.result?a.result.score+' 分':a.status==='pending'?'待重评':'评分中')),
        node('p',new Date(a.created*1000).toLocaleString()),node('pre',a.code),node('p',result(a)));
       explain(box,a);
       if(a.status==='pending')action(box,'重试 AI 评分',async()=>{await api(path,{action:'retry',id:a.id});await report(t)});
       $('answers').append(box);
     }
     $('refresh').onclick=busy($('refresh'),()=>report(t));
   }
   let refreshing=false;
   setInterval(async()=>{
     if(document.hidden||$('history').hidden||refreshing)return;
     refreshing=true;
     try{if(selected)await report(selected);await list(true)}catch{$('connection').hidden=false;$('connection').textContent='服务暂时断开，正在等待恢复。'}finally{refreshing=false}
   },12000);
   let lastList='';
   const seen=new Map();
   function remember(t){seen.set(t.id,t.public);try{localStorage.setItem('hw.sent.'+t.id,t.public)}catch{}}
   async function list(auto=false){
     const source=base,d=await api(source),origin=d.base||location.origin;
     if(source!==base)return;
     if($('archive')){
       $('archive').textContent=d.cloud?'本机历史':'云端试卷';
       $('historyTitle').textContent=d.cloud?'云端试卷':'本机历史';
       $('share').hidden=!!d.cloud;
     }
     const status=$('connection'),current=d.tasks.find(t=>t.tunnel)?.tunnel;
     status.hidden=!current;
     if(current){
       const minutes=Math.max(0,Math.floor((Date.now()/1000-current.since)/60));
       status.textContent=({online:'● 公网连接正常 · 已在线 '+minutes+' 分钟',unstable:'正在复核公网连接，暂缓分享',recovering:'连接中断，正在自动重连…',failed:'自动重连未成功，请点击「重新连接」'})[current.state]+'　上次验证 '+new Date(current.verified*1000).toLocaleTimeString();
       status.dataset.state=current.state;
     }
     const signature=JSON.stringify(d);
     if(auto&&lastList===signature)return;
     lastList=signature;
     if($('share'))$('share').textContent=d.base?'关闭局域网分享':'开启局域网分享';
     $('scope').textContent=d.cloud?'云端收卷 · 发出学生链接后，关闭本机仍可提交。':d.base?'同一局域网可访问，请保持服务开启。关闭分享后该地址失效。':/^(127\.|localhost$|\[::1\])/.test(location.hostname)?'只把标有「公网」的链接发给异地学生。关闭程序后需重新发布。':'链接沿用当前站点，学生需能访问此地址。';
     $('tasks').replaceChildren();
     if(!d.tasks.length)$('tasks').append(node('p','暂无已发布试卷。'));
     for(const t of d.tasks){
       const url=t.public||(t.tunnel?'':origin+'/work/'+t.id),box=node('div',''),top=node('div',''),buttons=node('div',''),link=node('a','查看题目 ↗');
       box.className='task';top.className='bar';buttons.className='actions';
       top.append(node('strong',t.title),node('span',(t.closed?'已截止':'收集中')+' · '+t.total+'/'+t.capacity));
       const scope=node('p',t.public?'公网 · 学生免登录':d.base?'局域网':$('share')?'仅本机':'当前站点');
       if(t.tunnel&&!t.public)scope.textContent='公网暂不可用 · 已收作业保留';
       if(t.public){
         scope.style.color='#7de0c6';
         let prev=seen.get(t.id);
         try{prev=prev||localStorage.getItem('hw.sent.'+t.id)}catch{}
         if(prev&&prev!==t.public){
           scope.textContent='公网地址已变更，请复制新链接并重新发给学生。';
           scope.style.color='#ffcf82';
         }else remember(t);
       }
       const input=node('input','');input.value=url;input.readOnly=true;input.setAttribute('aria-label','学生链接');input.onclick=()=>input.select();
       input.hidden=!url;
       if(url)action(buttons,t.public?'复制公网链接':'复制链接',async()=>{if(await copyLink(url,input)){if(t.public){remember(t);scope.textContent='公网链接已复制，请发给学生。'}toast('链接已复制')}else toast('已选中链接，请手动复制')});
       if($('share')&&!d.cloud){
         if(!t.closed&&(!t.tunnel||t.tunnel.state==='failed'))action(buttons,t.tunnel?'重新连接':'发布到公网',()=>publishTask(t.id,true));
         if(t.tunnel)action(buttons,'撤回公网',()=>publishTask(t.id,false));
       }
       link.href=t.public||'/work/'+t.id;link.target='_blank';link.rel='noopener';buttons.append(link);
       action(buttons,'成绩与答卷',async()=>{await report(t);$('report').scrollIntoView({block:'nearest'})});
       action(buttons,t.closed?'重新开放':'停止收件',async()=>{await api(base+'/'+t.id,{action:t.closed?'open':'close'});await list()});
       box.append(top,scope,input,buttons);$('tasks').append(box);
     }
     if($('share')&&!d.cloud)$('share').onclick=busy($('share'),async()=>{
       if(!d.base&&!confirm('仅在可信局域网开启。持链接者可提交并使用教师模型额度。局域网使用 HTTP，请用代号作答。'))return;
       await api('/homework/share',{enable:!d.base});await list();
     });
   }
   $('reload').onclick=busy($('reload'),list);
 }else if($('exam')){
   const form=$('exam'),rows=[...form.querySelectorAll('.question')],key='pymaster.exam:'+location.pathname;
   let saved={},poll,attempts=0,sending=false,confirmed=false;
   const pendingKey=key+':outbox';
   let pending;
   if(form.dataset.cloud==='1'&&'serviceWorker' in navigator){
     navigator.serviceWorker.register('/work/service-worker.js',{scope:'/work/'})
       .then(()=>navigator.serviceWorker.ready).then(reg=>reg.active.postMessage('cache')).catch(()=>{});
   }
   try{pending=JSON.parse(localStorage.getItem(pendingKey))}catch{}
   try{saved=JSON.parse(localStorage.getItem(key))||{}}catch{}
   const token=pending?.token||saved.token||Array.from(crypto.getRandomValues(new Uint8Array(24)),v=>v.toString(16).padStart(2,'0')).join('');
   const answers=()=>rows.map(row=>row.querySelector('textarea')?.value??[...row.querySelectorAll(':checked')].map(c=>c.value).join(''));
   function save(){
     try{localStorage.setItem(key,JSON.stringify({token,student:$('student').value,answers:answers()}));$('draftState').textContent='草稿已保存'}
     catch{$('draftState').textContent='未保存草稿'}
   }
   $('student').value=saved.student||'';
   rows.forEach((row,i)=>{
     const field=row.querySelector('textarea'),v=saved.answers?.[i],run=row.querySelector('.try');
     if(field)field.value=v??field.value;
     else row.querySelectorAll('input').forEach(c=>c.checked=!!v?.includes(c.value));
     if(!run)return;
     field.autocapitalize='off';
     field.onkeydown=e=>{
       if(e.isComposing||e.shiftKey||!['Tab','Enter'].includes(e.key))return;
       e.preventDefault();
       const line=field.value.slice(0,field.selectionStart).split('\n').pop();
       field.setRangeText(e.key==='Tab'?'    ':'\n'+line.match(/^ */)[0]+(line.trimEnd().endsWith(':')?'    ':''),field.selectionStart,field.selectionEnd,'end');save();
     };
     run.onclick=busy(run,async()=>{
       const out=row.querySelector('pre');out.hidden=false;out.textContent='加载 Python…';
       const worker=new Worker('/static/js/lesson_worker.js'+(!window.CodeMirror?'?homework=public':''));
       try{out.textContent=await new Promise(resolve=>{
         const stop=setTimeout(()=>resolve('运行超时，仍可提交评分。'),55000);
         worker.onmessage=({data})=>{clearTimeout(stop);resolve(data.error||data.output||'运行完成，没有输出。')};
         worker.onerror=()=>{clearTimeout(stop);resolve('运行环境未启动，仍可提交评分。')};
         worker.postMessage({language:'python',isolated:true,code:field.value});
       })}finally{worker.terminate()}
     });
   });
   form.oninput=save;save();
   for(const name of ['copy','cut','paste','drop','dragstart','dragover','contextmenu','beforeinput']){
     document.addEventListener(name,e=>{
       if(e.target===$('student')||name==='beforeinput'&&!/Paste|Drop|Cut/.test(e.inputType))return;
       e.preventDefault();if(name!=='dragover')toast('请独立作答，禁止复制、粘贴和拖放。');
     },true);
   }
   function lock(v){form.querySelectorAll('textarea,input,.submit button').forEach(n=>n.disabled=v)}
   async function check(data={read:true}){
     if(sending)return;
     if(!navigator.onLine){
       lock(!!pending||confirmed);
       $('grade').textContent=pending?'待联网交卷，尚未收到回执。恢复网络后自动重试。':confirmed?'已交卷，联网后查分。':'离线答题中，答案保存在本机。';
       $('status').hidden=false;
       return;
     }
     if(pending)data=pending;
     sending=true;
     clearTimeout(poll);$('status').hidden=true;
     try{
       const d=await api(location.pathname,{token,...data});
       if(d.status==='new'){
         lock(!!d.closed);$('grade').textContent=d.closed?'已停止收卷。':'每人限交一次，提交后由 AI 批改。';return;
       }
       confirmed=true;pending=null;
       try{localStorage.removeItem(pendingKey)}catch{}
       lock(true);$('draftState').textContent='已提交';$('grade').textContent=result(d);
       if(d.receipt)$('grade').textContent+='　交卷回执 '+d.receipt.slice(0,12);
       d.result?.results.forEach((r,i)=>{const root=rows[i].querySelector('.evaluation');root.replaceChildren();showMark(root,r,i)});
       if(d.status==='grading'&&attempts++<80)poll=setTimeout(()=>check(),interval(attempts));
       else $('status').hidden=d.status==='graded';
     }catch(e){
       if(!e.transient&&navigator.onLine&&e.message!=='网络暂时中断，草稿已保留。'&&!confirmed){
         pending=null;try{localStorage.removeItem(pendingKey)}catch{}
       }
       $('grade').textContent=confirmed?'已交卷，等待网络恢复后查询评分。':
          pending?'尚未收到回执，已保留答卷。恢复联网后将自动重试，请勿清除浏览器数据。':e.message;
       $('status').hidden=false;lock(confirmed||!!pending);
       if(pending&&navigator.onLine&&attempts++<4)poll=setTimeout(()=>check(),interval(attempts));
     }finally{sending=false}
   }
   $('status').onclick=()=>{attempts=0;check()};
   form.onsubmit=e=>{
     e.preventDefault();const values=answers(),blank=values.filter(v=>!v.trim()).length;
     if(!confirm((blank?'还有 '+blank+' 题未答。':'')+'确认交卷？提交后无法修改。'))return;
     save();pending={token,student:$('student').value,answers:values};
     try{localStorage.setItem(pendingKey,JSON.stringify(pending))}catch{toast('本机保存失败，请保持页面打开。')}
     lock(true);$('grade').textContent='正在交卷…';check(pending);
   };
   window.addEventListener('online',()=>{if(pending||!$('status').hidden)check()});
   if(pending||saved.token){lock(true);check()}
   else if(form.dataset.closed==='1'){lock(true);$('grade').textContent='已停止收卷。'}
 }else if($('code')){
   const key='pymaster.homework:'+location.pathname;
   let saved={};
   try{saved=JSON.parse(localStorage.getItem(key)||'{}')}catch{}
   const token=saved.token||Array.from(crypto.getRandomValues(new Uint8Array(24)),v=>v.toString(16).padStart(2,'0')).join('');
   $('student').value=saved.student||'';
   $('code').value=saved.code??$('code').value;
   const field=$('code');
   const remote=!window.CodeMirror;
   function portableEditor(){
     field.autocapitalize='off';field.setAttribute('autocorrect','off');
     field.setAttribute('aria-label','Python 代码');
     const numbers=node('pre','');
     numbers.setAttribute('aria-hidden','true');
     field.parentElement.classList.add('portable');
     field.wrap='off';field.before(numbers);
     function lines(){
       const count=field.value.split('\n').length;
       numbers.textContent=Array.from({length:count},(_,i)=>i+1).join('\n');
       numbers.scrollTop=field.scrollTop;
     }
     lines();field.addEventListener('input',lines);
     field.addEventListener('scroll',()=>numbers.scrollTop=field.scrollTop);
     field.addEventListener('keydown',e=>{
       if(field.readOnly||e.isComposing||e.ctrlKey||e.metaKey||e.altKey)return;
       if(e.key!=='Tab'&&e.key!=='Enter'||e.shiftKey)return;
       e.preventDefault();
       const line=field.value.slice(0,field.selectionStart).split('\n').pop();
       const indent=line.match(/^ */)[0]+(line.trimEnd().endsWith(':')?'    ':'');
       field.setRangeText(e.key==='Tab'?'    ':'\n'+indent,field.selectionStart,field.selectionEnd,'end');
       field.dispatchEvent(new Event('input'));
     });
     return {getValue:()=>field.value,setValue:v=>{field.value=v;lines()},
       setOption:(_,v)=>field.readOnly=v,on:(evt,fn)=>{if(evt==='change')field.addEventListener('input',fn)}};
   }
   const cm=remote?portableEditor():CodeMirror.fromTextArea($('code'),{lineNumbers:true,mode:'python',theme:'material-darker',indentUnit:4,lineWrapping:true,dragDrop:false,extraKeys:{Tab:c=>c.replaceSelection('    ')}});
   function save(){
     try{localStorage.setItem(key,JSON.stringify({token,student:$('student').value,code:cm.getValue()}));$('draftState').textContent='草稿已保存'}
     catch{$('draftState').textContent='本机未保存'}
   }
   save();cm.on('change',save);$('student').oninput=save;
   function deny(e){
     e.preventDefault();e.stopImmediatePropagation();$('notice').textContent='请手动输入，禁止复制粘贴和拖放';
   }
   for(const name of ['copy','cut','dragstart','contextmenu'])document.addEventListener(name,e=>{
     if(e.target!==$('student'))deny(e);
   },true);
   for(const name of ['paste','dragover','drop'])$('editor').addEventListener(name,deny,true);
   $('editor').addEventListener('beforeinput',e=>{if(/Paste|Drop|Cut/.test(e.inputType))deny(e)},true);
   $('editor').addEventListener('keydown',e=>{
     if(((e.metaKey||e.ctrlKey)&&['c','x','v','insert'].includes(e.key.toLowerCase()))||(e.shiftKey&&['Insert','Delete'].includes(e.key)))deny(e);
   },true);
   cm.on('beforeChange',(_,c)=>{if(['paste','cut','drag','drop'].includes(c.origin))c.cancel()});
   $('run').onclick=()=>{
     const code=cm.getValue();if(!code.trim()||code.length>8000)return toast('请输入 1 至 8000 个字符。');
     const worker=new Worker('/static/js/lesson_worker.js'+(remote?'?homework=public':''));
     $('run').disabled=true;$('output').textContent='正在本机加载 Python…';
     const end=text=>{clearTimeout(stop);worker.terminate();$('run').disabled=false;$('output').textContent=text};
     const stop=setTimeout(()=>end('试跑超时，检查网络或循环边界。仍可提交评分。'),remote?55000:18000);
     worker.onmessage=({data})=>end(data.error||data.output||'执行完成，未打印内容。');
     worker.onerror=()=>end('内核未启动，仍可提交作业。');
     worker.postMessage({language:'python',isolated:true,code});
   };
   let attempts=0,failures=0,poll;
   const retry=$('retryStatus');
   function schedule(ms){clearTimeout(poll);poll=setTimeout(check,ms)}
   async function check(){
     clearTimeout(poll);retry.hidden=true;
     try{await refresh();failures=0}
     catch{
       retry.hidden=false;
       $('grade').textContent='暂时无法确认状态，草稿已保留。请保持页面打开，网络恢复后重新查询。';
       if(++failures<=5)schedule(Math.min(15000,1500*2**failures));
     }
   }
   retry.onclick=()=>{attempts=failures=0;check()};
   window.addEventListener('online',()=>{if(!retry.hidden)check()});
   function lock(v){cm.setOption('readOnly',v);$('student').disabled=v;$('submit').querySelector('button').disabled=v}
   async function refresh(){
     const d=await api(location.pathname,{token,read:true});
     if(d.status==='new'){
       lock(!!d.closed);$('grade').textContent=d.closed?'作业已截止。':'确认后只可提交一次。';return;
     }
     lock(true);
     $('issues').replaceChildren();explain($('issues'),d);
     $('draftState').textContent='已提交';$('grade').textContent=result(d);
     retry.hidden=d.status!=='pending';
     if(d.status==='grading'){
       if(attempts++<60)schedule(interval(attempts));
       else retry.hidden=false;
     }
   }
   $('submit').onsubmit=async e=>{
     e.preventDefault();
     const code=cm.getValue(),student=$('student').value.trim();
     if(!code.trim()||code.length>8000||!student)return toast('请输入学号和有效代码，最多 8000 字。');
     if(!confirm('以「'+student+'」提交？每个学号和浏览器限交一次。提交后无法修改，代码将交给教师配置的 AI 评分。'))return;
     lock(true);save();$('grade').textContent='正在提交…';
     try{const d=await api(location.pathname,{token,student,code});$('grade').textContent=result(d);await check()}
     catch(err){lock(false);retry.hidden=false;$('grade').textContent=err.message+' 草稿已保留，请先查询提交状态。'}
   };
   lock(true);check();
 }
})();