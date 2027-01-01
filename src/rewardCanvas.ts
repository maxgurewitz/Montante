// The flat sheet and its temporary footprint share the same dimensions.
export const clothWidth=2.60, clothLength=1.20, clothZ=.38;
export const clothCenterZ=clothZ+.5*clothLength;

// XY is the world centre of the fully opened cloth. Z is the fraction
// unrolled from its left edge. The lift and the cloth share a centreline.
// The partner's cloth has no opening in the ground, so W says how it is turned.
export const canvasPressShader=/*glsl*/`
  uniform vec4 liftOpening;
  uniform vec3 canvasClearing;
  uniform vec4 partnerCanvas;
  float clothPress(vec2 root,float fringe,vec2 centre,vec2 forward,float open,float clear){
    if(open<=0.)return 0.;
    vec2 delta=root-centre;
    float width=open*${clothWidth.toFixed(2)};
    float x=dot(delta,vec2(forward.y,-forward.x))+${(clothWidth/2).toFixed(2)};
    float side=abs(dot(delta,forward))-${(clothLength/2).toFixed(2)};
    // Measure from the unrolled rectangle so the corners stay round.
    // Grow the clear border with the first turn of the roll and let
    // each grass layer soften its own outer edge.
    float edge=length(max(vec2(side,max(-x,x-width)),vec2(0.)));
    float margin=clear*smoothstep(0.,.38,width);
    return smoothstep(0.,.09,width)*(1.-smoothstep(margin,margin+fringe,edge));
  }
  bool canvasLies(){return canvasClearing.z>0. || partnerCanvas.z>0.;}
  // "clear" is how far around the cloth the land is held down, too.
  float canvasPress(vec2 root,float fringe,float clear){
    return max(
      clothPress(root,fringe,canvasClearing.xy,normalize(canvasClearing.xy-liftOpening.xy+vec2(0.,1e-6)),canvasClearing.z,clear),
      clothPress(root,fringe,partnerCanvas.xy,vec2(sin(partnerCanvas.w),cos(partnerCanvas.w)),partnerCanvas.z,clear));
  }
  float canvasPress(vec2 root,float fringe){return canvasPress(root,fringe,.42);}
`;
