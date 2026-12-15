'use strict';
// Keep a useful message visible while the model works, including when the kernel never starts.
function immediateReview(code,result,status,lang){
  if(!code.trim())return '代码块为空。请先填入你的答案。';
  const rows=code.split('\n');
  const trace=[...result.matchAll(/(?:File "<(?:exec|stdin|string)>", line |<anonymous>:)(\d+)/g)].at(-1);
  let n=Number(trace?.[1]);
  const missing=result.match(/No module named ['"]([^'"]+)['"]/);
  if(missing&&!n)n=rows.findIndex(l=>l.includes(missing[1]))+1;
  const where=n>0&&n<=rows.length?'第 '+n+' 行「'+rows[n-1].trim().slice(0,100)+'」\n':'';
  if(missing)return where+'当前内核找不到 '+missing[1]+'。请核对模块名。即使导入失败，后续计算逻辑仍可以单独检查。';
  if(lang==='python'&&status!=='ok'){
    const line=rows.findIndex(row=>/^\s*(if|elif|while|for|def|class)\s+[^#:\n]+(?:#.*)?$/.test(row)&&!/[\\(,]$/.test(row.trim()));
    if(line>=0)return '第 '+(line+1)+' 行「'+rows[line].trim().slice(0,110)+'」\n请检查是否缺少行尾冒号 :，并缩进下一行。';
    const zero=rows.findIndex(row=>/[/％%]\s*0(?:\s*$|\s*[),;])/.test(row));
    if(zero>=0)return '第 '+(zero+1)+' 行「'+rows[zero].trim().slice(0,110)+'」\n检查除数是否为零，除法或取余之前需要处理零值。';
  }
  if(status==='error'){
    const hint=[
      [/ZeroDivisionError/,'除数不能为 0。先检查分母取值，并为零值单独处理。'],
      [/NameError|ReferenceError/,'找不到这个名字。核对变量拼写并确认定义它的代码块已经运行。'],
      [/IndexError/,'下标超出范围。请对照列表长度检查最后一次迭代的下标。'],
      [/SyntaxError|IndentationError/,'请核对报错处及上一行的括号、引号、冒号和缩进。'],
      [/TypeError/,'检查参与运算的数据类型，特别是数字和字符串是否混用。'],
      [/no such table/i,'当前数据库中没有这张表。先执行建表语句，检查表名。'],
      [/超时/,'运行超时。先检查循环能否退出，再缩小输入范围。'],
      [/内核|Worker|加载失败/,'运行环境没有启动成功。可以先根据代码审阅答案，无需等环境恢复。']
    ].find(([re])=>re.test(result));
    return where+(hint?.[1]||'检查报错位置附近的输入值、类型和前置条件。')+'\n'+result.trim().split('\n').at(-1).slice(0,230);
  }
  return '请用一组可手算的输入，检查「'+rows.filter(s=>s.trim()).at(-1).trim().slice(0,90)+'」是否得到预期结果。';
}
function labTutor(host,lang,cells,results){
  const target=$('analysis'),task=$('labTask');
  let pending=null,index=-1;
  function clear(message){
    const previous=$('explain'+index);
    if(previous)previous.textContent='AI 讲解';
    pending?.abort();pending=null;index=-1;
    if(host.isConnected)target.textContent=message;
  }
  task.oninput=()=>{if(index>=0)clear('题目已更新，点击 AI 讲解重新检查。')};
  function invalidate(i){
    if(index>=i)clear('代码已修改，点击 AI 讲解可检查最新答案。');
  }
  async function diagnose(i,automatic=false){
    if(!host.isConnected)return;
    const code=cells[i],record=results[i],result=record?.text||'',status=record?.status||'未运行';
    clear('');index=i;
    const heading='第 '+(i+1)+' 个代码块';
    const btn=$('explain'+i);
    if(btn)btn.textContent='AI 讲解';
    const first=immediateReview(code,result,status,lang);
    if(!code.trim()){target.textContent=first;return}
    const ctrl=pending=new AbortController();
    if(btn)btn.textContent='分析中…';
    target.textContent=heading+' · AI 正在检查答案…\n\n本地初查\n'+first;
    if(!automatic&&innerWidth<760)target.scrollIntoView({block:'center'});
    const timer=setTimeout(()=>ctrl.abort(),65000);
    try{
      const payload={language:lang,task:task.value,code:code.length>16000?code.slice(0,8000)+'\n…中间省略…\n'+code.slice(-8000):code,
        status,result,prior:cells.slice(0,i).join('\n').slice(-2000)};
      const response=await fetch('/api/academy/explain',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:ctrl.signal});
      const d=await response.json();
      if(ctrl!==pending||!host.isConnected)return;
      if(!response.ok||typeof d.text!=='string'||!d.text.trim())throw Error(d.error||'模型没有返回有效内容');
      target.textContent=heading+(d.source==='local'?' · 本地诊断\n'+d.reason:' · AI 诊断（非运行结果）')+'\n\n'+d.text.trim();
    }catch(e){
      if(ctrl!==pending||!host.isConnected)return;
      const why=ctrl.signal.aborted?'AI 响应超时':'AI 暂时不可用';
      target.textContent=heading+' · 本地诊断\n'+why+'，可点击 AI 讲解重试。\n\n'+first;
    }finally{
      clearTimeout(timer);
      if(ctrl===pending){
        pending=null;
        if(btn)btn.textContent='重新讲解';
      }
    }
  }
  return {diagnose,invalidate,clear};
}