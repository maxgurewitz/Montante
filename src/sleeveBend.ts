import { humanFit } from "./humanFit";

// A paned sleeve is authored as a straight tube along the arm, in one piece
// from the shoulder to the gauntlet. Everything it does when the arm moves is
// worked out here, in the vertex shader, from the pose alone. Heights below
// are distances down the limb from the shoulder, in metres.
export const sleeve = { elbow: humanFit.upperArm, tie: .258, end: .472, bend: .118 } as const;
// An armband grips the upper puff, and leaves this much of its girth.
export const armband = { top: .136, bottom: .194, girth: .68 } as const;

export const sleeveBendShader = /* glsl */`
#ifdef PANED_SLEEVE
// The forearm's own turn, and the drift of loose cloth behind a moving arm.
uniform vec4 elbowTurn,gripTurn;
uniform float gripRoll,cinch;
uniform vec3 gripCenter,furLag;

float hump(float lo,float hi,float x){
  float t=clamp((x-lo)/(hi-lo),0.,1.);
  return 16.*t*t*(1.-t)*(1.-t);
}
// The raise is the arm's swing from hanging straight down, an axis and an
// angle. The roll is its turn about its own length.
struct SleevePose { vec4 fore; vec3 ahead,sag,axis; float raise,roll; };

SleevePose poseOfSleeve(){
  SleevePose pose;
  // Follow the same line from the elbow to the gripped wrist as the gauntlet.
  vec3 rest=vec3(0.,-.275,gripCenter.z);
  vec3 from=normalize(rest),to=normalize(gripCenter+rotateBy(gripTurn,rest-gripCenter));
  vec4 aim=normalize(vec4(cross(from,to),1.+dot(from,to)));
  pose.fore=followedBy(aim,elbowTurn);
  if(pose.fore.w<0.)pose.fore=-pose.fore;
  pose.ahead=rotateBy(pose.fore,from);
  vec3 limb=rotateBy(garmentTurn,vec3(0.,-1.,0.));
  float across=length(limb.xz);
  pose.axis=across>.0001 ? vec3(-limb.z,0.,limb.x)/across : vec3(1.,0.,0.);
  pose.raise=atan(across,-limb.y);
  vec4 level=vec4(-pose.axis*sin(.5*pose.raise),cos(.5*pose.raise));
  vec4 spin=followedBy(garmentTurn,level);
  if(spin.w<0.)spin=-spin;
  pose.roll=2.*atan(spin.y,spin.w);
  pose.sag=transpose(mat3(modelMatrix))*vec3(0.,-1.,0.)+7.*furLag;
  return pose;
}

vec3 sleevePoint(vec3 rest,SleevePose pose){
  const float elbow=${sleeve.elbow},h=${sleeve.bend};
  const vec3 down=vec3(0.,-1.,0.);
  float s=-rest.y,d=s-elbow,t=clamp(.5+.5*d/h,0.,1.);
  vec3 ahead=pose.ahead;
  // A parabola rounds the elbow, so no cross-section is ever creased.
  vec3 line=d<-h ? down*s : d>h ? down*elbow+ahead*d : down*elbow+h*(ahead*t*t-down*(1.-t)*(1.-t));
  vec4 turn=normalize(mix(vec4(0.,0.,0.,1.),pose.fore,t));
  vec3 along=normalize(mix(down,ahead,t));

  // The wrist's roll winds the lower half up gradually from the elbow.
  float half_=.5*gripRoll*smoothstep(.14,.94,d/.275);
  vec3 section=rotateBy(vec4(0.,sin(half_),0.,cos(half_)),vec3(rest.x,0.,rest.z));
  float r=length(section);
  vec3 out_=rotateBy(turn,section/max(r,.0001));

  float upper=hump(.035,${sleeve.tie},s),lower=hump(${sleeve.tie},.452,s),loose=max(upper,lower);
  float held=cinch*smoothstep(${(armband.top - .045).toFixed(3)},${armband.top},s)*(1.-smoothstep(${armband.bottom},${(armband.bottom + .045).toFixed(3)},s));
  float zone=4.*t*(1.-t);
  zone*=zone;
  vec3 crook=ahead-down;
  float flex=length(crook);
  float inward=dot(out_,crook)/max(flex,.0001);

  // Slack cloth in the crook stacks into pleats that fan out across the sides
  // of the arm. Over the point of the elbow it is drawn smooth instead.
  float inner=smoothstep(-.45,.75,inward),strain=clamp(flex*.85,0.,1.);
  float fan=d*(118.-26.*inner)+sign(d)*2.6*(1.-inward)*smoothstep(0.,.03,abs(d));
  float pleat=sin(fan);
  float gather=strain*inner*zone;
  r+=gather*(.0062*pleat+.0035)*smoothstep(.0,.05,r);
  r+=.010*strain*zone*max(0.,-inward);
  line+=along*(.0032*gather*cos(fan));

  // Turning the wrist wrings the lower puff into slanting folds.
  float wrung=min(1.,abs(gripRoll)*.8)*lower;
  float around=atan(section.z,section.x);
  r+=wrung*(.0034*sin(5.*around+sign(gripRoll)*s*62.)-.0035);

  // Loose cloth hangs from the upper side of a raised arm and bags below it.
  // It also trails a little behind a swing.
  vec3 hang=pose.sag-along*dot(pose.sag,along);
  hang*=min(1.,1.6/max(.001,length(hang)));
  float below=dot(out_,hang);
  line+=hang*(.0085*loose*(1.-held));
  r+=loose*(.0065*below+.0024*max(0.,below)*sin(s*105.+1.7*around));
  r*=1.-${(1 - armband.girth).toFixed(3)}*held;

  // The two halves press flat against each other where the bend is tightest.
  // This is the radius of the parabola, softly limiting the inner side.
  vec3 speed=mix(down,ahead,t);
  float speed2=dot(speed,speed);
  float room=2.*h*speed2*sqrt(speed2)/max(.001,length(cross(down,ahead)));
  if(d>-h && d<h && inward>.05){
    float limit=.93*room/inward,x=r/limit;
    r=r/pow(1.+x*x*x*x*x*x,1./6.);
  }

  vec3 p=line+out_*r;
  // The top belongs to the shoulder girdle, as the deltoid does.
  // It turns half as far as the arm at the roll, like the plate above it.
  float girdle=smoothstep(-.17,-.02,rest.y);
  if(girdle<=0.)return p;
  // Undo the roll and the raise separately. Blended as one turn, an arm that
  // is both raised and rolled would be wrung and drawn into the chest.
  float still=.5*pose.roll*clamp(1.+rest.y/.17,0.,1.),low=.5*pose.raise*girdle;
  vec3 raised=rotateBy(vec4(0.,sin(.5*pose.roll-still),0.,cos(.5*pose.roll-still)),p);
  raised=rotateBy(vec4(-pose.axis*sin(low),cos(low)),raised);
  return rotateBy(vec4(0.,-sin(.5*pose.roll),0.,cos(.5*pose.roll)),raised);
}
#endif
#ifdef PAULDRON
// The arm's swing: an axis in the frame of the spine, scaled by the angle.
uniform vec3 shoulderSwing;

// The inner edge stays with the cuirass. Toward the arm the plate turns about
// the shoulder joint, about half as far as the arm does. A lobe lifts when the
// arm comes up on its own side, and lies still when it goes the other way.
vec3 pauldronPoint(vec3 rest){
  vec3 joint=vec3(sign(rest.x)*${humanFit.shoulderHalfWidth},${(humanFit.shoulderY - humanFit.spineY).toFixed(4)},${(humanFit.shoulderZ - humanFit.spineZ).toFixed(4)});
  float near=smoothstep(.09,.235,abs(rest.x)),top=smoothstep(.22,.36,rest.y);
  float fore=shoulderSwing.x>0. ? smoothstep(.07,-.07,rest.z) : smoothstep(-.17,-.03,rest.z);
  float outward=shoulderSwing.z*sign(rest.x)>0. ? mix(.22,.52,top) : .10;
  vec3 turn=near*shoulderSwing*vec3(mix(.06,.62,fore),0.,outward);
  float angle=length(turn);
  if(angle<.0001)return rest;
  return joint+rotateBy(vec4(turn/angle*sin(.5*angle),cos(.5*angle)),rest-joint);
}
#endif
`;
