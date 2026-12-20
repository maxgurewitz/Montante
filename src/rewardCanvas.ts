// The flat sheet and its temporary footprint share the same dimensions.
export const clothWidth=2.60, clothLength=1.20, clothZ=.38;
export const clothCenterZ=clothZ+.5*clothLength;

// XY is the world centre of the fully opened cloth. Z is the fraction
// unrolled from its left edge. The lift and the cloth share a centreline.
export const canvasPressShader=/*glsl*/`
  uniform vec4 liftOpening;
  uniform vec3 canvasClearing;
  float canvasPress(vec2 root,float fringe){
    vec2 forward=normalize(canvasClearing.xy-liftOpening.xy);
    vec2 delta=root-canvasClearing.xy;
    float width=canvasClearing.z*${clothWidth.toFixed(2)};
    float x=dot(delta,vec2(forward.y,-forward.x))+${(clothWidth/2).toFixed(2)};
    float side=abs(dot(delta,forward))-${(clothLength/2).toFixed(2)};
    // Measure from the unrolled rectangle so the corners stay round.
    // Grow the clear border with the first turn of the roll and let
    // each grass layer soften its own outer edge.
    float edge=length(max(vec2(side,max(-x,x-width)),vec2(0.)));
    float margin=.42*smoothstep(0.,.38,width);
    return smoothstep(0.,.09,width)*(1.-smoothstep(margin,margin+fringe,edge));
  }
`;
