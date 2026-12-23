/** Noise and the thread's heat colours, shared by every shader. */
export const NOISE = /* glsl */ `
  float h3(vec3 p){ p = fract(p*.3183099+.1); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
  float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
    return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }
  float fbm(vec3 p){ float a = .5, s = 0.; for(int i=0;i<4;i++){ s += a*n3(p); p = p*2.03+vec3(1.7,9.2,3.1); a *= .5; } return s; }
  vec3 heat(float t){ t = clamp(t,0.,1.); return mix(mix(vec3(.55,.0,.012), vec3(1.,.045,.03), smoothstep(0.,.45,t)), vec3(1.,.5,.27), smoothstep(.45,1.,t)); }`;
