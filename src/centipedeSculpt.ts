import * as T from "three";
import { Sculpt, type TubeRing } from "./enemySurface";
import { cloud } from "./splats";
import { prepareSkinCells } from "./skinCells";

type Point = [number,number,number];
const sides=[-1,1];
const shell=0x22191c, band=0x652d20, tendon=0x46171b, bone=0xae875f;
const hide=0xa18a74, cheek=0x856450, furrow=0x52352d, black=0x1f1015;
const {sin,cos,PI}=Math;

// The rig spans world-space joints with unit-length links pointing down +Z.
class Carving extends Sculpt {
  constructor() {super(new T.Vector3(1,1,1));}
  form(rings:TubeRing[],color:number,around=12,along=rings.length*2,gloss=0) {
    const start=this.splats.length;
    this.loft(rings,color,around,along);
    for(let i=start;i<this.splats.length;i++) {
      const p=this.splats[i], [x,y,z]=p.p;
      const grain=sin(x*61+sin(z*19))*cos(y*58-z*44);
      p.c=new T.Color(color).multiplyScalar(1+.12*grain+.066*sin(i*47.2));
      if(gloss){p.m=.66*gloss;p.rough=.58-.32*gloss;}
    }
  }
  bead(p:Point,r:Point,color:number,gloss=0,tilt=0) {
    this.splats.push({p,s:r,c:color,m:gloss,rough:gloss ? .27 : .75,
      q:new T.Quaternion().setFromAxisAngle(new T.Vector3(0,0,1),tilt)});
  }
  thread(path:Point[],width:number,color:number,gloss=0) {
    this.form(path.map(([x,y,z],i)=>{
      const r=width*(.29+.71*sin(PI*i/(path.length-1)));
      return [x,y,z,r,r];
    }),color,5,path.length+1,gloss);
  }
}

function skull(s:Carving) {
  // Shallow temples, a high bald dome, recessed sockets and a wasted lower face.
  s.form([[0,-.43,.13,.08,.13],[0,-.32,.08,.30,.35],[0,-.17,.03,.405,.412],
    [0,.012,0,.46,.433],[0,.17,-.017,.455,.42],[0,.31,.008,.49,.469],
    [0,.54,-.015,.469,.456],[0,.717,-.043,.371,.346],[0,.82,-.062,.237,.239],
    [0,.867,-.071,.103,.112],[0,.873,-.07,.009,.012]],hide,54,42);
  s.form([[0,.345,.42,.037,.038],[0,.22,.44,.057,.061],[0,.084,.499,.06,.083],
    [0,-.012,.553,.075,.079],[0,-.062,.54,.071,.069],[0,-.098,.504,.04,.037]],0x9a7863,18,15);
  s.form([[0,-.21,.442,.076,.052],[0,-.155,.416,.231,.062],[0,-.112,.404,.16,.043],
    [0,-.066,.415,.075,.048]],cheek,19,9);
  s.form([[0,-.373,.38,.123,.036],[0,-.295,.428,.253,.062],
    [0,-.206,.442,.244,.048],[0,-.179,.432,.11,.029]],black,20,9);
  for(const k of sides) {
    const x=(v:number)=>k*v;
    const bias=k>0 ? .015 : -.014;
    s.form([[x(.455),.21,-.035,.028,.053],[x(.526),.179,-.021,.072,.059],
      [x(.529),.066,-.03,.083,.068],[x(.508),-.043,-.02,.061,.061],
      [x(.476),-.127,.004,.035,.044]],0x985845,13,12);
    s.bead([x(.533),.085,.036],[.04,.085,.013],furrow);
    s.thread([[x(.476),.16,.044],[x(.55),.202,.023],[x(.584),.116,.019],
      [x(.536),.021,.045],[x(.49),-.075,.046]],.017,hide);
    s.form([[x(.36),.149,.249,.09,.091],[x(.316),.019,.299,.115,.118],
      [x(.284),-.078,.316,.083,.084],[x(.246),-.219,.345,.043,.058]],0x94735d,16,10);
    s.bead([x(.084),-.041,.502],[.058,.044,.061],0x925f4f);
    s.bead([x(.076),-.068,.55],[.027,.014,.014],black,0,k*.25);
    s.thread([[x(.136),-.049,.52],[x(.207),-.119,.456],[x(.264),-.222,.411],
      [x(.252),-.317,.361]],.016,furrow);
    s.thread([[x(.16),-.047,.517],[x(.235),-.104,.456],[x(.281),-.203,.41],
      [x(.262),-.328,.355]],.026,hide);
    const eyeY=.126+bias;
    s.bead([x(.211),eyeY,.404],[.131,.082,.048],0x3b1d21,0,.16*k);
    s.bead([x(.204),eyeY,.437],[.071,.039,.051],0xc4b693,.18);
    s.bead([x(.202),eyeY-.004,.478],[.029,.03,.016],0x776344,.3);
    s.bead([x(.202),eyeY-.006,.491],[.017,.02,.009],k>0?0x382321:0x8f8471);
    s.bead([x(.19),eyeY+.002,.499],[.007,.007,.006],0xffeed0);
    for(const j of sides) {
      const lid:Point[]=[];
      for(let i=0;i<=6;i++) {
        const u=i/6;
        lid.push([x(.102+u*.21),eyeY+j*.036*sin(PI*u)+.019*(u-.5),.452+.036*sin(PI*u)-u*.029]);
      }
      s.thread(lid,.016,j<0 ? 0x7d4b40 : 0x654333);
    }
    for(let i=0;i<3;i++) s.thread([[x(.103),eyeY-.043,.443],[x(.17),eyeY-.089-.024*i,.452],
      [x(.265),eyeY-.095-.025*i,.413],[x(.379),eyeY-.022-.031*i,.336]],
      i===1 ? .017 : .009,i===1 ? hide : furrow);
    s.form([[x(.037),.262,.435,.036,.03],[x(.121),.243+bias,.439,.063,.075],
      [x(.237),.249+bias,.408,.057,.081],[x(.355),.246,.324,.052,.075],
      [x(.418),.197,.246,.033,.028]],0x90735d,14,12);
    for(let i=0;i<22;i++){
      const u=i/21, y=.226+.018*sin(PI*u)+bias+.018*sin(i*5.4);
      const a=.071+u*.26,z=.522-.116*u*u;
      s.thread([[x(a),y-.025,z-.023],[x(a+.025),y,z],[x(a+.082),y+.026,z-.067*u]],
        .011,i%3 ? 0x665448 : 0xa1947f);
    }
    s.thread([[x(.046),.23,.48],[x(.041),.31,.483],[x(.058),.392,.477]],.007,furrow);
    // Branching vessels where the mandible roots have stretched the temple.
    for(let j=0;j<4;j++){
      const path:Point[]=[];
      for(let i=0;i<8;i++){
        const y=.03+.071*i, a=.76+.088*j+.087*sin(i*2+j);
        const r=.457+.035*sin(5*y-1.045)-.068*Math.max(0,y-.38);
        path.push([x(r*sin(a)),y,r*cos(a)+.012*cos(y*4)]);
      }
      s.thread(path,.008,j%2 ? 0x765547 : 0x6f4339);
    }
    s.thread([[x(.025),-.158,.471],[x(.117),-.163,.483],[x(.218),-.206,.462],
      [x(.26),-.278,.428]],.021,0x75332d);
    for(let i=0;i<5;i++){
      if(k<0 && i===2)continue;
      const a=.023+.043*i,z=.495-.04*(i/4)**2;
      s.form([[x(a),-.193-.007*i,z,.019,.015],[x(a),-.218-.005*i,z+.005,.017,.014],
        [x(a+.004),-.235-.013*sin(i*3+k),z+.004,.013,.009]],i%2 ? bone : 0xd2b78f,7,4);
    }
    for(let i=0;i<20;i++) {
      const a=.257+i*.008,z=.348-i*.009;
      s.thread([[x(a),-.15+.006*i,z],[x(a+.058),-.295,z+.046],
        [x(a+.034+.073*cos(i*7)),-.51+.073*sin(i*5),z-.055],[x(a+.007),-.69+.126*cos(i*7),z-.205]],
        .009,i%3 ? 0x76675b : 0xa69480);
    }
  }
  for(let j=0;j<4;j++){
    const line:Point[]=[];
    for(let i=-5;i<=5;i++) {
      const u=i/5;
      line.push([u*(.34-j*.027),.364+j*.052+.028*u*u+.008*cos(i*1.61+j),
        (.487-.004*j-.0033*j*j)*Math.sqrt(1-(u*(.694-.05*j))**2)]);
    }
    s.thread(line,.006,0x775543);
    s.thread(line.map(([x,y,z])=>[x,y+.014,z-.001]),.006,0xab907a);
  }
  for(const p of s.splats) {
    const [x,y,z]=p.p;
    if(y<.345 || Math.abs(x)>.46)continue;
    const stain=Math.cos(x*38+sin(y*21))*sin(y*44-z*14);
    const spot=sin(171*y+52*x)*cos(94*z-17*y);
    p.c=new T.Color(p.c).multiplyScalar(1+.11*stain-.25*T.MathUtils.smoothstep(spot,.68,.99));
  }
}

function jaw(s:Carving) {
  s.form([[0,-.225,.155,.057,.046],[0,-.154,.222,.162,.163],
    [0,-.079,.234,.21,.18],[0,.026,.20,.239,.174],[0,.051,.19,.209,.132]],
    0x83614d,21,12);
  s.form([[0,.016,.332,.142,.041],[0,.06,.346,.214,.068],[0,.118,.351,.111,.032]],0x773536,14,6);
  for(let i=-4;i<=4;i++){
    const x=i*.043;
    s.form([[x,.046,.401-x*x,.021,.019],[x,.102+.01*cos(i),.398-x*x,.016,.014]],bone,6,3);
  }
  s.form([[0,-.009,.373,.119,.048],[0,.021,.378,.213,.059],[0,.052,.362,.139,.027]],
    0x653632,17,5);
  for(let i=-24;i<=24;i++) {
    const x=i*.007,z=.435-2.7*x*x, len=.53-.17*Math.abs(i/24);
    s.thread([[x,-.034+.014*sin(i*6),z-.012],[x,-.136,z+.012*cos(i*3)],
      [x*1.14,-len*.63,z-.032+.019*sin(i*5)],
      [x*.81+.041*cos(i*4),-len+.094*cos(i*11),z-.14]],.009,i%4 ? 0x685c51 : 0xb5a48c);
  }
}

function pincer(s:Carving) {
  s.form([[0,0,-.139,.114,.139],[.082,-.046,0,.172,.173],
    [.225,-.091,.183,.139,.143],[.281,-.119,.416,.088,.134],
    [.246,-.086,.656,.071,.098],[.113,.01,.887,.051,.072],
    [-.043,.114,1.028,.023,.042],[-.174,.211,1.086,.003,.005]],0x382025,16,19,.48);
  s.thread([[.159,.021,.031],[.332,.005,.262],[.358,.01,.508],
    [.232,.082,.788],[-.02,.144,1.021],[-.174,.211,1.086]],.028,0xc88345,.38);
  for(let i=0;i<5;i++) {
    const t=i/5;
    s.form([[.172-.1*t,-.061+.1*t,.245+.56*t,.045,.072],
      [.094-.098*t,-.026+.1*t,.28+.56*t,.037,.044],
      [.017-.131*t,.029+.11*t,.35+.52*t,.003,.004]],bone,8,4,.17);
  }
  s.form([[.14,.009,.86,.057,.069],[-.044,.114,1.028,.03,.047],
    [-.18,.215,1.095,.003,.004]],0xdeb16d,9,6,.26);
}
function trunk(s:Carving) {
  // Ribbed inner membrane showing through the overlap of each chitin shield.
  s.form([[0,.03,-.645,.29,.30],[0,0,-.39,.512,.463],[0,0,.115,.551,.49],
    [0,-.002,.475,.466,.392],[0,.023,.65,.245,.228]],tendon,21,10,.13);
  s.form([[0,.07,-.62,.461,.324],[0,.072,-.505,.697,.523],
    [0,.086,-.293,.701,.566],[0,.1,.087,.663,.525],[0,.076,.308,.59,.497],
    [0,.043,.441,.498,.432],[0,.029,.472,.178,.142]],0x302d30,28,14,.58);
  for(const k of sides) {
    const x=(d:number)=>k*d;
    s.form([[x(.421),.041,.212,.121,.181],[x(.617),-.027,.033,.166,.191],
      [x(.735),-.064,-.252,.096,.152],[x(.828),.038,-.567,.012,.016]],
      band,12,7,.49);
    for(let j=0;j<3;j++) {
      const z=.26-.292*j;
      s.thread([[x(.052),.62,z],[x(.298),.596,z-.072],[x(.51),.455,z-.171],
        [x(.66),.288,z-.274]],j===2 ? .026 : .016,j===2?0xc18c56:0x534647,.51);
    }
    s.form([[x(.33),.49,.004,.086,.074],[x(.373),.594,-.181,.067,.073],
      [x(.443),.623,-.421,.033,.043],[x(.493),.676,-.608,.003,.003]],0x6f4133,9,6,.52);
    for(let j=0;j<5;j++) {
      const a=j*.33;
      s.bead([x(.096+.616*sin(a)),.128+.509*cos(a),-.509],
        [.043,.037,.052],j%2 ? band : bone,.35);
    }
  }
  s.form([[0,.574,.262,.033,.047],[0,.631,.039,.118,.123],[0,.725,-.285,.082,.081],
    [0,.766,-.528,.045,.056],[0,.82,-.757,.003,.004]],0x9a5a30,11,8,.5);
}

function upper(s:Carving) {
  s.form([[0,0,-.079,.074,.059],[0,0,.055,.195,.187],[0,0,.229,.129,.127],
    [0,0,.715,.081,.104],[0,0,.94,.122,.132],[0,0,1.085,.055,.052]],0x632b20,12,9,.35);
  s.form([[0,.125,.104,.056,.021],[0,.12,.25,.083,.057],
    [0,.099,.7,.046,.049],[0,.103,.927,.056,.023]],0x463034,7,6,.43);
}

function forearm(s:Carving) {
  s.form([[0,0,-.075,.057,.059],[0,0,.08,.134,.14],[0,.018,.294,.136,.137],
    [0,.021,.576,.092,.089],[0,0,.887,.065,.075],[0,0,1.04,.081,.076]],0x8d6857,11,10);
  for(const k of sides)s.thread([[k*.04,.106,.108],[k*.061,.125,.297],
    [k*.035,.092,.675],[k*.041,.057,.941]],.016,0x724236);
  s.form([[0,0,.043,.129,.153],[0,.021,.127,.145,.157],
    [0,.032,.268,.115,.139],[0,.087,.427,.029,.057]],shell,10,6,.45);
}

function hand(s:Carving) {
  s.form([[0,.067,-.084,.073,.061],[0,.039,.039,.12,.089],
    [0,.023,.164,.176,.069],[0,.012,.258,.16,.054],[.01,0,.306,.061,.028]],
    0xa88a70,12,7);
  for(let i=0;i<4;i++) {
    const a=i-1.5, x=a*.081, end=.63-.042*a*a-.02*i;
    const k=x*1.44;
    s.thread([[x*.43,.118,-.006],[x*.72,.104,.125],[x,.067,.24]],.014,0x754432);
    s.form([[x,.014,.218,.046,.051],[x,.031,.301,.045,.044],[x*1.25,.045,.39,.032,.038],
      [k,.006,end-.078,.031,.035],[k*1.055,-.038,end,.028,.026]],0xa6856c,8,7);
    s.form([[k,-.009,end-.047,.024,.012],[k*1.06,-.014,end,.024,.012],
      [k*1.084,-.046,end+.041,.008,.004]],0x5a3530,6,3,.24);
  }
  s.form([[-.061,.039,.052,.057,.071],[-.172,.027,.104,.055,.065],
    [-.215,.038,.17,.046,.051],[-.297,-.009,.24,.038,.041],[-.307,-.032,.312,.027,.024]],
    0xb37d57,8,8);
}

// The tail is a chain of flexible overlapping rings with a hooked, polished sting.
function tailLink(s:Carving) {
  s.form([[0,0,-.24,.16,.147],[0,0,.153,.304,.268],[0,0,.67,.275,.247],
    [0,0,1.11,.167,.147]],0x56292b,14,7,.41);
  s.form([[0,0,.231,.295,.264],[0,0,.347,.33,.29],[0,0,.522,.307,.273]],0xb5612d,15,3,.38);
  s.form([[0,.19,.217,.089,.094],[0,.31,.419,.073,.076],
    [0,.396,.774,.004,.009]],0xc58a49,8,4,.4);
}

function barb(s:Carving) {
  s.form([[0,0,-.25,.094,.075],[0,.015,.02,.271,.264],[0,.057,.295,.242,.235],
    [0,.017,.472,.137,.149],[0,-.031,.521,.07,.082]],0x893a25,16,11,.52);
  for(const k of sides)s.thread([[k*.188,-.042,-.045],[k*.224,.105,.154],
    [k*.151,.143,.369],[k*.072,.047,.505]],.036,0xe5943d,.24);
  s.form([[0,0,.367,.167,.154],[0,-.05,.568,.112,.131],[0,-.159,.74,.072,.088],
    [0,-.316,.873,.032,.045],[0,-.50,.958,.003,.005]],0x251620,13,11,.62);
  s.thread([[0,.133,.418],[0,.063,.599],[0,-.111,.815],[0,-.483,.962]],.023,bone,.35);
}

function neck(s:Carving) {
  s.form([[0,0,-.087,.289,.257],[0,0,.221,.46,.415],
    [0,.028,.643,.359,.299],[0,.019,1.05,.296,.26]],0x814733,15,9);
  for(const k of sides) {
    s.thread([[k*.311,.113,.11],[k*.361,.152,.282],
      [k*.304,.105,.684],[k*.263,.031,.969]],.058,0xb27350);
    s.form([[k*.32,.123,.079,.063,.071],[k*.508,.237,.164,.088,.104],
      [k*.629,.384,.101,.053,.068],[k*.73,.579,-.06,.012,.009]],band,9,6,.27);
  }
}

function stump(s:Carving) {
  s.form([[0,0,-.1,.145,.153],[0,0,.04,.19,.19],[0,0,.128,.168,.161],
    [0,0,.141,.059,.058]],0x590f12,13,6,.59);
  s.bead([0,.017,.143],[.064,.06,.045],0x9a5840,.4);
  for(let i=0;i<7;i++) {
    const x=.124*cos(i*.9),y=.131*sin(i*.9);
    s.thread([[x,y,.035],[x,y,.13],[x*.91,y-.055,.17+.056*sin(i*5)]],.042,0x861719,.54);
  }
}

const shapes = { skull, jaw, pincer, trunk, upper, forearm, hand, tailLink, barb, neck, stump };
export class CentipedeSculpt {
  readonly root = new T.Group();
  readonly bones:{node:T.Mesh}[] = [];
  private readonly templates = new Map<string,T.Mesh>();

  part(name:keyof typeof shapes,side=1) {
    const key=side<0 ? name+"-left" : name;
    let template=this.templates.get(key);
    if (!template) {
      const sculpt = new Carving();
      shapes[name](sculpt);
      // Reflect sample frames, not the mesh transform. The camera-facing
      // Gaussian quads have a fixed winding on either side of the body.
      if(side<0)for(const {p,q} of sculpt.splats) {
        p[0]*=-1;
        if(q)q.set(q.x,-q.y,-q.z,q.w);
      }
      template=cloud(sculpt.splats,false,true);
      template.name="centipede-"+name;
      prepareSkinCells(template.geometry);
      this.templates.set(key,template);
    }
    const node=template.clone();
    this.bones.push({node});
    this.root.add(node);
    return node;
  }

  dispose() {
    this.root.removeFromParent();
    for(const mesh of this.templates.values()) {
      mesh.geometry.dispose();
      (mesh.material as T.Material).dispose();
    }
  }
}
