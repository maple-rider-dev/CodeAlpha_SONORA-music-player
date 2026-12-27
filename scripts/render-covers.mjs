/**
 * Renders the four demo album covers from fragment shaders.
 * The artwork is original and generated here, so the repo ships no third-party images.
 * Usage: node scripts/render-covers.mjs   (needs Google Chrome)
 */
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const COMMON = `#version 300 es
precision highp float; out vec4 O; uniform vec2 R;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<6;i++){s+=a*n(p);p=mat2(1.6,1.2,-1.2,1.6)*p;a*=.5;}return s;}
`;

const COVERS = {
  // A lit ferry crossing under a low moon.
  'night-ferry': `void main(){vec2 u=gl_FragCoord.xy/R;vec3 c;float H=.40;vec2 m=vec2(.66,.70);
   vec3 sky=mix(vec3(.16,.27,.42),vec3(.018,.03,.075),smoothstep(H,1.,u.y));
   float d=length(u-m);sky+=vec3(.55,.68,.85)*.10/(d*7.+.35);
   float cl=fbm(vec2(u.x*2.6,u.y*9.)+3.);sky=mix(sky,sky*.45+vec3(.02,.03,.06),smoothstep(.42,.75,cl)*.8);
   float moon=smoothstep(.074,.070,d);float cr=fbm(u*22.);sky=mix(sky,vec3(.95,.93,.86)*(.78+.3*cr),moon*(1.-.55*smoothstep(.5,.75,cl)));
   c=sky;
   if(u.y<H){float z=(H-u.y)/H;float py=1./(z+.035);
     float w=fbm(vec2(u.x*py*2.6+4.,py*7.));float w2=n(vec2(u.x*py*9.,py*26.));
     c=mix(vec3(.12,.21,.33),vec3(.008,.016,.042),pow(z,.55));c+=vec3(.05,.08,.12)*(w-.5);
     float spread=.028+z*.13;float gl=exp(-pow((u.x-m.x)/spread,2.));c+=vec3(.85,.88,.9)*gl*smoothstep(.52,.86,w2+w*.35)*(1.-.45*z);
     float fg=exp(-pow((u.x-.285)/(.05+z*.05),2.));c+=vec3(1.,.55,.2)*fg*smoothstep(.45,.9,w2+w*.3)*exp(-z*3.2)*.9;}
   vec2 s=u-vec2(.285,H);float hull=step(abs(s.x),.098-.25*max(0.,.016-s.y))*step(-.004,s.y)*step(s.y,.017);
   float dk=step(abs(s.x+.008),.070)*step(.017,s.y)*step(s.y,.036);float br=step(abs(s.x-.018),.027)*step(.036,s.y)*step(s.y,.050);
   float fu=step(abs(s.x+.035),.008)*step(.036,s.y)*step(s.y,.062);
   c=mix(c,vec3(.012,.016,.03),clamp(hull+dk+br+fu,0.,1.));
   float win=step(.45,fract(s.x*95.))*step(.022,s.y)*step(s.y,.030)*step(abs(s.x+.008),.064);c=mix(c,vec3(1.,.74,.38),win);
   float w3=step(.4,fract(s.x*95.))*step(.041,s.y)*step(s.y,.046)*step(abs(s.x-.018),.022);c=mix(c,vec3(1.,.82,.5),w3);
   c+=vec3(1.,.5,.18)*.012/(length(s*vec2(.6,1.)-vec2(0,.025))+.035);
   c+=(h(gl_FragCoord.xy)-.5)*.045;O=vec4(c,1);}`,

  // Layered dunes under a heat-hazed sun.
  'salt-flats': `void main(){vec2 u=gl_FragCoord.xy/R;vec3 c=mix(vec3(.98,.70,.46),vec3(.60,.26,.27),smoothstep(.40,1.05,u.y));
   vec2 m=vec2(.36,.665);float d=length(u-m);c=mix(c,vec3(1.,.90,.70),smoothstep(.142,.139,d));c+=vec3(1.,.55,.25)*.05/(d+.14);
   for(int i=0;i<6;i++){float k=float(i);float b=.53-k*.093;float f=1.1+k*.35;
     float x=u.x*f+k*3.7;float y=b+.085*sin(x*2.3+k)+.035*sin(x*5.1+k*2.)+.012*n(vec2(x*9.,k));
     float sl=cos(x*2.3+k)*2.3*.085+cos(x*5.1+k*2.)*5.1*.035;
     if(u.y<y){float dp=(y-u.y);float t=k/5.;vec3 lit=mix(vec3(.96,.62,.42),vec3(.62,.20,.16),t);vec3 sh=mix(vec3(.72,.36,.32),vec3(.10,.035,.07),t);
       float side=smoothstep(-.22,.22,sl+dp*.7*sin(x*3.+k));vec3 g=mix(sh,lit,side);
       g+=.035*sin((u.y*1.+.12*sin(u.x*7.+k))*(190.-k*18.)+fbm(u*8.)*6.)*side*(.35+t);
       g*=1.-.35*smoothstep(0.,.35,dp);g+=vec3(1.,.72,.45)*.22*exp(-dp*95.)*side;c=g;}}
   c+=(h(gl_FragCoord.xy)-.5)*.05;O=vec4(c,1);}`,

  // A total solar eclipse with streaming corona.
  'totality': `void main(){vec2 p=(gl_FragCoord.xy-.5*R)/R.y;p.y-=.02;float r=length(p),a=atan(p.y,p.x);float q=.205;
   vec3 c=vec3(.016,.010,.030);vec2 dir=p/max(r,1e-4);
   float st=fbm(dir*5.+vec2(r*1.2,7.));float fine=fbm(dir*22.+r*2.);float x=max(r-q,0.);
   float eq=.55+.75*pow(abs(cos(a-.35)),2.5);
   float co=exp(-x*(11./eq)*(1.5-st))*(.45+.85*fine);
   c+=mix(vec3(.93,.90,1.),vec3(.40,.24,.86),smoothstep(0.,.30,x))*co*1.05;
   c+=vec3(.30,.16,.60)*.18*exp(-x*4.2);
   c+=vec3(1.,.95,.96)*exp(-x*95.)*1.1;
   float pr=pow(max(0.,cos(a-2.25)),500.)+.6*pow(max(0.,cos(a+.5)),900.);c+=vec3(1.,.28,.38)*pr*exp(-x*60.)*1.4;
   vec2 dm=vec2(cos(.86),sin(.86))*q;float dd=length(p-dm);c+=vec3(1.,.97,.93)*(.0022/(dd*dd+.0009))*.85;
   float disc=smoothstep(q+.0015,q-.0015,r);c=mix(c,vec3(.010,.007,.018)+vec3(1.,.97,.93)*.0010/(dd*dd+.0016),disc);
   vec2 g=floor(gl_FragCoord.xy/3.);float s=h(g);c+=vec3(.75,.78,1.)*step(.9983,s)*smoothstep(.30,.55,r)*h(g+9.)*.9;
   c=c/(1.+.22*c);c+=(h(gl_FragCoord.xy)-.5)*.04;O=vec4(c,1);}`,

  // City bokeh through a wet window.
  'rain-on-glass': `vec3 city(vec2 u){vec3 c=mix(vec3(.035,.085,.095),vec3(.012,.022,.038),u.y);c+=vec3(.10,.07,.03)*exp(-pow((u.y-.34)*4.,2.));
     for(int i=0;i<46;i++){float k=float(i);vec2 q=vec2(h(vec2(k,1.7)),.12+.72*pow(h(vec2(k,8.3)),1.5));float r=.022+.062*h(vec2(k,3.1));
      float t=h(vec2(k,5.5));vec3 l=t<.42?vec3(1.,.60,.22):t<.62?vec3(.95,.24,.20):t<.84?vec3(.20,.72,.66):vec3(.95,.90,.75);
      float d=length(u-q);float b=smoothstep(r,r-.007,d)*(.55+.45*smoothstep(r*.5,r,d));c+=l*b*(.22+.50*h(vec2(k,7.)));}return c;}
   void main(){vec2 u=gl_FragCoord.xy/R;vec2 o=vec2(0);float hi=0.,edge=0.;
    for(int L=0;L<3;L++){float s=float(L)==0.?7.:float(L)==1.?14.:30.;vec2 g=u*s;vec2 id=floor(g);
     for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 j=id+vec2(x,y);float e=h(j+float(L)*17.);if(e<(L==2?.90:.80))continue;
      vec2 ce=j+.5+.55*(vec2(h(j+3.),h(j+6.))-.5);vec2 d=g-ce;d.y*=.80;d.x*=1.+.25*d.y;d+=.05*(vec2(n(g*3.),n(g*3.+5.))-.5);
      float r=.13+.27*h(j+1.3);float l=length(d);if(l<r){float z=sqrt(1.-l*l/(r*r));o=-d/r*.34;edge=smoothstep(.75,1.,l/r);
       hi=smoothstep(.36,.0,length(d/r-vec2(-.36,.42)))*.75;}}}
    float tx=.72;for(int i=0;i<4;i++){float k=float(i);float X=.14+.25*k+.05*h(vec2(k,2.));float top=.30+.6*h(vec2(k,4.));float w=X+.010*sin(u.y*17.+k*4.)+.005*sin(u.y*43.);
      float d=(u.x-w)/.0085;if(abs(d)<1.&&u.y>top){o=vec2(-d*.16,0.);edge=abs(d)*.35;}}
    vec3 c=o==vec2(0)?city(u)*.88:city(clamp(u+o,0.,1.))*1.45+.025;c*=1.-.55*edge;c+=hi*vec3(.75,.88,.9)*.6;
    c*=1.-.35*length(u-.5);c+=(h(gl_FragCoord.xy)-.5)*.045;O=vec4(c,1);}`,
};

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
for (const [name, body] of Object.entries(COVERS)) {
  const data = await page.evaluate(({ src, size }) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
    const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true });
    const program = gl.createProgram();
    for (const [type, code] of [
      [gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}'],
      [gl.FRAGMENT_SHADER, src],
    ]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.uniform2f(gl.getUniformLocation(program, 'R'), size, size);
    gl.viewport(0, 0, size, size);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const small = Object.assign(document.createElement('canvas'), { width: 360, height: 360 });
    const context = small.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(canvas, 0, 0, 360, 360);
    return [canvas.toDataURL('image/webp', 0.86), small.toDataURL('image/webp', 0.84)];
  }, { src: COMMON + body, size: 900 });
  data.forEach((url, i) => {
    const buffer = Buffer.from(url.split(',')[1], 'base64');
    const file = `${name}${i ? '-sm' : ''}.webp`;
    writeFileSync(fileURLToPath(new URL(`../assets/images/covers/${file}`, import.meta.url)), buffer);
    console.log(file, `${Math.round(buffer.length / 1024)} KB`);
  });
}
await browser.close();
