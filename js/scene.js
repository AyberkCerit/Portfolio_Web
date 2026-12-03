/* ASCII renderer.
   Pass 1 draws every point into a tiny buffer (1 x 2 texels per character cell)
   with a real depth test. Pass 2 turns each cell into a character from an atlas. */
(function () {
'use strict';

const RAMP = ['  . ', '..,\'', ':-~.', '=<>-', '+/\\<', '1i{}', '0110', '#0#8'];
const EXTRA = ['-', '/', '|', '\\', '0', '1', '#', 'O', 'o', '+', '\'', '.', ':', '_', '=', '<', '>', 'x', '^', '"', ',', '*'];
const GLYPHS = RAMP.join('').split('').concat(EXTRA);
const ATLAS_COLS = 16;

const VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 a_brain;  /* xyz, fold */
layout(location=1) in vec4 a_bn;     /* normal, duplicate in brain state */
layout(location=2) in vec4 a_card;   /* xyz, kind */
layout(location=3) in vec4 a_cn;     /* normal, size */
layout(location=4) in vec4 a_mat;    /* class, luminance, accent, 1 upright + 2 duplicate in card state */
layout(location=5) in vec4 a_misc;   /* layer, layer2, s, id */
layout(location=6) in vec4 a_ext;    /* trace dir xz, core index or y2, random */

uniform vec2 u_res;        /* css px */
uniform vec2 u_buf;        /* buffer texels */
uniform vec2 u_center;     /* ndc */
uniform float u_S, u_time, u_sizeK, u_bodyN;
uniform float u_split, u_card, u_chip;
uniform vec2 u_rotB, u_rotC;          /* yaw, pitch */
uniform float u_scaleB, u_scaleC, u_flat;
uniform vec3 u_target;
uniform float u_ex[6], u_focus[6];
uniform float u_core, u_power;
uniform vec2 u_clip;                   /* column centre and half width, ndc */
uniform vec4 u_line;                   /* amount, left, right, y (ndc) */
uniform vec2 u_tilt;
out vec4 v_out;

const float PI = 3.14159265;
float hash(float n){ return fract(sin(n*12.9898)*43758.5453); }
mat3 rot(vec2 a){
  float cy=cos(a.x), sy=sin(a.x), cp=cos(a.y), sp=sin(a.y);
  mat3 Y=mat3(cy,0.,-sy, 0.,1.,0., sy,0.,cy);
  mat3 X=mat3(1.,0.,0., 0.,cp,sp, 0.,-sp,cp);
  return X*Y;
}
void kill(){ gl_Position=vec4(9.,9.,9.,1.); gl_PointSize=0.; v_out=vec4(0.); }

void main(){
  float kind=a_card.w, rnd=a_ext.w, id=a_misc.w, s=a_misc.z;
  bool chip = kind>2.5 && kind<3.5, column = kind>3.5;
  int layer=int(a_misc.x+.5);

  /* ---- morph amount, each point on its own delay ----
     the brain empties from the cut outwards; copper grows away from the chip first,
     then the board surface fills in and the parts land on it */
  bool wire=kind>.5 && kind<2.5, upright=mod(a_mat.w,2.)>.5, dupC=a_mat.w>1.5;
  float rad=length(a_card.xz)/1.65, bx=clamp(abs(a_brain.x)/.75,0.,1.);
  bool under=layer>2;                              /* hidden while the board is closed */
  float d2, span;                                  /* start and length of the flight, in shares of u_card */
  if(wire && !under){ d2=.40*rad+.07*bx+.03*rnd; span=.36; }
  else if(layer==1){ d2=.38+.06*bx+.19*fract(id*.137+rad*1.7)+.03*rnd; span=.34; }
  else if(under){ d2=.12+.22*bx+.12*rnd; span=.44; }
  else { d2=.10+.20*bx+.22*rad+.08*rnd; span=.40; }
  float r2=clamp((u_card-d2)/span,0.,1.), e2=r2*r2*(3.-2.*r2);
  if(chip){ e2=1.; r2=1.; if(u_chip<.01){ kill(); return; } }

  mat3 RB=rot(u_rotB+u_tilt), RC=rot(u_rotC+u_tilt*.8);

  /* ---- brain ---- */
  float side=a_brain.x>=0.?1.:-1.;
  vec3 b=a_brain.xyz, bn=a_bn.xyz;
  float an=side*u_split*.50, ca=cos(an), sa=sin(an);
  b.z+=.75; b=vec3(b.x*ca+b.z*sa, b.y, -b.x*sa+b.z*ca); b.z-=.75;
  bn=vec3(bn.x*ca+bn.z*sa, bn.y, -bn.x*sa+bn.z*ca);
  b.x+=side*u_split*.30;
  vec3 vB=RB*b*u_scaleB, nB=RB*bn;

  /* ---- card ---- */
  vec3 c=a_card.xyz;
  if(column){ float y0=c.y+u_ex[layer], y1=a_ext.z+u_ex[int(a_misc.y+.5)]; c.y=mix(y0,y1,s);
    if(abs(y1-y0)<.10 && e2>.5){ kill(); return; } }
  else { c.y+=u_ex[layer]; if(chip && a_ext.z>=0.) c.y+=u_core*(.12+.275*a_ext.z-(a_ext.z>3.5?.09:0.)); }
  c.y*=u_flat;
  vec3 vC=RC*(c-u_target)*u_scaleC;
  if(chip) vC*=mix(.25,1.,u_chip);
  vec3 nC=RC*a_cn.xyz;
  bool hasN=dot(a_cn.xyz,a_cn.xyz)>.1;

  /* ---- mix ---- */
  vec3 v=vC;
  if(!chip && e2<1.){
    float up=wire?0.:layer>=3?-.12:layer==2?.16:.80;      /* parts come down onto the board */
    vec3 to=vC+RC*vec3(0.,up*(1.-e2),0.)*u_scaleC;
    v=mix(vB,to,e2);
    float fl=sin(PI*r2);
    v.xy+=normalize(vB.xy+vec2(1e-3))*fl*.16;             /* a shallow arc outwards */
    v+=fl*.035*vec3(sin(id*3.1+rnd*40.+u_time*.8),cos(rnd*57.+u_time*.7),sin(rnd*23.+id));
    /* a flying character passes behind the chip; the brain itself is never touched */
    if(r2>0. && e2<.96 && abs(v.x)<.46 && abs(v.y)<.46) v.z=mix(v.z,min(v.z,-.16),u_chip*smoothstep(0.,.25,r2));
  }

  /* ---- visibility ---- */
  if(!chip && a_bn.w>.5 && e2<.004){ kill(); return; }
  if(dupC && e2>.985){ kill(); return; }
  if(!chip && e2<.06 && nB.z<-.04){ kill(); return; }
  if(e2>.97 && hasN && nC.z<-.02 && u_line.x<.02){ kill(); return; }
  /* in flight everything thins out to a stream and fills up again on landing */
  if(!chip){
    float low=under?.04:wire?.42:.22;
    float keep=mix(1.,low,smoothstep(.02,.30,r2)*(1.-smoothstep(under?.97:.62,under?1.:.94,r2)));
    if(fract(rnd*7.31)>keep){ kill(); return; }
  }

  /* ---- shading ---- */
  vec3 Ld=normalize(vec3(-.34,.60,.72));
  float lum, acc=0., cls=0.;
  float foldK=smoothstep(-.30,.30,a_brain.w);
  float lb=(.31+.80*pow(clamp(dot(nB,Ld)*.60+.40,0.,1.),1.5))*mix(.10,1.,foldK);
  float wv=abs(dot(a_brain.xyz,vec3(.75,.35,-.55))-(mod(u_time*.55,4.2)-2.1));
  float sig=(1.-smoothstep(.0,.20,wv))*foldK;
  float ab=sig; lb=lb+sig*.30;

  float pu=fract(u_time*.42+hash(id+3.)), pd=abs(s-pu);
  float hot=1.-smoothstep(.0,.075+max(0.,u_power-1.)*.12,pd);

  float fo=u_focus[layer];
  if(column) fo=max(fo,u_focus[int(a_misc.y+.5)]);
  float lc=a_mat.y, acd=a_mat.z; float cc=a_mat.x;
  if(hasN) lc*=mix(1., .42+.62*clamp(dot(nC,Ld)*.8+.35,0.,1.), .85);
  bool trace=kind>.5&&kind<1.5;
  if(trace||column){ lc+=hot*.45*u_power; acd=mix(acd*(column?.6:.8),1.,hot); if(hot>.45) cc=2.; }
  if(u_power>1.1 && cc>1.5 && cc<2.5 && layer==1){ lc=max(lc,.75); acd=.5+.5*sin(u_time*5.+a_card.x*9.+a_card.z*14.); }
  if(cc>6.5){                                   /* activation cell */
    float pl=mod(u_time*1.2,6.)-1.;
    float dz=a_ext.z-pl, g=exp(-dz*dz*1.6);
    float act=hash(id*1.37+floor((u_time*1.2+1.5-a_ext.z)/6.)*9.1);
    act=smoothstep(.35,.95,act);
    lc=a_mat.y*.55+.12*g+act*(.14+.80*g); acd=.30+.70*max(g*.8,act*g); cc=act*g>.30?2.:7.;
  }
  if(chip && upright){ float pl=mod(u_time*1.2,6.)-1.; float dz=a_ext.z-pl, g=exp(-dz*dz*5.); lc=.30+.70*g; acd=1.; }
  lc=mix(lc,max(lc,.62),1.-u_flat);               /* edge-on the board stays bright */
  lc*=mix(mix(.30,1.,fo),1.,(1.-u_flat)*.8); acd*=mix(.45,1.,fo)*mix(.55,1.,u_power);
  if(chip && a_mat.x>2.5 && a_mat.x<3.5 && a_mat.z>.5) lc=max(lc,.75);

  lum=mix(lb,lc,e2); acc=mix(ab,acd,e2); cls=e2>.6?cc:0.;
  if(!chip && r2>.02 && r2<.96){
    float f=sin(PI*r2), pick=fract(rnd*91.7);
    if(wire && !under){ cls=e2>.72?cc:2.; lum=max(lum,.40+.30*f); acc=max(acc,.85*smoothstep(.02,.2,r2)); }
    else if(pick<.16){ cls=2.; lum=mix(lum,.46,f*.8); acc=mix(acc,.9,f*.8); }
    else { lum*=1.-.45*f; acc=mix(acc,.35,.4*f); }
  }

  /* line glyph follows the projected direction */
  if(cls>.5 && cls<1.5){
    vec3 dC=RC*(upright?vec3(0.,1.,0.):vec3(a_ext.x,0.,a_ext.y));
    float a=dot(dC.xy,dC.xy)>1e-8?atan(dC.y,dC.x):0.; if(a<0.) a+=PI;
    float k=floor(a/PI*4.+.5); if(k>3.5) k=0.;
    cls=8.+k;
  }

  /* ---- projection ---- */
  float pz=6.5/(6.5-v.z);
  vec2 ndc=u_center+v.xy*u_S*2./u_res*pz;
  float depth=clamp(-v.z*.22,-.98,.98);
  /* column edge: characters thin out instead of touching the text */
  float out_=abs(ndc.x-u_clip.x)-u_clip.y;
  if(u_line.x<.05 && out_>-.06 && fract(rnd*13.7)<smoothstep(-.06,.0,out_)){ kill(); return; }
  if(u_line.x>.0){
    float lx=clamp((a_card.x+1.36)/2.72,0.,1.); lx=clamp(lx+(fract(rnd*31.)-.5)*.02,0.,1.);
    float m=smoothstep(0.,1.,clamp(u_line.x*1.25-.25*fract(rnd*5.3),0.,1.));
    ndc=mix(ndc,vec2(mix(u_line.y,u_line.z,lx),u_line.w),m);
    if(m>.6){
      /* edge-on board: copper core, component bumps above, pins below, bits running along it */
      float p=fract(u_time*.35), h=1.-smoothstep(0.,.06,abs(fract(lx*2.-p*2.)-.5));
      float seg=hash(floor(lx*52.)), rw=floor(fract(rnd*17.)*3.)-1., cellN=4./u_buf.y;
      if(rw>.5 && seg<.60) rw=0.; if(rw<-.5 && seg>.16) rw=0.;
      ndc.y+=rw*cellN*smoothstep(.6,1.,m);
      cls=rw>.5?3.:rw<-.5?10.:(h>.3?2.:8.);
      lum=rw!=0.?.50:.74+.26*h; acc=rw!=0.?.15:mix(.62,1.,h); depth=-.5-abs(rw)*.05-rnd*.02; }
  }
  if(e2>.5 && u_line.x<.5) depth+= (!chip&&a_mat.x>5.5&&a_mat.x<6.5)?.016:(kind>.5&&kind<2.5)?-.014:0.;
  gl_Position=vec4(ndc,depth,1.);
  float sz=mix(.0193*u_scaleB,a_cn.w*u_scaleC,e2)*u_S*pz*u_buf.x/u_res.x;
  bool thin=cls>7.5;
  if(u_line.x>.6) thin=true;
  gl_PointSize=thin?1.:clamp(floor(sz*1.28*u_sizeK+.62),1.,9.);
  if(!chip && r2>.12 && e2<.85) gl_PointSize=1.;
  v_out=vec4(clamp(lum,.02,1.),clamp(acc,0.,1.),cls/15.,1.);
}`;
const FS = `#version 300 es
precision mediump float; in vec4 v_out; out vec4 o; void main(){ o=v_out; }`;

const QVS = `#version 300 es
void main(){ vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2)); gl_Position=vec4(p*2.-1.,0.,1.); }`;
const QFS = `#version 300 es
precision highp float;
uniform sampler2D u_buf, u_atlas;
uniform vec2 u_cell, u_out, u_mouse;     /* device px */
uniform float u_time, u_fade;
uniform vec3 c_low, c_fg, c_acLow, c_ac, c_hot;
out vec4 o;
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
void main(){
  vec2 px=vec2(gl_FragCoord.x,u_out.y-gl_FragCoord.y);
  ivec2 cell=ivec2(floor(px/u_cell));
  ivec2 bs=textureSize(u_buf,0);
  int rows=bs.y/2;
  if(cell.y>=rows||cell.x>=bs.x){ o=vec4(0.); return; }
  int yb=(rows-1-cell.y)*2;
  vec4 hi=texelFetch(u_buf,ivec2(cell.x,yb+1),0), lo=texelFetch(u_buf,ivec2(cell.x,yb),0);
  float cov=hi.a+lo.a;
  vec2 cf=vec2(cell);
  if(cov<.5){ o=vec4(0.); return; }
  float ch=floor(hi.b*15.+.5), cl=floor(lo.b*15.+.5);
  bool useHi = hi.a>.5 && (lo.a<.5 || hi.r*(ch>.5?1.3:1.)>=lo.r*(cl>.5?1.3:1.));
  vec4 t=useHi?hi:lo; float cls=useHi?ch:cl;
  float lum = cls>.5 ? t.r : (hi.r*hi.a+lo.r*lo.a)/cov*(cov>1.5?1.:.8);
  float acc = cls>.5 ? t.g : (hi.g*hi.a+lo.g*lo.a)/cov;
  float r0=h21(cf+.37), tick=floor(u_time*(r0<.3?5.:1.3)+r0*17.), r=h21(cf*1.7+tick*.618);
  /* pointer: characters near it scramble */
  float md=length((px-u_mouse)/(u_cell.y*8.5));
  bool near=md<1. && h21(cf+floor(u_time*14.)*.31)<(1.-md)*.85;
  float g;
  float lv=clamp(floor(lum*8.),0.,7.);
  if(cls<.5){
    if(cov<1.5 && lum<.8) g = useHi ? (r<.5?42.:r<.8?51.:50.) : (r<.5?43.:r<.8?52.:45.);
    else g=lv*4.+floor(r*3.999);
  }
  else if(cls<1.5) g=32.;
  else if(cls<2.5) g=r<.5?36.:37.;
  else if(cls<3.5) g=38.;
  else if(cls<4.5) g=lum>.6?39.:40.;
  else if(cls<5.5) g=41.;
  else if(cls<6.5) g=r<.12?44.:43.;
  else if(cls<7.5) g=lum>.5?41.:lum>.3?44.:43.;
  else g=cls<8.5?32.:cls<9.5?33.:cls<10.5?34.:35.;
  if(near){ g=h21(cf+tick)<.5?36.+floor(r*2.):32.+floor(r*15.); acc=max(acc,.9); lum=max(lum,.55); }
  ivec2 gp=ivec2(int(mod(g,${ATLAS_COLS}.)),int(g)/${ATLAS_COLS});
  ivec2 inC=ivec2(px-cf*u_cell);
  float a=texelFetch(u_atlas,gp*ivec2(u_cell)+inC,0).a;
  vec3 n=mix(c_low,c_fg,smoothstep(.05,.85,lum));
  vec3 k=lum<.72?mix(c_acLow,c_ac,smoothstep(.06,.60,lum)):mix(c_ac,c_hot,smoothstep(.72,1.,lum));
  vec3 col=mix(n,k,smoothstep(.15,.75,acc));
  a*=u_fade;
  o=vec4(col*a,a);
}`;

function hex(c) { c = c.trim().replace('#', ''); return [0, 2, 4].map(i => parseInt(c.substr(i, 2), 16) / 255); }

function create(canvas, opts) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, premultipliedAlpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: !!opts.keep });
  if (!gl) return null;
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o);
    if (!gl.getShaderParameter(o, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(o)); return o; };
  const prog = (v, f) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, v)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, f)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name.replace('[0]', '')] = gl.getUniformLocation(p, a.name); }
    return { p, u }; };
  const geo = opts.geo;
  let P, Q, vao, fbo, tex, rb, atlas, cw = 6, chh = 10, cols = 0, rows = 0, W = 1, H = 1, dpr = 1;
  let quality = 1, mobile = false, srcDpr = 0, colors = null;
  const css = getComputedStyle(document.documentElement);
  const col = n => hex(css.getPropertyValue(n));

  function init() {
    P = prog(VS, FS); Q = prog(QVS, QFS);
    vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    [geo.attrs.brain, geo.attrs.bn, geo.attrs.card, geo.attrs.cn, geo.attrs.mat, geo.attrs.misc, geo.attrs.ext].forEach((a, i) => {
      const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, a, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 0, 0); });
    gl.bindVertexArray(null);
    fbo = gl.createFramebuffer(); tex = gl.createTexture(); rb = gl.createRenderbuffer(); atlas = gl.createTexture();
  }
  function buildAtlas() {
    const c = document.createElement('canvas'), n = GLYPHS.length, r = Math.ceil(n / ATLAS_COLS);
    c.width = cw * ATLAS_COLS; c.height = chh * r;
    const x = c.getContext('2d'); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#fff';
    x.font = '700 ' + (chh * .92).toFixed(2) + 'px "JetBrains Mono", "DejaVu Sans Mono", Menlo, Consolas, monospace';
    GLYPHS.forEach((g, i) => { const gx = i % ATLAS_COLS * cw, gy = (i / ATLAS_COLS | 0) * chh;
      x.save(); x.beginPath(); x.rect(gx, gy, cw, chh); x.clip(); x.fillText(g, gx + cw / 2, gy + chh * .53); x.restore(); });
    gl.bindTexture(gl.TEXTURE_2D, atlas);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }
  function resize(w, h, narrow) {
    W = w; H = h; if (narrow !== undefined) mobile = narrow;      /* smaller cells and fewer points */
    srcDpr = window.devicePixelRatio || 1; dpr = Math.min(srcDpr, 2) * (quality < .7 ? .75 : 1);
    if (w * h * dpr * dpr > 8.6e6) dpr = Math.sqrt(8.6e6 / (w * h));
    const target = mobile ? Math.max(4.1, Math.min(5, w / 92)) : Math.max(5, Math.min(8, w / 262));
    cw = Math.max(3, Math.round(target * dpr)); chh = Math.round(cw / .6);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    cols = Math.ceil(canvas.width / cw); rows = Math.ceil(canvas.height / chh);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols, rows * 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, cols, rows * 2);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    buildAtlas();
  }
  /* st: see main.js for the fields */
  function render(st, time, mouse) {
    if (gl.isContextLost()) return;
    const u = P.u, frac = mobile ? Math.min(.72, quality) : quality, nb = Math.floor(geo.body * frac);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, cols, rows * 2);
    gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.BLEND);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(P.p); gl.bindVertexArray(vao);
    /* the buffer is a whole number of cells, slightly larger than the canvas */
    const rw = cols * cw / dpr, rhh = rows * chh / dpr;
    gl.uniform2f(u.u_res, rw, rhh); gl.uniform2f(u.u_buf, cols, rows * 2);
    const toX = x => x / rw * 2 - 1, toY = y => 1 - y / rhh * 2;
    gl.uniform2f(u.u_center, toX(st.x), toY(st.y));
    gl.uniform1f(u.u_S, st.S); gl.uniform1f(u.u_time, time); gl.uniform1f(u.u_sizeK, 1 / Math.sqrt(frac));
    gl.uniform1f(u.u_split, st.split); gl.uniform1f(u.u_card, st.card); gl.uniform1f(u.u_chip, st.chip);
    gl.uniform2f(u.u_rotB, st.yawB, st.pitchB); gl.uniform2f(u.u_rotC, st.yawC, st.pitchC);
    gl.uniform1f(u.u_scaleB, st.scaleB); gl.uniform1f(u.u_scaleC, st.scaleC); gl.uniform1f(u.u_flat, st.flat);
    gl.uniform3f(u.u_target, st.tx, st.ty, st.tz);
    gl.uniform1fv(u.u_ex, st.ex); gl.uniform1fv(u.u_focus, st.focus);
    gl.uniform1f(u.u_core, st.core); gl.uniform1f(u.u_power, st.power);
    gl.uniform2f(u.u_clip, toX(st.clipX), st.clipW / rw * 2);
    gl.uniform4f(u.u_line, st.line, toX(st.lineL), toX(st.lineR), toY(st.lineY));
    gl.uniform2f(u.u_tilt, mouse.tx, mouse.ty);
    gl.drawArrays(gl.POINTS, 0, nb);
    if (st.chip > .01) gl.drawArrays(gl.POINTS, geo.body, geo.N - geo.body);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.DEPTH_TEST); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(Q.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(Q.u.u_buf, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, atlas); gl.uniform1i(Q.u.u_atlas, 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform2f(Q.u.u_cell, cw, chh); gl.uniform2f(Q.u.u_out, canvas.width, canvas.height);
    gl.uniform2f(Q.u.u_mouse, mouse.x * dpr, mouse.y * dpr); gl.uniform1f(Q.u.u_time, time); gl.uniform1f(Q.u.u_fade, st.fade);
    colors = colors || ['--ascii-low', '--fg', '--ascii-accent-low', '--accent', '--accent-hot'].map(col);
    ['c_low', 'c_fg', 'c_acLow', 'c_ac', 'c_hot'].forEach((n, i) => gl.uniform3fv(Q.u[n], colors[i]));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  init();
  canvas.addEventListener('webglcontextlost', e => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => { init(); resize(W, H); if (opts.onRestore) opts.onRestore(); });
  return { resize, render, get size() { return { W, H, cols, rows, cw, chh, dpr, srcDpr, quality }; },
    setQuality(q) { if (q !== quality) { quality = q; resize(W, H); } }, refreshAtlas: buildAtlas };
}
window.AsciiScene = { create };
})();
