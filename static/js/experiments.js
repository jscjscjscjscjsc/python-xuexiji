// Parameter controls for the introductory volumes.
function experiment(id,host){
  const config={
    mind:['中间列亮度',0,1,.05,.8],
    orbit:['轨道半径（天文单位）',.5,2,.1,1],
    wave:['频率（Hz）',1,8,1,2]
  }[id];
  if(!config)return;
  const [label,min,max,step,value]=config;
  host.innerHTML='<h3>动手试一试</h3><canvas width="760" height="300"></canvas><label>'+label+'<input type="range" min="'+min+'" max="'+max+'" step="'+step+'" value="'+value+'"><output></output></label><p></p>';
  const c=host.querySelector('canvas').getContext('2d'),slider=host.querySelector('input');
  c.scale(2,2);
  const circle=(x,y,r,color,solid=true)=>{
    c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.strokeStyle=c.fillStyle=color;
    if(solid)c.fill();else c.stroke();
  };
  const text=(s,x,y)=>{c.fillStyle='#d3e9ff';c.font='14px Segoe UI, Microsoft YaHei';c.fillText(s,x,y)};
  function update(){
    let v=+slider.value,info;
    host.querySelector('output').value=v;
    c.clearRect(0,0,380,150);
    if(id==='mind'){
      for(let i=0;i<9;i++){
        c.fillStyle=i%3===1?'rgba(89,210,255,'+v+')':'#1b304d';
        c.fillRect(12+i%3*43,12+Math.floor(i/3)*43,39,39);
      }
      const score=3*v-.4;
      text('得分 = 3 × '+v+' − 0.4',166,57);
      text('z = '+score.toFixed(2),166,89);
      info='保持其他像素为 0，仅调节中间一列。当前得分'+(score>0?'高于':'不高于')+'阈值 0。试着找到判断改变的位置。';
    }else if(id==='orbit'){
      circle(89,75,v*34,'#4499ff',false);circle(89,75,10,'#ffbd63');circle(89+v*34,75,5,'#7de4ff');
      text('圆轨道速度',185,51);text((29.78/Math.sqrt(v)).toFixed(2)+' km/s',185,78);
      text('公转周期约 '+Math.pow(v,1.5).toFixed(2)+' 年',185,105);
      info='保持太阳质量不变，比较不同半径的圆轨道。半径加倍时，公转速度会减半吗？';
    }else{
      c.strokeStyle='#40577b';c.beginPath();c.moveTo(10,72);c.lineTo(370,72);c.stroke();
      c.beginPath();for(let i=0;i<=360;i++)c.lineTo(10+i,72-51*Math.sin(i*v*Math.PI/180));
      c.lineWidth=2;c.strokeStyle='#b19aff';c.stroke();text('0 s',10,146);text('1 s',348,146);
      info='图中是一秒钟的波形，每个周期约 '+(1/v).toFixed(3)+' 秒。频率加倍时，波峰的高度会变化吗？';
    }
    host.querySelector('p').textContent=info;
  }
  slider.oninput=update;update();
}