// One seamless patch of river stones and submerged ribbon plants. Both channels
// store contact shadow below 0.24, exposed material above, and a neutral silt
// value between them. Filter the relief together with the coverage at distance.
export function bakeBed(size,random){
  const pixels=Buffer.alloc(size*size*2,60), tau=2*Math.PI;
  const paint=(x,y,r,channel,shade)=>{
    for(let j=Math.floor(y-r);j<=y+r;j++)for(let i=Math.floor(x-r);i<=x+r;i++){
      const idx=2*(((j+size)%size)*size+(i+size)%size)+channel;
      const s=shade(i-x,j-y);
      if(s>0)pixels[idx]=Math.min(255,60+Math.round(s*195));
      else if(s<0 && pixels[idx]<=60)pixels[idx]=Math.max(0,pixels[idx]+Math.round(60*s));
    }
  };
  // A few large rounded stones, skirts of gravel and isolated pebbles.
  function rock(x,y,r){
    const t=random()*tau,c=Math.cos(t),s=Math.sin(t), squash=.56+.4*random();
    const grey=.45+.52*random(), tilt=random()-.5;
    paint(x,y,1.6*r,0,(dx,dy)=>{
      const u=(dx*c+dy*s)/r,v=(dy*c-dx*s)/(r*squash);
      const a=Math.atan2(v,u);
      const d=Math.hypot(u,v)+.077*Math.sin(3*a+t)+.035*Math.cos(5*a+21*t);
      if(d>1)return -.75*Math.max(0,1-(d-1)*2.1+.18*(dx+dy)/r);
      const top=Math.sqrt(1-d*d);
      const face=.34*top-.36*dy/r-.17*dx/r+.1*tilt*u;
      return grey*(.34+face+.12*random()-.17*Math.max(0,1-top*2))+.06;
    });
  }
  for(let i=0;i<305;i++)rock(size*random(),size*random(),.55+1.7*random());
  for(let i=0;i<23;i++){
    const x=size*random(), y=size*random(), r=4+7*random();
    for(let j=0;j<14;j++){
      const a=random()*tau,l=(.8+2.5*random())*r;
      rock(x+l*Math.cos(a),y+l*Math.sin(a),(.15+.56*random()**2)*r);
    }
    rock(x,y,r);
  }
  // Tapered, curved leaves grow from shared roots. Lay down the occlusion
  // first, then vary each blade's value and fold the two sides along a vein.
  for(let i=0;i<13;i++){
    const x=size*random(),y=size*random(),drift=random()*tau;
    const clumps=1+Math.floor(4*random());
    for(let j=0;j<clumps;j++){
      const px=x+43*(random()-.5),py=y+43*(random()-.5);
      for(let k=0;k<10;k++){
        const a=random()*tau,len=10+14*random(),curl=2.8*(random()-.5);
        const thickness=.68+.91*random(), shade=.44+.53*random();
        for(const shadow of [true,false]){
          for(let h=0;h<=44;h++){
            const t=h/44, bend=a+curl*t;
            const dx=len*t*(Math.cos(bend)+.36*Math.cos(drift));
            const dy=len*t*(Math.sin(bend)+.36*Math.sin(drift));
            const w=(.23+thickness*Math.sin(Math.PI*t)**.7)*(shadow?1.53:1);
            paint(px+dx,py+dy+(shadow?1.5:0),w,1,(u,v)=>{
              const d=Math.hypot(u,v)/w;
              if(d>1)return 0;
              if(shadow)return -.22*(1-d);
              const edge=(u*Math.sin(bend)-v*Math.cos(bend))/w;
              return shade*(.36+.47*t+.16*(1-d)+.21*edge);
            });
          }
        }
      }
    }
  }
  return pixels;
}

// An unwrapped sheet of spray. Red is the time at which a patch of the
// membrane tears open. Green retains narrow bright filaments around the holes.
export function bakeSpray(random){
  const w=256,h=128,mask=Buffer.alloc(w*h*2);
  const peaks=Array.from({length:33},()=>random());
  const holes=Array.from({length:390},()=>[random(),random(),.004+.021*random()**2,.5+random()]);
  const tau=2*Math.PI;
  for(let i=0;i<w;i++){
    const x=i/w, k=x*peaks.length;
    const spike=peaks[Math.floor(k)]*(.5-.5*Math.cos(tau*k))**2;
    const crest=.61+.17*Math.sin(7*tau*x)+.105*Math.cos(13*tau*x)+.29*spike;
    for(let j=0;j<h;j++){
      const y=j/h,idx=(j*w+i)*2;
      const u=x+.005*Math.sin(y*8+x*33)+.002*Math.sin(y*27-x*83);
      const top=crest-y;
      let opening=1;
      for(const [a,b,r,s] of holes){
        const dx=Math.abs(u-a);
        if(dx>.045 && dx<.955)continue;
        const d=Math.hypot(Math.min(dx,1-dx),(y-b)*.33/s)/r;
        opening=Math.min(opening,d-1);
      }
      const cell=Math.min(1,Math.max(0,.47+.52*opening));
      const rim=Math.max(0,1-13*Math.abs(top))+.85*Math.max(0,1-3*Math.abs(opening));
      mask[idx]=Math.round(255*Math.max(0,Math.min(1,cell*.67+.23+random()*.15,top*6+.25)));
      mask[idx+1]=Math.round(255*Math.min(1,.11+.57*random()**3+rim+.21*spike));
    }
  }
  return mask;
}
