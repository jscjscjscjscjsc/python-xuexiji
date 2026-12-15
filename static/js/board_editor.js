window.boardEditor=function({state,getContent,stop,cache,apply,refresh,requestJSON}){
  const $=id=>document.getElementById(id);
  let worker,timer,version=0;
  const read=()=>state.editor?state.editor.getValue():$('code-editor').value;
  const dirty=()=>read()!==getContent().code;
  function cancel(){
    version++;worker?.terminate();worker=null;clearTimeout(timer);
    $('run-code').disabled=$('sync-code').disabled=false;
  }
  function update(){
    $('restore-code').hidden=!dirty();
    $('code-state').textContent=dirty()?'已修改 · 左图仍是上次演示':'代码可直接编辑';
    $('sync-code').disabled=!read().trim();
    $('run-code').disabled=!read().trim();
  }
  function change(){
    if(state.settingCode)return;
    cancel();stop();
    state.board={...state.board,draftCode:read()};
    if(!dirty())delete state.board.draftCode;
    $('run-result').hidden=true;
    update();cache();refresh();
  }
  if(state.editor)state.editor.on('change',change);
  else $('code-editor').addEventListener('input',change);
  $('restore-code').onclick=()=>{
    if(state.editor)state.editor.setValue(getContent().code);
    else{$('code-editor').value=getContent().code;change()}
  };
  function output(message,bad=false){
    const box=$('run-result');box.hidden=false;box.textContent=message;box.classList.toggle('failed',bad);
  }
  $('run-code').onclick=()=>{
    stop();cancel();
    const id=version,code=read();
    $('run-code').disabled=true;
    output('正在启动本机 Python…');
    function done(text,bad){
      if(id!==version)return;
      cancel();output(text,bad);
    }
    try{
      worker=new Worker('/static/js/lesson_worker.js');
      timer=setTimeout(()=>done('运行超时，已停止。请检查循环条件。',true),25000);
      worker.onmessage=e=>done(e.data.error||'运行结果\n'+e.data.output,Boolean(e.data.error));
      worker.onerror=()=>done('内核启动失败，仍可编辑并按代码构图。',true);
      worker.postMessage({language:'python',code});
    }catch{done('当前浏览器无法启动 Python，仍可按代码构图。',true)}
  };
  function matchExample(code){
    const m=code.match(/print\(\s*(insertion_sort|selection_sort|bubble_sort|quicksort|binary_search)\s*\(\s*(\[[\d,\s+-]+\])\s*(?:,\s*(-?\d+))?\s*\)\s*\)\s*$/);
    if(!m)return;
    const values=TeachingScenes.parseValues(m[2]);
    if(!values)return;
    const scene=AlgorithmStage.detect(m[1])||(m[1]==='quicksort'?'quicksort':'binary');
    const normal=str=>str.trimEnd().replace(/[ \t]+$/gm,'').replace(/, */g,',');
    for(const desc of [false,true]){
      const lesson=TeachingScenes.lesson(scene,{values,target:Number(m[3]),desc});
      if(normal(TeachingScenes.expand(lesson).code)===normal(code))return lesson;
    }
  }
  $('sync-code').onclick=async()=>{
    stop();cancel();
    const id=version,code=read();
    if(code.length>5600||code.split('\n').length>80)return output('单次构图支持 80 行、5600 字以内的 Python 代码。请分段演示。',true);
    const local=matchExample(code);
    if(local){
      apply(local);output('已根据代码中的输入和排序规则重建动画。');return;
    }
    $('sync-code').disabled=true;output('AI 正在根据代码绘制关键步骤…');
    try{
      const data=await requestJSON('/api/teaching-canvas/compose',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({question:'按 current_canvas.code 的实际逻辑重新构图。必须返回 create，scene 为 diagram，原样保留代码，lines 按原始行号。画出数据、指针或几何对象在 3 至 6 个关键步骤中的变化，每步有 art 与 voice。若代码有问题用 reply 说明具体错误。',canvas:{scene:'diagram',code,line_count:code.split('\n').length}})});
      if(id!==version)return;
      if(data.action!=='create'||!data.lesson?.steps?.length)throw Error(data.message||'无法绘制这段代码，请检查代码再试。');
      apply({...data.lesson,code});
      output('已按代码生成 AI 推演图，可点击运行核对实际结果。');
    }catch(e){if(id===version)output(e.message,true)}
    finally{if(id===version)update()}
  };
  return {read,dirty,load(){
    cancel();$('run-result').hidden=true;
    const value=state.board.draftCode??getContent().code??'';
    state.settingCode=true;
    if(read()!==value){
      state.lines=[];
      if(state.editor){state.editor.setValue(value);state.editor.clearHistory()}
      else $('code-editor').value=value;
    }
    state.settingCode=false;state.editor?.refresh();update();
  }};
};
window.drawLessonArt=function(stage,art){
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
  svg.setAttribute('viewBox','0 0 400 240');svg.setAttribute('class','lessonArt');
  const palette={blue:'#6db6ff',mint:'#4be7be',gold:'#ffbe68',white:'#e4f4ff',violet:'#b594ff'};
  for(const [kind,...row] of art){
    const attrs={line:['x1','y1','x2','y2'],rect:['x','y','width','height'],circle:['cx','cy','r'],path:['d'],text:['x','y']}[kind];
    if(!Array.isArray(attrs))continue;
    const el=document.createElementNS(ns,kind),color=palette[row.at(-2)]||palette.blue;
    attrs.forEach((k,i)=>el.setAttribute(k,row[i]));
    el.setAttribute('class',row.at(-1));
    if(kind==='text'){
      el.setAttribute('text-anchor','middle');el.setAttribute('dominant-baseline','middle');
      el.setAttribute('font-size','13');el.setAttribute('fill',color);el.textContent=row[2];
    }else{
      el.setAttribute('fill',['circle','rect'].includes(kind)?color+'35':'none');
      el.setAttribute('stroke',color);el.setAttribute('stroke-width','2');el.setAttribute('pathLength','1');
    }
    svg.append(el);
  }
  stage.append(svg);
};