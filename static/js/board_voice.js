// One playback clock: only the end of this frame's narration advances the diagram.
window.boardVoice=function({step,index,size,go,stopSilent}){
  const $=id=>document.getElementById(id),button=$('narrate'),rate=$('voice-speed');
  const audio=new Audio(),synth=window.speechSynthesis;
  let generation=0,playing=false,timer,url,aborter,utterance;
  const status=t=>$('voice-state').textContent=t;
  function cleanup(){
    clearTimeout(timer);audio.onended=audio.onerror=null;audio.pause();
    if(url){URL.revokeObjectURL(url);url=null}
    if(utterance){utterance.onend=utterance.onerror=null;synth?.cancel();utterance=null}
  }
  function stop(){
    generation++;aborter?.abort();cleanup();
    if(playing)status('已停止 · 可从本步重听');
    playing=false;button.querySelector('span').textContent='AI 语音讲解';
    button.setAttribute('aria-pressed','false');
  }
  const sentence=s=>String(s.voice||s.description||s.title)
    .replace(/>=/g,'大于等于').replace(/<=/g,'小于等于').replace(/>/g,'大于').replace(/</g,'小于')
    .replace(/=/g,'等于').replace(/\bkey\b/ig,'待插入的数').slice(0,310);
  function load(i){
    const signal=aborter.signal;
    return fetch('/api/teaching-canvas/voice',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({text:sentence(step(i))}),signal:AbortSignal.any([signal,AbortSignal.timeout(9000)])})
      .then(r=>r.ok&&r.headers.get('content-type')?.startsWith('audio/')?r.blob():null).catch(()=>null);
  }
  async function speak(id,ready){
    if(id!==generation)return;
    const i=index(),phrase=sentence(step(i));
    status('准备第 '+(i+1)+' 步…');
    const blob=await (ready||load(i));
    if(id!==generation)return;
    const next=i+1<size()&&blob?load(i+1):null;
    let ended=false,fallback=false;
    function advance(){
      if(id!==generation||ended)return;
      ended=true;cleanup();
      if(i+1===size()){stop();status('讲解完毕');return}
      timer=setTimeout(()=>{if(id===generation){go(i+1);speak(id,next)}},360);
    }
    function silent(){
      if(id!==generation||ended)return;
      clearTimeout(timer);status('语音不可用 · 字幕播放');
      timer=setTimeout(advance,Math.max(2400,phrase.length*220)/Number(rate.value));
    }
    function browser(){
      if(id!==generation||fallback||ended)return;
      fallback=true;cleanup();
      if(!synth||!window.SpeechSynthesisUtterance)return silent();
      const voice=synth.getVoices().find(v=>/^zh/i.test(v.lang)&&v.localService);
      if(!voice)return silent();
      utterance=new SpeechSynthesisUtterance(phrase);utterance.voice=voice;
      utterance.lang='zh-CN';utterance.rate=+rate.value;
      utterance.onend=advance;utterance.onerror=silent;
      status('系统语音 · 第 '+(i+1)+' 步');timer=setTimeout(advance,phrase.length*440+5000);
      synth.speak(utterance);
    }
    if(!blob?.size)return browser();
    audio.onended=advance;audio.onerror=browser;
    url=URL.createObjectURL(blob);audio.src=url;audio.playbackRate=+rate.value;
    timer=setTimeout(browser,phrase.length*620+7500);
    status('本地 AI · 第 '+(i+1)+' 步');
    try{await audio.play()}catch{browser()}
  }
  rate.onchange=()=>{audio.playbackRate=+rate.value};
  button.onclick=()=>{
    if(playing)return stop();
    stopSilent();if(index()===size()-1&&size()>1)go(0);
    aborter=new AbortController();playing=true;button.querySelector('span').textContent='停止讲解';
    button.setAttribute('aria-pressed','true');speak(++generation);
  };
  window.addEventListener('pagehide',stop);
  return {stop};
};