'use strict';
const labKey=key+':notebook';
const samples={
  python:['scores = [85, 92, 78, 96]\nprint("成绩", scores)','average = sum(scores) / len(scores)\nprint(f"平均分 {average:.2f}")'],
  sql:['CREATE TABLE IF NOT EXISTS marks (name TEXT, score INT);\nINSERT INTO marks VALUES ("Lin",90),("Chen",82);','SELECT * FROM marks ORDER BY score DESC;'],
  javascript:['var scores = [85,92,78,96];\nconsole.log(scores);','console.log(Math.max(...scores));'],
  html:['<style>body{background:#0e1b32;color:#89d9ff;font:22px system-ui;padding:20px}</style>\n<h1>PyMaster</h1>\n<button onclick="this.textContent=Date.now()">显示时间</button>']
};
let labData=JSON.parse(localStorage.getItem(labKey)||'null')||{lang:'python',cells:{},results:{}};
let currentTutor,editorReady,editors=[],kernel,runCount=0,running=false,cancelRun;
function saveLab(){try{localStorage.setItem(labKey,JSON.stringify(labData))}catch{notice('本机存储空间不足，请导出文件。')}}
function queueLab(p){
  const lang=samples[p.language]?p.language:'python';
  labData.lang=lang;
  const content=p.example.replace(/^\s*```\w*\s*|\s*```\s*$/g,'');
  const code=samples[p.language]?content:content.split('\n').map(t=>'# '+t).join('\n');
  const cells=labData.cells[lang]??=[];
  if(!cells.includes(code))cells.push(code);
  labData.task=(p.title+' · '+(p.practice||p.question||'')).slice(0,900);
  saveLab();resetKernel();
}
function resetKernel(){
  cancelRun?.();kernel?.terminate();kernel=null;runCount=0;
  if($('kernel'))$('kernel').textContent='内核待启动';
  if($('vars'))$('vars').textContent='运行 Python 后查看变量。';
}
function releaseLab(){
  currentTutor?.clear("");resetKernel();editors.forEach(el=>el?.dispose());editors=[];
}
function loadEditor(){
  if(editorReady)return editorReady;
  editorReady=new Promise(resolve=>{
    if(innerWidth<760){
      const script=document.createElement('script');script.src='/static/vendor/codemirror/lib/codemirror.min.js';
      script.onload=()=>{const lang=document.createElement('script');lang.src='/static/vendor/codemirror/mode/python/python.min.js';lang.onload=lang.onerror=()=>resolve('lite');document.head.append(lang)};
      script.onerror=()=>resolve('plain');document.head.append(script);return;
    }
    const s=document.createElement('script');s.src='/static/vendor/monaco-editor/min/vs/loader.js';
    s.onload=()=>{window.require.config({paths:{vs:location.origin+'/static/vendor/monaco-editor/min/vs'}});window.require(['vs/editor/editor.main'],()=>resolve('monaco'),()=>resolve('plain'))};
    s.onerror=()=>resolve('plain');document.head.append(s);
  });
  return editorReady;
}
function execute(lang,code){
  return new Promise((resolve)=>{
    kernel??=new Worker('/static/js/lesson_worker.js');
    const finish=result=>{clearTimeout(timeout);cancelRun=null;resolve(result)};
    cancelRun=()=>finish({cancelled:true,error:'已停止，内核已重置。'});
    const timeout=setTimeout(()=>{finish({error:'执行超时，内核已重置。'});resetKernel()},30000);
    kernel.onmessage=e=>finish(e.data);
    kernel.onerror=()=>{finish({error:'内核运行失败，请重新启动。'});resetKernel()};
    kernel.postMessage({language:lang,code});
  });
}
async function mountLab(){
  releaseLab();
  const lang=labData.lang,cells=labData.cells[lang]??=[...samples[lang]];
  const results={};
  view('CODE LAB &nbsp; / &nbsp; NOTEBOOK','实验室','<div class="labTools"><select id="language" aria-label="语言">'+Object.keys(samples).map(l=>'<option '+(l===lang?'selected':'')+' value="'+l+'">'+({python:'Python',javascript:'JavaScript',sql:'SQL · SQLite',html:'HTML / CSS / JS'})[l]+'</option>').join('')+'</select><button id="plusCell">＋ 代码块</button><button id="runAll">▷ 全部运行</button><button id="stopLab">停止并重置</button><small id="kernel">内核待启动</small></div><div class="labGrid"><section id="cells"></section><section class="sheet sideLab"><h3>变量</h3><div id="vars">运行 Python 后查看变量。</div><h3>'+icon('spark')+' AI 编程导师</h3><textarea id="labTask" maxlength="900" aria-label="题目要求或预期结果" placeholder="题目要求或预期结果（可选）"></textarea><p id="analysis" role="status">无需先运行，点击 AI 讲解就能检查答案。运行失败会自动分析。填写题目后，运行成功也会自动检查答案。</p><small>诊断时会将题目、当前代码、相关前置代码和结果发给已配置的模型。</small></section></div>','<button id="download">导出代码</button>'+(lang==='python'?'<button id="ipynb" class="primary">导出 .ipynb</button>':''));
  const host=$('cells');
  const tutor=currentTutor=labTutor(host,lang,cells,results);
  const task=$('labTask');task.value=labData.tasks?.[lang]||'';
  if(labData.task){task.value=labData.task;delete labData.task;(labData.tasks??={})[lang]=task.value;saveLab()}
  task.addEventListener('input',()=>{(labData.tasks??={})[lang]=task.value;saveLab()});
  const versions=cells.map(()=>0);
  function fail(i,msg){
    const area=$('out'+i);
    area.textContent=msg;area.classList.add('bad');
    $('kernel').textContent='运行出错';
    results[i]={status:'error',text:msg.slice(-5000)};
    const link=document.createElement('button');link.textContent='查看导师诊断 ↓';
    link.className='smallBtn';link.onclick=()=>$('analysis').scrollIntoView({block:'center'});
    area.append(link);
    tutor.diagnose(i,true);
    return false;
  }
  async function run(i,batch=false){
    if(running||host!==$('cells'))return false;
    running=true;
    const revision=versions[i]||0;
    const unchanged=()=>host===$('cells')&&revision===(versions[i]||0);
    tutor.invalidate(i);
    delete results[i];
    const area=$('out'+i),label=$('counter'+i);
    $('kernel').textContent='正在运行…';area.textContent='正在运行…';area.classList.remove('bad');
    try{
      if(lang==='html'){
        const frame=document.createElement('iframe');frame.setAttribute('sandbox','allow-scripts');frame.title='网页预览';const token=Math.random().toString(36).slice(2);
        const monitor='<script>addEventListener("error",e=>parent.postMessage({token:"'+token+'",error:String(e.message||"页面脚本错误")},"*"));addEventListener("unhandledrejection",e=>parent.postMessage({token:"'+token+'",error:String(e.reason)},"*"))<\/script>';
        const listener=e=>{
          if(e.source!==frame.contentWindow||e.data?.token!==token||!unchanged()||!frame.isConnected)return;
          window.removeEventListener('message',listener);fail(i,String(e.data.error));
        };
        window.addEventListener('message',listener);
        setTimeout(()=>window.removeEventListener('message',listener),30000);
        frame.srcdoc=monitor+cells[i];area.replaceChildren(frame);
        results[i]={text:'已创建独立预览，页面效果未判定',status:'预览'};
      }else{
        const r=await execute(lang,cells[i]);
        if(!unchanged()){if(host.isConnected)$('kernel').textContent='代码已修改，请重新运行';return false}
        if(r.cancelled){area.textContent=r.error;return false}
        if(r.error)return fail(i,r.error);
        const msg=String(r.output||'执行完成，无输出');
        area.textContent=msg;
        results[i]={status:'ok',text:msg.slice(-5000)};
        if(r.vars)$('vars').innerHTML=Object.entries(r.vars).map(([k,v])=>'<div><b>'+esc(k)+'</b> '+esc(v)+'</div>').join('')||'没有变量';
      }
      label.textContent='In ['+(++runCount)+']';$('kernel').textContent='真实运行 · '+lang;
      if(task.value.trim()&&(!batch||i===cells.length-1))tutor.diagnose(i,true);
      return true;
    }catch(error){
      if(unchanged())return fail(i,'运行内核异常：'+error.message);
      return false;
    }finally{running=false}
  }
  async function add(i){
    const el=document.createElement('div');el.className='cell';
    el.innerHTML='<div class="line"><small id="counter'+i+'">In [ ]</small><button id="run'+i+'">▷ 运行</button></div><div class="codeHost"></div><textarea aria-label="代码块 '+(i+1)+'" spellcheck="false"></textarea><div class="line"><small>Shift + Enter</small><button id="explain'+i+'">AI 讲解</button></div><pre id="out'+i+'"></pre>';
    host.append(el);
    const ta=el.querySelector('textarea'),box=el.querySelector('.codeHost');
    ta.value=cells[i];
    const changed=str=>{
      cells[i]=str;tutor.invalidate(i);
      for(let j=i;j<cells.length;j++){
        versions[j]=(versions[j]||0)+1;delete results[j];
        if($('out'+j))$('out'+j).textContent='';
        if($('counter'+j))$('counter'+j).textContent='In [ ]';
      }
      saveLab();
    };
    ta.oninput=()=>changed(ta.value);
    ta.onkeydown=e=>{if(e.key==='Enter'&&e.shiftKey){e.preventDefault();run(i)}};
    bind('run'+i,()=>run(i));
    bind('explain'+i,()=>tutor.diagnose(i));
    const mode=await loadEditor();if(!host.isConnected)return;
    if(mode==='monaco'){
      ta.hidden=true;
      monaco.editor.defineTheme('pymaster',{base:'vs-dark',inherit:true,rules:[],colors:{'editor.background':'#060f20','editorLineNumber.foreground':'#6e88ac','editor.lineHighlightBackground':'#0a1a30'}});
      box.style.height=Math.min(460,Math.max(114,(cells[i].split('\n').length+2)*23))+'px';
      const ed=window.monaco.editor.create(box,{language:lang,value:cells[i],theme:'pymaster',automaticLayout:true,fontSize:15,lineHeight:23,minimap:{enabled:false},scrollBeyondLastLine:false,wordWrap:'on',padding:{top:12},tabSize:4});
      ed.addCommand(monaco.KeyMod.Shift|monaco.KeyCode.Enter,()=>run(i));
      ed.onDidChangeModelContent(()=>changed(ed.getValue()));editors[i]=ed;
    }else if(mode==='lite'){
      const cm=CodeMirror.fromTextArea(ta,{mode:lang==='python'?'python':null,lineNumbers:true,lineWrapping:true,theme:'material-darker',extraKeys:{'Shift-Enter':()=>run(i)}});
      cm.on('change',()=>changed(cm.getValue()));editors[i]={dispose:()=>cm.toTextArea()};
    }
  }
  cells.forEach((_,i)=>add(i));
  bind('plusCell',()=>{cells.push('');saveLab();add(cells.length-1);host.lastChild.scrollIntoView({block:'center'})});
  bind('stopLab',()=>{resetKernel();$('kernel').textContent='已重置，可直接点击 AI 讲解'});
  bind('runAll',async()=>{if(running)return;resetKernel();for(let i=0;i<cells.length;i++)if(!await run(i,true))break});
  $('language').onchange=e=>{labData.lang=e.target.value;saveLab();mountLab()};
  function download(name,text){
    const a=document.createElement('a');a.download=name;a.href=URL.createObjectURL(new Blob([text],{type:'text/plain'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  }
  bind('download',()=>download('PyMaster.'+({python:'py',javascript:'js',sql:'sql',html:'html'})[lang],cells.join('\n\n')));
  bind('ipynb',()=>download('PyMaster.ipynb',JSON.stringify({nbformat:4,nbformat_minor:4,metadata:{kernelspec:{name:'python3',display_name:'Python 3',language:'python'}},cells:cells.map(source=>({cell_type:'code',source,metadata:{},outputs:[],execution_count:null}))},null,2)));
}