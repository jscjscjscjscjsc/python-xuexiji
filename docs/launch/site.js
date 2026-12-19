const $=id=>document.getElementById(id);
const volume=makeVolume($('stage'));
volume.set({id:'python',title:'从 Python 到 Agent 开发',count:36,no:'01'});
$('stage').onclick=()=>volume.open(()=>$('path').scrollIntoView());
const choices=['身份通过 → 签收 3 天 → 符合规则\n下一步　等待本人确认，尚未执行退款。','身份通过 → 签收 10 天 → 超过 7 天\n下一步　交由人工核验特殊情况。','订单归属核验未通过 → 停止\n没有读取或透露他人的订单金额。'];
Array.from($('choices').children).forEach((el,i)=>el.onclick=()=>{
  for(const c of $('choices').children)c.setAttribute('aria-pressed',c===el);
  $('outcome').textContent=choices[i];
  $('outcome').animate([{opacity:0,transform:'translateY(8px)'},{opacity:1,transform:'none'}],{duration:330});
});$('choices').firstChild.click();
const items=[['board','AI 教学画布','观察数字牌如何移动，代码跟随步骤高亮。换一组输入，再看算法怎样处理重复值。'],['lab','代码实验室','分块运行 Python，查看变量。把题目交给导师，让它找出能运行却算错的那一行。'],['shelf','私人书架','从学习目标出发生成新课。第一节完成就能阅读，后续内容继续生成。'],['guide','交互教材','先沿思维导图看概念，再做身旁的小练习，最后用章末题自测。'],['map','3D 知识星图','转动星系，定位想复习的知识点。学过的章节与下一步计划都能追踪。']];
items.forEach(([id,name,detail],i)=>{
 const btn=document.createElement('button');
 btn.innerHTML=name+'<p>'+detail+'</p>';
 btn.onclick=()=>{for(const n of $('features').children)n.setAttribute('aria-pressed',btn===n);
 $('screen').src='./launch/'+id+'.webp';$('screen').alt=name+' · '+detail;$('label').textContent='PyMaster  /  '+name;
 $('screen').animate([{opacity:.4},{opacity:1}],{duration:400})};
 $('features').append(btn);
});$('features').firstChild.click();
// Screen-aligned halftone orbit with damped pointer parallax.
const canvas=$('field'),c=canvas.getContext('2d'),reduced=matchMedia('(prefers-reduced-motion:reduce)').matches;
let x=0,target=0,last=0;
function resize(){canvas.width=canvas.clientWidth;canvas.height=canvas.clientHeight}
resize();addEventListener('resize',resize);$('start').onpointermove=e=>target=(e.clientX/innerWidth-.5)*1.4;
function draw(t){
 if(!reduced)requestAnimationFrame(draw);
 if(document.hidden||scrollY>canvas.height||t-last<33&&!reduced)return;
 x+=(target-x)*(1-Math.exp(-6*(t-last)/1000));last=t;
 const w=canvas.width,h=canvas.height,narrow=w<=900,r=Math.min(w*.266,h*.52)*(narrow?1.93:1);
 c.clearRect(0,0,w,h);
 const cx=w*(narrow?.5:.735),cy=h*(narrow?.70:.51);
 const theta=.28+x*.15+Math.sin(t*.00055)*.13;
 for(let i=-r;i<=r;i+=5){
  for(let j=-r*.66;j<=r*.66;j+=5){
   const u=i/r,v=(j/r+u*theta)*2.9,a=Math.atan2(v,u);
   const dist=Math.hypot(u,v),glow=Math.max(0,1-Math.abs(dist-.845-.05*Math.sin(a*3+t*.0006))/.14);
   if(glow<=0)continue;
   const intensity=glow*(.65+.35*Math.cos(a*4+t*.0015));
   c.fillStyle=v<0?'#66dbff':'#6697ff';c.globalAlpha=.28+.55*intensity;
   c.beginPath();c.arc(cx+i,cy+j,Math.sqrt(intensity)*2.1,0,Math.PI*2);c.fill();
  }
 }
}
requestAnimationFrame(draw);

// Show the version actually served by the latest release links.
fetch('https://api.github.com/repos/jscjscjscjscjsc/python-xuexiji/releases/latest',{cache:'no-store'})
  .then(r=>r.ok?r.json():null).then(release=>{
    if(/^v[0-9]+[.][0-9]+[.][0-9]+$/.test(release?.tag_name||'') && $('releaseVersion'))
      $('releaseVersion').textContent=release.tag_name;
  }).catch(()=>{});
