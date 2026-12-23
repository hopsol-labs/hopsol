import * as THREE from "three";
import { at, grasshopper } from "./grasshopper";
import { NOISE } from "./glsl";

type U = Record<string, THREE.IUniform>;
type Make = (vs: string, fs: string, extra?: Partial<THREE.ShaderMaterialParameters>, own?: U) => THREE.ShaderMaterial;

/** Molten veins and a red edge light, added to the skin of the grasshopper. */
export const ember = (u: U) => (m: THREE.Material) => {
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = u.uTime!; s.uniforms.uAura = u.uAura!;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vAura;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvAura = position;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vAura; uniform float uTime, uAura; ${NOISE}`).replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
      { float w = n3(vAura*5.), a = abs(n3(vAura*vec3(8.,5.,8.) + w*1.6)-.5), flow = smoothstep(.42,.78, n3(vAura*2.2 + vec3(0.,-uTime*.5,uTime*.1)));
        float vein = (smoothstep(.02,.0,a)*1.5 + smoothstep(.1,.0,a)*.35)*flow, rim = pow(clamp(1.-abs(dot(normal, normalize(vViewPosition))),0.,1.), 2.6);
        totalEmissiveRadiance += uAura*(mix(vec3(1.,.05,.03), vec3(1.,.5,.2), smoothstep(.03,.0,a))*vein + vec3(1.,.035,.03)*rim*.8); if (any(isnan(totalEmissiveRadiance))) totalEmissiveRadiance = vec3(0.); }`);
  };
};

const ADD = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } as const;
export function aura(hopper: ReturnType<typeof grasshopper>, u: U, make: Make, small: boolean) {
  const { root, head } = hopper, add = (o: THREE.Object3D, to: THREE.Object3D = root) => { o.frustumCulled = false; to.add(o); return o; };
  const open = { value: 0 }, flap = { value: 0 };

  // wings of light, folded along the back until it wants them
  for (const s of [1, -1]) for (const hind of [0, 1]) {
    const g = new THREE.PlaneGeometry(1, 1, 90, 24); const p = at([300, hind ? 500 : 450, -135]);
    const m = new THREE.Mesh(g, make(`varying vec2 q; varying float d; uniform float uOpen, uFlap; void main(){ q = uv; float k = clamp(uOpen,0.,1.), a = mix(1.42, ${hind ? "0.42 + q.x*1.05" : "-0.62 + q.x*1.0"}, k), rib = q.x*${hind ? 11 : 9}.;
        float L = ${hind ? 1.5 : 2.05}*q.y*(.86 + .14*pow(abs(sin(rib*3.14159)),.5))*(1.-.3*pow(abs(q.x-.35),1.5))*mix(.5,1.,k); float f = .62 + uFlap*(.55+.2*q.y) + .16*q.y*q.y + ${hind ? "-.12" : "0."};
        vec3 S = vec3(-.47,0.,.88)*${s}., B = vec3(-.88,0.,-.47); vec3 o = S*cos(a)*cos(f)*L + B*(cos(a)*sin(f)*L + .06 + .035*sin(rib*6.283)*q.y*k) - vec3(0.,sin(a)*L,0.);
        d = k; gl_Position = projectionMatrix*modelViewMatrix*vec4(position*0. + o,1.); }`,
      `varying vec2 q; varying float d; void main(){ float r = q.x*${hind ? 11 : 9}., w = fwidth(r)*1.1, rib = smoothstep(w+.035,.0,abs(fract(r+.5)-.5)); vec2 c = vec2(r*2., q.y*13. + .7*sin(r*3.)); float cell = smoothstep(.1+fwidth(c.y),.0,abs(fract(c.y)-.5))*.5;
        float rimx = smoothstep(.93,1.,q.y) + smoothstep(.03,.0,q.x) , run = pow(.5+.5*sin(q.y*9. - uTime*3.4 + floor(r+.5)*1.3), 6.), n = fbm(vec3(q*vec2(5.,3.), uTime*.25));
        float body = .07 + .22*n*n + .28*pow(max(1.-q.y,0.),3.); vec3 col = heat(.35+.3*n)*body + heat(.5+.5*run)*(rib*(.5+1.7*run) + cell*(.12+.5*run*n)) + heat(.7)*rimx*(.55+.8*n);
        gl_FragColor = vec4(col*uAura*.8*(1.-.25*q.y), smoothstep(.03,.3,d)); }`, { ...ADD, side: THREE.DoubleSide }, { uOpen: open, uFlap: flap }));
    m.position.copy(p); add(m);
  }
  // one halo and one thin ring. Any more and they hide the animal.
  const band = `varying vec2 q; varying float f; void main(){ q = uv; vec4 mv = modelViewMatrix*vec4(position,1.); f = abs(dot(normalize(normalMatrix*normal), normalize(-mv.xyz))); gl_Position = projectionMatrix*mv; }`;
  const rings = ([[0.4, [322, 232, -85], 1.32, 0], [1.25, [330, 640, -100], 1.42, 1]] as const).map(([r, p, tilt, i]) => {
    const m = new THREE.Mesh(new THREE.TorusGeometry(r, i ? 0.007 : 0.013, 8, 160), make(band, `varying vec2 q; varying float f; void main(){ float x = fract(q.x + uTime*${(i % 2 ? -0.09 : 0.12).toFixed(2)}); float a = ${i ? "smoothstep(.12,.3,x)*smoothstep(.62,.42,x) + .8*smoothstep(.7,.78,x)*smoothstep(.9,.82,x)" : ".55+.45*sin(x*12.566)"}; gl_FragColor = vec4(mix(heat(.5), vec3(1.,.7,.5), a*.5)*(${i ? ".6" : "1.7"})*uAura, a); }`, ADD));
    m.position.copy(at(p as unknown as [number, number, number])); m.rotation.x = tilt; add(m); return m;
  });
  // burning eyes: a hot core and a thin flare
  ([[272, 334, -22], [377, 316, -108]] as [number, number, number][]).forEach((p, i) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), make(`varying vec2 q; void main(){ q = uv*2.-1.; vec4 mv = modelViewMatrix*vec4(0.,0.,0.,1.); mv.xy += position.xy*${i ? "0.7" : "1.0"}; mv.z += .1; gl_Position = projectionMatrix*mv; }`,
      `varying vec2 q; void main(){ float r = length(q), e = smoothstep(1.,.5,max(abs(q.x),abs(q.y))); float a = exp(-r*r*420.)*3.2 + exp(-r*12.)*.6 + exp(-abs(q.y)*90.)*exp(-abs(q.x)*4.5)*.8 + exp(-abs(q.x)*120.)*exp(-abs(q.y)*9.)*.35; gl_FragColor = vec4(mix(vec3(1.,.2,.05), vec3(1.,.86,.5), exp(-r*9.))*a*e*(.9+.1*sin(uTime*7.))*uAura, 1.); }`, ADD));
    m.position.copy(at(p)).sub(hopper.headAt); add(m, head);
  });
  // the glow behind it, torn upward like flame
  const flame = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), make(`varying vec2 q; void main(){ q = uv*2.-1.; vec4 mv = modelViewMatrix*vec4(.1,-.05,-.2,1.); mv.xy += position.xy*vec2(5.6,6.6); mv.z -= 1.3; gl_Position = projectionMatrix*mv; }`,
    `varying vec2 q; void main(){ float r = length(q), an = atan(q.y,q.x), n = fbm(vec3(cos(an)*2.2, sin(an)*2.2 , r*3. - uTime*.55)), ray = pow(n3(vec3(cos(an)*9., sin(an)*9., uTime*.3)), 3.); float a = exp(-r*3.4)*(.35+1.1*n) + ray*exp(-r*3.)*.7; a *= smoothstep(1.,.35,r); gl_FragColor = vec4(heat(.28+.25*n)*a*uAura*.62, 1.); }`, ADD)); flame.renderOrder = -5; flame.layers.set(1); add(flame); // drawn small, with the smoke
  // embers
  const n = small ? 130 : 320, a = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) a[i] = Math.random();
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(a, 3));
  add(new THREE.Points(g, make(`uniform float uPixel; varying float k; void main(){ vec3 s = position; float t = fract(s.y + uTime*(.07+.12*s.z)), an = s.x*6.283 + t*3.*(s.z-.4), r = .25 + 1.1*fract(s.x*37.) + .35*t; vec3 p = vec3(cos(an)*r, -1.9 + 4.2*t, sin(an)*r - .2); k = sin(t*3.14159)*(.6+.4*sin(uTime*9.+s.x*90.)); vec4 mv = modelViewMatrix*vec4(p,1.); gl_PointSize = uPixel*(1.+3.*s.z*s.z)*9./-mv.z*1.6; gl_Position = projectionMatrix*mv; }`,
    `varying float k; void main(){ float r = length(gl_PointCoord-.5)*2.; gl_FragColor = vec4(heat(.55+.45*k)*2.2*uAura, k*smoothstep(1.,.2,r)); }`, ADD)));

  return (t: number, air: number, spread: number) => {
    open.value = spread; flap.value = air > 0.02 ? Math.sin(t * 9) * 0.55 * air : Math.sin(t * 1.3) * 0.09;
    rings.forEach((m, i) => { m.rotation.y = Math.sin(t * 0.5 + i) * (i ? 0.22 : 0.07); m.rotation.x = [1.32, 1.42][i]! + 0.12 * Math.sin(t * 0.37 + i * 2); m.scale.setScalar(1 + 0.04 * Math.sin(t * 0.9 + i)); });
  };
}
