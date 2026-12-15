// Hardcover geometry, procedurally printed jackets and page edges.
window.makeVolume = function(host) {
  const T=window.THREE, reduced=matchMedia('(prefers-reduced-motion: reduce)');
  function paper(w,h){
    const canvas=document.createElement('canvas');
    canvas.width=w; canvas.height=h;
    return canvas.getContext('2d');
  }
  function jacket(book,spine=false){
    const c=paper(900,1200),python=book.id==='python',accent=book.accent||'#54dfff';
    const g=c.createLinearGradient(0,0,900,1200);
    g.addColorStop(0,python?'#194486':'#263553');g.addColorStop(.44,'#071935');g.addColorStop(1,'#06122b');
    c.fillStyle=g;c.fillRect(0,0,900,1200);
    for(let i=0;i<90000;i++){
      c.fillStyle=i%2?'#ffffff0a':'#0000001a';
      c.fillRect(Math.random()*900,Math.random()*1200,2,3);
    }
    c.strokeStyle=accent;c.lineWidth=2;
    const text=(s,x,y,size,color='white',weight=600)=>{
      c.fillStyle=color;c.font=weight+' '+size+'px Arial, Microsoft YaHei, sans-serif';c.fillText(s,x,y,755);
    };
    if(spine){
      c.scale(6,1);c.translate(70,66);c.rotate(Math.PI/2);
      text(book.title,0,16,55);text('PYMASTER',815,10,34,accent);
      return c.canvas;
    }
    const glow=c.createRadialGradient(475,732,4,475,732,509);
    glow.addColorStop(0,accent+'85');glow.addColorStop(.48,accent+'28');glow.addColorStop(1,accent+'00');
    c.fillStyle=glow;c.fillRect(0,0,900,1200);
    c.save();c.translate(476,718);
    for(let j=0;j<56;j++){
      c.beginPath();c.ellipse(0,0,415+j*3,135+j*2,-.73+j*.009,0,Math.PI*2);
      c.globalAlpha=j%9===0?.88:.18;c.lineWidth=j%9===0?2:1;c.stroke();
    }
    c.globalAlpha=1;c.fillStyle='white';
    for(let j=0;j<420;j++){
      const a=Math.random()*6.28,r=208+Math.random()*340;
      c.beginPath();c.arc(r*Math.cos(a),r*Math.sin(a)*.68,j%31===0?5:1.4,0,Math.PI*2);c.fill();
    }
    c.shadowColor=accent;c.shadowBlur=35;
    if(python){
      c.scale(3.56,3.56);
      for(const [start,end] of [['#a1f1ff','#1676ec'],['#ffaf23','#fff59a']]){
        let ink=c.createLinearGradient(-20,-58,8,16);
        ink.addColorStop(0,start);ink.addColorStop(1,end);c.fillStyle=ink;
        let snake=new Path2D('M-27 -31 V-43 Q-27 -56 0 -56 Q27 -56 27 -43 V-14 Q27 -2 14 -2 H-13 Q-30 -2 -30 15 V26 H-42 Q-56 26 -56 0 Q-56 -27 -42 -27 H0 V-31 Z');
        for(let k=6;k>=0;k--){c.save();c.translate(0,k);c.strokeStyle='#082859';c.lineWidth=.9;c.stroke(snake);c.fill(snake);c.shadowBlur=0;c.restore()}
        c.fillStyle='#0b264b';c.beginPath();c.arc(-15,-43,4,0,7);c.fill();c.rotate(Math.PI);
      }
    }else{
      for(let i=0;i<36;i++){c.rotate(.0873);c.beginPath();c.ellipse(0,0,199,89,0,0,Math.PI*2);c.stroke()}
      c.fillStyle='white';c.beginPath();c.arc(0,0,26,0,7);c.fill();
    }
    c.restore();
    text('P Y M A S T E R     /     '+(python?'C O R E':'S T U D I O'),85,97,26,accent);
    if(python){text('从 Python 到',76,242,108);text('Agent 开发',76,375,126,'#dbefff',500)}
    else {const s=[...book.title];text(s.slice(0,9).join(''),76,245,85);text(s.slice(9,19).join(''),76,344,74)}
    text(book.count+'   /   '+(python?'CHAPTERS':'LESSONS'),86,1134,28);
    text('VOL. '+book.no,689,1134,27,accent);
    const fold=c.createLinearGradient(0,0,68,0);
    ['#ffffff66','#04091911','#01061499','#ffffff30','#ffffff00'].forEach((a,i)=>fold.addColorStop(i/4,a));
    c.fillStyle=fold;c.fillRect(0,0,68,1200);
    return c.canvas;
  }
  let renderer;
  try {renderer=new T.WebGLRenderer({alpha:true,antialias:true,powerPreference:'low-power'})}
  catch {
    return {set(b){const c=jacket(b);c.className='fallback';host.replaceChildren(c)},open(fn){fn()}};
  }
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(32,1,.1,40);
  camera.position.z=8;
  renderer.setPixelRatio(Math.min(2,devicePixelRatio));host.append(renderer.domElement);
  const group=new T.Group(),hinge=new T.Group();
  scene.add(group);group.add(hinge);hinge.position.set(-1.17,0,.218);
  function box(parent,d,pos,material){
    let mesh=new T.Mesh(new T.BoxGeometry(...d),material);
    parent.add(mesh);mesh.position.set(...pos);return mesh;
  }
  const mat=color=>new T.MeshPhongMaterial({color,shininess:28,specular:0x1b2638});
  const navy=mat(0x14274c),white=mat(0xf6f9ff),cover=mat(0xffffff),spine=mat(0xffffff);
  const edges=paper(256,256);
  for(let i=0;i<256;i++){let k=154+Math.random()*99;edges.fillStyle='rgb('+k+','+k+','+(k+6)+')';edges.fillRect(i,0,1,256)}
  const side=mat(0xffffff);side.map=new T.CanvasTexture(edges.canvas);
  const bottom=mat(0xffffff);bottom.map=side.map.clone();bottom.map.center.set(.5,.5);bottom.map.rotation=Math.PI/2;bottom.map.needsUpdate=true;
  box(group,[2.29,3.05,.372],[0,0,0],[side,side,bottom,bottom,white,white]);
  box(group,[2.36,3.15,.065],[0,0,-.218],navy);
  box(group,[.08,3.15,.499],[-1.164,0,0],[navy,spine,navy,navy,navy,navy]);
  box(hinge,[2.36,3.15,.065],[1.17,0,0],[navy,navy,navy,navy,cover,white]);
  scene.add(new T.AmbientLight(0xbcdcff,1.02));
  const light=new T.DirectionalLight(0xffffff,.86);light.position.set(-4,5,6);scene.add(light);
  const rim=new T.DirectionalLight(0x75caff,1.35);rim.position.set(3,1,-2);scene.add(rim);
  let x=0,y=0,drag=null,moved=false,spin=0,opening=0,callback,last=0,visible=true;
  host.onpointerdown=e=>{moved=false;drag=e.clientX;host.setPointerCapture(e.pointerId)};
  host.onpointermove=e=>{
    const r=host.getBoundingClientRect();
    x=(e.clientX-r.left)/r.width-.5;y=(e.clientY-r.top)/r.height-.5;
    if(drag!=null){spin=(e.clientX-drag)*.012;moved||=Math.abs(spin)>.08}
  };
  host.onpointerup=host.onpointercancel=()=>{drag=null};
  host.onpointerleave=()=>{x=y=0};
  host.addEventListener('click',e=>{if(moved && e.detail)e.stopImmediatePropagation()});
  function render(t){
    requestAnimationFrame(render);
    if(!opening && (!visible || document.querySelector('dialog[open]') || t-last<(reduced.matches?180:40)))return;
    last=t;
    if(drag==null)spin*=.88;
    let time=reduced.matches?0:t*.001;
    group.rotation.set(-.115+y*.37,.43+x*.8+spin+.044*Math.sin(time),-.19+.02*Math.cos(time));
    group.position.y=.05*Math.sin(time*1.45);
    if(opening){
      let k=Math.min(1,(t-opening)/510);
      hinge.rotation.y=-k*k*2.45;
      if(k>=1){opening=0;callback()}
    }else hinge.rotation.y=0;
    renderer.render(scene,camera);
  }
  new ResizeObserver(()=>{
    let w=host.clientWidth,h=host.clientHeight;
    if(!w||!h)return;
    renderer.setSize(w,h);camera.aspect=w/h;camera.position.z=7.7*Math.max(1,.86/camera.aspect);camera.updateProjectionMatrix();
  }).observe(host);
  new IntersectionObserver(([e])=>visible=e.isIntersecting).observe(host);
  requestAnimationFrame(render);
  return {set(b){
    for(const m of [cover,spine]){
      m.map?.dispose();m.map=new T.CanvasTexture(jacket(b,m===spine));m.map.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());m.needsUpdate=true;
    }
    spin=reduced.matches?0:-.76;
  },open(fn){if(reduced.matches)return fn();opening=performance.now();callback=fn}};
}