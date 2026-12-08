'use strict';
// WebGL "sa bàn" renderer: terrain surface + soil side walls + base plate + soft shadow, depth fog.
// The satellite image is requested at runtime; it is not redistributed with the app.
window.createTerrainRenderer = function (canvas, terrain, world, onChange, layers) {
  const status = document.getElementById('imagery-status');
  const gl = canvas.getContext('webgl', {
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  if (!gl) {
    status.textContent = 'Trình duyệt không hỗ trợ WebGL; đang dùng bản đồ địa hình.';
    return null;
  }
  function shader(type, source) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    return s;
  }
  const program = gl.createProgram();
  gl.attachShader(
    program,
    shader(
      gl.VERTEX_SHADER,
      `
    attribute vec3 position; attribute vec2 uv; attribute float light; attribute float kind; attribute vec3 material;
    uniform float angle; uniform float tilt; uniform vec2 resolution; uniform vec2 pan; uniform float scale;
    varying vec2 texCoord; varying float shade; varying float vKind; varying float vY; varying float vDepth; varying vec3 vMaterial;
    void main(){
      float ca=cos(angle),sa=sin(angle);
      float x=position.x*ca-position.z*sa, z=position.x*sa+position.z*ca;
      float px=resolution.x*.5+pan.x+x*scale;
      float py=resolution.y*.54+pan.y+(z*sin(tilt)-position.y*cos(tilt))*scale;
      float depth=z*cos(tilt)+position.y*sin(tilt);
      gl_Position=vec4(px/resolution.x*2.0-1.0,1.0-py/resolution.y*2.0,-depth*.5,1.0);
      texCoord=uv; shade=light; vKind=kind; vY=position.y; vDepth=depth; vMaterial=material;
    }`,
    ),
  );
  gl.attachShader(
    program,
    shader(
      gl.FRAGMENT_SHADER,
      `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif
    uniform sampler2D imagery; uniform sampler2D maskTex; uniform vec3 fogColor; uniform float fogAmount;
    uniform vec2 gridN; uniform vec2 maskSize; uniform float maskPad; uniform vec3 levels;
    uniform float showBuildings; uniform float showContours; uniform float sourceMin; uniform float naturalSurface; uniform float detailScale;
    varying vec2 texCoord; varying float shade; varying float vKind; varying float vY; varying float vDepth; varying vec3 vMaterial;
    float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
    vec4 mask(vec2 uv){return texture2D(maskTex,(uv*gridN+maskPad+0.5)/maskSize);}
    void main(){
      vec3 c;
      if(vKind>4.5){
        if(showBuildings<.5)discard;
        vec3 building=vMaterial*shade;
        if(vKind<5.25){
          vec2 cell=fract(texCoord);
          float window=step(.20,cell.x)*(1.0-step(.66,cell.x))*step(.35,cell.y)*(1.0-step(.69,cell.y))*step(0.0,texCoord.y);
          float mullion=1.0-step(.025,abs(cell.x-.43));
          building=mix(building,vec3(.20,.32,.35)*shade,window*(1.0-mullion)*smoothstep(2200.0,5200.0,detailScale));
          building=mix(vec3(.39,.35,.27)*shade,building,smoothstep(-.2,0.0,texCoord.y));
        }
        gl_FragColor=vec4(building,1.0);return;
      }
      if(vKind>2.5 && vKind<3.5){ // bóng đổ mềm dưới bệ
        float a=mask(texCoord).b; gl_FragColor=vec4(0.0,0.0,0.0,a*a*0.62); return;
      }
      if(vKind<0.5){
        if(mask(texCoord).r<levels.x-0.004) discard;           // cắt mép bề mặt theo đường viền mượt
        c=texture2D(imagery,texCoord).rgb*shade;
        // Fine material variation changes the surface appearance, never the DEM elevation.
        float grain=noise(texCoord*900.0)*.6+noise(texCoord*2600.0)*.4;
        c*=1.0+(grain-.5)*.10*naturalSurface;
        float height=sourceMin+vY/.00065;
        float band=fract(height/10.0),edge=min(band,1.0-band);
        float contour=1.0-smoothstep(.015,.06,edge);
        c=mix(c,vec3(.11,.19,.15),contour*showContours*.42);
      } else if(vKind<1.5){
        // vách đất: đất feralit đỏ vàng đặc trưng vùng đồi Yên Bái, phân lớp tự nhiên
        float along=texCoord.y, d=texCoord.x-vY;               // d: độ sâu dưới mặt đất tại cột đó
        float n1=noise(vec2(along*55.0,vY*40.0)), n2=noise(vec2(along*260.0,vY*260.0)), n3=noise(vec2(along*900.0,vY*900.0));
        float wob=(noise(vec2(along*18.0,1.7))-.5)*.006;
        vec3 humus=vec3(.20,.14,.09), laterite=vec3(.60,.30,.17), ochre=vec3(.74,.52,.29), clay=vec3(.66,.47,.30), rock=vec3(.42,.40,.37);
        float base=-.035, zRock=base+.011+wob, zClay=base+.026+wob*1.5;
        vec3 s=mix(laterite,ochre,smoothstep(.004,.030,d+wob));            // đỏ ở trên, vàng dần xuống dưới
        s=mix(s,clay,smoothstep(zClay+.004,zClay-.002,vY)*.85);
        float band=smoothstep(.45,.5,fract(vY*95.0+n1*1.3))*(1.0-smoothstep(.62,.68,fract(vY*95.0+n1*1.3)));
        s*=1.0-band*.07;                                                    // vân lớp mảnh
        s=mix(s,rock,smoothstep(zRock+.002,zRock-.001,vY));                 // nền đá phong hoá
        float peb=smoothstep(.72,.80,n2)*smoothstep(zRock+.012,zRock,vY);  // sỏi cuội lẫn trong lớp dưới
        s=mix(s,vec3(.78,.74,.66),peb*.75);
        s*=.90+.16*n3;                                                      // hạt đất
        s=mix(humus,s,smoothstep(.0016,.0052+wob*.25,d));                  // tầng mùn sẫm
        s=mix(vec3(.30,.47,.22)*(.85+.3*n2),s,smoothstep(.0003,.0016,d)); // mép cỏ
        s*=mix(.62,1.0,smoothstep(base,base+.05,vY));                      // tối dần xuống chân
        c=s*shade;
      } else if(vKind<2.5){
        // mặt bệ gỗ: vân gỗ sẫm, viền vát sáng ở mép
        vec4 m=mask(texCoord); if(m.g<levels.y) discard; float rim=smoothstep(levels.y+.10,levels.y+.015,m.g);
        float grain=noise(vec2(texCoord.x*900.0,texCoord.y*45.0+noise(texCoord*30.0)*2.0));
        vec3 wood=mix(vec3(.11,.075,.05),vec3(.17,.115,.075),grain);
        c=mix(wood,vec3(.38,.29,.19),rim*.85)*shade;
      } else {
        // cạnh bệ: gỗ sẫm, vân ngang, chỉ đồng mảnh ở mép trên
        float t=(vY-(-.035-.018))/.018;
        float grain=noise(vec2(texCoord.y*400.0,vY*2200.0));
        vec3 wood=mix(vec3(.085,.058,.04),vec3(.135,.092,.06),grain);
        wood=mix(wood,vec3(.62,.48,.26),smoothstep(.86,.92,t)*(1.0-smoothstep(.95,.99,t)));
        c=wood*shade*mix(.75,1.0,t);
      }
      float f=clamp((0.15-vDepth)/0.8,0.0,1.0)*fogAmount;
      c=mix(c,fogColor,f);
      gl_FragColor=vec4(c,1.0);
    }
  `,
    ),
  );
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));

  const W = terrain.width,
    H = terrain.height,
    hs = terrain.heights;
  const valid = (x, y) => x >= 0 && y >= 0 && x < W && y < H && hs[y][x] != null;
  const cellValid = (x, y) =>
    valid(x, y) && valid(x + 1, y) && valid(x, y + 1) && valid(x + 1, y + 1);
  const EXAG = 0.00065,
    BASE = -0.035,
    ZS = 0.78;

  // Box-blurred height for a cheap ambient-occlusion term (valleys darker, ridges lighter).
  function blur(src, r) {
    const out = [];
    for (let y = 0; y < H; y++) {
      out.push(new Array(W).fill(null));
      for (let x = 0; x < W; x++) {
        if (src[y][x] == null) continue;
        let s = 0,
          n = 0;
        for (let dy = -r; dy <= r; dy++) {
          const row = src[y + dy];
          if (!row) continue;
          for (let dx = -r; dx <= r; dx++) {
            const v = row[x + dx];
            if (v != null) {
              s += v;
              n++;
            }
          }
        }
        out[y][x] = s / n;
      }
    }
    return out;
  }
  const near = blur(hs, 2),
    far = blur(hs, 6);
  function lighting(x, y) {
    const c = hs[y][x],
      v = (xx, yy) => hs[yy]?.[xx] ?? c;
    const dx = ((v(x + 1, y) - v(x - 1, y)) * EXAG) / (2 / (W - 1));
    const dz = ((v(x, y + 1) - v(x, y - 1)) * EXAG) / ((2 * ZS) / (H - 1));
    const len = Math.hypot(dx, 1, dz),
      nx = -dx / len,
      ny = 1 / len,
      nz = -dz / len;
    const key = Math.max(0, nx * -0.55 + ny * 0.7 + nz * -0.45); // warm key light from NW
    const fill = Math.max(0, nx * 0.45 + ny * 0.8 + nz * 0.4) * 0.35; // soft fill from SE
    const sky = 0.35 + 0.25 * ny;
    const ao = Math.max(-1, Math.min(1, ((c - near[y][x]) * 0.6 + (c - far[y][x]) * 0.4) / 14));
    return Math.max(0.38, Math.min(1.35, (sky + key * 0.72 + fill) * (1 + ao * 0.22)));
  }
  const data = [];
  const push = (p, u, v, l, k, c = [1, 1, 1]) =>
    data.push(p[0], p[1], p[2], u, v, l, k, c[0], c[1], c[2]);
  const gx = (x) => terrain.west + ((terrain.east - terrain.west) * x) / (W - 1),
    gy = (y) => terrain.north - ((terrain.north - terrain.south) * y) / (H - 1);
  const P = (x, y) => world(gx(x), gy(y), hs[y][x]);

  // Cache per-sample lighting; shared vertices otherwise repeat this six times.
  const lights = hs.map((row, y) => row.map((h, x) => (h == null ? 1 : lighting(x, y))));
  // 3) terrain surface (kind 0)
  for (let y = 0; y < H - 1; y++)
    for (let x = 0; x < W - 1; x++) {
      if (!cellValid(x, y)) continue;
      const v = (xx, yy) => push(P(xx, yy), xx / (W - 1), yy / (H - 1), lights[yy][xx], 0);
      v(x, y);
      v(x + 1, y);
      v(x, y + 1);
      v(x + 1, y);
      v(x + 1, y + 1);
      v(x, y + 1);
    }
  // 4) đế sa bàn: viền mượt (marching squares trên mặt nạ đã làm mờ) + vách đất + bệ gỗ + bóng đổ
  const PAD = 12,
    MW = W + 2 * PAD,
    MH = H + 2 * PAD,
    LA = 0.6,
    LB = 0.22,
    PLATE_T = 0.018;
  function blurF(src, r, passes) {
    let a = src;
    for (let k = 0; k < passes; k++) {
      const t = new Float32Array(MW * MH),
        o = new Float32Array(MW * MH);
      for (let y = 0; y < MH; y++) {
        let acc = 0;
        for (let x = -r; x <= r; x++) acc += a[y * MW + Math.min(MW - 1, Math.max(0, x))];
        for (let x = 0; x < MW; x++) {
          t[y * MW + x] = acc / (2 * r + 1);
          acc += a[y * MW + Math.min(MW - 1, x + r + 1)] - a[y * MW + Math.max(0, x - r)];
        }
      }
      for (let x = 0; x < MW; x++) {
        let acc = 0;
        for (let y = -r; y <= r; y++) acc += t[Math.min(MH - 1, Math.max(0, y)) * MW + x];
        for (let y = 0; y < MH; y++) {
          o[y * MW + x] = acc / (2 * r + 1);
          acc += t[Math.min(MH - 1, y + r + 1) * MW + x] - t[Math.max(0, y - r) * MW + x];
        }
      }
      a = o;
    }
    return a;
  }
  const raw = new Float32Array(MW * MH);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (
        cellValid(Math.min(x, W - 2), Math.min(y, H - 2)) ||
        (valid(x, y) && cellValid(Math.max(0, x - 1), Math.max(0, y - 1)))
      )
        raw[(y + PAD) * MW + x + PAD] = 1;
  const FA = blurF(raw, 2, 3);
  const binA = FA.map((v) => (v >= LA ? 1 : 0)),
    FB = blurF(binA, 3, 3);
  const binB = FB.map((v) => (v >= LB ? 1 : 0)),
    FC = blurF(binB, 4, 3);
  const sampleF = (F, x, y) => {
    x = Math.max(0, Math.min(MW - 1.001, x));
    y = Math.max(0, Math.min(MH - 1.001, y));
    const i = Math.floor(x),
      j = Math.floor(y),
      fx = x - i,
      fy = y - j;
    return (
      F[j * MW + i] * (1 - fx) * (1 - fy) +
      F[j * MW + i + 1] * fx * (1 - fy) +
      F[(j + 1) * MW + i] * (1 - fx) * fy +
      F[(j + 1) * MW + i + 1] * fx * fy
    );
  };
  // marching squares → các vòng khép kín (toạ độ lưới mặt nạ)
  function contours(F, L) {
    const pts = new Map(),
      adj = new Map(),
      link = (a, b) => {
        (adj.get(a) || adj.set(a, []).get(a)).push(b);
        (adj.get(b) || adj.set(b, []).get(b)).push(a);
      };
    const ep = (id, x0, y0, x1, y1) => {
      if (!pts.has(id)) {
        const v0 = F[y0 * MW + x0],
          v1 = F[y1 * MW + x1],
          t = (L - v0) / (v1 - v0);
        pts.set(id, [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]);
      }
      return id;
    };
    for (let j = 0; j < MH - 1; j++)
      for (let i = 0; i < MW - 1; i++) {
        const a = F[j * MW + i] >= L,
          b = F[j * MW + i + 1] >= L,
          c = F[(j + 1) * MW + i + 1] >= L,
          d = F[(j + 1) * MW + i] >= L,
          k = a | (b << 1) | (c << 2) | (d << 3);
        if (k === 0 || k === 15) continue;
        const T = () => ep('h' + i + ',' + j, i, j, i + 1, j),
          R = () => ep('v' + (i + 1) + ',' + j, i + 1, j, i + 1, j + 1),
          B = () => ep('h' + i + ',' + (j + 1), i, j + 1, i + 1, j + 1),
          Lf = () => ep('v' + i + ',' + j, i, j, i, j + 1);
        switch (k) {
          case 1:
          case 14:
            link(Lf(), T());
            break;
          case 2:
          case 13:
            link(T(), R());
            break;
          case 3:
          case 12:
            link(Lf(), R());
            break;
          case 4:
          case 11:
            link(R(), B());
            break;
          case 6:
          case 9:
            link(T(), B());
            break;
          case 7:
          case 8:
            link(Lf(), B());
            break;
          case 5:
            link(Lf(), T());
            link(R(), B());
            break;
          case 10:
            link(T(), R());
            link(Lf(), B());
            break;
        }
      }
    const seen = new Set(),
      loops = [];
    for (const start of adj.keys()) {
      if (seen.has(start)) continue;
      const loop = [];
      let prev = null,
        cur = start;
      while (cur != null && !seen.has(cur)) {
        seen.add(cur);
        loop.push(pts.get(cur));
        const nb = adj.get(cur);
        const nx = nb.find((n) => n !== prev && !seen.has(n));
        prev = cur;
        cur = nx;
      }
      if (loop.length > 8) loops.push(loop);
    }
    // làm mượt nhẹ (Laplacian) để mất hẳn vết răng cưa
    return loops.map((l) => {
      let a = l;
      for (let k = 0; k < 3; k++)
        a = a.map((p, i) => {
          const q = a[(i - 1 + a.length) % a.length],
            r = a[(i + 1) % a.length];
          return [p[0] * 0.5 + (q[0] + r[0]) * 0.25, p[1] * 0.5 + (q[1] + r[1]) * 0.25];
        });
      return a;
    });
  }
  // trường độ cao đã lấp chỗ trống, nội suy song tuyến tại toạ độ lưới thực
  const HF = hs.map((r) => r.slice());
  for (let it = 0; it < 8; it++)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        if (HF[y][x] == null) {
          let s2 = 0,
            n = 0;
          for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ]) {
            const v = HF[y + dy]?.[x + dx];
            if (v != null) {
              s2 += v;
              n++;
            }
          }
          if (n) HF[y][x] = s2 / n;
        }
  const hAt = (x, y) => {
    x = Math.max(0, Math.min(W - 1.001, x));
    y = Math.max(0, Math.min(H - 1.001, y));
    const i = Math.floor(x),
      j = Math.floor(y),
      fx = x - i,
      fy = y - j,
      g = (a, b) => HF[b][a] ?? terrain.minHeight;
    return (
      g(i, j) * (1 - fx) * (1 - fy) +
      g(i + 1, j) * fx * (1 - fy) +
      g(i, j + 1) * (1 - fx) * fy +
      g(i + 1, j + 1) * fx * fy
    );
  };
  const WP = (x, y, yy) => {
    const p = world(gx(x), gy(y), terrain.minHeight);
    return [p[0], yy, p[2]];
  };
  const LIGHT_XZ = (() => {
    const v = [-0.62, -0.5],
      l = Math.hypot(...v);
    return v.map((a) => a / l);
  })();
  function ring(loops, F, topFn, bottom, kind) {
    for (const l of loops) {
      let along = 0;
      for (let i = 0; i < l.length; i++) {
        const a = l[i],
          b = l[(i + 1) % l.length],
          ax = a[0] - PAD,
          ay = a[1] - PAD,
          bx = b[0] - PAD,
          by = b[1] - PAD;
        let nx = by - ay,
          nz = -(bx - ax);
        const ln = Math.hypot(nx, nz) || 1;
        nx /= ln;
        nz /= ln;
        const mx = (a[0] + b[0]) / 2,
          my = (a[1] + b[1]) / 2;
        if (sampleF(F, mx + nx * 0.6, my + nz * 0.6) > sampleF(F, mx - nx * 0.6, my - nz * 0.6)) {
          nx = -nx;
          nz = -nz;
        }
        let wx = nx / (W - 1),
          wz = (nz * ZS) / (H - 1);
        const wl = Math.hypot(wx, wz);
        wx /= wl;
        wz /= wl;
        const l2 =
          0.5 +
          0.55 * Math.max(0, wx * LIGHT_XZ[0] + wz * LIGHT_XZ[1]) +
          0.12 * Math.max(0, -wx * LIGHT_XZ[0] - wz * LIGHT_XZ[1]) * 0;
        const ta = topFn(ax, ay),
          tb = topFn(bx, by),
          A = WP(ax, ay, ta),
          Bp = WP(bx, by, tb),
          A0 = WP(ax, ay, bottom),
          B0 = WP(bx, by, bottom);
        const seg = Math.hypot(Bp[0] - A[0], Bp[2] - A[2]),
          u0 = along,
          u1 = along + seg;
        along = u1;
        push(A, ta, u0, l2, kind);
        push(Bp, tb, u1, l2, kind);
        push(A0, ta, u0, l2, kind);
        push(Bp, tb, u1, l2, kind);
        push(B0, tb, u1, l2, kind);
        push(A0, ta, u0, l2, kind);
      }
    }
  }
  const surfY = (x, y) => Math.max(0, hAt(x, y) - terrain.minHeight) * EXAG + 0.0004;
  // bóng đổ (vẽ trước để nằm dưới cùng), mặt bệ, cạnh bệ, vách đất
  const quad = (y, kind, l) => {
    const g0 = -PAD,
      g1x = W - 1 + PAD,
      g1y = H - 1 + PAD,
      c = [
        [g0, g0],
        [g1x, g0],
        [g1x, g1y],
        [g0, g0],
        [g1x, g1y],
        [g0, g1y],
      ];
    for (const [x, yy] of c) push(WP(x, yy, y), x / (W - 1), yy / (H - 1), l, kind);
  };
  quad(BASE - PLATE_T - 0.0015, 3, 1);
  quad(BASE, 2, 1);
  ring(contours(FB, LB), FB, () => BASE, BASE - PLATE_T, 4);
  ring(contours(FA, LA), FA, surfY, BASE, 1);
  const maskBytes = new Uint8Array(MW * MH * 4);
  for (let k = 0; k < MW * MH; k++) {
    maskBytes[k * 4] = Math.round(FA[k] * 255);
    maskBytes[k * 4 + 1] = Math.round(FB[k] * 255);
    maskBytes[k * 4 + 2] = Math.round(FC[k] * 255);
    maskBytes[k * 4 + 3] = 255;
  }
  const buildingMetre =
    1 /
    ((terrain.east - terrain.west) *
      111320 *
      Math.cos((((terrain.north + terrain.south) / 2) * Math.PI) / 180));
  const buildingCount = window.appendBuildingMesh(
    layers.buildings || [],
    world,
    push,
    buildingMetre,
  );
  const vertexCount = data.length / 10;
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
  gl.useProgram(program);
  for (const [name, size, offset] of [
    ['position', 3, 0],
    ['uv', 2, 12],
    ['light', 1, 20],
    ['kind', 1, 24],
    ['material', 3, 28],
  ]) {
    const loc = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 40, offset);
  }
  const U = {};
  for (const n of [
    'angle',
    'tilt',
    'resolution',
    'pan',
    'scale',
    'imagery',
    'fogColor',
    'fogAmount',
    'maskTex',
    'gridN',
    'maskSize',
    'maskPad',
    'levels',
    'showBuildings',
    'showContours',
    'sourceMin',
    'naturalSurface',
    'detailScale',
  ])
    U[n] = gl.getUniformLocation(program, n);

  const maskTexture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, maskTexture);
  for (const [k, v] of [
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
    [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ])
    gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, MW, MH, 0, gl.RGBA, gl.UNSIGNED_BYTE, maskBytes);
  gl.activeTexture(gl.TEXTURE0);
  // ---- surface texture: base (satellite or elevation palette) + rivers painted on top ----
  function makeTexture() {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso)
      gl.texParameterf(
        gl.TEXTURE_2D,
        aniso.TEXTURE_MAX_ANISOTROPY_EXT,
        Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)),
      );
    return t;
  }
  // Square power-of-two textures allow mipmaps in WebGL 1 and retain fine detail on slopes.
  const TW = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE)),
    TH = TW;
  const palette = document.createElement('canvas');
  palette.width = W;
  palette.height = H;
  {
    const pc = palette.getContext('2d'),
      im = pc.createImageData(W, H);
    const stops = [
      [38, 84, 58],
      [64, 118, 66],
      [112, 148, 78],
      [168, 164, 104],
      [206, 186, 138],
      [226, 214, 180],
    ];
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const h = hs[y][x] ?? terrain.minHeight,
          t = Math.max(
            0,
            Math.min(0.9999, (h - terrain.minHeight) / (terrain.maxHeight - terrain.minHeight)),
          );
        const f = Math.pow(t, 0.85) * (stops.length - 1),
          i = Math.floor(f),
          a = f - i,
          o = (y * W + x) * 4;
        for (let c = 0; c < 3; c++)
          im.data[o + c] = Math.round(stops[i][c] * (1 - a) + stops[i + 1][c] * a);
        im.data[o + 3] = 255;
      }
    pc.putImageData(im, 0, 0);
  }
  const tx = (lon) => ((lon - terrain.west) / (terrain.east - terrain.west)) * TW,
    ty = (lat) => ((terrain.north - lat) / (terrain.north - terrain.south)) * TH;
  // Slope (degrees) per DEM cell, from real ground spacing.
  const mx =
      ((terrain.east - terrain.west) / (W - 1)) *
      111320 *
      Math.cos((((terrain.north + terrain.south) / 2) * Math.PI) / 180),
    my = ((terrain.north - terrain.south) / (H - 1)) * 110540;
  const slopeAt = (x, y) => {
    const c = hs[y][x];
    if (c == null) return null;
    const v = (xx, yy) => hs[yy]?.[xx] ?? c;
    const gx = (v(x + 1, y) - v(x - 1, y)) / (2 * mx),
      gy = (v(x, y + 1) - v(x, y - 1)) / (2 * my);
    return (Math.atan(Math.hypot(gx, gy)) * 180) / Math.PI;
  };
  const SLOPE_CLASSES = [
    [8, [96, 170, 92]],
    [15, [176, 200, 96]],
    [25, [240, 206, 92]],
    [35, [236, 138, 58]],
    [90, [206, 62, 50]],
  ];
  const slopeCanvas = document.createElement('canvas');
  slopeCanvas.width = W;
  slopeCanvas.height = H;
  {
    const pc = slopeCanvas.getContext('2d'),
      im = pc.createImageData(W, H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const sl = slopeAt(x, y) ?? 0,
          o = (y * W + x) * 4,
          c = SLOPE_CLASSES.find((k) => sl < k[0])[1];
        im.data[o] = c[0];
        im.data[o + 1] = c[1];
        im.data[o + 2] = c[2];
        im.data[o + 3] = 255;
      }
    pc.putImageData(im, 0, 0);
  }
  const GEO_COLORS = {
    'Trầm tích bở rời Đệ Tứ': '#e8d9a0',
    'Đá trầm tích lục nguyên': '#c9a27a',
    'Đá carbonat': '#7fb2d6',
    'Đá biến chất': '#c48fb8',
    'Đá magma xâm nhập': '#d9665a',
  };
  const ringPath = (c, rings) => {
    c.beginPath();
    for (const r of rings) {
      r.forEach((p, i) => {
        const X = tx(p[0]),
          Y = ty(p[1]);
        i ? c.lineTo(X, Y) : c.moveTo(X, Y);
      });
      c.closePath();
    }
  };
  function paintGeology(c) {
    for (const g of layers.geology || []) {
      ringPath(c, g.rings);
      c.fillStyle = GEO_COLORS[g.group] || '#bbb';
      c.fill('evenodd');
    }
    c.save();
    c.globalAlpha = 0.55;
    c.lineWidth = 2;
    c.strokeStyle = '#3c3326';
    for (const g of layers.geology || []) {
      ringPath(c, g.rings);
      c.stroke();
    }
    c.restore();
  }
  function paintWater(c) {
    c.save();
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.shadowColor = 'rgba(29,59,39,.45)';
    c.shadowBlur = 3;
    const water = c.createLinearGradient(0, 0, TW, TH);
    water.addColorStop(0, '#367e8d');
    water.addColorStop(0.45, '#439bad');
    water.addColorStop(1, '#226479');
    for (const w of layers.water || []) {
      c.beginPath();
      for (const ring of [w.coords, ...(w.holes || [])]) {
        let first = true;
        for (const p of ring) {
          if (!p) continue;
          const X = tx(p[0]),
            Y = ty(p[1]);
          first ? c.moveTo(X, Y) : c.lineTo(X, Y);
          first = false;
        }
        c.closePath();
      }
      c.fillStyle = water;
      c.fill('evenodd');
      c.lineWidth = 2;
      c.strokeStyle = '#9ac6b7';
      c.stroke();
    }
    for (const w of layers.waterways || []) {
      const river = w.kind === 'river';
      c.beginPath();
      let on = false;
      for (const p of w.coords) {
        if (!p) {
          on = false;
          continue;
        }
        const X = tx(p[0]),
          Y = ty(p[1]);
        on ? c.lineTo(X, Y) : c.moveTo(X, Y);
        on = true;
      }
      c.lineWidth = river ? 9 : 3;
      c.strokeStyle = '#397f91';
      c.stroke();
      c.shadowBlur = 0;
      c.lineWidth = river ? 3 : 1;
      c.strokeStyle = river ? '#66b1bc' : '#95c6c5';
      c.stroke();
      c.shadowBlur = 3;
    }
    c.restore();
  }
  function paintYagi(c) {
    c.save();
    c.lineJoin = 'round';
    for (const y of layers.yagi || []) {
      ringPath(c, y.rings);
      c.fillStyle = 'rgba(122,52,30,.92)';
      c.fill('evenodd');
    }
    c.shadowColor = 'rgba(255,120,70,.9)';
    c.shadowBlur = 6;
    c.lineWidth = 2;
    c.strokeStyle = '#ff8a5c';
    for (const y of layers.yagi || []) {
      ringPath(c, y.rings);
      c.stroke();
    }
    c.restore();
  }
  function paintFaults(c) {
    c.save();
    c.lineCap = 'round';
    for (const f of layers.faults || []) {
      const deep = /sâu/.test(f.kind || '');
      c.beginPath();
      f.coords.forEach((p, i) => {
        const X = tx(p[0]),
          Y = ty(p[1]);
        i ? c.lineTo(X, Y) : c.moveTo(X, Y);
      });
      c.setLineDash([]);
      c.lineWidth = 7;
      c.strokeStyle = 'rgba(40,10,40,.45)';
      c.stroke();
      c.setLineDash(deep ? [18, 12] : []);
      c.lineWidth = 3.2;
      c.strokeStyle = deep ? '#d58cff' : '#f05bd2';
      c.stroke();
    }
    c.restore();
  }
  function paintRoads(c) {
    const metresToPixel =
      TW /
      ((terrain.east - terrain.west) *
        111320 *
        Math.cos((((terrain.north + terrain.south) / 2) * Math.PI) / 180));
    const widths = {
      motorway: 14,
      trunk: 11,
      primary: 9,
      secondary: 7,
      tertiary: 6,
      residential: 4,
      unclassified: 3.5,
      service: 3,
      track: 2.5,
      footway: 1.3,
      path: 1.2,
      steps: 1.2,
    };
    const line = (r) => {
      c.beginPath();
      let on = false;
      for (const p of r.coords) {
        if (!p) {
          on = false;
          continue;
        }
        const X = tx(p[0]),
          Y = ty(p[1]);
        on ? c.lineTo(X, Y) : c.moveTo(X, Y);
        on = true;
      }
    };
    const roads = [...(layers.roads || [])].sort(
      (a, b) => (widths[a.kind] || 3) - (widths[b.kind] || 3),
    );
    c.save();
    c.lineCap = 'round';
    c.lineJoin = 'round';
    for (const r of roads) {
      line(r);
      const width = Math.max(0.7, (widths[r.kind] || 3) * metresToPixel);
      c.lineWidth = width + 1.2;
      c.strokeStyle = '#4c5447';
      c.stroke();
      c.lineWidth = width;
      c.strokeStyle = ['track', 'path', 'footway'].includes(r.kind) ? '#a69b77' : '#d8cdb0';
      c.stroke();
    }
    for (const r of layers.railways || []) {
      line(r);
      c.setLineDash([]);
      c.lineWidth = Math.max(2, 4 * metresToPixel);
      c.strokeStyle = '#30383a';
      c.stroke();
      c.setLineDash([4, 5]);
      c.lineWidth = 1;
      c.strokeStyle = '#ddd9ce';
      c.stroke();
    }
    c.restore();
  }
  function paintBuildingShadows(c) {
    c.save();
    c.fillStyle = '#12291b42';
    for (const b of layers.buildings || []) {
      c.beginPath();
      b.coords.forEach((p, i) => {
        const X = tx(p[0]) + 3,
          Y = ty(p[1]) + 4;
        i ? c.lineTo(X, Y) : c.moveTo(X, Y);
      });
      c.closePath();
      c.fill();
    }
    c.restore();
  }
  const comp = document.createElement('canvas');
  comp.width = TW;
  comp.height = TH;
  const cc = comp.getContext('2d');
  const texture = makeTexture();
  const opts = {
    mode: 'satellite',
    water: true,
    yagi: false,
    faults: false,
    buildings: true,
    roads: true,
    contours: false,
  };
  let ready = false,
    failed = false;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  let imagerySource = img;
  function compose() {
    cc.clearRect(0, 0, TW, TH);
    cc.imageSmoothingEnabled = true;
    cc.imageSmoothingQuality = 'high';
    const base =
      opts.mode === 'satellite' && ready
        ? imagerySource
        : opts.mode === 'slope'
          ? slopeCanvas
          : palette;
    cc.drawImage(base, 0, 0, TW, TH);
    if (opts.mode === 'geology') {
      cc.save();
      cc.globalAlpha = 0.88;
      paintGeology(cc);
      cc.restore();
    }
    if (opts.mode === 'slope') {
      cc.save();
      cc.globalAlpha = 0.25;
      cc.drawImage(palette, 0, 0, TW, TH);
      cc.restore();
    }
    if (opts.buildings) paintBuildingShadows(cc);
    if (opts.roads) paintRoads(cc);
    if (opts.water) paintWater(cc);
    if (opts.yagi) paintYagi(cc);
    if (opts.faults) paintFaults(cc);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, comp);
    gl.generateMipmap(gl.TEXTURE_2D);
  }
  try {
    compose();
  } catch (e) {
    console.error(e);
  }
  img.onload = () => {
    ready = true;
    imagerySource = img;
    clearTimeout(waitTimer);
    try {
      compose();
      status.textContent = 'Ảnh vệ tinh · đang tải bản chi tiết…';
      onChange();
    } catch (e) {
      ready = false;
      compose();
      status.textContent = 'Không thể sử dụng ảnh; đang dùng bản đồ địa hình.';
      console.error(e);
      return;
    }
    const generation = attempt,
      sharp = new Image();
    sharp.crossOrigin = 'anonymous';
    sharp.onload = () => {
      if (generation !== attempt) return;
      imagerySource = sharp;
      compose();
      status.textContent = `Ảnh vệ tinh trực tuyến · Esri · ${TW} px`;
      onChange();
    };
    sharp.onerror = () => {
      if (generation === attempt) offerRetry('Ảnh vệ tinh cơ bản; chưa tải được bản chi tiết.');
    };
    sharp.src = imageryURL(TW);
  };
  // Lỗi hoặc chờ quá lâu: báo rõ đang dùng nền độ cao và cho phép tải lại ảnh.
  const offerRetry = (msg) => {
    status.innerHTML = msg + ' <button type="button" class="retry">Thử lại</button>';
    status.querySelector('.retry').onclick = () => loadImagery();
  };
  img.onerror = () => {
    failed = true;
    offerRetry(
      ready
        ? 'Chưa tải được ảnh mới; đang giữ ảnh đã tải.'
        : 'Không tải được ảnh vệ tinh — đang hiển thị nền độ cao.',
    );
    onChange();
  };
  const params = new URLSearchParams({
    bbox: [terrain.west, terrain.south, terrain.east, terrain.north].join(','),
    bboxSR: '4326',
    imageSR: '4326',
    size:
      TW + ',' + Math.round((TW * (terrain.north - terrain.south)) / (terrain.east - terrain.west)),
    format: 'jpg',
    f: 'image',
  });
  let waitTimer = 0,
    attempt = 0;
  function imageryURL(size) {
    const p = new URLSearchParams(params);
    p.set(
      'size',
      size +
        ',' +
        Math.round((size * (terrain.north - terrain.south)) / (terrain.east - terrain.west)),
    );
    return (
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export?' +
      p +
      '&_r=' +
      attempt
    );
  }
  function loadImagery() {
    failed = false;
    clearTimeout(waitTimer);
    status.textContent = 'Đang tải ảnh vệ tinh… (tạm hiển thị nền độ cao)';
    waitTimer = setTimeout(() => {
      if (!ready && !failed)
        offerRetry('Ảnh vệ tinh tải chậm — đang hiển thị nền độ cao. Kiểm tra Internet.');
    }, 20000);
    attempt++;
    img.src = imageryURL(Math.min(1024, TW));
  }
  loadImagery();

  return {
    slopeAt,
    SLOPE_CLASSES,
    GEO_COLORS,
    buildingCount,
    vertexCount,
    textureSize: TW,
    setOptions(o) {
      const repaint = Object.keys(o).some((k) => k !== 'contours' && opts[k] !== o[k]);
      Object.assign(opts, o);
      if (repaint) compose();
      onChange();
    },
    render(angle, tilt, scale, panX, panY) {
      const w = canvas.clientWidth,
        h = canvas.clientHeight,
        dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, maskTexture);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(U.maskTex, 1);
      gl.uniform2f(U.gridN, W - 1, H - 1);
      gl.uniform2f(U.maskSize, MW, MH);
      gl.uniform1f(U.maskPad, PAD);
      gl.uniform3f(U.levels, LA, LB, 0);
      gl.uniform1f(U.showBuildings, opts.buildings ? 1 : 0);
      gl.uniform1f(U.showContours, opts.contours ? 1 : 0);
      gl.uniform1f(U.sourceMin, terrain.minHeight);
      gl.uniform1f(
        U.naturalSurface,
        opts.mode === 'elevation' || (opts.mode === 'satellite' && !ready) ? 1 : 0,
      );
      gl.uniform1f(U.detailScale, scale);
      gl.uniform2f(U.pan, panX, panY);
      gl.uniform1i(U.imagery, 0);
      gl.uniform1f(U.angle, angle);
      gl.uniform1f(U.tilt, tilt);
      gl.uniform1f(U.scale, scale);
      gl.uniform2f(U.resolution, w, h);
      gl.uniform3f(U.fogColor, 0.91, 0.96, 0.93);
      gl.uniform1f(U.fogAmount, 0.2);
      gl.drawArrays(gl.TRIANGLES, 0, vertexCount);
      return true;
    },
  };
};
