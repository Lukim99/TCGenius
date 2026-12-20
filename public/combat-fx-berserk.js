// 광폭 장면집. 광폭 스킬 열일곱 가지의 시전 장면(skill:*)과, 광폭이 켜진 동안 뒤따르는 타격의 장면(berserk:*)을 그린다.
// 스킬 장면집(combat-fx-skills.js) 다음에 싣는다. 그림 파일은 쓰지 않는다: 모든 것을 절차 셰이더, 화면 렌즈, 리본, 입자로 그 자리에서 계산한다.
// 순서는 늘 같다. 컷씬이 도는 동안 berserk:ignite가 무대를 죄고, 컷씬이 접히면 스킬 장면이 시작해 meta의 impact(hits)에 수치가 들어간다.
// 시전 장면은 cast 동안 전투를 멈추고, 뒤따르는 타격의 장면은 0.6초 안에 닿으며 전투를 멈추지 않는다(렌즈도 쓰지 않는다).
(function (root) {
    'use strict';
    const F = typeof module == 'object' && module.exports ? require('./combat-fx.js') : root.CombatFX;
    if (!F || !F.kit || !F.sceneDef || !F.moves) return;
    const K = F.kit, C = K.C, def = F.sceneDef, path = K.path, mix = K.mix, dark = K.dark, lite = K.lite;
    const { knock, quake, lunge, chant, homing } = F.moves;
    const PI = Math.PI, TAU = PI * 2, clamp = K.clamp, lerp = K.lerp;
    const skill = name => 'skill:' + name, rage = name => 'berserk:' + name;
    const INK = [.05, .04, .06], PAPER = [.96, .9, .74], LED = [1, .7, .15];
    // 캐릭터마다의 빛깔. 점화 장면과 화면 가장자리의 장막이 이 색을 띤다.
    const TONE = {
        '유드 베트': [.78, .95, 1], '수성못박기': [1, .62, .12], '구국의 결단': [1, .82, .35], '불사조 : 임계점': [1, .45, .12],
        '남아있는 온기': [1, .78, .45], '햄이다': [.32, .56, 1], '클라이맥스': [.5, .86, 1], '11수': [1, .9, .4],
        '윌리더키드 암살': [.92, .12, .14], '청정해역': [.25, .9, .95], '이중인격': [.7, .35, 1], '상트페테르부르크 역설': [.6, 1, .85],
        '악몽': [.9, .08, .1], '의미있는 도전': [1, .25, .35], '샷 업': [.6, .88, 1], '나이트피버': [1, .35, .8], '정신붕괴': [.45, 1, .4], '잠깐!!': [1, .36, .72]
    };

    // ================= 무늬: 면 셰이더 =================
    // 광폭의 장막. 화면 가장자리가 어두워지며 핏줄 같은 금이 안쪽으로 기어 든다. 보통 섞기로 쓴다. p0 죄어든 정도, p1 맥박.
    F.shader('veil', `vec4 fx(vec2 uv){
  vec2 q=uv*2.-1.;float r=length(q*vec2(.8,1.));
  float n=fbm2(q*2.2+vec2(0.,-uTime*.22)+uSeed*7.);
  float edge=smoothstep(1.3-uP.x*.8,1.38,r+(n-.5)*.55);
  float vein=1.-smoothstep(0.,.06,abs(fbm2(q*3.1+uSeed*3.+uTime*.08)-.5));
  float glow=vein*edge*(.7+.3*sin(uTime*uP.y));
  return vec4(mix(uColor2*.1,uColor.rgb,glow),clamp(edge*.84+glow*.5,0.,1.));
}`);
    // 시계의 문자반: 열두 눈금과 두 바늘. p0 그려진 정도(시계 방향), p1 긴 바늘의 각, p2 짧은 바늘의 각, p3 바늘의 밝기.
    F.shader('dial', `vec4 fx(vec2 uv){
  vec2 q=uv*2.-1.;float r=length(q),a=atan(q.x,-q.y);if(a<0.)a+=6.28318;
  float t=a/6.28318,show=step(t,uP.x);
  float tick=(1.-smoothstep(.01,.028,abs(fract(t*12.+.5)-.5)*.5236*r))*step(.78,r)*step(r,.93);
  float fine=(1.-smoothstep(.004,.012,abs(fract(t*60.+.5)-.5)*.1047*r))*step(.88,r)*step(r,.93)*.5;
  float rim=(1.-smoothstep(0.,.014,abs(r-.965)))+(1.-smoothstep(0.,.008,abs(r-.74)))*.5;
  vec2 h1=vec2(sin(uP.y),-cos(uP.y)),h2=vec2(sin(uP.z),-cos(uP.z));
  float s1=dot(q,h1),d1=abs(q.x*h1.y-q.y*h1.x),s2=dot(q,h2),d2=abs(q.x*h2.y-q.y*h2.x);
  float hand=(1.-smoothstep(0.,.03*(1.15-s1),d1))*step(-.08,s1)*step(s1,.88)+(1.-smoothstep(0.,.045*(1.15-s2),d2))*step(-.08,s2)*step(s2,.56);
  hand=clamp(hand,0.,1.)*uP.w;
  float al=clamp((tick+fine+rim)*show+hand+(1.-smoothstep(.03,.05,r))*uP.w,0.,1.);
  return vec4(heat(clamp(al*.72+hand*.4,0.,1.)),al+pow(max(0.,1.-r),2.)*.14*uP.x);
}`);
    // 금빛 대못. 위가 못대가리, 아래가 끝이다. p0 끝에서 달아오른 정도.
    F.shader('nail', `vec4 fx(vec2 uv){
  float x=(uv.x-.5)*2.,y=uv.y,head=step(y,.1);
  float w=mix(mix(.3,0.,smoothstep(.74,1.,y)),.92*smoothstep(0.,.025,y),head);
  float body=1.-smoothstep(w-.05,w,abs(x));
  float sh=.3+.7*pow(max(0.,1.-abs(x/max(w,.01)+.38)),2.);
  float rib=mix(1.,.72+.28*sin(y*210.),step(.1,y)*step(y,.3));
  float hot=smoothstep(1.-uP.x,1.,y)*uP.x;
  float h=clamp(sh*rib*.78+head*.16+hot*.7,0.,1.);
  return vec4(heat(h),body);
}`);
    // 못(연못)의 수면. 납작한 면에 쓴다. p0 번진 반지름, p1 잔물결의 속도, p2 꽂힌 자리에서 퍼지는 물마루의 반지름.
    F.shader('pond', `vec4 fx(vec2 uv){
  vec2 q=uv*2.-1.;float r=length(q);
  float n=fbm2(q*3.+vec2(uTime*.2,0.)+uSeed*5.);
  float rip=pow(sin((r-uTime*uP.y*.3)*24.-n*3.)*.5+.5,3.)*smoothstep(1.,.2,r);
  float k=(r-uP.z)/.07,crest=exp(-k*k)*step(.001,uP.z);
  float edge=1.-smoothstep(uP.x-.1,uP.x,r+(n-.5)*.14);
  float moon=pow(max(0.,1.-length(q-vec2(-.25,-.2))*2.6),2.)*.5;
  float h=clamp(.14+rip*.45+crest*1.3+moon,0.,1.);
  return vec4(heat(h),edge*(.62+rip*.2+crest*.4));
}`);
    // 호랑이 줄무늬의 고리. p0 반지름, p1 띠의 폭, p2 줄무늬의 수.
    F.shader('stripes', `vec4 fx(vec2 uv){
  vec2 q=uv*2.-1.;float r=length(q),a=atan(q.y,q.x);
  float n=fbm2(vec2(a*2.2,r*2.6)+uSeed*9.);
  float k=clamp((r-(uP.x-uP.y))/uP.y,0.,1.),band=sin(k*3.14159)*step(uP.x-uP.y,r)*step(r,uP.x);
  float wob=(n-.5)*5.+sin(a*3.+uSeed*20.)*1.2;
  float st=1.-smoothstep(.0,.5,abs(fract((a*uP.z+wob+k*2.4)/6.28318)-.5)*2.-band*.55+.25);
  float al=st*smoothstep(0.,.25,band)*smoothstep(1.,.93,r);
  return vec4(heat(clamp(st*.5+band*.35,0.,1.)),al);
}`);
    // 교지: 가운데에서 양쪽으로 펼쳐지는 두루마리. 보통 섞기로 쓴다. p0 펼쳐진 폭, p1 글이 드러난 폭, p2 글자의 빛.
    F.shader('scroll', `vec4 fx(vec2 uv){
  vec2 q=uv*2.-1.;float open=uP.x,ax=abs(q.x),ay=abs(q.y);
  float inside=step(ax,open)*step(ay,.8);
  float rod=(1.-smoothstep(.02,.055,abs(ax-open)))*step(ay,.96);
  float n=fbm2(q*vec2(3.,5.)+uSeed*3.);
  vec2 g=vec2(q.x*10.+.5,(q.y+.66)*7.),gi=floor(g),gf=fract(g);
  vec4 hs=texture2D(uNoise,(gi+.5+uSeed*29.)/256.);
  float st=step(abs(gf.x-.5),.08)*step(.12,gf.y)*step(gf.y,.88)*step(hs.r,.72);
  float br=step(abs(gf.y-.2-hs.b*.55),.07)*step(abs(gf.x-.5),.33)+step(abs(gf.y-.76),.06)*step(abs(gf.x-.5),.28)*step(hs.g,.5);
  float glyph=clamp(st+br,0.,1.)*step(ay,.62)*step(.12,hs.a)*step(ax,uP.y)*inside;
  float border=inside*step(.7,ay)*step(ay,.74);
  vec3 c=mix(mix(uColor2,uColor.rgb,.5+n*.5),vec3(.07,.05,.04),clamp(glyph+border*.6,0.,1.));
  c=mix(c,uColor2*.55+.25*(1.-abs(q.y)),rod);
  c+=vec3(1.,.82,.4)*uP.z*glyph*1.5;
  return vec4(c,clamp(inside*.95+rod,0.,1.));
}`);
    // 귀갑 방벽: 육각 비늘로 덮인 반구. 면의 가운데가 땅이다. p0 쌓인 정도(아래에서 위로), p1 번쩍임, p3 비늘의 촘촘함.
    F.shader('dome', `vec4 fx(vec2 uv){
  vec2 q=uv*2.-1.;float r=length(q),z=sqrt(max(0.,1.-r*r));
  vec2 sp=q/(1.+z*.6)*uP.w;
  vec2 h=vec2(1.,1.7320508),a1=mod(sp,h)-h*.5,b1=mod(sp-h*.5,h)-h*.5,g=dot(a1,a1)<dot(b1,b1)?a1:b1;
  float hd=max(abs(g.x),dot(abs(g),vec2(.5,.8660254))),edge=smoothstep(.38,.5,hd);
  float rnd=texture2D(uNoise,((sp-g)*7.3+.5+uSeed*31.)/256.).r;
  float th=rnd*.4-q.y*.6;
  float build=smoothstep(th,th+.1,uP.x*1.15);
  float rim=smoothstep(.84,1.,r);
  float k=(-q.y-fract(uTime*.5)*1.4+.2)/.1,sweep=exp(-k*k);
  float inside=step(r,1.)*step(q.y,.02);
  float fl=uP.y*(.35+.65*rnd);
  float al=inside*build*(edge*.85+.05+rim*.5+sweep*.25+fl*.4);
  return vec4(heat(clamp(edge*.5+rim*.45+sweep*.35+fl*.5,0.,1.)),al);
}`);
    // 눈금이 칸칸이 차오르는 호. 가운데 위가 호의 한가운데다. p0 찬 칸의 수, p1 칸의 수, p2 깜박임.
    F.shader('meter', `vec4 fx(vec2 uv){
  vec2 q=uv*2.-1.;float r=length(q),a=atan(q.x,-q.y),t=(a+2.2)/4.4;
  float arc=step(0.,t)*step(t,1.)*(1.-smoothstep(.07,.1,abs(r-.82)));
  float i=floor(t*uP.y),f=fract(t*uP.y),gap=smoothstep(0.,.07,f)*smoothstep(1.,.93,f);
  float on=clamp(uP.x-i,0.,1.);
  float fl=1.-uP.z*.6*step(.5,noise(vec2(uTime*34.,i*3.7)));
  float lit=on*fl,core=1.-abs(r-.82)*9.;
  return vec4(heat(clamp(lit*(.45+.55*core),0.,1.))+(1.-on)*uColor2*.3,arc*gap*(.22+.78*lit));
}`);
    // 불사조의 날개 한쪽. 면의 왼쪽 아래가 어깨다(반대쪽 날개는 면을 뒤집어 쓴다). p0 펼친 정도, p1 깃의 수, p2 깃이 떠는 속도, p3 짙기.
    F.shader('wing', `vec4 fx(vec2 uv){
  vec2 q=vec2(uv.x,1.-uv.y);float r=length(q),a=atan(q.y,q.x)+r*.5-.12;
  float spread=max(uP.x*1.4,.01),k=a/spread,inside=step(0.,k)*step(k,1.);
  float n=fbm2(vec2(k*5.+uSeed*5.,r*3.5-uTime*2.2)),h=0.;
  for(int L=0;L<3;L++){
    float fl=float(L),cnt=uP.y*(1.+fl*.7),u=k*cnt+fl*.37,fe=fract(u),fi=floor(u);
    float len=(.36+.64*sin(clamp((fi+.5)/cnt,0.,1.)*2.5+.35))*(1.-fl*.28)*(.92+.08*sin(uTime*uP.z+fi*1.7))*min(1.,uP.x*1.4);
    float side=abs(fe-.5),vane=(1.-smoothstep(.34,.5,side+(n-.5)*.14))*(1.-smoothstep(len*.72,len,r+(n-.5)*.1+side*len*.5))*smoothstep(.02,.1,r);
    float quill=(1.-smoothstep(0.,.045,side))*step(r,len*.86);
    h=max(h,vane*(.3+fl*.22+n*.3+(1.-side*2.)*.15)+quill*.25*vane);
  }
  h=clamp(h+(1.-smoothstep(0.,.22,r))*.75,0.,1.)*inside;
  return vec4(heat(h),clamp(h*1.3,0.,1.)*uP.w);
}`);
    // 일곱 조각 숫자판. p0 보여 줄 수, p1 자릿수(1~3).
    F.shader('seg', `float is(float n,float k){return 1.-step(.5,abs(n-k));}
float bar(vec2 p,vec2 c,vec2 hs){vec2 d=abs(p-c)-hs;return 1.-smoothstep(0.,.04,max(d.x,d.y));}
float digit(vec2 p,float n){
  float a=1.-is(n,1.)-is(n,4.),b=1.-is(n,5.)-is(n,6.),c=1.-is(n,2.),d=1.-is(n,1.)-is(n,4.)-is(n,7.);
  float e=is(n,0.)+is(n,2.)+is(n,6.)+is(n,8.),f=is(n,0.)+is(n,4.)+is(n,5.)+is(n,6.)+is(n,8.)+is(n,9.),g=1.-is(n,0.)-is(n,1.)-is(n,7.);
  float s=a*bar(p,vec2(0.,.8),vec2(.27,.06))+g*bar(p,vec2(0.,0.),vec2(.27,.06))+d*bar(p,vec2(0.,-.8),vec2(.27,.06));
  s+=f*bar(p,vec2(-.38,.4),vec2(.06,.29))+b*bar(p,vec2(.38,.4),vec2(.06,.29))+e*bar(p,vec2(-.38,-.4),vec2(.06,.29))+c*bar(p,vec2(.38,-.4),vec2(.06,.29));
  return clamp(s,0.,1.);
}
vec4 fx(vec2 uv){
  float cnt=max(1.,uP.y),x=uv.x*cnt,i=floor(x),v=floor(uP.x+.5);vec2 p=vec2((fract(x)-.5)*1.3,(1.-uv.y*2.)*1.12);
  float n=floor(mod(v/pow(10.,cnt-1.-i)+.001,10.));
  float lit=digit(p,n)*step(0.,uv.x)*step(uv.x,1.),ghost=digit(p,8.)*.06;
  return vec4(heat(clamp(lit*.8,0.,1.)),(lit+ghost)*(.88+.12*sin(uTime*44.)));
}`);
    // 홈플레이트 모양의 방벽. p0 세워진 정도(위에서 아래로), p1 번쩍임.
    F.shader('plate', `vec4 fx(vec2 uv){
  vec2 q=uv*2.-1.;q.y=-q.y;
  float d=max(max(abs(q.x)-.72,q.y-.7),abs(q.x)-q.y*.96-.72);
  float edge=1.-smoothstep(0.,.045,abs(d)),inner=1.-smoothstep(0.,.028,abs(d+.15)),fill=step(d,0.);
  float n=fbm2(q*3.+vec2(0.,uTime*.6)+uSeed*5.);
  float k=(q.y-1.+fract(uTime*.75)*2.3)/.09,scan=exp(-k*k);
  float build=smoothstep(.0,.08,uP.x*2.15-(1.-q.y));
  float al=(edge+inner*.5+fill*(.1+n*.14+scan*.32+uP.y*.5))*build;
  return vec4(heat(clamp(edge*.8+inner*.3+scan*.3+uP.y,0.,1.)),al);
}`);
    // 소리의 기둥들(이퀄라이저). p0 높이, p1 기둥의 수, p2 출렁이는 빠르기, p3 한꺼번에 끝까지 차오른 정도.
    F.shader('eq', `vec4 fx(vec2 uv){
  float x=uv.x*uP.y,i=floor(x),f=fract(x),y=1.-uv.y,tk=uTime*uP.z;
  float h0=texture2D(uNoise,vec2(i+.5,floor(tk)+.5)/256.).r,h1=texture2D(uNoise,vec2(i+.5,floor(tk)+1.5)/256.).r;
  float hgt=mix(mix(h0,h1,fract(tk))*(.3+.7*sin(clamp(uv.x,0.,1.)*3.14159)),.55+.45*h0,uP.w)*uP.x;
  float col=step(.16,f)*step(f,.84),cell=step(.2,fract(y*20.));
  float on=step(y,hgt)*col*cell,cap=(1.-smoothstep(0.,.016,abs(y-hgt-.03)))*col*step(.01,uP.x);
  return vec4(heat(clamp(on*(.3+y*.9)+cap,0.,1.)),(on*.8+cap)*(1.-y*.2));
}`);
    // 바둑판. 납작한 면에 쓰며 먼 쪽(위)이 좁다. 보통 섞기로 쓴다. p0 그려진 정도, p1 판의 짙기, p2 줄의 빛.
    F.shader('goban', `vec4 fx(vec2 uv){
  vec2 q=uv*2.-1.;q.x*=1.-q.y*.22;vec2 a=abs(q);float m=max(a.x,a.y);
  vec2 gf=abs(fract((q*.5+.5)*8.+.5)-.5);
  float line=(1.-smoothstep(0.,.05,min(gf.x,gf.y)))*step(m,1.01),star=0.;
  for(int j=0;j<3;j++)for(int i=0;i<3;i++)star+=1.-smoothstep(.035,.06,length(q-vec2(float(i),float(j))*.5+.5));
  float show=1.-smoothstep(uP.x*1.6-.15,uP.x*1.6,length(q));
  float al=clamp(line+star,0.,1.)*show,wood=step(m,1.04)*uP.y*show;
  return vec4(mix(uColor2,uColor.rgb,al)+al*uP.z,clamp(wood*.82+al,0.,1.));
}`);
    // 바둑돌. 보통 섞기로 쓴다. p0 흰 돌(1)인지 검은 돌(0)인지, p1 번쩍임.
    F.shader('stone', `vec4 fx(vec2 uv){
  vec2 q=uv*2.-1.;float r=length(q),disc=1.-smoothstep(.86,.98,r);
  float spec=pow(max(0.,1.-length(q-vec2(-.3,-.36))*1.9),2.5);
  vec3 c=mix(vec3(.05,.05,.07),vec3(.9,.9,.86),uP.x)*(.62+.38*(1.-r))+spec*mix(.5,.3,uP.x);
  return vec4(c+uColor.rgb*uP.y,disc);
}`);
    // 도는 동전. p0 도는 각(앞면은 해, 뒷면은 겹고리).
    F.shader('coin', `vec4 fx(vec2 uv){
  vec2 q=uv*2.-1.;float c=cos(uP.x),w=max(abs(c),.07);
  vec2 p=vec2(q.x/w,q.y);float r=length(p),a=atan(p.y,p.x),disc=1.-smoothstep(.92,1.,r),rim=smoothstep(.74,.8,r)*disc;
  float sun=(1.-smoothstep(.2,.26,r))+(1.-smoothstep(.05,.11,abs(fract(a*1.2732)-.5)*r*1.6))*step(.32,r)*step(r,.64);
  float rings=(1.-smoothstep(0.,.05,abs(r-.52)))+(1.-smoothstep(0.,.05,abs(r-.28)))+(1.-smoothstep(.05,.09,r));
  float mark=mix(rings,sun,step(0.,c))*step(r,.7);
  float glint=pow(max(0.,1.-abs(p.x+p.y*.4-sin(uP.x)*1.5)),6.);
  float h=clamp((.3+rim*.3+mark*.4)*(.5+.5*abs(c))+glint*.7,0.,1.);
  return vec4(heat(h),disc);
}`);
    // 어둠 속에서 뜨는 눈들. 보통 섞기로 쓴다. p0 뜬 정도, p1 줄의 수, p2 눈이 없는 칸의 비율, p3 짙기. q0·q1은 눈들이 바라보는 곳(면 위의 자리), q2는 면의 가로세로 비.
    F.shader('eyes', `vec4 fx(vec2 uv){
  vec2 g=uv*vec2(uP.y*uQ.z,uP.y),gi=floor(g),gf=fract(g);
  vec4 h=texture2D(uNoise,(gi+.5+uSeed*19.)/256.);
  vec2 c=.5+(h.xy-.5)*.46,p=(gf-c)/(.2+h.z*.2);
  float open=clamp(uP.x*1.7-h.w*.7,0.,1.)*(1.-step(.975,fract(uTime*.4+h.z*7.)));
  float lid=open*(1.-p.x*p.x)*.5;
  float eye=step(abs(p.x),1.)*(1.-smoothstep(lid-.07,lid,abs(p.y)));
  vec2 to=(uQ.xy-uv)*vec2(uQ.z,1.),look=to/(length(to)+.0001)*.24;
  float ir=length(p-look),iris=1.-smoothstep(.3,.37,ir);
  float slit=(1.-smoothstep(.04,.085,abs(p.x-look.x)))*(1.-smoothstep(.2,.3,abs(p.y-look.y)));
  vec3 col=mix(uColor2,uColor.rgb*(1.15-ir),iris);
  col=mix(col,vec3(0.),iris*slit);
  col+=(1.-smoothstep(0.,.08,length(p-look-vec2(-.1,-.13))))*iris*.7;
  float far=smoothstep(.08,.3,length(to));
  return vec4(col,eye*step(uP.z,h.x)*far*uP.w);
}`);
    // 붉은 달. p0 달을 가린 그림자의 크기, p1 그림자가 비켜난 정도.
    F.shader('moon', `vec4 fx(vec2 uv){
  vec2 q=uv*2.-1.;float r=length(q),R=.6,disc=1.-smoothstep(R-.015,R,r);
  float n=fbm(q*2.6+uSeed*7.),cr=smoothstep(.5,.62,noise(q*5.+3.));
  float limb=sqrt(max(0.,1.-r*r/(R*R)));
  float sh=smoothstep(uP.x-.06,uP.x+.06,length(q-vec2(uP.y-.2,-.05))/R);
  float h=clamp((.3+n*.6-cr*.2)*(.4+.6*limb),0.,1.)*sh;
  float halo=pow(max(0.,1.-(r-R)/(1.-R)),3.)*step(R,r)*.45*smoothstep(0.,1.,uP.y);
  return vec4(heat(h)+halo*uColor.rgb,disc+halo);
}`);
    // 미러볼. 보통 섞기로 쓴다. p0 도는 속도, p1 거울 조각의 촘촘함, p2 반짝임의 빠르기.
    F.shader('disco', `vec4 fx(vec2 uv){
  vec2 q=uv*2.-1.;float r=length(q),z=sqrt(max(0.,1.-r*r));
  float lon=atan(q.x,z)+uTime*uP.x,lat=asin(clamp(q.y,-1.,1.));
  vec2 g=vec2(lon,lat)*uP.y/3.14159,gi=floor(g),gf=fract(g);
  float tile=smoothstep(.04,.12,gf.x)*smoothstep(.04,.12,gf.y)*smoothstep(.96,.88,gf.x)*smoothstep(.96,.88,gf.y);
  vec4 h=texture2D(uNoise,(gi+.5+uSeed*13.)/256.);
  float sp=pow(max(0.,sin(lon*3.+h.r*6.28+uTime*uP.z)),10.)*step(.4,h.g);
  vec3 hue=.6+.4*cos(6.28318*(h.b+vec3(0.,.33,.67)));
  vec3 c=mix(vec3(.13,.14,.2),vec3(.7,.76,.9),h.r*.7)*(.2+.8*pow(z,.6))*tile+hue*sp*1.8*tile;
  return vec4(c,1.-smoothstep(.96,1.,r));
}`);
    // 미러볼이 무대에 뿌리는 빛점들. q0·q1은 미러볼의 자리(면 위), q2는 면의 가로세로 비. p0 고리의 촘촘함, p1 도는 속도, p2 짙기.
    F.shader('spots', `vec4 fx(vec2 uv){
  vec2 d=(uv-uQ.xy)*vec2(uQ.z,1.);float r=length(d),ring=r*uP.x,ri=floor(ring),seg=6.+ri*3.;
  float an=(atan(d.y,d.x)+uTime*uP.y*(mod(ri,2.)<.5?1.:-1.))/6.28318*seg+ri*.37,ai=floor(an);
  vec4 h=texture2D(uNoise,(vec2(mod(ai,seg),ri)+.5+uSeed*7.)/256.);
  vec2 p=vec2((fract(an)-.5)*6.28318*ring/seg,fract(ring)-.5);
  float spot=1.-smoothstep(.1,.3,length(p));
  vec3 hue=.55+.45*cos(6.28318*(h.b+uTime*.12+vec3(0.,.33,.67)));
  return vec4(hue,spot*step(.38,h.r)*uP.z*smoothstep(.03,.14,r));
}`);
    // 불이 들어오는 춤판. 납작한 면에 쓰며 먼 쪽(위)이 좁다. p0 짙기, p1 칸의 수, p2 박자.
    F.shader('floor', `vec4 fx(vec2 uv){
  vec2 q=uv*2.-1.;float per=1./(1.4+q.y*.62);
  vec2 g=vec2(q.x*per*1.9,(q.y+1.)*per*2.3)*uP.y,gi=floor(g),gf=fract(g);
  float tile=smoothstep(.03,.1,gf.x)*smoothstep(.03,.1,gf.y)*smoothstep(.97,.9,gf.x)*smoothstep(.97,.9,gf.y);
  float beat=floor(uTime*uP.z);
  vec4 h=texture2D(uNoise,(gi+vec2(beat*3.,beat*7.)+.5+uSeed*5.)/256.);
  vec3 hue=.55+.45*cos(6.28318*(h.g+vec3(0.,.33,.67)));
  float lit=step(.5,h.r),fade=smoothstep(1.,.5,abs(q.x))*smoothstep(-1.,-.72,q.y)*smoothstep(1.,.8,q.y);
  return vec4(hue*(.14+lit*.95*(1.-fract(uTime*uP.z)*.5))*tile,tile*fade*uP.x*(.3+lit*.7));
}`);

    // ================= 무늬: 화면 렌즈 =================
    // 만화경: 초점을 둘러싼 풍경이 열두 장의 거울로 접힌다. p0 접힌 정도, p1 거울의 수, p2 도는 각, p3 범위의 반지름.
    F.shader('lens:kalei', `vec4 fx(vec2 uv){
  vec2 d=uv-uQ.xy;d.x*=uQ.w;float r=length(d),seg=6.28318/max(uP.y,2.);
  float k=abs(mod(atan(d.y,d.x)+uP.z,seg)-seg*.5),aa=k+1.2;
  vec2 m=vec2(cos(aa),sin(aa))*r;m.x/=uQ.w;
  float near=1.-smoothstep(uP.w*.72,uP.w,r);
  vec4 c=scene(mix(uv,uQ.xy+m,uP.x*near));
  float seam=(1.-smoothstep(0.,.006,(seg*.5-k)*r))+(1.-smoothstep(0.,.006,k*r));
  c.rgb+=uColor2*seam*.4*uP.x*near*c.a*smoothstep(.02,.1,r);
  c.rgb+=uColor2*(1.-smoothstep(0.,.012,abs(r-uP.w*.86)))*.5*uP.x*c.a;
  return c*smoothstep(0.,.06,uP.x*near);
}`);
    // 아지랑이: 열기가 풍경을 일렁이게 한다. p0 세기, p1 범위의 반지름, p2 달아오른 빛.
    F.shader('lens:haze', `vec4 fx(vec2 uv){
  vec2 d=uv-uQ.xy;d.x*=uQ.w;float m=1.-smoothstep(uP.y*.35,uP.y,length(d));
  float n=fbm2(vec2(uv.x*uQ.w*9.,uv.y*6.+uTime*2.4)+uSeed*3.)-.5,n2=noise(vec2(uv.x*uQ.w*22.,uv.y*14.+uTime*4.6))-.5;
  vec4 c=scene(uv+vec2(n+n2*.5,n2*.4)*uP.x*m);
  c.rgb+=uColor2*uP.z*m*(.5+n)*c.a;
  return c*smoothstep(.0002,.002,uP.x*m);
}`);
    // 김 서린 유리창. 손끝이 초점 둘레로 그린 동그라미만 맑게 닦인다. p0 김의 짙기, p1 동그라미가 그려진 정도(위에서 시계 방향).
    // color[0]은 동그라미의 반지름, color[1]은 닦인 자국의 굵기(화면 높이 기준).
    F.shader('lens:fog', `vec4 fx(vec2 uv){
  vec2 d=uv-uQ.xy;d.x*=uQ.w;float r=length(d),a=atan(d.x*cos(uQ.z),-d.y);if(a<0.)a+=6.28318;
  float n=fbm2(uv*vec2(uQ.w,1.)*5.+uSeed*5.);
  vec2 o=vec2(.011/uQ.w,.011)*uP.x;
  vec4 s=scene(uv),b=(scene(uv+o)+scene(uv-o)+scene(uv+vec2(o.x,-o.y))+scene(uv+vec2(-o.x,o.y))+scene(uv+vec2(o.x*1.6,0.))+scene(uv-vec2(o.x*1.6,0.))+scene(uv+vec2(0.,o.y*1.6))+scene(uv-vec2(0.,o.y*1.6)))*.125;
  float band=abs(r-uColor.r),drawn=step(a,uP.y*6.4)*step(.004,uP.y);
  float wipe=(1.-smoothstep(uColor.g*.6,uColor.g,band))*drawn;
  float fog=uP.x*(.7+.3*n)*(1.-wipe);
  vec3 milk=mix(b.rgb,uColor2*b.a,.58);
  vec4 c=vec4(mix(s.rgb,milk,fog),s.a);
  float edge=(1.-smoothstep(0.,uColor.g*.3,abs(band-uColor.g*.9)))*drawn;
  float bead=step(.86,ntex(vec2(a*14.,r*40.)).r)*edge;
  c.rgb+=(edge*.2+bead*.5)*uP.x*s.a;
  return c*smoothstep(0.,.04,uP.x);
}`);
    // 낡은 필름: 흑백, 거친 입자, 세로 긁힘, 대상만 남기고 닫히는 조리개. p0 흑백의 정도, p1 조리개의 반지름, p2 입자, p3 색조.
    // color[0]은 초점에서 타 들어가는 구멍의 반지름이다(필름이 녹아 색이 돌아온다).
    F.shader('lens:noir', `vec4 fx(vec2 uv){
  vec2 d=uv-uQ.xy;d.x*=uQ.w;float r=length(d);
  vec4 c=scene(uv);float l=dot(c.rgb,vec3(.3,.59,.11));
  l=pow(l/max(c.a,.001),.62)*c.a;l=clamp((l-.38*c.a)*1.45+.4*c.a,0.,c.a);
  float grain=(texture2D(uNoise,(uv*vec2(uQ.w,1.)*190.+floor(uTime*24.)*17.3)/256.).r-.5)*uP.z;
  float scratch=step(.993,texture2D(uNoise,vec2(floor(uv.x*uQ.w*210.)+.5,floor(uTime*16.)+.5)/256.).g)*uP.z*1.5;
  vec3 g=(vec3(l)+(grain*(.3+l*.9)+scratch)*c.a)*mix(vec3(1.),uColor2*1.5,uP.w);
  c.rgb=mix(c.rgb,g,uP.x)*(1.-smoothstep(.3,.95,r)*.5*uP.x);
  float iris=1.-smoothstep(uP.y-.04,uP.y,r);
  c.rgb*=iris;c.a=mix(1.,c.a,iris);
  float bn=r+(fbm2(d*7.+uSeed*5.)-.5)*.2,lit=step(.001,uColor.r);
  c.rgb=mix(c.rgb,vec3(1.,.5,.12)*1.4,(1.-smoothstep(0.,.045,abs(bn-uColor.r)))*.9*lit);
  c*=1.-smoothstep(uColor.r+.02,uColor.r-.02,bn)*lit;
  return c*smoothstep(0.,.05,uP.x);
}`);
    // 차오르는 바닷물: 수면 아래의 풍경이 일렁이고 푸르게 가라앉는다. p0 수면의 높이(0 바닥 ~ 1 가득), p1 일렁임, p2 물빛의 짙기.
    F.shader('lens:tide', `vec4 fx(vec2 uv){
  float wl=1.-uP.x+(sin(uv.x*uQ.w*9.+uTime*2.6)*.012+sin(uv.x*uQ.w*23.-uTime*4.)*.005)*uP.y;
  float under=smoothstep(wl-.004,wl+.004,uv.y);
  vec4 c=scene(uv+vec2(sin(uv.y*38.+uTime*3.)*.004/uQ.w,cos(uv.x*uQ.w*30.+uTime*2.4)*.003)*uP.y*under);
  float ca=fbm2(vec2(uv.x*uQ.w*6.+uTime*.5,uv.y*9.-uTime*.8)+uSeed*3.),caustic=pow(1.-abs(ca-.5)*2.,6.);
  float depth=clamp((uv.y-wl)*1.8,0.,1.);
  vec3 tint=mix(uColor2*1.5,uColor2*.4,depth);
  c.rgb=mix(c.rgb,c.rgb*tint*1.6+tint*.16*c.a,under*uP.z);
  c.rgb+=caustic*.24*under*uP.z*c.a*(1.-depth*.6)*vec3(.6,.95,1.);
  float foam=(1.-smoothstep(0.,.007,abs(uv.y-wl)))*step(.004,uP.x);
  c.rgb=mix(c.rgb,vec3(1.)*c.a,foam*.75);
  return c*max(under,foam)*step(.004,uP.x);
}`);
    // 거울 속의 또 다른 나. 초점 둘레의 타원 안에, 거울면 건너편의 풍경이 뒤집혀 비친다. p0 타원의 크기, p1 색이 뒤집힌 정도, p2 금이 간 정도.
    // color[0]은 초점에서 거울면까지의 거리(화면 너비 기준)이고, 거울면은 시전자 쪽에 있다.
    F.shader('lens:twin', `vec4 fx(vec2 uv){
  vec2 d=uv-uQ.xy;d.x*=uQ.w;float e=length(d*vec2(1.,.6));
  float n=fbm2(d*6.+uTime*.4+uSeed*3.);
  float m=1.-smoothstep(uP.x*.9,uP.x,e+(n-.5)*.02);
  float mx=uQ.x-uColor.r*cos(uQ.z);
  vec4 c=scene(vec2(2.*mx-uv.x,uv.y));
  c.rgb=mix(c.rgb,(c.a-c.rgb)*uColor2*1.4+uColor2*.1*c.a,uP.y);
  c.rgb+=uColor2*smoothstep(uP.x*.74,uP.x*.96,e)*1.1;
  vec2 cd=d*8.,ci=floor(cd),cf=fract(cd);vec2 hh=texture2D(uNoise,(ci+.5+uSeed*23.)/256.).xy;
  c.rgb+=(1.-smoothstep(0.,.06,abs(cf.x-hh.x)+abs(cf.y-hh.y)*.3))*uP.z*.8+(1.-smoothstep(0.,.008,abs(d.x*.7+d.y*.7-(n-.5)*.06)))*uP.z;
  return vec4(c.rgb,1.)*m*step(.003,uP.x);
}`);
    // 녹아내리는 화면: 풍경이 세로줄마다 다른 빠르기로 흘러내린다. p0 흘러내린 정도, p1 세로줄의 수, p2 색 갈라짐. color[0]은 범위의 반지름(0이면 화면 전체).
    F.shader('lens:melt', `vec4 fx(vec2 uv){
  vec4 h=texture2D(uNoise,vec2(floor(uv.x*uQ.w*uP.y)+.5,7.5+uSeed*11.)/256.);
  vec2 d=uv-uQ.xy;d.x*=uQ.w;
  float near=uColor.r>0.?1.-smoothstep(uColor.r*.55,uColor.r,length(d)):1.;
  float drop=uP.x*(.25+h.r*h.r*1.6)*(.6+.4*sin(uv.x*uQ.w*uP.y*.7+h.g*6.))*near;
  vec2 u=vec2(uv.x,uv.y-drop);
  vec4 c=scene(u);c.r=scene(u+vec2(uP.z*drop*4.,0.)).r;c.b=scene(u-vec2(uP.z*drop*4.,0.)).b;
  c=mix(c,vec4(0.,0.,0.,1.),step(u.y,0.));
  c.rgb=mix(c.rgb,c.rgb*uColor2*1.8,clamp(drop*5.,0.,.7));
  return c*smoothstep(0.,.004,drop);
}`);

    // 일리온의 조커. 샷 업에서 얼어붙은 패 가운데 한 장만 뒤집혀 나온다.
    F.paint('paint:card-joker', 200, 280, (g, w, h) => {
        const r = 18;
        g.beginPath(); g.moveTo(r, 0); g.arcTo(w, 0, w, h, r); g.arcTo(w, h, 0, h, r); g.arcTo(0, h, 0, 0, r); g.arcTo(0, 0, w, 0, r); g.closePath();
        g.fillStyle = '#0b0d16'; g.fill(); g.strokeStyle = '#8fe6ff'; g.lineWidth = 6; g.stroke();
        g.lineWidth = 2; g.strokeStyle = 'rgba(143,230,255,.5)'; g.strokeRect(18, 18, w - 36, h - 36);
        // 세 갈래 모자와 방울, 그 아래의 웃는 입
        g.fillStyle = '#eafaff';
        g.beginPath(); g.moveTo(52, 150); g.quadraticCurveTo(28, 92, 40, 70); g.quadraticCurveTo(70, 96, 84, 128);
        g.quadraticCurveTo(88, 70, 100, 44); g.quadraticCurveTo(112, 70, 116, 128);
        g.quadraticCurveTo(130, 96, 160, 70); g.quadraticCurveTo(172, 92, 148, 150); g.closePath(); g.fill();
        [[40, 66], [100, 40], [160, 66]].forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 9, 0, TAU); g.fill(); });
        g.fillRect(46, 154, 108, 12);
        g.lineWidth = 7; g.strokeStyle = '#eafaff'; g.lineCap = 'round'; g.beginPath(); g.arc(100, 186, 38, .2, PI - .2); g.stroke();
        g.fillStyle = '#8fe6ff'; g.beginPath(); g.moveTo(100, 232); g.lineTo(112, 248); g.lineTo(100, 264); g.lineTo(88, 248); g.closePath(); g.fill();
    });

    // 녹음된 소리의 타격점(초). S.hit은 이만큼 앞당겨 틀어 소리의 정점이 장면의 순간에 떨어지게 한다.
    Object.assign(F.soundHits, { reverse_swell: 1.36, thunder_crack: .12, hammer_nail: .03, gate_slam: .1, steam_burst: .12, glove_pop: .04, stone_click: .02, revolver_cock: .11, breaker_switch: .08, coin_drop: .05, ocean_wave: .6, static_burst: .23 });

    // ================= 공용 =================
    const EASE = F.EASE;
    // 화면 한가운데의 x. 좌우가 뒤집힌 무대에서도 화면 전체를 덮는 면이 가운데에 놓인다.
    const midX = S => S.scene.mirror ? 2 * S.scene.axis - S.W / 2 : S.W / 2;
    // 글자와 시계처럼 방향이 있는 면은 뒤집힌 무대에서 폭을 되돌려 바로 읽히게 한다.
    const upright = (S, w) => S.scene.mirror ? -w : w;
    // 노드를 경로 따라 옮긴다. legs: [[시작, 길이, 경로, ease], ...] 시각은 노드가 태어난 때부터 센다.
    function travel(node, legs) {
        return node.tick((p, t) => {
            for (let i = legs.length - 1; i >= 0; i--) {
                const leg = legs[i];
                if (t >= leg[0] || !i) { const q = leg[2]((leg[3] || EASE.out3)(clamp((t - leg[0]) / leg[1]))); p.x = q[0]; p.y = q[1]; return; }
            }
        });
    }
    // 서버가 컷인과 함께 실어 보내는 시전의 세부값(berserk.js의 shown): 타수(strikes), 배수(factor), 소모한 시간(used), 잃은 체력(lost).
    const detailOf = S => S.event.berserkCutscene && S.event.berserkCutscene.detail || {};
    // 광폭의 장막: 화면 가장자리가 스킬의 빛깔로 죄어든다. 모든 광폭 장면이 이 테두리 안에서 벌어진다.
    function veil(S, color, t, hold, o) {
        const q = o || {};
        if (S.reduced || S.minor) return null;
        return S.field('veil', { x: midX(S), y: S.H / 2, w: S.W * 1.04, h: S.H * 1.04, color: lite(color, .2), color2: q.color2 || dark(color, .25), p0: 0, p1: q.pulse || 9, add: 0, seed: S.rnd(t * 7 + 3), z: -30 }, t)
            .to({ p0: q.close == null ? .6 : q.close }, q.rise || .3, 'out3').wait(hold).to({ p0: 0, alpha: 0 }, q.fall || .4, 'in').end();
    }
    // 대상이 맞는 순간의 공통 마무리: 넉백, 흔들림, 멈춤.
    function struck(S, t, power, o) {
        const q = o || {};
        knock(S, t, power, { lift: q.lift || 0 });
        if (!S.minor) { S.shake(10 + power * 20, .3 + power * .3, t); S.stop(50 + power * 70, t); }
    }

    // ================= 점화 =================
    // 컷씬이 도는 동안의 무대. 호스트가 컷씬 길이(event.cutMs)를 넘겨주면 그 길이에 맞춘다.
    F.define(rage('ignite'), { impact: 0, cast: 0, dur: 3.3, images: [], sounds: ['rage_ignite', 'heartbeat', 'reverse_swell'] }, S => {
        // 가장자리에서 장막이 죄어들고 발밑이 갈라진다. 심장이 두 번 뛰고, 떠 있던 불티가 한꺼번에 몸으로 빨려 든다.
        const u = S.U, A = S.A, g = S.gA, hold = clamp((Number(S.event.cutMs) || 1900) / 1000, .7, 3.1);
        const tone = TONE[S.event.skillName] || C.blood, hot = lite(tone, .4);
        S.dim(.6, 0, hold - .12, A, .3, .22);
        veil(S, tone, 0, hold - .5, { close: .8, rise: hold * .72, fall: .2, pulse: 12 });
        S.sfx('rage_ignite', 0, { vol: .8 }); S.hit('reverse_swell', hold, { vol: .5 });
        K.crack(S, A.x, g, u * .36, .05, hold - .5, { color: tone, n: 11, grow: hold * .55 });
        S.field('aura', { x: A.x, y: g - u * .31, w: u * .36, h: u * .62, color: hot, color2: tone, p0: .05, p1: 2.8, p2: .5, alpha: 0, seed: S.rnd(3), z: 1 }, .1)
            .to({ alpha: .85, p0: 1 }, hold * .62, 'in').to({ alpha: 0, p0: 1.3, w: u * .18 }, .22, 'in').end();
        quake(S, 'a', .1, hold - .2, u * .005, .2);
        K.embers(S, A.x, g, 44, tone, .1, { radius: u * .22, flat: .3, speed: .34, rise: .34, life: [.6, 1.2], over: hold - .7 });
        for (let i = 0; i < 2; i++) {
            const t = hold * (.3 + i * .3);
            S.sfx('heartbeat', t, { vol: .85, rate: .9 + i * .12, cool: 0, vary: 0 });
            S.shape('ring', { x: A.x, y: A.y, w: u * .12, h: u * .12, color: tone, p0: .82, p1: .09, alpha: .85, z: 2 }, t).to({ w: u * (.8 + i * .4), h: u * (.8 + i * .4), alpha: 0 }, .5, 'out3').end();
            S.pose('a', {}, t).to({ sx: 1.06, sy: 1.06, flash: .4 }, .06, 'out').to({ sx: 1, sy: 1, flash: 0 }, .24, 'io').end();
            if (!S.minor) S.shake(5 + i * 4, .18, t);
        }
        S.burst({ x: A.x, y: A.y, n: 48, t: hold - .36, cell: 'spark', ring: u * .52, radial: -1, speed: [u * 1.5, u * 2.1], life: [.2, .3], size: [u * .014, u * .032], color: C.white, color2: tone, stretch: 1.2, over: .1 });
        S.lens('pinch', { x: A.x, y: A.y, p0: 0, p1: .2, p2: 0 }, hold - .4).to({ p0: .45 }, .34, 'in').to({ p0: 0 }, .08, 'out').end();
        K.glow(S, A.x, A.y, u * .22, hot, hold - .05, .32); K.flare(S, A.x, A.y, u * .2, C.white, hold - .04, .3);
    });

    // ================= 광폭 스킬 =================
    def(skill('유드 베트'), { impact: 1.4, cast: 2.3, images: [], sounds: ['tick', 'reverse_swell', 'blade_ring', 'slash_d', 'glass_big', 'boom_low', 'shimmer'] }, S => {
        // 시간의 거울. 대상의 둘레에 문자반이 한 눈금씩 켜지고, 세계가 열두 장의 거울로 접힌다.
        // 두 바늘이 점점 빨리 돌다 열두 시에서 가위처럼 맞물리는 순간 세계가 세로로 베인다. 빛의 구슬 여섯이 시전자 곁에 잔상으로 남는다.
        const u = S.U, A = S.A, T = S.T, tone = TONE['유드 베트'], pale = lite(tone, .5), deep = [.2, .42, .9], R = Math.min(u * .4, S.W * .36), hit = 1.4;
        S.dim(.74, 0, 1.75, T, .18, .4); veil(S, tone, 0, 1.6);
        S.hit('reverse_swell', hit, { vol: .5 });
        for (let i = 0; i < 12; i++) S.sfx('tick', .1 + i * .058, { vol: .28 + i * .025, rate: .9 + i * .05, cool: 0, vary: 0 });
        S.sfx('slash_d', hit - .03, { vol: .9 }); S.sfx('blade_ring', hit, { vol: .6 }); S.sfx('glass_big', hit + .02, { vol: .75 }); S.hit('boom_low', hit, { vol: .8 }); S.hit('shimmer', 1.95, { vol: .5 });
        chant(S, .05, 1.25, { lift: .03, flash: .2 });
        const dial = S.field('dial', { x: T.x, y: T.y, w: upright(S, R * 2), h: R * 2, color: pale, color2: deep, p0: 0, p1: -TAU * 3, p2: TAU * 2, p3: 0, z: 2 }, .08);
        dial.to({ p0: 1 }, .7, 'lin').at(.3).to({ p3: 1 }, .3, 'out').at(.3).to({ p1: 0, p2: 0 }, hit - .3, 'in3')
            .at(hit).to({ w: upright(S, R * 2.5), h: R * 2.5, alpha: 0 }, .32, 'out3').end();
        S.lens('kalei', { x: T.x, y: T.y, p0: 0, p1: 12, p2: 0, p3: R / S.H * 1.12, color2: tone }, .42)
            .to({ p0: 1 }, .62, 'io').with({ p2: .52 }, hit - .42, 'in').at(hit - .02).to({ p0: 0 }, .06, 'out').end();
        // 빛의 구슬 여섯: 문자반의 짝수 시에 가 앉았다가, 베인 뒤 시전자 곁으로 돌아와 잔상이 된다.
        for (let i = 0; i < 6; i++) {
            const a = -PI / 2 + i * PI / 3, born = .22 + i * .07, px = T.x + Math.cos(a) * R * .86, py = T.y + Math.sin(a) * R * .86;
            const hx = A.x + Math.cos(a) * u * .17, hy = A.y - u * .04 + Math.sin(a) * u * .15;
            const orb = S.shape('glow', { x: A.x, y: A.y, w: u * .07, h: u * .07, color: pale, alpha: 0, p0: 1.4, z: 4 }, born);
            travel(orb, [[0, .42, path.bow(A.x, A.y - u * .08, px, py, u * .12, 0)], [hit + .1 - born, .42, path.bow(px, py, hx, hy, u * .1, 0), EASE.io]]);
            orb.to({ alpha: 1 }, .1).at(hit).to({ w: u * .15, h: u * .15 }, .05).to({ w: u * .06, h: u * .06 }, .2).at(2).to({ alpha: 0, w: u * .16, h: u * .16 }, .28, 'out').end();
            if (i < 3) K.stroke(S, 'slash', path.line(px, py, T.x - Math.cos(a) * R * .86, T.y - Math.sin(a) * R * .86), hit - .05 + i * .025, .24, { width: u * .1, color: C.white, color2: tone, lead: .3, lag: .2, trail: .6, z: 5 });
            K.flare(S, hx, hy, u * .05, pale, hit + .52 + i * .03, .3, i);
        }
        // 맞물리는 두 바늘이 세계를 세로로 가른다.
        S.lens('slice', { x: T.x, y: T.y, ang: PI / 2, p0: 0, p1: .005, p2: 1, p3: 0, color: [R / S.H * 1.5, 0, 0], color2: tone }, hit).to({ p0: .04, p3: .004 }, .05, 'out3').wait(.2).to({ p0: 0, p2: 0, p3: 0 }, .24, 'io').end();
        S.shape('streak', { x: T.x, y: T.y, w: u * 1.1, h: u * .05, rot: PI / 2, color: C.white, alpha: 0, p0: 2.4, z: 6 }, hit - .02).to({ alpha: 1 }, .03).to({ alpha: 0, h: u * .012 }, .3, 'out').end();
        S.flash(pale, .18, .3, hit);
        K.shards(S, T.x, T.y, 26, pale, hit, { speed: 1.2, spread: TAU, grav: 1.6, size: [u * .014, u * .04], add: .7, color2: tone });
        K.impact(S, T.x, T.y, hit, { power: 1, color: tone, zoom: .06, flash: false });
        struck(S, hit, 1, { lift: .02 });
    });

    def(skill('수성못박기'), { impact: 1.45, cast: 2.3, images: [], sounds: ['tiger_roar', 'water_a', 'whoosh_heavy', 'hammer_nail', 'splash_big', 'boom_low', 'metal_ring'] }, S => {
        // 호랑이의 포효가 줄무늬 파문으로 번지고, 대상의 발밑에 못(연못)이 고인다. 하늘에 달궈진 금빛 대못이 걸리고,
        // 불붙은 주먹이 날아올라 못대가리를 내리친다. 못이 수면을 뚫는 순간 물기둥이 솟고, 시벌론의 남은 시간만큼 물마루가 거듭 번진다.
        const u = S.U, A = S.A, T = S.T, g = S.gT, tone = TONE['수성못박기'], gold = C.gold, hit = 1.45, detail = detailOf(S);
        const waves = clamp(Math.round((Number(detail.used) || 0) / 1000), 0, 6), nh = u * .46, top = T.y - u * .5, sunk = g - nh * .42;
        S.dim(.7, 0, 1.8, T, .18, .4); veil(S, tone, 0, 1.6);
        S.sfx('tiger_roar', 0, { vol: .85 }); S.sfx('water_a', .2, { vol: .5 }); S.sfx('whoosh_heavy', hit - .34, { vol: .7 });
        S.hit('hammer_nail', hit, { vol: 1 }); S.hit('splash_big', hit + .03, { vol: .85 }); S.hit('boom_low', hit, { vol: .9 }); S.sfx('metal_ring', hit + .02, { vol: .4, rate: .7 });
        quake(S, 'a', .08, .7, u * .008, .3);
        for (let i = 0; i < 3; i++) S.field('stripes', { x: A.x, y: A.y, w: u * 1.5, h: u * 1.1, color: tone, color2: [.1, .04, 0], p0: .1, p1: .2, p2: 9, alpha: .9, seed: i * .3, z: 2 }, .14 + i * .2).to({ p0: 1 }, .55, 'out3').with({ alpha: 0 }, .6, 'in').end();
        const pond = S.field('pond', { x: T.x, y: g, w: u * 1.05, h: u * .3, color: [.45, .8, 1], color2: [.02, .12, .3], p0: 0, p1: 1.4, p2: 0, add: .35, seed: S.rnd(4), z: -2 }, .18);
        pond.to({ p0: 1 }, .5, 'out3').at(hit).to({ p2: 1.1 }, .5, 'out');
        for (let i = 0; i < waves; i++) pond.at(hit + .16 + i * .1).set({ p2: .01 }).to({ p2: 1.1 }, .34, 'out');
        pond.at(2).to({ alpha: 0, p0: .3 }, .3, 'in').end();
        // 대못: 위에서 내려와 떨며 달아오르다, 맞는 순간 수면 아래로 박힌다.
        const nail = S.field('nail', { x: T.x, y: top - nh * .2, w: u * .2, h: nh, color: gold, color2: [.4, .16, .02], p0: 0, alpha: 0, add: .15, z: 3 }, .38);
        nail.to({ y: top + nh * .5, alpha: 1 }, .3, 'back').with({ p0: .9 }, hit - .42, 'in').at(hit).to({ y: sunk }, .05, 'in3').wait(.42).to({ alpha: 0, y: sunk + u * .05 }, .3, 'in').end();
        S.shape('glow', { x: T.x, y: top + nh * .08, w: u * .2, h: u * .2, color: tone, alpha: 0, z: 2 }, .5).to({ alpha: .7, w: u * .42, h: u * .42 }, hit - .52, 'in').to({ alpha: 0 }, .1).end();
        // 주먹: 시전자가 웅크렸다 솟구치고, 불덩이가 포물선으로 못대가리에 떨어진다.
        S.pose('a', {}, hit - .5).to({ sx: 1.08, sy: .9 }, .14, 'out').to({ dy: -u * .14, dx: u * .1, sx: .95, sy: 1.1, rot: .16 }, .14, 'out3').wait(.18).to({ dy: 0, dx: 0, sx: 1, sy: 1, rot: 0 }, .26, 'bounce').end();
        const fist = S.field('comet', { x: A.x, y: A.y, w: u * .5, h: u * .2, color: tone, color2: C.ember, p0: 1, p1: .5, alpha: 0, seed: S.rnd(6), z: 4 }, hit - .32);
        const arc = path.bow(A.x + u * .1, A.y - u * .16, T.x - u * .03, top + u * .02, u * .2, 0);
        fist.to({ alpha: 1 }, .05).tick((p, t) => { const s = EASE.in(clamp(t / .32)), a = arc(s), b = arc(Math.min(1, s + .02)); p.x = a[0]; p.y = a[1]; p.rot = Math.atan2(b[1] - a[1], b[0] - a[0]); }).at(hit).to({ alpha: 0 }, .05).end();
        // 박히는 순간
        S.flash(lite(tone, .6), .19, .3, hit);
        K.flare(S, T.x, top + u * .03, u * .3, C.white, hit, .32); K.sparks(S, T.x, top + u * .03, 30, gold, hit, { speed: 1.5, angle: -PI / 2, spread: 2.6 });
        K.fire(S, T.x, g + u * .02, u * .42, u * .78, hit + .01, .62, { color: [.7, .95, 1], color2: [.05, .3, .75], speed: 3.4, rise: .09, fall: .36, fat: 1, rough: .7, z: 2 });
        for (const side of [-1, 1]) K.dart(S, T.x + side * u * .06, g, T.x + side * u * .34, g - u * .2, hit + .03, .5, { kind: 'water', width: u * .09, lift: u * .2, color: [.6, .9, 1], color2: [.05, .3, .7], lead: .34, lag: .3, trail: .8, ease: 'out3', props: { taper: .7 }, z: 4 });
        K.drops(S, T.x, g, 46, [.4, .8, 1], hit + .02, { speed: 1.9, spread: 1.9, grav: 3.2 });
        S.field('stripes', { x: T.x, y: g, w: u * 2, h: u * .56, color: tone, color2: [.1, .04, 0], p0: .08, p1: .22, p2: 11, seed: .7, z: 1 }, hit).to({ p0: 1 }, .5, 'out3').with({ alpha: 0 }, .55, 'in').end();
        K.crack(S, T.x, g, u * .46, hit, .4, { color: tone, n: 13 });
        for (let i = 0; i < waves; i++) K.drops(S, T.x, g, 8, [.5, .85, 1], hit + .18 + i * .1, { speed: .9 + i * .08, spread: 2.6, grav: 3 });
        K.impact(S, T.x, g - u * .1, hit, { power: 1, color: tone, zoom: .07, flash: false });
        struck(S, hit, 1, { lift: .05 });
    });

    def(skill('구국의 결단'), { impact: 0, cast: 2.1, images: [], sounds: ['scroll_unroll', 'swish_s', 'stamp', 'holy_big', 'gate_slam', 'shield_block'] }, S => {
        // 임금의 교지가 허공에 펼쳐진다. 먹글씨가 가운데에서 번져 나가고 붉은 인장이 찍히면, 글이 금빛으로 타오르며
        // 다섯 빛깔의 띠가 되어 풀려 나와 귀갑 방벽을 한 장씩 쌓아 올린다.
        const u = S.U, A = S.A, g = S.gA, tone = TONE['구국의 결단'], sx = A.x + u * .04, sy = A.y - u * .45, sw = u * .92, sh = u * .25;
        const five = [[.2, .45, 1], [1, .25, .2], [1, .82, .25], [.96, .96, .92], [.25, .2, .45]];
        S.dim(.68, 0, 1.7, A, .18, .4); veil(S, tone, 0, 1.5);
        S.sfx('scroll_unroll', .04, { vol: .8 }); S.sfx('swish_s', .46, { vol: .4, rate: .8 }); S.sfx('swish_s', .68, { vol: .4, rate: .95 });
        S.sfx('stamp', .98, { vol: 1 }); S.hit('holy_big', 1.22, { vol: .6 }); S.hit('gate_slam', 1.78, { vol: .7 }); S.sfx('shield_block', 1.78, { vol: .7, rate: .8 });
        chant(S, .05, 1.5, { lift: .025, flash: .15 });
        const scroll = S.field('scroll', { x: sx, y: sy, w: upright(S, sw), h: sh, color: PAPER, color2: [.62, .5, .3], p0: .02, p1: 0, p2: 0, add: 0, alpha: 0, seed: S.rnd(2), z: 3 }, .04);
        scroll.to({ alpha: 1 }, .06).with({ p0: .95 }, .42, 'out3').at(.42).to({ p1: 1 }, .52, 'io').at(1.06).to({ p2: 1 }, .22, 'in').at(1.42).to({ alpha: 0, p0: 1.05 }, .3, 'in').end();
        // 인장: 크게 떠 있다가 내리찍힌다.
        const px = sx + u * .3, py = sy + u * .05;
        S.field('seal', { x: px, y: py - u * .12, w: u * .46, h: u * .46, rot: -.5, color: [.86, .1, .08], color2: C.wine, p0: 1, add: 0, alpha: 0, seed: .37, z: 4 }, .9)
            .to({ w: u * .15, h: u * .15, y: py, rot: -.1, alpha: 1 }, .08, 'in3').wait(.36).to({ alpha: 0 }, .26, 'in').end();
        K.ring(S, px, py, u * .16, [.9, .15, .1], .98, { th: .1, dur: .3 }); K.sparks(S, px, py, 14, [1, .4, .2], .98, { speed: .7 });
        S.pose('a', {}, .98).to({ sy: .96, sx: 1.03 }, .05, 'out').to({ sy: 1, sx: 1 }, .2, 'elastic').end();
        if (!S.minor) S.shake(9, .22, .98);
        // 글이 타올라 띠가 된다.
        K.rays(S, sx, sy, u * .5, 1.08, .6, { color: tone, n: 9, alpha: .7, z: 2 });
        K.embers(S, sx, sy, 40, tone, 1.2, { radius: u * .4, flat: .28, speed: .3, rise: .5, life: [.4, .9], over: .4 });
        five.forEach((color, i) => {
            const helix = path.helix(A.x, g, g - u * .5, u * .34, i * TAU / 5, 1.2, .26), fx0 = sx + (i - 2) * u * .17;
            K.stroke(S, 'energy', s => { const h = helix(s), k = clamp(s * 4); return [lerp(fx0, h[0], k), lerp(sy, h[1], k)]; }, 1.2 + i * .04, .62, { width: u * .045, color, color2: dark(color, .5), lead: .6, lag: .34, trail: .7, ease: 'io', props: { p0: 5, p1: 4, taper: .3, seg: 44 }, z: 4 });
        });
        // 귀갑 방벽
        const dome = S.field('dome', { x: A.x, y: g, w: u * .84, h: u * .84, color: lite(tone, .3), color2: [.6, .3, .05], p0: 0, p1: 0, p3: 5, seed: S.rnd(5), z: 2 }, 1.34);
        dome.to({ p0: 1 }, .42, 'out').to({ p1: 1 }, .04).to({ p1: 0 }, .3, 'out').wait(.1).to({ alpha: 0, w: u * .95, h: u * .95 }, .3, 'in').end();
        S.flash(lite(tone, .6), .16, .3, 1.78);
        K.ring(S, A.x, g, u * .5, tone, 1.78, { flat: .3, th: .1, dur: .42 });
        K.sparks(S, A.x, g - u * .2, 22, tone, 1.78, { speed: 1, spread: TAU });
        if (!S.minor) S.shake(12, .3, 1.78);
    });

    def(skill('불사조 : 임계점'), { impact: 0, cast: 2.2, images: [], sounds: ['tick', 'fire_long', 'reverse_swell', 'steam_burst', 'fire_big', 'wing_flap', 'boom_low'] }, S => {
        // 임계 게이지가 한 칸씩 차오르며 공기가 아지랑이로 일렁인다. 마지막 칸이 켜지는 순간 모든 빛이 한 점으로 꺼져 들고,
        // 한 박자의 정적 뒤에 붉은 불이 푸른 불로 바뀌며 두 날개가 화면을 가르고 펼쳐진다.
        const u = S.U, A = S.A, g = S.gA, tone = TONE['불사조 : 임계점'], blue = [.5, .8, 1], cy = A.y - u * .06, crit = 1.2, burst = 1.36;
        S.dim(.72, 0, 1.8, A, .18, .4); veil(S, tone, 0, 1.55);
        for (let i = 0; i < 14; i++) S.sfx('tick', .1 + (crit - .14) * (1 - (1 - i / 13) ** 2.2), { vol: .3 + i * .03, rate: .8 + i * .06, cool: 0, vary: 0 });
        S.sfx('fire_long', .1, { vol: .4 }); S.hit('reverse_swell', crit, { vol: .55 });
        S.hit('steam_burst', burst, { vol: .8 }); S.hit('fire_big', burst, { vol: .9 }); S.hit('boom_low', burst, { vol: .8 }); S.sfx('wing_flap', burst + .02, { vol: .8, rate: .7 }); S.sfx('wing_flap', burst + .4, { vol: .5, rate: .85 });
        quake(S, 'a', .1, crit - .1, u * .006, .3);
        S.pose('a', {}, .1).to({ sy: .96, sx: 1.03 }, crit - .1, 'in').to({ dy: -u * .05, sx: 1.06, sy: 1.08, flash: .7 }, .16, 'out3').wait(.3).to({ dy: 0, sx: 1, sy: 1, flash: 0 }, .4, 'io').end();
        const meter = S.field('meter', { x: A.x, y: cy, w: upright(S, u * .78), h: u * .78, color: tone, color2: [.5, .08, .02], p0: 0, p1: 6, p2: 0, alpha: 0, z: 3 }, .06);
        meter.to({ alpha: 1 }, .1).with({ p0: 6 }, crit - .08, 'in').at(.7).to({ p2: 1 }, crit - .7, 'in').at(crit).to({ w: upright(S, u * .1), h: u * .1, alpha: 0 }, .12, 'in3').end();
        S.lens('haze', { x: A.x, y: cy, p0: 0, p1: .5, p2: 0, color2: tone }, .1).to({ p0: .012, p2: .3 }, crit - .1, 'in').to({ p0: 0, p2: 0 }, .1).end();
        K.fire(S, A.x, g, u * .3, u * .5, .12, crit, { color: tone, color2: C.ember, rise: .5, fall: .1, fat: .8, rough: .4 });
        K.embers(S, A.x, g, 34, tone, .15, { radius: u * .2, flat: .3, speed: .4, rise: .5, life: [.4, .8], over: crit - .3 });
        // 임계: 모든 것이 한 점으로 꺼져 든다.
        S.lens('pinch', { x: A.x, y: cy, p0: 0, p1: .3, p2: 0 }, crit - .04).to({ p0: .7, p2: 1.4 }, .16, 'in3').to({ p0: 0, p2: 0 }, .07, 'out').end();
        S.shape('rect', { x: midX(S), y: S.H / 2, w: S.W * 1.3, h: S.H * 1.3, color: [0, 0, 0], alpha: 0, add: 0, p0: 0, p1: 0, z: 5 }, crit).to({ alpha: .8 }, .1, 'in').wait(.05).to({ alpha: 0 }, .16, 'out').end();
        S.burst({ x: A.x, y: cy, n: 40, t: crit - .02, cell: 'spark', ring: u * .5, radial: -1, speed: [u * 2.4, u * 3.4], life: [.12, .18], size: [u * .014, u * .034], color: C.white, color2: tone, stretch: 1.3 });
        S.shape('glow', { x: A.x, y: cy, w: u * .02, h: u * .02, color: C.white, alpha: 1, z: 7 }, crit + .08).to({ w: u * .07, h: u * .07 }, .07).to({ alpha: 0 }, .05).end();
        // 푸른 날개
        for (const side of [-1, 1]) {
            const wing = S.field('wing', { x: A.x + side * u * .46, y: cy - u * .3, w: side * u * .92, h: u * .72, color: blue, color2: [.08, .2, .9], p0: 0, p1: 6, p2: 7, p3: 1, seed: side * .3 + .5, z: 2 }, burst);
            wing.to({ p0: 1 }, .2, 'out3').to({ p0: .78 }, .16, 'io').to({ p0: 1 }, .14, 'out').wait(.06).to({ p3: 0, p0: 1.1 }, .28, 'in').end();
            S.burst({ x: A.x + side * u * .1, y: cy, n: 26, t: burst + .04, cell: 'flame', angle: side > 0 ? -.5 : PI + .5, spread: 1.2, speed: [u * .8, u * 1.9], life: [.4, .8], size: [u * .03, u * .07], grow: .2, color: C.white, color2: blue, drag: 2.4, grav: -u * .3, over: .16 });
        }
        K.fire(S, A.x, g, u * .34, u * .7, burst, .7, { color: blue, color2: [.1, .2, .9], rise: .1, fall: .34, fat: 1, rough: .5, z: 1 });
        K.ring(S, A.x, g, u * .7, blue, burst, { flat: .3, th: .12, dur: .5 });
        K.ripple(S, A.x, cy, burst, { amp: .02, reach: .6, dur: .5, color: blue });
        S.flash(lite(blue, .5), .20, .34, burst);
        K.embers(S, A.x, cy, 30, blue, burst + .1, { radius: u * .4, flat: .5, speed: .3, rise: .3, life: [.5, 1], cell: 'star' });
        if (!S.minor) { S.shake(18, .5, burst); S.stop(70, burst); S.punch(.05, burst, .4, A); }
    });

    def(skill('남아있는 온기'), { impact: 0, cast: 2.1, images: [], sounds: ['breath_in', 'air_long', 'glass_squeak', 'heal_b', 'bubble', 'shimmer'] }, S => {
        // 숨을 들이쉬었다 내쉬면 화면이 김 서린 유리창이 된다. 손끝이 시전자 둘레에 동그라미를 그려 닦아 내고,
        // 동그라미가 닫히는 순간 그 안에서 온기가 번지며 유리에 맺힌 물방울이 마나가 되어 흘러든다.
        const u = S.U, A = S.A, g = S.gA, tone = TONE['남아있는 온기'], water = [.5, .8, 1], cx = A.x, cy = A.y - u * .04, R = .21, r = R * S.H, draw0 = .78, draw1 = 1.5;
        S.dim(.5, 0, 1.7, A, .2, .4); veil(S, tone, 0, 1.5, { close: .5 });
        S.sfx('breath_in', 0, { vol: .8 }); S.sfx('air_long', .4, { vol: .35, rate: 1.2 }); S.sfx('glass_squeak', draw0, { vol: .7, rate: .9 }); S.sfx('glass_squeak', draw0 + .36, { vol: .55, rate: 1.05 });
        S.hit('heal_b', draw1 + .06, { vol: .7 }); S.sfx('bubble', draw1 + .2, { vol: .5 }); S.hit('shimmer', draw1 + .3, { vol: .5 });
        S.pose('a', {}, 0).to({ sy: 1.05, sx: .98, dy: -u * .012 }, .38, 'out').to({ sy: .98, sx: 1.02, dy: 0 }, .3, 'io').to({ sy: 1, sx: 1 }, .3, 'io').end();
        // 입김
        S.burst({ x: A.x + u * .06, y: A.y - u * .1, n: 22, t: .4, cell: 'smoke', add: .6, alpha: .5, color: C.white, color2: tone, angle: -.25, spread: .9, speed: [u * .2, u * .7], life: [.6, 1.1], size: [u * .05, u * .12], grow: 2.4, drag: 2.6, grav: -u * .05, over: .25 });
        const fog = S.lens('fog', { x: cx, y: cy, p0: 0, p1: 0, color: [R, .03, 0], color2: [.82, .9, 1] }, .36);
        fog.to({ p0: 1 }, .4, 'out').at(draw0).to({ p1: 1 }, draw1 - draw0, 'io').at(draw1 + .1).to({ p0: 0 }, .45, 'in').end();
        // 손끝: 유리 위를 미끄러지는 작은 빛과, 그 뒤로 흘러내리는 물방울.
        const tip = S.shape('glow', { x: cx, y: cy - r, w: u * .07, h: u * .07, color: C.white, alpha: 0, p0: 1.8, z: 5 }, draw0);
        tip.to({ alpha: .9 }, .06).tick((p, t) => { const a = EASE.io(clamp(t / (draw1 - draw0))) * 6.4; p.x = cx + Math.sin(a) * r; p.y = cy - Math.cos(a) * r; }).at(draw1).to({ alpha: 0, w: u * .2, h: u * .2 }, .2, 'out').end();
        for (let i = 0; i < 9; i++) {
            const a = EASE.io(i / 8) * 6.2, t = draw0 + (draw1 - draw0) * i / 8;
            S.burst({ x: cx + Math.sin(a) * r, y: cy - Math.cos(a) * r, n: 2, t: t + .05, cell: 'drop', add: .5, color: C.white, color2: water, speed: [0, u * .03], angle: PI / 2, spread: .3, life: [.5, .9], size: [u * .012, u * .02], grow: .7, grav: u * .5, alpha: .8 });
        }
        // 온기: 동그라미 안에서 번지는 빛, 그리고 마나가 되어 모여드는 물방울.
        S.field('rays', { x: cx, y: cy, w: r * 2, h: r * 2, color: lite(tone, .3), color2: [1, .5, .2], p0: 8, p1: .5, p2: .5, p3: .08, alpha: 0, seed: S.rnd(4), z: 1 }, draw1 - .1)
            .to({ alpha: .8, w: r * 3.2, h: r * 3.2 }, .3, 'out3').wait(.15).to({ alpha: 0, w: r * 4, h: r * 4 }, .4, 'in').end();
        S.shape('ring', { x: cx, y: cy, w: r * 2.1, h: r * 2.1, color: tone, p0: .93, p1: .05, alpha: 0, z: 3 }, draw1).to({ alpha: 1 }, .05).to({ w: r * 3.4, h: r * 3.4, alpha: 0 }, .5, 'out3').end();
        K.glow(S, cx, cy, r * 1.2, tone, draw1, .5, .7, 1);
        S.burst({ x: cx, y: cy, n: 46, t: draw1 + .08, cell: 'drop', add: .8, ring: r * 1.7, color: C.white, color2: water, life: [.34, .6], size: [u * .014, u * .028], grow: .5, over: .25, each: homing(A.x, A.y - u * .02, 0) });
        K.aura(S, A.x, g, u * .3, u * .54, draw1 + .2, .55, { color: water, color2: C.deep, alpha: .7 });
        K.ring(S, A.x, g, u * .36, water, draw1 + .34, { flat: .3, th: .1, dur: .4 });
        S.pose('a', {}, draw1 + .3).to({ flash: .5, sx: 1.04, sy: 1.04 }, .08, 'out').to({ flash: 0, sx: 1, sy: 1 }, .3, 'io').end();
        K.embers(S, A.x, g, 20, water, draw1 + .3, { radius: u * .16, flat: .3, speed: .3, rise: .4, cell: 'star', life: [.4, .8] });
    });

    def(skill('햄이다'), { impact: 1.4, cast: 2.3, images: ['paint:spot-cone'], sounds: ['breaker_switch', 'crowd_cheer', 'whoosh_heavy', 'air_whoosh', 'glove_pop', 'punch_heavy', 'boom_b', 'shield_block'] }, S => {
        // 구장의 불이 꺼졌다가 조명탑이 하나씩 켜진다. 관중의 함성 속에서 와인드업, 그리고 공은 여섯 장의 잔상만 남기고 사라진다.
        // 미트에 꽂히는 소리와 함께 전광판에 구속이 찍히고, 던진 팔 앞에 홈플레이트 모양의 방벽이 선다.
        const u = S.U, A = S.A, T = S.T, tone = TONE['햄이다'], white = [.92, .96, 1], hit = 1.4, go = 1.2, sx = A.x + u * .1, sy = A.y - u * .12;
        S.dim(.82, 0, 1.75, A, .12, .4); veil(S, tone, 0, 1.6);
        [0, 1, 2].forEach(i => {
            const t = .12 + i * .2, side = i - 1;
            S.hit('breaker_switch', t, { vol: .8, rate: 1 - i * .06, cool: 0 });
            S.sprite({ x: A.x + side * u * .34 + u * .06, y: A.y - u * .74, size: u * 1.4, pivot: [.5, 0], rot: -side * .42, tint: white, alpha: 0, add: 1, z: 0 }, t, 'paint:spot-cone')
                .to({ alpha: .75 }, .03).to({ alpha: .3 }, .05).to({ alpha: .62 }, .06).at(hit + .2).to({ alpha: 0 }, .4, 'in').end();
        });
        S.sfx('crowd_cheer', .5, { vol: .7 }); S.sfx('whoosh_heavy', go - .05, { vol: .8, rate: 1.2 }); S.sfx('air_whoosh', go + .04, { vol: .6, rate: 1.6 });
        S.hit('glove_pop', hit, { vol: 1 }); S.sfx('punch_heavy', hit, { vol: .8 }); S.sfx('boom_b', hit + .01, { vol: .7 }); S.sfx('shield_block', 1.74, { vol: .6 });
        // 와인드업과 투구
        S.pose('a', {}, .62).to({ rot: -.2, dx: -u * .05, dy: -u * .03, sx: .97, sy: 1.04 }, .42, 'io').wait(.1).to({ rot: .24, dx: u * .09, dy: 0, sx: 1.08, sy: .96 }, .09, 'in3').wait(.2).to({ rot: 0, dx: 0, sx: 1, sy: 1 }, .34, 'io').end();
        K.dust(S, A.x, S.gA, 10, [.7, .6, .5], go - .02, { flat: .3, radius: u * .08, speed: .4, angle: PI, spread: 1 });
        S.shape('glow', { x: sx, y: sy, w: u * .04, h: u * .04, color: white, alpha: 0, z: 4 }, .7).to({ alpha: 1, w: u * .13, h: u * .13 }, .46, 'in').to({ alpha: 0 }, .06).end();
        // 공: 혜성의 머리와, 스트로보처럼 끊겨 남는 잔상.
        const line = path.line(sx, sy, T.x - u * .04, T.y - u * .02), ang = Math.atan2(T.y - u * .02 - sy, T.x - u * .04 - sx);
        const ball = S.field('comet', { x: sx, y: sy, w: u * .6, h: u * .16, rot: ang, color: white, color2: tone, p0: 1.3, p1: .15, alpha: 0, seed: S.rnd(2), z: 5 }, go);
        travel(ball, [[0, hit - go, s => line(s * .97), EASE.lin]]); ball.to({ alpha: 1 }, .03).at(hit).to({ alpha: 0 }, .04).end();
        for (let i = 0; i < 6; i++) {
            const p = line((i + .5) / 6.4), t = go + (hit - go) * (i + .5) / 6.4;
            S.shape('disc', { x: p[0], y: p[1], w: u * .075, h: u * .075, color: white, alpha: 0, white: 1, z: 4 }, t).to({ alpha: .9 }, .01).to({ alpha: 0, w: u * .05, h: u * .05 }, .3, 'out').end();
            S.shape('ring', { x: p[0], y: p[1], w: u * .04, h: u * .16, rot: ang, color: tone, p0: .8, p1: .16, alpha: .8, z: 3 }, t).to({ w: u * .1, h: u * (.34 + i * .05), alpha: 0 }, .3, 'out3').end();
        }
        K.dart(S, sx, sy, T.x - u * .04, T.y - u * .02, go, hit - go + .16, { color: white, color2: tone, width: u * .09, lead: .5, lag: .4, trail: .6, ease: 'lin', props: { p0: 3, p1: 12, taper: .1 } });
        // 꽂히는 순간
        S.flash(white, .18, .26, hit);
        S.lens('zoom', { x: T.x, y: T.y, p0: 0 }, hit - .02).to({ p0: .055 }, .05, 'out3').to({ p0: 0 }, .22, 'out').end();
        for (let i = 0; i < 3; i++) S.field('shock', { x: T.x - u * .04, y: T.y - u * .02, w: u * .1, h: u * .3, color: white, color2: tone, p0: .5, p1: .14, p2: .5, seed: i }, hit + i * .04).to({ w: u * (.4 + i * .2), h: u * (.9 + i * .3), p0: .9, alpha: 0 }, .36, 'out3').end();
        K.dust(S, T.x, S.gT, 16, [.75, .68, .6], hit, { flat: .3, radius: u * .12, speed: .7 });
        K.impact(S, T.x - u * .03, T.y - u * .02, hit, { power: 1, color: tone, zoom: .07, flash: false });
        struck(S, hit, 1);
        // 전광판의 구속
        const board = S.field('seg', { x: T.x - u * .02, y: T.y - u * .38, w: upright(S, u * .36), h: u * .15, color: LED, color2: [.5, .14, 0], p0: 118, p1: 3, alpha: 0, z: 6 }, hit + .03);
        board.to({ alpha: 1 }, .04).with({ p0: 163 }, .2, 'out3').wait(.44).to({ alpha: 0 }, .2, 'in').end();
        // 홈플레이트 방벽
        const plate = S.field('plate', { x: A.x + u * .2, y: A.y - u * .02, w: u * .34, h: u * .44, color: lite(tone, .3), color2: [.05, .15, .6], p0: 0, p1: 0, seed: S.rnd(7), z: 3 }, 1.62);
        plate.to({ p0: 1 }, .14, 'out').to({ p1: 1 }, .03).to({ p1: 0 }, .22, 'out').wait(.06).to({ alpha: 0, w: u * .4, h: u * .52 }, .26, 'in').end();
        K.sparks(S, A.x + u * .2, A.y - u * .22, 14, tone, 1.74, { speed: .7, spread: TAU });
    });

    def(skill('클라이맥스'), { impact: 1.5, cast: 2.35, images: ['paint:spot-cone'], sounds: ['reverse_swell', 'breath_in', 'boom_low', 'boom_a', 'thunder_crack', 'glass_big', 'crowd_cheer'] }, S => {
        // 노래가 차오른다. 화면을 가로지르는 파형이 점점 거칠어지고 소리의 기둥들이 박자에 맞춰 솟는다.
        // 숨을 들이쉬는 한 박자, 파형은 곧은 한 줄이 되어 대상을 꿰고 모든 기둥이 꺼진다. 그리고 떨어진다: 그 한 줄이 세계를 가로로 벤다.
        const u = S.U, A = S.A, T = S.T, tone = TONE['클라이맥스'], pink = [1, .4, .75], hush = 1.08, hit = 1.5, wy = T.y - u * .02, x0 = A.x + u * .1, x1 = T.x + u * .5;
        S.dim(.76, 0, 1.85, T, .18, .4); veil(S, tone, 0, 1.65);
        S.hit('reverse_swell', hush, { vol: .6 }); S.sfx('breath_in', hush - .02, { vol: .9 });
        S.hit('boom_low', hit, { vol: 1 }); S.sfx('boom_a', hit, { vol: .8 }); S.hit('thunder_crack', hit, { vol: .7 }); S.sfx('glass_big', hit + .03, { vol: .5 }); S.sfx('crowd_cheer', hit + .05, { vol: .55, rate: 1.1 });
        S.sprite({ x: A.x, y: A.y - u * .74, size: u * 1.3, pivot: [.5, 0], rot: 0, tint: lite(tone, .5), alpha: 0, add: 1, z: 0 }, .05, 'paint:spot-cone').to({ alpha: .6 }, .2).at(hush).to({ alpha: .15 }, .1).at(hit).to({ alpha: .8 }, .04).to({ alpha: 0 }, .5, 'in').end();
        S.pose('a', {}, .1).to({ dy: -u * .02, sx: 1.03, sy: 1.03 }, hush - .1, 'in').to({ sy: 1.06, sx: .97 }, hit - hush - .04, 'out').to({ sx: 1.1, sy: .96, flash: .6 }, .05, 'out3').to({ dy: 0, sx: 1, sy: 1, flash: 0 }, .4, 'elastic').end();
        // 파형: 세기가 차오르다 뚝 끊기고, 떨어지는 순간 터진다.
        const level = t => t < hush ? EASE.in(clamp(t / hush)) * .5 : t < hit ? Math.max(0, 1 - (t - hush) / .08) * .5 : Math.exp(-(t - hit) * 4.2) * 1.5;
        const wave = (phase, k) => (s, t) => { const time = t + .12, l = level(time), env = Math.sin(s * PI); return [lerp(x0, x1, s), wy + (Math.sin(s * 34 * k + time * 23 + phase) * .55 + Math.sin(s * 79 * k - time * 37 + phase * 2) * .3 + Math.sin(s * 173 + time * 61) * .15) * l * env * u * .2]; };
        [[tone, 0, 1, .03], [pink, 2.1, 1.31, .018], [C.white, 4.4, .77, .01]].forEach(([color, phase, k, width], i) => {
            S.trail('energy', { path: wave(phase, k), head: 0, tail: 0, width: u * width, seg: 92, taper: .08, p0: 7, p1: 6, p2: .3, color, color2: dark(color, .6), alpha: i ? .75 : 1, z: 4 + i * .1 }, .12)
                .to({ head: 1 }, .3, 'out3').at(hit).to({ width: u * width * 2.4 }, .05).to({ width: u * width, alpha: 0 }, .55, 'in').end();
        });
        // 소리의 기둥들
        const eq = S.field('eq', { x: T.x - u * .1, y: S.gT - u * .26, w: u * 1.5, h: u * .62, color: tone, color2: [.5, .1, .6], p0: 0, p1: 26, p2: 9, p3: 0, alpha: .85, seed: S.rnd(3), z: -1 }, .12);
        eq.to({ p0: .62 }, hush - .14, 'in').to({ p0: 0 }, .07, 'in').at(hit).set({ p3: 1 }).to({ p0: 1 }, .05, 'out3').to({ p0: 0 }, .55, 'in').with({ p3: 0 }, .3, 'in').end();
        S.burst({ x: A.x + u * .05, y: A.y - u * .1, n: 16, t: .15, cell: 'note', color: C.white, color2: pink, angle: -.4, spread: 1.1, speed: [u * .2, u * .6], life: [.5, .9], size: [u * .03, u * .05], grow: 1, drag: 1.5, grav: -u * .2, spin: 2, rot: 0, over: hush - .3 });
        for (let i = 0; i < 4; i++) S.shape('sonic', { x: A.x + u * .1, y: A.y - u * .08, w: u * .3, h: u * .3, color: i % 2 ? pink : tone, p0: 0, p1: .7, p2: 22, alpha: .0, z: 2 }, .2 + i * .2).to({ alpha: .7, w: u * (.7 + i * .2), h: u * (.7 + i * .2), p0: 5 }, .3, 'out').to({ alpha: 0, w: u * (1 + i * .2), h: u * (1 + i * .2), p0: 8 }, .22, 'in').end();
        // 정적: 곧은 한 줄만 남는다.
        S.shape('streak', { x: (x0 + x1) / 2, y: wy, w: (x1 - x0) * 1.05, h: u * .02, color: C.white, alpha: 0, p0: 3, z: 5 }, hush + .06).to({ alpha: .9 }, .1).wait(hit - hush - .2).to({ alpha: 1, h: u * .07 }, .04, 'in').to({ alpha: 0, h: u * .01 }, .3, 'out').end();
        S.lens('pinch', { x: T.x, y: wy, p0: 0, p1: .3, p2: 0 }, hush).to({ p0: .25 }, hit - hush, 'in').to({ p0: 0 }, .05).end();
        // 드롭
        S.lens('slice', { x: T.x, y: wy, ang: 0, p0: 0, p1: .006, p2: 1, p3: 0, color2: tone }, hit).to({ p0: .05, p3: .005 }, .05, 'out3').wait(.2).to({ p0: 0, p2: 0, p3: 0 }, .26, 'io').end();
        S.flash(lite(tone, .6), .20, .34, hit);
        for (let i = 0; i < 3; i++) S.field('shock', { x: T.x, y: wy, w: u * .2, h: u * .2, color: i % 2 ? pink : tone, color2: dark(tone, .5), p0: .2, p1: .1, p2: .5, seed: i, z: 2 }, hit + i * .07).to({ w: u * (1.2 + i * .5), h: u * (1.2 + i * .5), p0: .92, alpha: 0 }, .5, 'out3').end();
        S.burst({ x: T.x, y: wy, n: 36, t: hit, cell: 'note', color: C.white, color2: tone, speed: [u * .6, u * 1.8], life: [.4, .8], size: [u * .03, u * .055], grow: .6, drag: 2.6, spin: 5, grav: u * .5 });
        K.impact(S, T.x, wy, hit, { power: 1, color: tone, zoom: .08, flash: false });
        struck(S, hit, 1, { lift: .03 });
    });

    def(skill('11수'), { impact: 1.45, cast: 2.3, images: [], sounds: ['stone_click', 'bolt_a', 'thunder', 'boom_low', 'zap_big', 'stone'] }, S => {
        // 대상의 발밑에 바둑판이 그려지고, 흑과 백이 번갈아 열 수를 놓는다. 돌이 놓일 때마다 앞선 돌과 번개로 이어진다.
        // 열한 번째 수는 손이 아니라 하늘이 둔다: 벼락이 천원에 꽂히고, 열 개의 돌이 한꺼번에 중심으로 방전한 뒤 낙인이 남는다.
        const u = S.U, T = S.T, g = S.gT, tone = TONE['11수'], volt = [.75, .88, 1], hit = 1.45, bw = u * 1.16, bh = u * .3, cy = g + u * .02;
        const at = (bx, by) => [T.x + bx / (1 - by * .22) * bw / 2, cy + by * bh / 2];
        const moves = [[-.75, -.5], [.5, .5], [.5, -.75], [-.5, .75], [-.25, -.75], [.75, 0], [-.75, .25], [.25, .75], [.75, -.5], [-.5, -.25]];
        S.dim(.76, 0, 1.8, T, .18, .4); veil(S, tone, 0, 1.6);
        chant(S, .05, 1.3, { lift: .02, flash: .15 });
        S.hit('thunder', hit, { vol: 1 }); S.hit('boom_low', hit, { vol: .9 }); S.sfx('zap_big', hit + .08, { vol: .7 }); S.sfx('stone', hit, { vol: .6, rate: .7 });
        const board = S.field('goban', { x: T.x, y: cy, w: bw, h: bh, color: lite(tone, .2), color2: [.2, .13, .05], p0: 0, p1: .55, p2: 0, add: 0, z: -3 }, .04);
        board.to({ p0: 1 }, .3, 'out').at(hit).to({ p2: 1.2 }, .05).to({ p2: .2 }, .4, 'out').at(2).to({ alpha: 0 }, .3, 'in').end();
        moves.forEach(([bx, by], i) => {
            // 수는 점점 빨라진다.
            const t = .24 + 1.02 * (1 - (1 - i / 10) ** 1.6), p = at(bx, by), k = 1 - by * .16, w = u * .085 * k, white = i % 2;
            S.hit('stone_click', t, { vol: .55 + i * .03, rate: 1.1 - white * .16, cool: 0, vary: .03 });
            const stone = S.field('stone', { x: p[0], y: p[1] - u * .3, w, h: w * .62, color: volt, p0: white, p1: 0, add: 0, alpha: 0, z: 2 + by * .1 }, t - .09);
            stone.to({ y: p[1], alpha: 1 }, .09, 'in3').to({ p1: .9, h: w * .5 }, .03).to({ p1: 0, h: w * .62 }, .18, 'out').at(hit + .1).to({ p1: 1.4 }, .04).to({ p1: 0, alpha: 0, y: p[1] - u * .05 }, .5, 'in').end();
            K.ring(S, p[0], p[1], u * .09, white ? C.white : volt, t, { flat: .5, th: .12, dur: .26, dust: .2 });
            if (i) { const q = at(moves[i - 1][0], moves[i - 1][1]); K.bolt(S, q[0], q[1], p[0], p[1], volt, t, { flashes: 1, twigs: 0, width: u * .035, jag: .09, hold: .05 }); }
            // 열한 번째 수가 놓인 뒤, 모든 돌이 천원으로 방전한다.
            K.bolt(S, p[0], p[1], T.x, cy - u * .06, tone, hit + .03 + i * .012, { flashes: 1, twigs: 0, width: u * .04, jag: .1, hold: .08 });
        });
        if (!S.minor) S.sfx('bolt_a', .6, { vol: .3, rate: 1.4 });
        // 열한 번째 수: 벼락
        S.shape('glow', { x: T.x, y: -u * .02, w: u * .3, h: u * .12, color: tone, alpha: 0, z: 1 }, hit - .5).to({ alpha: .7, w: u * .9 }, .46, 'in').to({ alpha: 0 }, .1).end();
        K.bolt(S, T.x + u * .12, -u * .05, T.x, cy, lite(tone, .5), hit - .02, { flashes: 3, gap: .06, width: u * .13, jag: .06, twigs: 3, color2: tone });
        K.beam(S, T.x + u * .03, -u * .05, T.x, cy, u * .3, hit, .3, { color: C.white, color2: tone, thick: .5, fall: .22 });
        const big = S.field('stone', { x: T.x, y: cy - u * .5, w: u * .3, h: u * .2, color: tone, p0: 1, p1: 1, add: .3, alpha: 0, z: 3 }, hit - .08);
        big.to({ y: cy, alpha: 1, w: u * .15, h: u * .09 }, .08, 'in3').to({ p1: 2, w: u * .2 }, .04).to({ p1: 0, w: u * .15 }, .3, 'out').wait(.2).to({ alpha: 0 }, .3, 'in').end();
        S.flash(lite(tone, .7), .20, .32, hit);
        K.crack(S, T.x, g, u * .5, hit, .45, { color: tone, n: 11 });
        K.circle(S, T.x, cy, u * .34, hit + .1, .5, { color: tone, sides: 11, flat: .36, bold: .3 });
        K.sparks(S, T.x, cy, 34, tone, hit, { speed: 1.5, angle: -PI / 2, spread: 2.8 });
        K.impact(S, T.x, T.y, hit, { power: 1, color: tone, zoom: .07, flash: false });
        struck(S, hit, 1, { lift: .02 });
    });

    def(skill('윌리더키드 암살'), { impact: 1.5, hits: [1.5, 1.74], cast: 2.45, images: [], sounds: ['film_projector', 'revolver_cock', 'heartbeat', 'sword_draw', 'slash_d', 'blade_finish', 'blood_squirt', 'gunshot', 'fire_a'] }, S => {
        // 세계가 낡은 흑백 필름이 된다. 영사기가 돌고, 조준경과 조리개가 대상 하나만 남기고 닫힌다. 시전자는 화면에서 지워진다.
        // 한 줄의 칼자국, 흑백 속에서 붉은 것은 그것뿐이다. 건력이면 총성이 한 번 더 울린다. 필름은 그 자리에서 타들어 가고 색이 돌아온다.
        const u = S.U, A = S.A, T = S.T, red = TONE['윌리더키드 암살'], gray = [.8, .8, .8], hit = 1.5, shot = 1.74, detail = detailOf(S);
        const twice = Number(detail.strikes) >= 2, lost = clamp(Number(detail.lost) || 0), ang = -.62, burn = twice ? shot + .12 : hit + .26;
        veil(S, gray, 0, burn - .1, { color2: [0, 0, 0], close: .7 });
        S.sfx('film_projector', 0, { vol: .7 }); S.hit('revolver_cock', .86, { vol: .8 }); S.sfx('heartbeat', 1, { vol: .8, rate: .9, cool: 0 }); S.sfx('heartbeat', 1.26, { vol: .9, rate: 1.05, cool: 0 });
        S.sfx('sword_draw', hit - .14, { vol: .6, rate: 1.3 }); S.sfx('slash_d', hit - .02, { vol: 1 }); S.sfx('blade_finish', hit, { vol: .7 }); S.sfx('blood_squirt', hit + .05, { vol: .6 });
        if (twice) S.sfx('gunshot', shot - .01, { vol: 1 });
        S.sfx('fire_a', burn, { vol: .5, rate: .8 });
        // 필름: 화면을 계속 다시 찍지 않는다. 시전자가 지워진 뒤, 등 뒤에 선 뒤, 이렇게 장면이 바뀔 때만 새 릴로 갈아 끼운다.
        const iris = ts => ts < .5 ? 1.6 : ts < 1.28 ? 1.6 - 1.3 * EASE.io((ts - .5) / .78) : ts < hit ? .3 : .3 + 1.4 * EASE.out3(clamp((ts - hit) / .2));
        const reel = (t0, t1) => S.lens('noir', { x: T.x, y: T.y, p0: clamp(t0 / .24), p1: iris(t0), p2: .5, p3: .25, color: [0, 0, 0], color2: [1, .93, .8] }, t0)
            .tick((p, t) => { const ts = t + t0; p.p0 = clamp(ts / .24); p.p1 = iris(ts); p.color[0] = Math.max(0, ts - burn) * 2.6; }).at(t1).end();
        reel(.02, 1.34); reel(1.34, hit + .16); reel(hit + .16, burn + .62);
        S.field('reticle', { x: T.x, y: T.y, w: upright(S, u * .9), h: u * .9, color: gray, color2: [.3, .3, .3], p0: 1, p1: .4, alpha: 0, z: 2 }, .5)
            .to({ alpha: .8 }, .12).with({ p0: 0, w: upright(S, u * .46), h: u * .46 }, .78, 'io').at(hit - .02).to({ alpha: 0, w: upright(S, u * .7), h: u * .7 }, .12, 'out').end();
        // 지워졌다가, 벤 뒤에 대상의 코앞에 서 있다.
        const back = Math.max(u * .1, T.x - u * .38 - A.x);
        S.pose('a', {}, 1.18).to({ alpha: 0, dx: u * .05, sx: .9 }, .12, 'in').wait(hit - 1.3 + .02).set({ dx: back, sx: 1 }).to({ alpha: 1 }, .08).wait(burn - hit + .14).to({ alpha: 0 }, .12).set({ dx: 0 }).to({ alpha: 1 }, .16).end();
        S.shape('streak', { x: A.x + u * .05, y: A.y, w: u * .4, h: u * .06, color: gray, alpha: 0, p0: 2, z: 3 }, 1.2).to({ alpha: .8, w: u * .7 }, .06).to({ alpha: 0 }, .16).end();
        // 칼자국
        const cx = T.x, cy = T.y, dx = Math.cos(ang) * u * .62, dy = Math.sin(ang) * u * .62;
        K.stroke(S, 'slash', path.line(cx - dx, cy - dy, cx + dx, cy + dy), hit - .05, .26, { width: u * (.14 + lost * .08), color: [1, .2, .2], color2: [.5, 0, .03], lead: .3, lag: .22, trail: .7, z: 6 });
        S.shape('streak', { x: cx, y: cy, w: u * 1.5, h: u * .05, rot: ang, color: red, alpha: 0, p0: 2.6, white: .2, z: 6 }, hit - .02).to({ alpha: 1 }, .03).wait(.16).to({ alpha: 0, h: u * .01 }, .36, 'out').end();
        S.burst({ x: cx, y: cy, n: Math.round(18 + lost * 40), t: hit + .02, cell: 'drop', add: .2, color: [1, .15, .15], color2: [.5, 0, .04], angle: ang, spread: 1.5, speed: [u * .5, u * (1.6 + lost)], life: [.4, .8], size: [u * .012, u * .034], grow: .6, drag: 1.4, grav: u * 2.4, stretch: .6 });
        S.burst({ x: cx, y: cy, n: Math.round(8 + lost * 16), t: hit + .02, cell: 'petal', add: 0, color: [.9, .1, .12], color2: [.4, 0, .03], speed: [u * .2, u * .8], life: [.7, 1.2], size: [u * .02, u * .04], drag: 2, grav: u * .5, spin: 5, turb: u * .1 });
        if (!S.minor) { S.shake(18, .4, hit); S.stop(110, hit); S.punch(.06, hit, .4, T); }
        knock(S, hit, .9);
        if (twice) {
            const mx = A.x + back + u * .1, my = T.y - u * .04;
            K.flare(S, mx, my, u * .16, C.white, shot - .01, .16); K.glow(S, mx, my, u * .1, [1, .9, .7], shot - .01, .12);
            K.dart(S, mx, my, T.x + u * .5, my - u * .02, shot, .16, { color: C.white, color2: gray, width: u * .03, lead: .4, lag: .3, trail: .5, ease: 'lin', props: { p0: 2, p1: 14, taper: .08 } });
            S.burst({ x: T.x, y: my, n: 16, t: shot + .01, cell: 'drop', add: .2, color: [1, .15, .15], color2: [.5, 0, .04], angle: 0, spread: .9, speed: [u * .6, u * 1.6], life: [.3, .6], size: [u * .012, u * .03], grow: .6, grav: u * 2.2, stretch: .6 });
            S.shape('ring', { x: T.x, y: my, w: u * .06, h: u * .06, color: red, p0: .8, p1: .14, alpha: 1, white: .3, z: 5 }, shot).to({ w: u * .5, h: u * .5, alpha: 0 }, .3, 'out3').end();
            if (!S.minor) { S.shake(12, .25, shot); S.stop(60, shot); }
            knock(S, shot, .5);
        }
        // 필름이 탄다.
        K.embers(S, T.x, T.y, 30, [1, .5, .12], burn + .05, { radius: u * .3, speed: .5, rise: .4, life: [.4, .9], over: .3 });
        K.smoke(S, T.x, T.y, u * .5, burn + .1, .8, { color: [.2, .18, .16], dense: .5 });
    });

    def(skill('청정해역'), { impact: 0, cast: 2.2, images: [], sounds: ['ocean_wave', 'underwater', 'bubble', 'water_b', 'splash_big', 'shimmer'] }, S => {
        // 발밑에서 바닷물이 차올라 화면을 삼킨다. 물속의 세계는 푸르게 일렁이고, 햇살의 그물이 흔들리며, 공기 방울과 물고기 떼가 지나간다.
        // 시전자를 감아 오르는 물길이 한 번 조여들면, 물이 한꺼번에 빠지며 맑아진 무대에 물비늘만 남는다.
        const u = S.U, A = S.A, g = S.gA, W = S.W, H = S.H, mx = midX(S), tone = TONE['청정해역'], foam = [.85, 1, 1], fill = .9, drain = 1.66, left = mx - W / 2;
        S.dim(.42, 0, 1.8, A, .2, .4); veil(S, tone, 0, 1.6, { close: .5 });
        S.hit('ocean_wave', .62, { vol: .85 }); S.sfx('underwater', fill - .1, { vol: .8 }); S.sfx('bubble', 1.1, { vol: .5 }); S.sfx('water_b', drain - .3, { vol: .6 });
        S.hit('splash_big', drain + .1, { vol: .8 }); S.hit('shimmer', drain + .34, { vol: .55 });
        chant(S, .1, 1.7, { lift: .04, flash: .1 });
        const sea = S.lens('tide', { x: mx, y: H / 2, p0: 0, p1: 1, p2: 0, color2: [.2, .75, .95] }, .12);
        sea.to({ p0: 1.06, p2: .85 }, fill - .12, 'io').at(drain).to({ p0: 0 }, .34, 'in3').with({ p2: .3 }, .34, 'in').end();
        // 차오르는 수면의 물보라
        for (let i = 0; i < 5; i++) { const t = .2 + i * .14; S.burst({ x: left, y: H * (1 - EASE.io((t - .12) / (fill - .12)) * 1.06), n: 12, t, cell: 'drop', add: .7, color: foam, color2: tone, line: [W, 0], angle: -PI / 2, spread: 1.4, speed: [u * .1, u * .5], life: [.3, .6], size: [u * .01, u * .024], grav: u * 1.6 }); }
        // 물속: 햇살, 공기 방울, 물고기 떼
        for (let i = 0; i < 4; i++) S.shape('streak', { x: left + W * (.18 + i * .22), y: H * .42, w: H * 1.3, h: u * (.1 + S.rnd(i) * .1), rot: 1.2 + i * .05, color: [.6, .95, 1], alpha: 0, p0: 1.2, white: .3, z: 0 }, fill - .1 + i * .05).to({ alpha: .2 }, .3).to({ alpha: .1, rot: 1.26 + i * .05 }, .35, 'io').to({ alpha: 0 }, .2).end();
        S.burst({ x: left, y: H * 1.02, n: 54, t: fill - .2, cell: 'ring', add: .8, color: foam, color2: tone, line: [W, 0], angle: -PI / 2, spread: .3, speed: [u * .25, u * .7], life: [.7, 1.3], size: [u * .012, u * .04], grow: 1.5, drag: .3, turb: u * .12, over: .7, alpha: .75 });
        for (const dir of [1, -1]) S.burst({ x: dir > 0 ? left - u * .1 : left + W + u * .1, y: H * (dir > 0 ? .3 : .62), n: 24, t: fill + (dir > 0 ? 0 : .2), cell: 'petal', add: .3, color: dir > 0 ? [.75, .95, 1] : [1, .75, .6], color2: tone, radius: u * .16, flat: .5, angle: dir > 0 ? .08 : PI - .06, spread: .12, speed: [u * 2.2, u * 2.8], life: [.9, 1.2], size: [u * .03, u * .05], grow: 1, drag: .5, stretch: .12, turb: u * .06, alpha: .9 });
        // 시전자를 감아 오르는 물길
        for (let i = 0; i < 2; i++) K.stroke(S, 'water', path.helix(A.x, g + u * .04, g - u * .6, u * .26, i * PI, 1.5, .28), fill + .05 + i * .08, .66, { width: u * .055, color: foam, color2: [.05, .4, .8], lead: .6, lag: .4, trail: .6, ease: 'io', props: { seg: 48, taper: .3, alpha: .7 }, z: 2 + i * 4 });
        S.lens('pinch', { x: A.x, y: A.y, p0: 0, p1: .34, p2: 0 }, drain - .2).to({ p0: .3, p2: .8 }, .2, 'in').to({ p0: -.25, p2: 0 }, .08, 'out').to({ p0: 0 }, .3, 'out').end();
        // 물이 빠진다.
        K.ring(S, A.x, g, u * .9, tone, drain + .06, { flat: .3, th: .1, dur: .5 });
        K.drops(S, A.x, g, 36, tone, drain + .08, { speed: 1.5, spread: 2.6, grav: 2.8 });
        S.burst({ x: left, y: H * .96, n: 40, t: drain + .1, cell: 'star', line: [W, -H * .5], color: C.white, color2: tone, speed: [0, u * .1], life: [.4, .8], size: [u * .012, u * .034], grow: .2, spin: 3, over: .3 });
        K.aura(S, A.x, g, u * .34, u * .6, drain, .5, { color: foam, color2: tone, alpha: .8 });
        S.pose('a', {}, drain + .06).to({ flash: .6 }, .06).to({ flash: 0 }, .3).end();
        S.flash(foam, .12, .3, drain + .06);
    });

    def(skill('이중인격'), { impact: 1.45, cast: 2.3, images: [], sounds: ['soul_breath', 'glass_a', 'glass_big', 'whoosh_heavy', 'slash_d', 'blade_cut_c', 'soul_hit', 'boom_low'] }, S => {
        // 시전자 앞에 타원 거울이 떠오르고, 그 안에 마주 선 자신이 비친다. 거울 속의 나는 색이 뒤집힌다: 또 다른 나다.
        // 금이 가고 거울이 깨지면, 둘은 서로 다른 길로 대상에게 달려들어 한 점에서 엇갈린다. 빛의 호와 먹빛의 호, 한 번의 타격.
        const u = S.U, A = S.A, T = S.T, tone = TONE['이중인격'], ink = [.1, .02, .18], hit = 1.45, fx0 = A.x + u * .34, fy = A.y - u * .02, crack = .9, shatter = 1.12;
        S.dim(.74, 0, 1.75, T, .18, .4); veil(S, tone, 0, 1.6);
        S.sfx('soul_breath', .1, { vol: .7 }); S.sfx('glass_a', crack, { vol: .6 }); S.sfx('glass_big', shatter, { vol: .8 }); S.sfx('whoosh_heavy', shatter + .04, { vol: .7, rate: 1.2 });
        S.sfx('slash_d', hit - .03, { vol: 1 }); S.sfx('blade_cut_c', hit, { vol: .8 }); S.sfx('soul_hit', hit + .02, { vol: .7 }); S.hit('boom_low', hit, { vol: .9 });
        const mirror = S.lens('twin', { x: fx0, y: fy, p0: 0, p1: 0, p2: 0, color: [(fx0 - A.x) / 2 / S.W, 0, 0], color2: tone }, .12);
        mirror.to({ p0: .17 }, .34, 'back').at(.5).to({ p1: 1 }, .36, 'io').at(crack).to({ p2: 1 }, .05).at(shatter).to({ p0: 0 }, .07, 'in').end();
        S.shape('ring', { x: fx0, y: fy, w: u * .36, h: u * .6, color: tone, p0: .93, p1: .05, alpha: 0, z: 2 }, .14).to({ alpha: .8 }, .3).at(shatter).to({ alpha: 0, w: u * .6, h: u * .9 }, .2, 'out').end();
        S.pose('a', {}, .5).to({ flash: .3 }, .36, 'io').to({ flash: 0 }, .1).end();
        quake(S, 'a', crack, shatter - crack, u * .005, 0);
        K.shards(S, fx0, fy, 30, lite(tone, .5), shatter, { speed: 1.3, spread: TAU, grav: 1.4, size: [u * .016, u * .05], add: .6, color2: ink });
        K.ring(S, fx0, fy, u * .3, tone, shatter, { th: .1, dur: .3 });
        // 두 사람: 빛은 위로, 먹빛은 아래로 돌아 대상에게 닿는다.
        S.pose('a', {}, shatter).to({ dx: -u * .03, sx: .94 }, .08, 'out').to({ dx: u * .16, sx: 1.08, rot: .1 }, .1, 'in3').wait(.2).to({ dx: 0, sx: 1, rot: 0 }, .3, 'io').end();
        const hx = T.x - u * .02, hy = T.y - u * .01;
        K.stroke(S, 'energy', path.bow(A.x + u * .1, A.y - u * .1, hx, hy, u * .34, 0), shatter + .04, hit - shatter + .1, { width: u * .12, color: C.white, color2: lite(tone, .2), lead: .68, lag: .3, trail: .6, ease: 'in', props: { p0: 5, p1: 8, taper: .2 }, z: 5 });
        K.stroke(S, 'ink', path.bow(fx0, fy + u * .06, hx, hy, -u * .3, 0), shatter + .04, hit - shatter + .1, { width: u * .15, color: tone, color2: ink, lead: .68, lag: .3, trail: .6, ease: 'in', props: { p0: 5, p1: 8, taper: .2, add: 0 }, z: 4 });
        S.burst({ x: fx0, y: fy, n: 20, t: shatter + .05, cell: 'smoke', add: 0, layer: 1, alpha: .6, color: ink, color2: [.3, .1, .5], speed: [u * .1, u * .4], life: [.4, .8], size: [u * .05, u * .1], grow: 2, drag: 2, over: .2 });
        // 엇갈리는 한 점
        K.slash(S, hx, hy, u * .44, -2.5, -.3, hit - .05, .26, { color: C.white, color2: lite(tone, .3), w: .34, tilt: .5, z: 6 });
        K.slash(S, hx, hy, u * .44, PI + 2.5, PI + .3, hit - .05, .26, { kind: 'ink', color: tone, color2: ink, w: .4, tilt: -.5, props: { add: 0 }, z: 5 });
        S.lens('mono', { x: hx, y: hy, p0: 0, p1: 1, p2: 1, p3: .6, color2: tone }, hit).to({ p0: .7 }, .1, 'out3').wait(.06).to({ p1: 0, p2: 0 }, .22, 'out').end();
        S.lens('slice', { x: hx, y: hy, ang: PI / 2 - .3, p0: 0, p1: .005, p2: 1, p3: 0, color: [.34, 0, 0], color2: ink }, hit + .01).to({ p0: .035, p3: .004 }, .05, 'out3').wait(.16).to({ p0: 0, p2: 0, p3: 0 }, .22, 'io').end();
        S.flash(lite(tone, .6), .18, .3, hit);
        K.impact(S, hx, hy, hit, { power: 1, color: tone, zoom: .07, flash: false });
        struck(S, hit, 1, { lift: .02 });
        // 또 다른 나는 꽃잎이 되어 돌아와 하나로 겹친다.
        S.burst({ x: hx, y: hy, n: 30, t: hit + .16, cell: 'petal', add: .2, radius: u * .16, color: lite(tone, .4), color2: ink, life: [.4, .62], size: [u * .02, u * .042], grow: .5, spin: 6, over: .16, each: homing(A.x, A.y - u * .04, -u * 1.2) });
        K.glow(S, A.x, A.y, u * .2, tone, hit + .7, .34, .7);
        S.pose('a', {}, hit + .7).to({ flash: .5 }, .05).to({ flash: 0 }, .26).end();
    });

    def(skill('상트페테르부르크 역설'), { impact: 1.5, hits: [1.5, 1.68], cast: 2.45, images: [], sounds: ['coin_drop', 'coins_a', 'lock', 'servo', 'laser_rifle', 'boom_b', 'coins_big', 'beep'] }, S => {
        // 동전이 허공에서 돈다. 앞면이면 위력이 곱절이 되고 포대가 둘로 갈라지며 한 번 더 던진다. 뒷면이면 거기서 멈춘다.
        // 1, 2, 4. 판돈이 정해지면 소환수의 수만큼 일제 사격이 쏟아진다. 서버가 굴린 결과(배수와 타수)를 그대로 보여 준다.
        const u = S.U, A = S.A, T = S.T, tone = TONE['상트페테르부르크 역설'], gold = C.gold, hit = 1.5, detail = detailOf(S);
        const factor = [1, 2, 4].includes(Number(detail.factor)) ? Number(detail.factor) : 2, volleys = clamp(Math.round(Number(detail.strikes) || 1), 1, 2);
        const flips = factor === 1 ? [false] : factor === 2 ? [true, false] : [true, true], cx = (A.x + T.x) / 2, top = Math.max(u * .16, T.y - u * .36);
        S.dim(.72, 0, 1.95, T, .18, .4); veil(S, tone, 0, 1.8);
        chant(S, .05, 1.3, { lift: .02, flash: .15 });
        // 배수 표시
        const mult = S.field('seg', { x: cx + u * .16, y: top, w: upright(S, u * .09), h: u * .13, color: LED, color2: [.5, .14, 0], p0: 1, p1: 1, alpha: 0, z: 6 }, .1);
        mult.to({ alpha: .9 }, .1);
        S.shape('flare', { x: cx + u * .07, y: top, w: u * .07, h: u * .07, rot: PI / 4, color: LED, alpha: 0, p0: .05, z: 6 }, .1).to({ alpha: .9 }, .1).at(hit + .3).to({ alpha: 0 }, .2).end();
        // 포대: 네 자리를 미리 잡아 두고, 앞면이 나올 때마다 갈라져 나온다.
        const seats = [[.1, -.34], [.2, -.14], [-.04, -.24], [.3, -.3]].map(([x, y]) => [A.x + x * u, A.y + y * u]), born = [.1, 0, 0, 0];
        let count = 1;
        flips.forEach((heads, k) => {
            const t0 = .14 + k * .5, land = t0 + .4, arc = path.bow(A.x + u * .08, A.y - u * .1, cx, top + u * .02, u * .22, 0);
            S.hit('coin_drop', t0, { vol: .7, rate: 1 + k * .12, cool: 0 });
            const coin = S.field('coin', { x: A.x, y: A.y, w: u * .15, h: u * .15, color: gold, color2: [.45, .22, .02], p0: 0, alpha: 0, add: 0, z: 5 }, t0);
            travel(coin, [[0, .4, arc, EASE.out]]);
            coin.to({ alpha: 1 }, .04).with({ p0: TAU * 3 + (heads ? 0 : PI) }, .4, 'out').to({ w: u * .19, h: u * .19 }, .04).to({ w: u * .15, h: u * .15 }, .08);
            if (heads) {
                coin.wait(.02).to({ alpha: 0, w: u * .3, h: u * .3 }, .16, 'out').end();
                S.hit('coins_a', land, { vol: .8, rate: 1 + k * .15, cool: 0 });
                K.flare(S, cx, top + u * .02, u * .2, gold, land, .3); K.rays(S, cx, top + u * .02, u * .3, land, .4, { color: gold, n: 8, alpha: .8, z: 4 });
                S.burst({ x: cx, y: top, n: 14, t: land, cell: 'coin', add: .2, color: C.white, color2: gold, speed: [u * .4, u * 1], angle: -PI / 2, spread: 2.4, life: [.4, .7], size: [u * .018, u * .03], grav: u * 2.6, spin: 9 });
                mult.at(land).to({ p0: count * 2 }, 0).to({ w: upright(S, u * .14), h: u * .2 }, .04).to({ w: upright(S, u * .09), h: u * .13 }, .16, 'out');
                for (let i = count; i < count * 2; i++) born[i] = land;
                count *= 2;
            } else {
                coin.wait(.1).to({ alpha: 0, y: top + u * .2 }, .3, 'in').with({ p0: TAU * 3 + PI + .6 }, .3, 'in').end();
                S.sfx('lock', land, { vol: .6 });
                S.shape('ring', { x: cx, y: top + u * .02, w: u * .16, h: u * .16, color: [.6, .6, .65], p0: .8, p1: .1, alpha: .7, z: 4 }, land).to({ w: u * .3, h: u * .3, alpha: 0 }, .3, 'out').end();
            }
        });
        mult.at(hit + .3).to({ alpha: 0 }, .2).end();
        if (!S.reduced) S.burst({ x: A.x - u * .1, y: A.y - u * .5, n: 26, t: .2, cell: 'one', color: tone, color2: dark(tone, .4), line: [u * .7, 0], angle: PI / 2, spread: .1, speed: [u * .2, u * .5], life: [.5, .9], size: [u * .02, u * .034], rot: 0, over: 1, alpha: .6 });
        if (!S.reduced) S.burst({ x: A.x - u * .1, y: A.y - u * .5, n: 26, t: .26, cell: 'zero', color: tone, color2: dark(tone, .4), line: [u * .7, 0], angle: PI / 2, spread: .1, speed: [u * .2, u * .5], life: [.5, .9], size: [u * .02, u * .034], rot: 0, over: 1, alpha: .6 });
        S.sfx('servo', 1.16, { vol: .5 });
        for (let i = 0; i < count; i++) {
            const seat = seats[i], parent = seats[i >> 1], t0 = born[i], orb = K.orb(S, parent[0], parent[1], u * .05, t0, { color: tone, color2: [.05, .3, .3], p0: .1, spin: 3, arcs: .6, z: 4 });
            if (i) travel(orb, [[0, .22, path.bow(parent[0], parent[1], seat[0], seat[1], u * .06, 0), EASE.back]]);
            orb.to({ p0: .46 }, .2, 'back').at(hit - .3).to({ p0: .6, p2: 1.4 }, .28, 'in');
            for (let v = 0; v < volleys; v++) {
                const at = hit + v * .18, fire = at - .07 - i * .012, tx = T.x + (S.rnd(i * 3 + v) - .5) * u * .12, ty = T.y + (S.rnd(i * 5 + v + 1) - .5) * u * .14;
                orb.at(fire).to({ p0: .3 }, .03).to({ p0: .52 }, .1, 'out');
                K.dart(S, seat[0], seat[1], tx, ty, fire, .13, { color: C.white, color2: tone, width: u * .07, lead: .5, lag: .4, trail: .5, ease: 'lin', props: { p0: 3, p1: 12, taper: .1 }, z: 5 });
                K.flare(S, seat[0], seat[1], u * .08, tone, fire, .12);
                K.ring(S, tx, ty, u * (.12 + factor * .03), tone, at + i * .012, { th: .14, dur: .26 });
                K.sparks(S, tx, ty, 8 + factor * 2, tone, at + i * .012, { speed: 1 });
            }
            orb.at(hit + volleys * .18 + .1).to({ p0: 0, alpha: 0 }, .22, 'in').end();
        }
        for (let v = 0; v < volleys; v++) {
            const at = hit + v * .18, power = clamp(.55 + factor * .12);
            S.hit('laser_rifle', at - .06, { vol: .8, rate: 1 + v * .1, cool: 0 }); S.sfx('boom_b', at, { vol: .5 + factor * .1, cool: 0 });
            K.impact(S, T.x, T.y, at, { power: v ? power * .8 : power, color: tone, zoom: v ? 0 : .05, flash: false });
            knock(S, at, power * (v ? .6 : 1));
            S.burst({ x: T.x, y: T.y, n: 6 * factor, t: at, cell: 'coin', add: .2, color: C.white, color2: gold, speed: [u * .5, u * 1.4], angle: -PI / 2, spread: 2.6, life: [.5, .9], size: [u * .018, u * .03], grav: u * 2.8, spin: 9 });
        }
        if (factor === 4) { S.hit('coins_big', hit + .1, { vol: .7 }); S.flash(lite(gold, .5), .18, .3, hit); }
    });

    def(skill('악몽'), { impact: 0, cast: 2.2, images: [], sounds: ['soul_breath', 'heartbeat', 'growl', 'slash_a', 'slash_b', 'slash_c', 'boom_low'] }, S => {
        // 불이 꺼진다. 어둠 속에서 눈이 하나씩 뜨이고, 모두가 적을 본다. 시전자의 등 뒤로 붉은 달이 떠 시계가 된다: 바늘이 미친 듯이 돈다.
        // 눈들이 일제히 감겼다가 붉게 뜨는 순간, 칼자국 셋이 어둠을 가른다. 세 배다.
        const u = S.U, A = S.A, T = S.T, W = S.W, H = S.H, mx = midX(S), tone = TONE['악몽'], pale = [1, .9, .6], blink = 1.22, wake = 1.4, left = mx - W / 2;
        const look = T.x === A.x ? [.5, .4] : [(T.x - left) / W, T.y / H], mxn = A.x + u * .12, my = A.y - u * .3;
        S.dim(.9, 0, 1.75, A, .2, .4); veil(S, tone, 0, 1.6, { close: .7 });
        S.sfx('soul_breath', .05, { vol: .7, rate: .8 });
        [.3, .62, .88, 1.08].forEach((t, i) => S.sfx('heartbeat', t, { vol: .6 + i * .1, rate: .9 + i * .1, cool: 0, vary: 0 }));
        S.hit('growl', wake, { vol: .8 }); S.hit('boom_low', wake + .12, { vol: .8 });
        const eyes = (color, color2, t) => S.field('eyes', { x: mx, y: H / 2, w: W, h: H, color, color2, p0: 0, p1: 5, p2: .42, p3: 1, q0: look[0], q1: look[1], q2: W / H, add: 0, seed: .31, z: 0 }, t);
        eyes(pale, [.95, .95, .9], .12).to({ p0: 1 }, .7, 'out').at(blink).to({ p0: 0 }, .07, 'in').end();
        eyes([1, .1, .08], [.25, 0, 0], blink + .12).to({ p0: 1.2 }, .07, 'out3').wait(.34).to({ p3: 0 }, .3, 'in').end();
        // 붉은 달의 시계
        const moon = S.field('moon', { x: mxn, y: my + u * .2, w: u * .7, h: u * .7, color: [1, .2, .12], color2: [.2, 0, .02], p0: .9, p1: -.9, alpha: 0, seed: S.rnd(2), z: 1 }, .2);
        moon.to({ alpha: 1, y: my }, .5, 'out3').with({ p1: 1.4 }, 1.1, 'io').at(wake + .3).to({ alpha: 0 }, .34, 'in').end();
        S.field('dial', { x: mxn, y: my, w: upright(S, u * .46), h: u * .46, color: [1, .7, .6], color2: [.5, .02, .02], p0: 1, p1: 0, p2: 0, p3: 0, alpha: 0, z: 2 }, .5)
            .to({ alpha: .9, p3: 1 }, .2).with({ p1: TAU * 7, p2: TAU * 1.5 }, wake - .5, 'in3').at(wake + .2).to({ alpha: 0 }, .3).end();
        quake(S, 'a', .3, wake - .3, u * .004, 0);
        S.pose('a', {}, blink).to({ sy: .94, sx: 1.04 }, .1, 'in').to({ sy: 1.08, sx: .98, flash: .5 }, .08, 'out3').to({ sy: 1, sx: 1, flash: 0 }, .34, 'elastic').end();
        // 칼자국 셋
        for (let i = 0; i < 3; i++) {
            const t = wake + i * .07, off = (i - 1) * u * .15;
            S.sfx(['slash_a', 'slash_b', 'slash_c'][i], t - .02, { vol: .8, cool: 0 });
            K.stroke(S, 'slash', path.bow(A.x - u * .34 + off, A.y - u * .42, A.x + u * .44 + off, A.y + u * .22, -u * .1, 0), t, .24, { width: u * .12, color: [1, .25, .2], color2: [.5, 0, .03], lead: .3, lag: .24, trail: .7, z: 5 });
            S.shape('streak', { x: A.x + u * .05 + off, y: A.y - u * .1, w: u * 1.1, h: u * .03, rot: .68, color: tone, alpha: 0, p0: 2.6, z: 4 }, t + .02).to({ alpha: .9 }, .03).to({ alpha: 0 }, .5, 'out').end();
        }
        S.flash([.9, .1, .1], .16, .3, wake);
        K.aura(S, A.x, S.gA, u * .34, u * .6, wake, .7, { color: [1, .25, .2], color2: [.3, 0, .02] });
        K.ring(S, A.x, S.gA, u * .6, tone, wake + .05, { flat: .3, th: .1, dur: .45 });
        K.embers(S, A.x, S.gA, 30, tone, wake, { radius: u * .26, flat: .3, speed: .4, rise: .5, life: [.4, .9] });
        if (!S.minor) { S.shake(14, .4, wake); S.stop(60, wake); }
    });

    def(skill('의미있는 도전'), { impact: 1.3, cast: 2.2, images: [], sounds: ['rope_creak', 'swish_a', 'swish_b', 'swish_c', 'stamp', 'boom_low', 'tick'] }, S => {
        // 붉은 실 네 가닥이 날아가 대상을 감는다. 그 위에 먹으로 유서를 석 획에 써 내리고 인장을 찍는다.
        // 실은 한 번 조여들고, 매듭 넷이 차례로 켜진다: 네 번의 도전이 남았다.
        const u = S.U, A = S.A, T = S.T, g = S.gT, tone = TONE['의미있는 도전'], ink = [.08, .02, .04], hit = 1.3;
        S.dim(.72, 0, 1.75, T, .18, .4); veil(S, tone, 0, 1.6);
        S.sfx('rope_creak', .12, { vol: .8 }); S.sfx('rope_creak', 1.42, { vol: .7, rate: 1.2 });
        S.sfx('stamp', hit, { vol: 1 }); S.hit('boom_low', hit, { vol: .8 });
        chant(S, .05, 1.2, { lift: .02, flash: .15 });
        for (let i = 0; i < 4; i++) {
            const a0 = i * PI / 2 + .4, start = .1 + i * .09;
            // 조여드는 순간(1.42초)에는 감긴 반지름이 줄었다가 돌아온다.
            const thread = (s, t) => {
                const time = t + start, squeeze = 1 - .34 * Math.max(0, 1 - Math.abs(time - 1.5) / .1);
                const h = path.helix(T.x, g, g - u * .56, u * .25 * squeeze, a0, 1.5, .3)(clamp((s - .34) / .66)), k = clamp(s / .34);
                return s < .34 ? [lerp(A.x + u * .08, h[0], EASE.io(k)), lerp(A.y - u * .08, h[1], k) - Math.sin(k * PI) * u * (.1 + i * .04)] : h;
            };
            S.trail('energy', { path: thread, head: 0, tail: 0, width: u * .022, seg: 56, taper: .1, p0: 9, p1: 3, p2: .2, color: [1, .3, .35], color2: [.6, 0, .08], z: 3 + (i % 2) * 3 }, start)
                .to({ head: 1 }, .62, 'io').at(1.42).to({ width: u * .034 }, .08).to({ width: u * .022 }, .2).at(1.96).to({ tail: 1, alpha: 0 }, .24, 'in').end();
            // 매듭
            const kt = 1.56 + i * .1, kp = path.helix(T.x, g, g - u * .56, u * .25, a0, 1.5, .3)(.3 + i * .16);
            S.sfx('tick', kt, { vol: .5, rate: .8 + i * .12, cool: 0, vary: 0 });
            S.shape('ring', { x: kp[0], y: kp[1], w: u * .03, h: u * .03, color: tone, p0: .7, p1: .2, alpha: 0, z: 6 }, kt).to({ alpha: 1, w: u * .09, h: u * .09 }, .06, 'out3').wait(.3 - i * .06).to({ alpha: 0, w: u * .16, h: u * .16 }, .24, 'out').end();
            K.glow(S, kp[0], kp[1], u * .05, lite(tone, .4), kt, .3);
        }
        // 유서: 석 획
        const strokes = [[-.28, -.26, .3, -.2, .05], [-.02, -.36, -.06, .2, -.04], [-.24, .02, .26, .16, -.06]];
        strokes.forEach(([x0, y0, x1, y1, lift], i) => {
            const t = .8 + i * .14;
            S.sfx(['swish_a', 'swish_b', 'swish_c'][i], t, { vol: .6, cool: 0 });
            K.stroke(S, 'ink', path.bow(T.x + x0 * u, T.y + y0 * u, T.x + x1 * u, T.y + y1 * u, lift * u, 0), t, .5, { width: u * .1, color: tone, color2: ink, lead: .26, lag: .7, trail: .5, props: { add: 0, p0: 4, p1: 2, taper: .5 }, z: 4 });
        });
        // 인장
        S.field('seal', { x: T.x + u * .08, y: T.y - u * .2, w: u * .7, h: u * .7, rot: .5, color: [.92, .1, .1], color2: C.wine, p0: 1, add: 0, alpha: 0, seed: .61, z: 5 }, hit - .09)
            .to({ w: u * .26, h: u * .26, y: T.y - u * .02, rot: .1, alpha: 1 }, .09, 'in3').wait(.44).to({ p0: 0, alpha: 0 }, .34, 'in').end();
        S.flash(lite(tone, .5), .16, .28, hit);
        K.ring(S, T.x + u * .08, T.y - u * .02, u * .3, tone, hit, { th: .12, dur: .36 });
        K.sparks(S, T.x + u * .08, T.y - u * .02, 22, tone, hit, { speed: 1 });
        S.burst({ x: T.x, y: T.y, n: 18, t: hit + .02, cell: 'petal', add: 0, radius: u * .1, color: [1, .5, .6], color2: [.5, 0, .1], speed: [u * .2, u * .7], life: [.6, 1.1], size: [u * .02, u * .04], drag: 2, grav: u * .4, spin: 5, turb: u * .1 });
        K.impact(S, T.x, T.y, hit, { power: .8, color: tone, zoom: .05, flash: false });
        struck(S, hit, .7);
    });

    def(skill('샷 업'), { impact: 0, cast: 2.2, images: ['paint:card-back', 'paint:card-joker'], sounds: ['card_fan', 'shush', 'ice_crack', 'ice_big', 'static_burst', 'card_snap', 'lock'] }, S => {
        // 아홉 장의 패가 시전자를 돌며 점점 빨라진다. "쉿." 손가락 하나에 모든 패가 허공에서 그대로 멎고, 서리가 번진다.
        // 얼어붙은 패 사이로 조커 한 장이 지직거리며 끼어든다. 패들은 부채꼴로 정렬해 잠긴다.
        const u = S.U, A = S.A, g = S.gA, tone = TONE['샷 업'], cy = A.y - u * .06, R = u * .38, freeze = .96, lock = 1.6, N = 9, half = (N - 1) / 2;
        S.dim(.72, 0, 1.75, A, .18, .4); veil(S, tone, 0, 1.6);
        S.hit('card_fan', .5, { vol: .7 }); S.sfx('shush', freeze - .16, { vol: .9 }); S.sfx('ice_crack', freeze, { vol: .8 }); S.hit('ice_big', freeze + .1, { vol: .5 });
        S.hit('static_burst', 1.3, { vol: .7 }); S.sfx('card_snap', 1.28, { vol: .7 }); S.sfx('lock', lock + .26, { vol: .7 });
        S.pose('a', {}, freeze - .2).to({ sy: 1.04, sx: .98 }, .16, 'out').wait(.5).to({ sy: 1, sx: 1 }, .3, 'io').end();
        const fan = i => [A.x + (i - half) * u * .088, A.y - u * .37 + (i - half) ** 2 * u * .0055, (i - half) * .075];
        for (let i = 0; i < N; i++) {
            const base = i * TAU / N, born = .04 + i * .02, seat = fan(i);
            const card = S.sprite({ x: A.x, y: cy, size: u * .26, sx: 0, alpha: 0, edge: tone, z: 3 }, born, 'paint:card-back');
            card.to({ alpha: 1 }, .1).tick((p, since) => {
                const t = since + born, spin = Math.min(t, freeze), a = base + spin * 2.2 + spin * spin * 5.6, depth = Math.sin(a), scale = .82 + depth * .2;
                const k = EASE.io(clamp((t - lock) / .28));
                p.x = lerp(A.x + Math.cos(a) * R, seat[0], k); p.y = lerp(cy + depth * R * .3, seat[1], k);
                p.sx = lerp(scale * (.2 + .8 * Math.abs(Math.cos(a * 1.5 + i))), .8, k); p.sy = lerp(scale, .8, k); p.rot = lerp(Math.cos(a) * .35, seat[2], k); p.z = depth > 0 || k > 0 ? 4 : 2;
            });
            card.at(freeze).to({ flash: .9, glow: .8 }, .03).to({ flash: .28, glow: .35 }, .3, 'out').at(lock + .26).to({ flash: .7 }, .03).to({ flash: .1 }, .2).at(1.98).to({ alpha: 0, dis: 1 }, .22, 'in').end();
            S.burst({ x: A.x + Math.cos(base + freeze * 2.2 + freeze * freeze * 5.6) * R, y: cy + Math.sin(base + freeze * 2.2 + freeze * freeze * 5.6) * R * .3, n: 4, t: freeze, cell: 'shard', add: .7, color: C.white, color2: tone, speed: [u * .1, u * .4], life: [.4, .7], size: [u * .012, u * .026], grav: u * .8, spin: 6 });
        }
        // 멎는 순간: 서리와 정적의 고리
        S.lens('frost', { x: A.x, y: cy, p0: 0, p1: .85, color2: tone }, freeze).to({ p0: .62 }, .2, 'out3').wait(.5).to({ p0: 0 }, .4, 'in').end();
        S.shape('ring', { x: A.x, y: cy, w: u * .1, h: u * .1, color: C.white, p0: .9, p1: .04, alpha: 1, z: 5 }, freeze).to({ w: u * 1.6, h: u * 1.6, alpha: 0 }, .5, 'out3').end();
        S.flash(lite(tone, .6), .14, .3, freeze);
        if (!S.minor) { S.stop(120, freeze); S.shake(8, .2, freeze); }
        S.burst({ x: A.x, y: cy, n: 40, t: freeze + .05, cell: 'star', radius: u * .46, flat: .5, color: C.white, color2: tone, speed: [0, u * .04], life: [.6, 1.1], size: [u * .01, u * .028], grow: .2, spin: 2, over: .5, grav: u * .06 });
        // 조커
        const js = fan(N), jx = A.x + u * .26, jy = cy - u * .02;
        const joker = S.sprite({ x: jx, y: jy, size: u * .44, sx: .03, alpha: 0, chroma: .06, glow: .8, edge: tone, flow: .02, z: 6 }, 1.26, 'paint:card-joker');
        joker.to({ alpha: 1, sx: 1 }, .14, 'back').with({ chroma: .012, flow: 0 }, .34, 'out').to({ chroma: .05 }, .03).to({ chroma: 0 }, .08)
            .at(lock).to({ x: js[0], y: js[1], rot: js[2], size: u * .26, sx: .8, sy: .8, glow: .4 }, .28, 'io').at(1.98).to({ alpha: 0, dis: 1 }, .22, 'in').end();
        K.flare(S, jx, jy, u * .2, tone, 1.3, .3); K.sparks(S, jx, jy, 14, tone, 1.3, { speed: .8 });
        K.ring(S, A.x, g, u * .5, tone, lock + .26, { flat: .3, th: .1, dur: .4 });
        K.embers(S, A.x, A.y - u * .37, 22, tone, 1.98, { radius: u * .4, flat: .2, speed: .2, rise: -.6, cell: 'shard', life: [.4, .8] });
    });

    def(skill('나이트피버'), { impact: 0, cast: 2.2, images: [], sounds: ['breaker_switch', 'servo', 'heartbeat', 'crowd_cheer', 'growl', 'shimmer', 'whoosh_heavy'] }, S => {
        // 불이 꺼지고, 미러볼이 내려온다. 빛점들이 무대를 돌고 바닥의 칸이 박자마다 색을 바꾼다. 네 박자, 박자마다 호랑이 줄무늬가 퍼진다.
        // 직전 모드의 빛과 지금 모드의 빛이 시전자를 돌다가, 마지막 포즈에서 한 몸에 겹친다.
        const u = S.U, A = S.A, g = S.gA, W = S.W, H = S.H, mx = midX(S), left = mx - W / 2, tone = TONE['나이트피버'], cyan = [.3, .9, 1], gold = [1, .8, .3], bx = A.x + u * .26, by = u * .17, pose = 1.68, beat = .3;
        S.dim(.9, 0, 1.8, A, .08, .4); veil(S, tone, 0, 1.6);
        S.hit('breaker_switch', .05, { vol: .9 }); S.sfx('servo', .14, { vol: .5, rate: .8 }); S.sfx('crowd_cheer', pose - .55, { vol: .7 }); S.hit('growl', pose, { vol: .7, rate: 1.1 }); S.hit('shimmer', pose + .05, { vol: .6 });
        // 미러볼
        S.shape('streak', { x: bx, y: by - u * .3, w: u * .6, h: u * .012, rot: PI / 2, color: [.6, .6, .7], alpha: 0, p0: 1, white: 0, z: 2 }, .14).to({ alpha: .7, y: by - u * .36 }, .3, 'out').at(pose + .2).to({ alpha: 0 }, .2).end();
        S.field('disco', { x: bx, y: -u * .16, w: u * .26, h: u * .26, color: C.white, p0: 1.4, p1: 9, p2: 5, add: 0, seed: S.rnd(2), z: 3 }, .14)
            .to({ y: by }, .34, 'bounce').at(pose + .2).to({ alpha: 0, y: by - u * .1 }, .26, 'in').end();
        K.glow(S, bx, by, u * .26, C.white, .46, .4, .6);
        S.field('spots', { x: mx, y: H / 2, w: W, h: H, color: C.white, p0: 6.5, p1: .5, p2: 0, q0: (bx - left) / W, q1: by / H, q2: W / H, seed: S.rnd(3), z: 0 }, .44).to({ p2: .85 }, .16, 'out').at(pose + .16).to({ p2: 0 }, .3, 'in').end();
        S.field('floor', { x: A.x + u * .2, y: g + u * .04, w: u * 2, h: u * .36, color: C.white, p0: 0, p1: 7, p2: 1 / beat, seed: S.rnd(4), z: -3 }, .44).to({ p0: .9 }, .16, 'out').at(pose + .16).to({ p0: 0 }, .3, 'in').end();
        // 미러볼에서 뻗는 색 조명
        [tone, cyan, gold, [.6, .4, 1]].forEach((color, i) => {
            const len = u * 1.5, a0 = .5 + i * .62, beam = S.shape('streak', { x: bx, y: by, w: len, h: u * .1, color, alpha: 0, p0: 1.1, white: .2, z: 1 }, .46 + i * .04);
            beam.to({ alpha: .34 }, .12).tick((p, t) => { const a = a0 + Math.sin(t * 2.6 + i * 1.7) * .5; p.rot = a; p.x = bx + Math.cos(a) * len * .46; p.y = by + Math.sin(a) * len * .46; }).at(pose + .1).to({ alpha: 0 }, .26).end();
        });
        // 네 박자
        for (let i = 0; i < 4; i++) {
            const t = .5 + i * beat, color = i % 2 ? cyan : tone;
            S.sfx('heartbeat', t, { vol: .7, rate: 1.25, cool: 0, vary: 0 });
            S.pose('a', {}, t).to({ sy: .93, sx: 1.05, rot: (i % 2 ? -1 : 1) * .07, dx: (i % 2 ? -1 : 1) * u * .012 }, .07, 'out').to({ sy: 1.03, sx: .98 }, .1, 'out').to({ sy: 1, sx: 1, rot: 0, dx: 0 }, .12, 'io').end();
            S.field('stripes', { x: A.x, y: g, w: u * 1.3, h: u * .4, color, color2: [.08, .02, .1], p0: .1, p1: .2, p2: 10, alpha: .85, seed: i * .21, z: -1 }, t).to({ p0: 1 }, .34, 'out3').with({ alpha: 0 }, .36, 'in').end();
            if (!S.minor) S.shake(4, .1, t);
        }
        // 두 모드의 빛
        [tone, cyan].forEach((color, i) => {
            const orb = S.shape('glow', { x: A.x, y: A.y, w: u * .1, h: u * .1, color, alpha: 0, p0: 1.4, z: 5 }, .5);
            orb.to({ alpha: 1 }, .1).tick((p, t) => { const k = clamp((t - (pose - .5 - .16)) / .16), a = i * PI + t * 6.4, r = u * .28 * (1 - EASE.in(k)); p.x = A.x + Math.cos(a) * r; p.y = A.y - u * .04 + Math.sin(a) * r * .34; }).at(pose).to({ alpha: 0, w: u * .4, h: u * .4 }, .2, 'out').end();
            S.trail('energy', { path: (s, t) => { const a = i * PI + (t + s * .16) * 6.4, r = u * .28; return [A.x + Math.cos(a) * r, A.y - u * .04 + Math.sin(a) * r * .34]; }, head: 1, tail: 0, width: u * .035, seg: 20, taper: .1, color, color2: dark(color, .5), alpha: 0, z: 4 }, .5).to({ alpha: .8 }, .1).at(pose - .2).to({ alpha: 0 }, .1).end();
        });
        // 마지막 포즈
        S.sfx('whoosh_heavy', pose - .14, { vol: .6, rate: 1.3 });
        S.pose('a', {}, pose - .06).to({ sy: 1.1, sx: 1.04, rot: -.12, dy: -u * .03, flash: .7 }, .07, 'out3').wait(.28).to({ sy: 1, sx: 1, rot: 0, dy: 0, flash: 0 }, .3, 'io').end();
        S.flash(C.white, .18, .26, pose);
        K.aura(S, A.x - u * .04, g, u * .3, u * .62, pose, .6, { color: tone, color2: [.4, 0, .3] });
        K.aura(S, A.x + u * .04, g, u * .3, u * .62, pose + .03, .6, { color: cyan, color2: [0, .2, .5] });
        K.rays(S, A.x, A.y - u * .04, u * .6, pose, .5, { color: gold, n: 9, alpha: .7, z: 0 });
        K.ring(S, A.x, g, u * .7, C.white, pose, { flat: .3, th: .1, dur: .45 });
        S.burst({ x: A.x, y: A.y, n: 40, t: pose, cell: 'star5', color: C.white, color2: gold, speed: [u * .5, u * 1.5], life: [.5, .9], size: [u * .016, u * .036], grow: .4, drag: 2.4, spin: 6, grav: u * .4 });
        if (!S.minor) { S.shake(12, .3, pose); S.stop(70, pose); }
    });

    def(skill('잠깐!!'), { impact: 1.12, cast: 1.82, images: [], sounds: ['cast_b', 'slash_d', 'glass_big'] }, S => {
        const { U: u, A, T } = S, tone = TONE['잠깐!!'];
        S.sfx('cast_b', 0);
        veil(S, tone, 0, 1.45);
        K.circle(S, A.x, A.y, u * .36, .05, 1.24, { color: tone, sides: 6, spin: 2, flat: 1 });
        K.beam(S, A.x, A.y, T.x, T.y, u * .16, .79, .56, { color: C.white, color2: tone, shoot: .29 });
        S.sfx('slash_d', 1);
        K.slash(S, T.x, T.y, u * .58, -2.5, .7, 1, .42, { color: tone, color2: C.wine, w: .18, flat: .6, tilt: -.55 });
        K.impact(S, T.x, T.y, 1.12, { color: tone, power: 1 });
        knock(S, 1.12, .9);
        if (detailOf(S).shield) {
            S.sfx('glass_big', 1.14, { vol: .45 });
            K.ring(S, A.x, A.y, u * .38, tone, 1.12, { dur: .66 });
        }
    });

    def(skill('정신붕괴'), { impact: 1.4, cast: 2.3, images: [], sounds: ['static_burst', 'bolt_a', 'tape_rewind', 'whoosh_heavy', 'zap_big', 'soul_hit', 'boom_low', 'glass_big'] }, S => {
        // 화면이 지직거린다. 시전자의 정신력 눈금이 한 칸씩 꺼지며 빠져나가, 손 위의 초록 구체로 뭉친다. 구체는 불안정하게 떨며 번개를 흘린다.
        // 던져진 구체가 대상의 머리에서 터지는 순간, 대상이 선 자리의 화면이 녹아 흘러내리고 0과 1이 쏟아진다.
        const u = S.U, A = S.A, T = S.T, tone = TONE['정신붕괴'], deep = [.02, .3, .08], hit = 1.4, go = 1.14, ox = A.x + u * .14, oy = A.y - u * .26, hx = T.x, hy = T.y - u * .1;
        S.dim(.74, 0, 1.75, T, .18, .4); veil(S, tone, 0, 1.6);
        S.hit('static_burst', .2, { vol: .7 }); S.sfx('tape_rewind', .3, { vol: .4, rate: 1.2 }); S.sfx('bolt_a', .5, { vol: .35, rate: 1.3 }); S.sfx('whoosh_heavy', go, { vol: .7, rate: 1.3 });
        S.hit('static_burst', hit, { vol: .9, rate: .8 }); S.sfx('zap_big', hit, { vol: .8 }); S.sfx('soul_hit', hit + .02, { vol: .7 }); S.hit('boom_low', hit, { vol: .9 }); S.sfx('glass_big', hit + .04, { vol: .4 });
        S.lens('glitch', { p0: 0, p1: 46, p2: 0 }, .05).to({ p0: .012, p2: .004 }, .2).wait(.5).to({ p0: .004, p2: .002 }, .3).at(hit).to({ p0: .03, p2: .01 }, .04).to({ p0: 0, p2: 0 }, .4, 'out').end();
        quake(S, 'a', .1, go - .1, u * .005, .2);
        // 정신력 눈금이 빠져나간다.
        S.field('meter', { x: A.x, y: A.y - u * .04, w: upright(S, u * .7), h: u * .7, color: tone, color2: deep, p0: 10, p1: 10, p2: .2, alpha: 0, z: 2 }, .08)
            .to({ alpha: 1 }, .1).with({ p0: 4, p2: 1 }, go - .2, 'io').to({ alpha: 0 }, .2).end();
        S.burst({ x: A.x, y: A.y - u * .04, n: 44, t: .2, cell: 'spark', ring: u * .3, color: C.white, color2: tone, life: [.2, .34], size: [u * .012, u * .026], stretch: .8, over: go - .4, each: homing(ox, oy, 0) });
        const orb = K.orb(S, ox, oy, u * .02, .16, { color: tone, color2: deep, p0: .2, spin: 4, arcs: 1, rough: .8, z: 5 });
        orb.to({ w: u * .44, h: u * .44, p0: .46 }, go - .2, 'in');
        for (let i = 0; i < 5; i++) { const t = .36 + i * .16, a = S.rnd(i * 3) * TAU; K.bolt(S, ox, oy, ox + Math.cos(a) * u * .26, oy + Math.sin(a) * u * .2, tone, t, { flashes: 1, twigs: 1, width: u * .03, jag: .12 }); }
        // 던진다
        S.pose('a', {}, go - .12).to({ rot: -.12, dx: -u * .03 }, .1, 'out').to({ rot: .16, dx: u * .06 }, .07, 'in3').wait(.16).to({ rot: 0, dx: 0 }, .3, 'io').end();
        const fly = path.bow(ox, oy, hx, hy, u * .16, 0);
        orb.at(go).to({ w: u * .34, h: u * .34 }, hit - go, 'in').tick((p, t) => {
            const time = t + .16;
            if (time < go) { p.x = ox + Math.sin(t * 71) * u * .006 * t; p.y = oy + Math.cos(t * 53) * u * .006 * t; return; }
            const q = fly(EASE.in(clamp((time - go) / (hit - go)))); p.x = q[0]; p.y = q[1];
        }).at(hit).to({ w: u * .9, h: u * .9, alpha: 0, p3: 1 }, .16, 'out3').end();
        K.stroke(S, 'energy', fly, go, hit - go + .14, { width: u * .1, color: C.white, color2: tone, lead: .64, lag: .36, trail: .6, ease: 'in', props: { p0: 5, p1: 9, taper: .2 }, z: 4 });
        // 붕괴
        S.lens('melt', { x: hx, y: T.y, p0: 0, p1: 60, p2: .02, color: [.44, 0, 0], color2: tone }, hit).to({ p0: .16 }, .34, 'out').wait(.1).to({ p0: 0 }, .36, 'io').end();
        S.flash(lite(tone, .6), .18, .3, hit);
        for (let i = 0; i < 6; i++) { const a = i * TAU / 6 + .3; K.bolt(S, hx, hy, hx + Math.cos(a) * u * .4, hy + Math.sin(a) * u * .3, tone, hit + i * .016, { flashes: 2, twigs: 1, width: u * .05, jag: .1 }); }
        for (const cell of ['zero', 'one']) S.burst({ x: hx, y: hy, n: 26, t: hit, cell, color: C.white, color2: tone, speed: [u * .3, u * 1.2], angle: -PI / 2, spread: 3.4, life: [.6, 1.1], size: [u * .024, u * .04], rot: 0, drag: 1.6, grav: u * 1.4, over: .1 });
        for (const cell of ['zero', 'one']) S.burst({ x: hx - u * .24, y: T.y - u * .3, n: 12, t: hit + .3, cell, color: tone, color2: deep, line: [u * .48, 0], angle: PI / 2, spread: .05, speed: [u * .3, u * .6], life: [.4, .7], size: [u * .02, u * .03], rot: 0, over: .3, alpha: .7 });
        K.impact(S, hx, hy, hit, { power: 1, color: tone, zoom: .07, flash: false });
        struck(S, hit, 1);
    });

    // ================= 광폭이 켜진 동안 뒤따르는 타격 =================
    Object.assign(F.soundHits, { flame_burst: .12, fire_whoosh: .18 });
    def(rage('유드 베트 잔상'), { impact: .5, images: [], sounds: ['slash_a', 'slash_b', 'slash_c', 'glass_a', 'boom_b'] }, S => {
        // 저장해 둔 잔상이 풀린다: 여섯 방향에서 차례로 날아든 칼날이 한 점을 지나고, 마지막에 거울처럼 깨진다.
        const u = S.U, T = S.T, tone = TONE['유드 베트'], R = u * .44;
        S.field('dial', { x: T.x, y: T.y, w: upright(S, R * 1.7), h: R * 1.7, color: lite(tone, .5), color2: [.2, .42, .9], p0: 1, p1: 0, p2: 0, p3: 0, alpha: 0, z: 1 }, 0).to({ alpha: .6 }, .1).wait(.34).to({ alpha: 0, w: upright(S, R * 2.2), h: R * 2.2 }, .2, 'out').end();
        for (let i = 0; i < 6; i++) {
            const a = -PI / 2 + i * PI / 3, t = .1 + i * .066;
            if (i % 2 === 0) S.sfx(['slash_a', 'slash_b', 'slash_c'][i / 2], t, { vol: .6, cool: 0 });
            S.shape('glow', { x: T.x + Math.cos(a) * R, y: T.y + Math.sin(a) * R, w: u * .08, h: u * .08, color: tone, alpha: 0, z: 3 }, t - .08).to({ alpha: 1 }, .06).to({ alpha: 0 }, .12).end();
            K.stroke(S, 'slash', path.line(T.x + Math.cos(a) * R, T.y + Math.sin(a) * R, T.x - Math.cos(a) * R * .8, T.y - Math.sin(a) * R * .8), t, .2, { width: u * .08, color: C.white, color2: tone, lead: .3, lag: .2, trail: .6, z: 4 });
        }
        S.sfx('glass_a', .5, { vol: .7 }); S.sfx('boom_b', .5, { vol: .5 });
        K.shards(S, T.x, T.y, 16, lite(tone, .5), .5, { speed: 1, spread: TAU, grav: 1.4, add: .7, color2: tone });
        K.impact(S, T.x, T.y, .5, { power: .75, color: tone, flash: false });
        knock(S, .5, .6);
    });
    def(rage('불사조 : 임계점 폭발'), { impact: .22, images: [], sounds: ['flame_burst', 'fire_whoosh'] }, S => {
        // 임계를 넘은 불은 푸르다: 발밑에서 푸른 불기둥이 솟고 깃털 같은 불꽃이 흩날린다.
        const u = S.U, T = S.T, g = S.gT, blue = [.5, .8, 1], deep = [.08, .2, .9];
        S.hit('flame_burst', .22, { vol: .8 }); S.hit('fire_whoosh', .22, { vol: .5 });
        K.crack(S, T.x, g, u * .3, .04, .3, { color: blue, n: 7 });
        K.fire(S, T.x, g, u * .3, u * .66, .16, .5, { color: blue, color2: deep, rise: .08, fall: .3, fat: 1, rough: .5 });
        K.ring(S, T.x, g, u * .46, blue, .22, { flat: .3, th: .12, dur: .36 });
        S.burst({ x: T.x, y: T.y, n: 20, t: .22, cell: 'flame', color: C.white, color2: blue, angle: -PI / 2, spread: 2, speed: [u * .5, u * 1.3], life: [.4, .7], size: [u * .03, u * .06], grow: .2, drag: 2.4, grav: -u * .3 });
        K.impact(S, T.x, T.y, .22, { power: .6, color: blue });
        knock(S, .22, .5);
    });
    def(rage('남아있는 온기 물결'), { impact: .35, images: [], sounds: ['water_a', 'bubble'] }, S => {
        // 쓰인 마나가 따뜻한 물결로 돌아온다: 대상의 발밑에 고인 물에서 물마루가 번지고 물줄기가 솟는다.
        const u = S.U, T = S.T, g = S.gT, tone = TONE['남아있는 온기'], water = [.5, .8, 1];
        S.hit('water_a', .35, { vol: .7 }); S.sfx('bubble', .1, { vol: .4 });
        S.field('pond', { x: T.x, y: g, w: u * .8, h: u * .24, color: water, color2: [.02, .12, .3], p0: 0, p1: 1.4, p2: 0, add: .35, seed: S.rnd(2), z: -2 }, 0).to({ p0: 1 }, .2, 'out3').at(.35).to({ p2: 1.1 }, .34, 'out').to({ alpha: 0 }, .2, 'in').end();
        for (let i = -1; i <= 1; i++) K.dart(S, T.x + i * u * .05, g, T.x + i * u * .13, g - u * (.4 - Math.abs(i) * .1), .3 + Math.abs(i) * .02, .4, { kind: 'water', width: u * .08, color: lite(water, .4), color2: [.05, .3, .7], lead: .3, lag: .3, trail: .8, ease: 'out3', z: 4 });
        K.glow(S, T.x, T.y, u * .2, tone, .33, .34, .6);
        K.drops(S, T.x, g, 20, water, .35, { speed: 1.2, spread: 2.2 });
        K.impact(S, T.x, T.y, .35, { power: .55, color: water });
        knock(S, .35, .45, { lift: .02 });
    });
    def(rage('11수 번개'), { impact: .2, images: [], sounds: ['thunder_crack', 'stone_click'] }, S => {
        // 낙인을 따라 번개가 한 줄 떨어진다. 떨어진 자리에 돌 하나가 놓인 듯 번쩍인다.
        const u = S.U, T = S.T, g = S.gT, tone = TONE['11수'];
        S.hit('thunder_crack', .2, { vol: .8 }); S.hit('stone_click', .2, { vol: .6, rate: .8 });
        K.bolt(S, T.x + (S.rnd(1) - .5) * u * .3, -u * .05, T.x, g - u * .06, lite(tone, .5), .18, { flashes: 2, width: u * .08, jag: .08, color2: tone });
        S.field('stone', { x: T.x, y: g - u * .02, w: u * .16, h: u * .1, color: tone, p0: 1, p1: 1.6, add: .3, alpha: 0, z: 2 }, .18).to({ alpha: 1 }, .03).to({ p1: 0, alpha: 0 }, .34, 'out').end();
        K.ring(S, T.x, g, u * .36, tone, .2, { flat: .34, th: .12, dur: .3 });
        K.impact(S, T.x, T.y, .2, { power: .6, color: tone });
        knock(S, .2, .5);
    });
    def(rage('11수 폭발'), { impact: .4, images: [], sounds: ['bolt_impact', 'boom_b', 'zap_big'] }, S => {
        // 낙인이 끝난다: 열한 각의 진이 대상을 조였다가, 열한 갈래의 번개로 터진다.
        const u = S.U, T = S.T, g = S.gT, tone = TONE['11수'];
        S.sfx('zap_big', .1, { vol: .5 }); S.sfx('bolt_impact', .4, { vol: .8 }); S.sfx('boom_b', .4, { vol: .6 });
        S.field('circle', { x: T.x, y: T.y, w: u * .9, h: u * .9, color: tone, color2: dark(tone, .6), p0: 0, p1: 11, p2: 2, p3: .3, seed: S.rnd(2), z: 1 }, 0).to({ p0: 1 }, .16, 'out').to({ w: u * .3, h: u * .3 }, .22, 'in3').to({ w: u * 1.2, h: u * 1.2, alpha: 0 }, .2, 'out3').end();
        for (let i = 0; i < 11; i++) { const a = i * TAU / 11; K.bolt(S, T.x, T.y, T.x + Math.cos(a) * u * .42, T.y + Math.sin(a) * u * .34, tone, .4 + (i % 3) * .015, { flashes: 1, twigs: 0, width: u * .045, jag: .1 }); }
        S.flash(lite(tone, .6), .10, .22, .4);
        K.impact(S, T.x, T.y, .4, { power: .8, color: tone, flash: false });
        knock(S, .4, .7);
    });
    def(rage('청정해역 청정수'), { impact: .3, images: [], sounds: ['swish_b', 'splash', 'bubble'] }, S => {
        // 맑은 물 한 덩이가 포물선으로 날아가 터진다.
        const u = S.U, A = S.A, T = S.T, tone = TONE['청정해역'], foam = [.85, 1, 1], arc = path.bow(A.x + u * .1, A.y - u * .1, T.x, T.y, u * .24, 0);
        S.sfx('swish_b', .02, { vol: .5 }); S.sfx('splash', .3, { vol: .8 }); S.sfx('bubble', .3, { vol: .4 });
        const orb = K.orb(S, A.x, A.y, u * .045, .03, { color: foam, color2: tone, p0: .4, spin: 3, z: 4 });
        travel(orb, [[0, .27, arc, EASE.in]]); orb.wait(.27).to({ alpha: 0 }, .04).end();
        K.stroke(S, 'water', arc, .03, .36, { width: u * .08, color: foam, color2: [.05, .4, .8], lead: .75, lag: .4, trail: .6, ease: 'in', z: 3 });
        K.drops(S, T.x, T.y, 26, tone, .3, { speed: 1.3, spread: TAU, angle: 0 });
        K.ring(S, T.x, T.y, u * .3, tone, .3, { th: .12, dur: .3 });
        K.impact(S, T.x, T.y, .3, { power: .55, color: tone });
        knock(S, .3, .45);
    });
    def(rage('청정해역 파도'), { impact: .55, images: [], sounds: ['ocean_wave', 'splash_big', 'water_b'] }, S => {
        // 해역이 닫히며 마지막 파도가 무대를 쓸고 간다: 시전자의 등 뒤에서 일어난 물벽이 대상을 덮친다.
        const u = S.U, A = S.A, T = S.T, g = S.gT, tone = TONE['청정해역'], foam = [.85, 1, 1], x0 = A.x - u * .3, x1 = T.x + u * .3;
        S.hit('ocean_wave', .55, { vol: .9 }); S.hit('splash_big', .55, { vol: .8 });
        for (let i = 0; i < 3; i++) {
            const lift = u * (.34 - i * .09), y = S.gA + u * .04 - i * u * .02;
            K.stroke(S, 'water', s => [lerp(x0, x1, s), lerp(y, g + u * .02, s) - Math.sin(s * PI) ** .7 * lift * (.4 + .6 * s)], .06 + i * .05, .7, { width: u * (.3 - i * .06), color: i ? tone : foam, color2: [.03, .3, .7], lead: .7, lag: .34, trail: .6, ease: 'in', props: { seg: 40, taper: .16, p0: 3, p1: 5 }, z: 4 - i });
        }
        S.burst({ x: x0, y: S.gA, n: 40, t: .1, cell: 'drop', add: .7, color: foam, color2: tone, line: [x1 - x0, g - S.gA], angle: -PI / 2 + .5, spread: 1, speed: [u * .4, u * 1.2], life: [.3, .6], size: [u * .012, u * .03], grav: u * 2.4, over: .45, even: true });
        for (let i = -2; i <= 2; i++) K.dart(S, T.x + i * u * .06, g, T.x + i * u * .18 + u * .1, g - u * (.5 - Math.abs(i) * .1), .55 + Math.abs(i) * .02, .5, { kind: 'water', width: u * (.12 - Math.abs(i) * .02), color: foam, color2: [.05, .3, .7], lead: .3, lag: .3, trail: .8, ease: 'out3', z: 5 });
        K.drops(S, T.x, g, 44, tone, .56, { speed: 1.9, spread: 2.2, grav: 3 });
        K.ring(S, T.x, g, u * .8, tone, .55, { flat: .3, th: .12, dur: .5 });
        S.flash(foam, .11, .26, .55);
        K.impact(S, T.x, T.y, .55, { power: .95, color: tone, zoom: .05, flash: false });
        knock(S, .55, .9, { lift: .04 });
    });
    def(rage('정신붕괴 잔향'), { impact: .2, images: [], sounds: ['static_burst', 'zap_big'] }, S => {
        // 무너진 정신의 잔향: 대상의 머리 위에서 초록 전류가 튀고 0과 1이 흘러내린다.
        const u = S.U, T = S.T, tone = TONE['정신붕괴'], hx = T.x, hy = T.y - u * .12;
        S.hit('static_burst', .2, { vol: .5, rate: 1.2 }); S.sfx('zap_big', .18, { vol: .4, rate: 1.3 });
        for (let i = 0; i < 4; i++) { const a = S.rnd(i * 5) * TAU; K.bolt(S, hx, hy, hx + Math.cos(a) * u * .26, hy + Math.sin(a) * u * .2, tone, .14 + i * .03, { flashes: 1, twigs: 1, width: u * .035, jag: .12 }); }
        for (const cell of ['zero', 'one']) S.burst({ x: hx - u * .16, y: hy - u * .12, n: 9, t: .16, cell, color: C.white, color2: tone, line: [u * .32, 0], angle: PI / 2, spread: .05, speed: [u * .3, u * .6], life: [.4, .7], size: [u * .02, u * .03], rot: 0, over: .2, alpha: .8 });
        S.shape('ring', { x: hx, y: hy, w: u * .06, h: u * .06, color: tone, p0: .8, p1: .12, alpha: 1, z: 3 }, .2).to({ w: u * .5, h: u * .5, alpha: 0 }, .3, 'out3').end();
        K.impact(S, T.x, T.y, .2, { power: .5, color: tone });
        knock(S, .2, .4);
    });

    // 실험실과 테스트가 읽는 목록.
    F.berserk = { tones: TONE, skills: Object.keys(TONE), procs: ['ignite', '유드 베트 잔상', '불사조 : 임계점 폭발', '남아있는 온기 물결', '11수 번개', '11수 폭발', '청정해역 청정수', '청정해역 파도', '정신붕괴 잔향'] };
})(typeof globalThis != 'undefined' ? globalThis : this);
