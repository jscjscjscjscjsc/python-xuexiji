'use strict';
let python,log='';
async function engine(){
  if(python)return python;
  const indexURL=new URL('../vendor/pyodide/',self.location.href).href;
  importScripts(indexURL+'pyodide.js');
  python=await loadPyodide({indexURL,stdout:t=>{if(log.length<30000)log+=t+'\n'},stderr:t=>{if(log.length<30000)log+=t+'\n'}});
  return python;
}
self.onmessage=async({data:{language,code,isolated=false,warm=false}})=>{
  log='';
  try{
    let result,vars={};
    if(language==='javascript'){
      console.log=(...args)=>{if(log.length<30000)log+=args.map(s=>typeof s==='object'?JSON.stringify(s):String(s)).join(' ')+'\n'};
      result=(0,eval)(code);
    }else{
      const py=await engine();
      if(warm){self.postMessage({ready:true});return}
      if(isolated){
        const env=py.runPython('dict()');
        try{
          result=await py.runPythonAsync(code,{globals:env});
          if(result!=null)log+=String(result).slice(0,30000);
          result?.destroy?.();
          self.postMessage({output:log.slice(0,30000)});
        }finally{env.destroy()}
        return;
      }
      if(language==='sql'){
        await py.loadPackage('sqlite3',{messageCallback:()=>{}});
        py.globals.set('_statement',code);
        result=await py.runPythonAsync(`import sqlite3
if '_db' not in globals(): _db=sqlite3.connect(':memory:')
_buf=''
_rows=[]
for _char in _statement+';':
    _buf+=_char
    if _char==';' and sqlite3.complete_statement(_buf):
        _cur=_db.execute(_buf)
        if _cur.description:
            _rows.append('  |  '.join(_col[0] for _col in _cur.description))
            _rows.extend('  |  '.join(map(str,_row)) for _row in _cur.fetchmany(200))
        _buf=''
_db.commit()
print('\\n'.join(_rows) or 'SQL 已执行')`);
      }else{
        if(/\b(import|from)\s+numpy\b/.test(code))await py.loadPackage('numpy',{messageCallback:()=>{}});
        result=await py.runPythonAsync(code);
        vars=JSON.parse(py.runPython(`__import__('json').dumps({k:repr(v)[:150] for k,v in list(globals().items()) if not k.startswith('_') and type(v).__name__ in ('int','float','bool','str','list','dict','tuple','ndarray')})`));
      }
    }
    if(result!=null)log+=String(result).slice(0,30000);
    result?.destroy?.();
    self.postMessage({output:log.slice(0,30000)||'执行完成，无输出',vars});
  }catch(e){self.postMessage({error:(log+String(e)).slice(-4000)})}
};