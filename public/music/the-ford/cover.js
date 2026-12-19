// Static jacket illustration. Keep the brushwork identical across visits.
(() => {
  const canvas = document.querySelector('.cover canvas');
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  let seed = 63721;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const { sin, cos, PI, abs, exp } = Math;
  function wash(y, end, colors) {
    const fill = ctx.createLinearGradient(0, y, 0, end);
    for (const [at, color] of colors) fill.addColorStop(at, color);
    ctx.fillStyle = fill;
    ctx.fillRect(0, y, width, end - y);
  }
  function silhouette(color, ...points) {
    ctx.beginPath();
    for (const [x,y] of points) ctx.lineTo(x,y);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }
  function wisp(x,y,rx,ry,color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x,y,rx,ry,0,0,PI * 2);
    ctx.fill();
  }
  wash(0,710,[[0,'#061519'],[.38,'#16323c'],[.61,'#51666a'],[.78,'#b59475'],[1,'#ffd28a']]);
  const haze = ctx.createRadialGradient(720,606,40,720,606,450);
  haze.addColorStop(0,'#ffdf9abb');
  haze.addColorStop(1,'#fcbe7900');
  ctx.fillStyle = haze;
  ctx.fillRect(0,0,width,710);
  wisp(720,569,104,104,'#ffe4af');
  for (let i = 0; i < 2800; i++) {
    const x = random()*width;
    wisp(x,255+random()*412+40*sin(.008*x),1+random()*124,random()**3*6,'#ffdfa50a');
  }

  // Ink washes recede towards the pass, with broken tree lines along the banks.
  const hills = ['#a2806f','#796965','#475861','#273f49','#142b33','#071a21'];
  hills.forEach((color, layer) => {
    const ridge = [[0,716]];
    const phase = random()*PI*2;
    for (let x = 0; x <= width; x+=2) {
      const slope = abs(x-720)/720;
      const shoulder = slope ** .86;
      const rough = 40*sin(x*.013+phase) + 16*sin(x*.027-layer) + 10*cos(x*.061+phase)
        + 5*sin(.18*x+layer) + random()*6;
      const y = 610+layer*22-(302-layer*9)*shoulder + rough*(.32+shoulder*.84);
      ridge.push([x,y]);
      if (layer >= 3 && random() < .44) {
        const h = (.15+random()**2)*shoulder*(layer-2)*36;
        for (let j = 0; j < 4; j++) {
          const top = y-h+j*h*.21;
          const r = h*(.053+j*.023);
          silhouette(color,[x-r,top+h*.48],[x,top],[x+r,top+h*.46]);
        }
      }
    }
    silhouette(color, ...ridge,[width,716]);
    wash(520,714,[[0,'#edb47a00'],[1,'#ffd89e58']]);
  });
  for (const [x,y,r] of [[472,471,16],[513,451,11],[556,461,8],[960,422,12],[987,405,7]]) {
    silhouette('#17282d',[x-r,y-5],[x-3,y-3],[x,y],[x+r,y-7],[x+1,y+4]);
  }

  wash(700,height,[[0,'#ebc28e'],[.23,'#8d8774'],[.6,'#355363'],[1,'#091d25']]);
  for (let i = 0; i < 9000; i++) {
    const t = random(), y = 700+t*420;
    const x = random()*width;
    const edge = 70+100*t;
    const glint = exp(-(((x-720)/edge)**2))*(1-t*.74);
    wisp(x,y,1+random()*(13+54*t),.3+random()*(t*2+.7),
      random() < glint ? '#ffdd9ba8' : random() > .48 ? '#091e2538' : '#ffdea21b');
  }
  for (const side of [-1,1]) {
    ctx.save();
    if (side === 1) { ctx.translate(width,0); ctx.scale(-1,1); }
    for (const [y,length,color] of [[728,580,'#283a39'],[784,415,'#172b30'],[885,306,'#0c2026'],[1085,435,'#06141a']]) {
      const shore = [[-1,y]];
      for (let x=0; x<length; x+=3) {
        const depth = (1-x/length)**1.2;
        const top = y-depth*(92+13*cos(.053*x)+28*sin(.022*x+side)+random()*10);
        shore.push([x,top]);
        const grass = random()**3*depth*42;
        silhouette(color,[x-2,top+8],[x+grass*.36,top-grass],[x+2,top+8]);
      }
      silhouette(color,...shore,[length,y]);
      for (let j=0; j<65; j++) wisp(random()*length,y+random()*17,random()*50,random()*3,color+'a0');
    }
    ctx.restore();
  }

  ctx.translate(720,0);
  for (let y=951; y<height; y+=3) {
    wisp(sin(y*.19)*6,y,7+random()*22,1.7,'#07181c90');
  }
  for (const r of [40,82,131,184]) {
    ctx.beginPath();
    ctx.ellipse(0,950,r,r*.113,0,0,PI*2);
    ctx.strokeStyle = '#ffdfabb0';
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }
  const ink = '#0a1519';
  silhouette(ink,[-6,413],[6,413],[10,565],[13,627],[10,950],[-10,950],[-13,627],[-10,565]);
  wisp(0,411,11,16,ink);
  for (const side of [-1,1]) {
    ctx.save();
    ctx.scale(side,1);
    silhouette(ink,[0,561],[91,556],[96,554],[96,567],[0,573]);
    silhouette(ink,[10,624],[36,648],[10,640]);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(0,567,33,16,0,0,PI*2);
    ctx.stroke();
    ctx.restore();
  }
  silhouette('#e6bd81',[-13,641],[-10,948],[-6,649]);
  silhouette('#425058',[1,643],[12,644],[9,948]);
  const grain = ctx.getImageData(0,0,width,height);
  for (let i=0; i<grain.data.length; i+=4) {
    const d = (random()+random()-1)*15;
    for (let j=0; j<3; j++) grain.data[i+j] += d;
  }
  ctx.putImageData(grain,0,0);
})();
