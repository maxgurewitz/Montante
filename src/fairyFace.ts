import * as T from "three";

// Both expressions share the same sculpt and projection. Paint in hundredths
// of the head height so the curves line up with the lids, cheekbones and lips.
export function fairyFace() {
  const canvas=document.createElement("canvas");
  canvas.width=1024; canvas.height=512;
  const c=canvas.getContext("2d")!;
  c.scale(5.12,5.12);
  function fill(path:string,paint:string|CanvasGradient) {
    c.fillStyle=paint;
    c.fill(new Path2D(path));
  }
  function spot(x:number,y:number,w:number,h:number,paint:string|CanvasGradient) {
    c.fillStyle=paint;c.beginPath();c.ellipse(x,y,w,h,0,0,Math.PI*2);c.fill();
  }
  function wash(x:number,y:number,w:number,h:number,color:string) {
    c.save();c.translate(x,y);c.scale(w,h);
    const g=c.createRadialGradient(0,0,0,0,0,1);
    g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+"00");
    spot(0,0,1,1,g);c.restore();
  }
  function eye(blink:boolean,side:number) {
    wash(67,49,16,11,"#9a41465c");
    wash(66,55,14,5,"#fff4da90");
    fill("M56 39.6 Q63 35 69 36 Q75 36.3 79 40 Q73 37.5 69 37.7 Q66 37.7 58 40.5 Q56 41 56 39.6","#59302b");
    fill("M57 40 Q65 35.5 71 36.4 Q66 34.7 57 39.5","#7b4331");
    if(blink){
      fill("M56 52 Q65 56 77 49 Q68 58 56 52","#47242a");
      return;
    }
    const lid="M56 51 Q63 40 76.7 48 Q70.7 59.4 56 51";
    const white=c.createLinearGradient(67,45,67,55);
    white.addColorStop(0,"#a8777c");white.addColorStop(.5,"#ffede1");white.addColorStop(1,"#fff6eb");
    fill(lid,white);
    c.save();c.clip(new Path2D(lid));
    const iris=c.createLinearGradient(65,46,65,54);
    iris.addColorStop(0,"#0d2236");iris.addColorStop(.53,"#20637a");iris.addColorStop(1,"#70d8c4");
    spot(65.3,49.1,5.6,5.9,"#142133");
    spot(65.3,49.1,4.95,5.16,iris);
    spot(65.3,48.7,3.17,3.7,"#100f1b");
    spot(65.3-1.8*side,47.9,1.36,1.32,"#fffef9");
    spot(65.3+2.6*side,51.6,.63,.7,"#dbfaff");
    c.restore();
    fill("M55.6 51.6 Q62 40.3 74 46.3 Q77 47.7 80 44.7 L77.4 48 L79.6 47.8 Q75.6 49.5 73 52 Q74.1 50.3 74.4 48.8 Q64.2 42.4 55.6 51.6","#301b21");
    fill("M58.3 45.4 Q66 39.2 74.7 44.4 Q66.8 40.6 58.3 45.4","#913f405e");
    fill("M58 52 Q67 56.8 73 51.7 Q67 57.8 58 52","#91443d");
  }

  for(const blink of [false,true]){
    c.save();
    if(blink)c.translate(100,0);
    c.fillStyle="#df9873";c.fillRect(0,0,100,100);
    wash(50,55,44,54,"#ffd6aeff");
    wash(50,75,26,22,"#ffdfbecc");
    wash(50,29,37,16,"#86352e69");
    wash(50,86,9,3,"#9b3e393e");
    wash(50,68,8,3,"#af4b4254");
    for(const side of [-1,1]) {
      c.save();
      if(side<0){c.translate(100,0);c.scale(-1,1);}
      wash(73,62,15,10,"#ed65576e");
      wash(56,60,4,10,"#bf605438");
      eye(blink,side);
      for(const [x,y,r] of [[60,60,.45],[66,61,.58],[70,59,.49],[74,62,.55],[68,63,.4],[78,59,.42],[63,62,.36]]){
        spot(x,y,r,r*.8,"#ab4b336b");
      }
      c.restore();
    }
    wash(50,65,7,4.8,"#e8766477");
    wash(50,60,2.6,10,"#fff2cf84");
    wash(50,64.1,2.8,1.5,"#ffedccca");
    fill("M44.6 67.6 Q46 66.1 48.4 68.6 Q46 67.9 44.6 67.6 M55.4 67.6 Q54 66.1 51.6 68.6 Q54 67.9 55.4 67.6","#a0453c");
    fill("M38.2 74.1 C44 76.5 46.6 73.3 50 75 C53.4 73.3 56 76.5 61.8 74.1 Q50 84 38.2 74.1","#ae4650");
    fill("M38.7 74.6 Q50 80.4 61.3 74.6 Q51 87.2 38.7 74.6","#df716b");
    fill("M37.8 73.8 Q50 78.5 62.2 73.8 Q51 81.5 37.8 73.8","#742935");
    wash(50,79.8,5,1.2,"#ffdbbda8");
    for(const x of [38,62])wash(x,74,2.3,2.7,"#a9333c66");
    c.restore();
  }
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  return map;
}
