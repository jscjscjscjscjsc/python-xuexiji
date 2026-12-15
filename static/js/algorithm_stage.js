/* Every frame owns a snapshot. Items keep their identity even if two values match. */
window.AlgorithmStage=(()=>{
  const types={
    insertion:['插入排序','取出一张牌，从右向左找位置，让较大的数依次右移。'],
    bubble:['冒泡排序','比较相邻的两个数，每轮把最大的数送到右侧。'],
    selection:['选择排序','在未排序区找出最小值，把它放到有序区的末尾。']
  };
  const source={
    insertion:'def insertion_sort(a):\n    for i in range(1, len(a)):\n        key = a[i]\n        j = i - 1\n        while j >= 0 and a[j] > key:\n            a[j + 1] = a[j]\n            j -= 1\n        a[j + 1] = key\n    return a',
    bubble:'def bubble_sort(a):\n    for end in range(len(a)-1, 0, -1):\n        for j in range(end):\n            if a[j] > a[j + 1]:\n                a[j], a[j + 1] = a[j + 1], a[j]\n    return a',
    selection:'def selection_sort(a):\n    for i in range(len(a)-1):\n        best = i\n        for j in range(i + 1, len(a)):\n            if a[j] < a[best]:\n                best = j\n        if best != i:\n            a[i], a[best] = a[best], a[i]\n    return a'
  };
  function detect(q){
    return /插入排序|插排|insertion[_\s]*sort/i.test(q)?'insertion':/冒泡|bubble[_\s]*sort/i.test(q)?'bubble':/选择排序|selection[_\s]*sort/i.test(q)?'selection':'';
  }
  function lesson(scene,values,desc=false){
    const [title,subtitle]=types[scene];
    return {scene,title:title+(desc?' · 降序':''),subtitle:desc?'按从大到小排列，观察比较方向和元素位置。':subtitle,values:values||[5,2,4,1,3],desc};
  }
  function build(model){
    const {scene,values,desc}=model,steps=[],a=values.map((value,id)=>({value,id}));
    const n=a.length,reverse=desc?-1:1;
    const code=(desc?source[scene].replace(' > ',' # ').replace(' < ',' > ').replace(' # ',' < '):source[scene])+
      '\n\nprint('+scene+'_sort(['+values.join(', ')+']))';
    let comparisons=0,moves=0,round=0,left=0,right=n,key=null;
    function add(phase,title,description,lines,show={}){
      steps.push({id:scene+'-'+steps.length,phase,title,description,lines,scope:round?'第 '+round+' 轮':'初始状态',
        slots:a.slice(),key,left,right,comparisons,moves,...show});
    }
    function swap(i,j,line){
      const x=a[i],y=a[j];[a[i],a[j]]=[y,x];moves++;
      add('move','交换位置',x.value+' 和 '+y.value+' 交换位置。',[line],{pair:[i,j],swap:true});
    }
    if(scene==='insertion'){
      left=1;
      add('start','从第一张牌开始','第一张牌 '+a[0].value+' 自成有序区。'+(n>1?'接下来，把右边的牌逐张插进去。':'只有一个数，已经有序。'),[1,2]);
      for(let i=1;i<n;i++){
        round=i;key=a[i];a[i]=null;let j=i-1;
        add('lift','取出 '+key.value,'暂存 '+key.value+'，下标 '+i+' 留出一个空位。先看左邻的 '+a[j].value+'。',[2,3,4],{lift:i,focus:j});
        while(j>=0){
          const v=a[j].value,shift=(v-key.value)*reverse>0;
          comparisons++;
          add('compare',v+' '+(v===key.value?'=':v>key.value?'>':'<')+' '+key.value,
            v+(v===key.value?' 和 '+key.value+' 相等，保留它们原来的先后顺序。':(v>key.value?' 大于 ':' 小于 ')+key.value+(shift?'，需要往右挪一格。':'，在它右边插入就可以了。')),[5],{focus:j,compare:true});
          if(!shift)break;
          a[j+1]=a[j];a[j]=null;moves++;
          add('move','把 '+v+' 向右移一格','把 '+v+' 从下标 '+j+' 移到 '+(j+1)+'。空位向左移了一格。',[6,7],{from:j,to:j+1});
          j--;
        }
        const k=j+1;a[k]=key;key=null;left=i+1;
        add('place','插入 '+a[k].value,(j<0?'已经到达最左端。':'')+'把 '+a[k].value+' 放进下标 '+k+' 的空位。现在前 '+left+' 张牌已经排好。',[8],{place:k});
      }
    }else{
      add('start','观察原始顺序',model.subtitle,[1]);
      for(let i=0;i<n-1;i++){
        round=i+1;
        if(scene==='bubble'){
          for(let j=0;j<n-i-1;j++){
            comparisons++;
            const shift=(a[j].value-a[j+1].value)*reverse>0;
            add('compare','比较相邻元素','比较 '+a[j].value+' 和 '+a[j+1].value+(shift?'，它们的顺序需要交换。':'，保持原来的顺序。'),[3,4],{pair:[j,j+1]});
            if(shift)swap(j,j+1,5);
          }
          right=n-1-i;add('place','右侧归位',a[right].value+' 到达最终位置。下一轮不再比较它。',[2],{place:right});
        }else{
          let best=i;
          for(let j=i+1;j<n;j++){
            comparisons++;
            const old=best;if((a[j].value-a[best].value)*reverse<0)best=j;
            add('compare','寻找'+(desc?'最大':'最小')+'值','比较 '+a[old].value+' 和 '+a[j].value+'，目前选中 '+a[best].value+'。',old===best?[4,5]:[4,5,6],{pair:[old,j],focus:best});
          }
          if(i!==best)swap(i,best,8);
          left=i+1;add('place','左侧归位',a[i].value+' 归位，有序区向右扩展一格。',[7],{place:i});
        }
      }
    }
    left=n;
    add('done','排序完成','共比较 '+comparisons+' 次，'+(scene==='insertion'?'右移':'交换')+' '+moves+' 次。'+(scene==='insertion'?'只有严格'+(desc?'小于':'大于')+'才移动，所以相等的牌保持原有顺序。':'现在每个元素都在最终位置。'),[scene==='bubble'?6:9],{scope:'完成'});
    return {code,steps};
  }
  function draw(stage,s,scene){
    const count=s.slots.length,w=Math.max(580,62*count+32),gap=Math.min(100,(w-30)/count),x=i=>w/2+(i-(count-1)/2)*gap;
    const size=gap-10,y=141,mid=w/2,hole=s.slots.indexOf(null);
    const blue='#77bcff',mint='#53e3cb',gold='#ffc466',dim='#8ca7c9';
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 '+w+' 270');svg.setAttribute('class','algorithm');svg.setAttribute('role','img');svg.setAttribute('aria-label',s.title+'。'+s.description);
    const rect=(px,py,width,height,color,r=10,extra='')=>'<rect x="'+px+'" y="'+py+'" width="'+width+'" height="'+height+'" rx="'+r+'" fill="'+color+'" '+extra+'/>';
    const text=(px,py,value,color=dim,fs=15)=>'<text x="'+px+'" y="'+py+'" fill="'+color+'" text-anchor="middle" font-size="'+fs+'">'+value+'</text>';
    const path=(d,color)=>'<path d="'+d+'" fill="none" stroke="'+color+'" stroke-width="2.5" stroke-linecap="round" marker-end="url(#tip)"/>';
    const items=s.slots.filter(Boolean).concat(s.key?[s.key]:[]);
    const max=Math.max(...items.map(o=>o.value)),min=Math.min(...items.map(o=>o.value));
    function card(obj,px,py,c,dx=0,dy=0){
      const high=5+((obj.value-min)/(max-min||1))*26;
      const repeated=items.filter(o=>o.value===obj.value).length>1;
      return '<g transform="translate('+px+' '+py+')"><g class="shiftCard" style="--dx:'+dx+'px;--dy:'+dy+'px">'+
        rect(-size/2,-33,size,66,'#0e2344',9,'stroke="'+c+'" stroke-width="1.7"')+
        rect(-size/2+3,30-high,size-6,high,c+'35',6)+text(0,6,obj.value,c,Math.min(26,size*1.45/String(obj.value).length))+
        (repeated?text(0,-16,'#'+(obj.id+1),dim,10):'')+'</g></g>';
    }
    let html='<defs><marker id="tip" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto-start-reverse"><path d="M0 0L6 3L0 6Z" fill="'+gold+'"/></marker></defs>';
    for(let i=0;i<count;i++){
      const obj=s.slots[i],sorted=i<s.left||i>=s.right,hot=s.focus===i||s.pair?.includes(i)||s.to===i;
      if(sorted)html+=rect(x(i)-gap/2,97,gap,115,'#36e7c612',0);
      html+=text(x(i),198,i,dim,14);
      if(!obj)html+=rect(x(i)-size/2,y-33,size,66,'#ffc46608',9,'stroke="'+gold+'" stroke-dasharray="5 5"')+text(x(i),146,'空位',gold,13);
      else html+=card(obj,x(i),y,hot?gold:sorted?mint:blue,s.to===i?x(s.from)-x(i):s.swap&&hot?x(s.pair.find(k=>k!==i))-x(i):0,s.place===i&&scene==='insertion'?-91:0);
    }
    if(s.key){
      html+=card(s.key,x(hole),47,gold,s.to!=null?gap:0,s.lift!=null?94:0);
      html+=text(x(hole)+(x(hole)>mid?-1:1)*(size/2+41),27,'key 暂存',gold,14);
      if(s.compare)html+=path('M '+x(s.focus)+' 100 V 48 H '+(x(hole)-size/2-6),gold);
      if(s.to!=null)html+=path('M '+x(s.from)+' 138 Q '+(x(s.from)+gap/2)+' 55 '+x(s.to)+' 101',gold);
    }else if(s.pair){
      const [a,b]=s.pair;
      html+=path('M '+x(a)+' 100 V 62 H '+x(b)+' V 100',gold)+text((x(a)+x(b))/2,43,s.swap?'交换':'比较',gold,17);
    }else if(s.place!=null)html+=path('M '+x(s.place)+' 32 V 95',gold);
    else html+=text(mid,60,s.phase==='done'?'✓   全部有序':'原始顺序',mint,19);
    const start=s.right<count&&s.left<count?s.right:0,end=start?count:s.left;
    if(end>start){
      const l=x(start)-size/2,r=x(end-1)+size/2;
      html+='<path d="M'+l+' 215v7H'+r+'v-7" stroke="'+mint+'" stroke-width="2" fill="none"/>'+text((l+r)/2,246,'有序区',mint,15);
    }
    svg.innerHTML=html;
    const scroll=document.createElement('div');scroll.className='algoScroll';scroll.append(svg);stage.append(scroll);
    svg.style.minWidth=Math.max(310,count*46)+'px';
    const idx=hole>=0?hole:s.place??s.focus??s.pair?.[0];
    if(idx!=null)scroll.scrollLeft=x(idx)/w*svg.clientWidth-scroll.clientWidth/2;
    const info=document.createElement('div');info.className='algoStats';
    info.innerHTML='<span>比较 <b>'+s.comparisons+'</b> 次</span><span>'+(scene==='insertion'?'右移':'交换')+' <b>'+s.moves+'</b> 次</span><span>有序 <b>'+Math.max(s.left,count-s.right)+'</b> / '+count+'</span>';
    stage.append(info);
  }
  return {types,detect,lesson,build,draw};
})();