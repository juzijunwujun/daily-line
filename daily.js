'use strict';
// 每日一句的画面：灰的铅笔稿 → 颜色从一个点染开 → 字浮出来 → 停在很轻的循环里。
// Mac 壁纸和手机网页共用这一份；每张画怎么动、字怎么排，都写在 quotes.json 里。
(() => {
  const INTRO = { sketch: 2.4, seed: 5, spread: 15, text: 11.5, end: 16 }; // 各段结束的秒数；text 是第一行字开始浮现的时刻
  const PAPER = 'rgb(150,150,146)';

  // 当天没有就用最近的一条；全是未来的日期时用最早的一条
  function pick(list, day) {
    const s = [...list].sort((a, b) => (a.date < b.date ? -1 : 1));
    return s.filter(e => e.date <= day).pop() || s[0];
  }
  function today() {
    const d = new Date(), z = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
  }

  // ================= 着色器 =================
  const VS = `#version 300 es
layout(location=0) in vec2 a; out vec2 v; void main(){ v = vec2(a.x, 1.0 - a.y); gl_Position = vec4(a * 2.0 - 1.0, 0.0, 1.0); }`;
  const f = n => (Number.isInteger(+n) ? (+n).toFixed(1) : String(+n));
  const v2 = a => `vec2(${f(a[0])},${f(a[1])})`, v3 = a => `vec3(${f(a[0])},${f(a[1])},${f(a[2])})`;

  // 只把这张画用到的动态编进去，没用到的不占显卡
  function paintShader(m, seed, intro) {
    const w = m.water, s = m.sway, g = m.fog, l = m.light, d = m.drift || 0.0022;
    return `#version 300 es
precision highp float; in vec2 v; out vec4 o;
uniform sampler2D uCol, uSk, uMask, uNoise; uniform vec4 uCrop; uniform float uAsp, uT, uR, uSkIn, uAlive;
float n1(vec2 p){ return texture(uNoise, p / 64.0).r; }
// 每一层转个角度，免得噪声的格子露出来
float fbm(vec2 p){ mat2 r = mat2(0.8, 0.6, -0.6, 0.8); vec2 a = r * p, b = r * a * 2.1 + 7.3, c = r * b * 2.2 + 3.1; return n1(a) * 0.5 + n1(b) * 0.3 + n1(c) * 0.2; }
void main(){
  vec2 p = uCrop.xy + v * uCrop.zw, a = vec2(p.x * uAsp, p.y);
  vec4 m = texture(uMask, p) * uAlive;
  // 镜头极慢地晃，近处（画面下方）比远处动得多一点，出一点纵深
  vec2 d = vec2(sin(uT * 0.11), 0.5 * sin(uT * 0.083 + 1.0)) * ${f(d)} * (0.35 + smoothstep(0.35, 1.0, p.y)) * uAlive;
  ${w ? `{ float k = ${f(w.scale || 26)}; vec2 q = vec2(a.x * k * 0.45, p.y * k * 2.6);
    d += m.r * ${f(w.amp || 0.0022)} * vec2(n1(q + vec2(uT * 0.35, uT * 0.5)) - 0.5, (n1(q * 1.4 + vec2(-uT * 0.3, uT * 0.4)) - 0.5) * 0.7) * 2.0; }` : ''}
  ${s ? `{ vec2 dir = ${v2(s.dir || [1, 0.2])}; float gust = n1(a * ${f(s.scale || 5)} - dir * uT * ${f(s.speed || 0.7)});
    d += m.g * ${f(s.amp || 0.003)} * dir * ((gust - 0.5) * 2.0 + 0.35 * sin(uT * 1.7 + a.x * 40.0 + a.y * 23.0) * gust); }` : ''}
  vec3 c = texture(uCol, p + d).rgb; float lum = dot(c, vec3(0.3, 0.59, 0.11));
  ${l ? `{ vec2 dir = ${v2(l.dir || [0, 0])}; float n = n1(a * ${v2(l.scale || [18, 18])} - dir * uT) - 0.5;
    c *= 1.0 + m.a * ${f(l.amp || 0.5)} * n * smoothstep(${f(l.gate ?? 0.35)}, ${f((l.gate ?? 0.35) + 0.3)}, lum); }` : ''}
  ${(m.glow || []).map((e, i) => `{ vec2 q = a - vec2(${f(e.at[0])} * uAsp, ${f(e.at[1])}); float b = n1(vec2(uT * ${f(e.speed || 0.6)}, ${f(i * 5.3 + 1)})) - 0.42;
    c *= 1.0 + uAlive * ${f(e.amp || 0.3)} * b * exp(-dot(q, q) / ${f(e.r * e.r)}); }`).join('\n  ')}
  ${g ? `{ float n = fbm(a * ${v2(g.scale || [2.4, 5])} - vec2(${f(g.speed || 0.05)}, 0.004) * uT * 4.0);
    c = mix(c, ${v3(g.color || [0.6, 0.66, 0.7])}, m.b * ${f(g.amount || 0.3)} * smoothstep(0.3, 0.75, n)); }` : ''}
  ${intro ? `
  float r = length(a - vec2(${f(seed[0])} * uAsp, ${f(seed[1])}));
  // 纸会吃水：边缘不齐，离得越远洇得越散
  float e = uR - r - (fbm(a * 5.0) - 0.5) * (0.06 + 0.55 * r) - (n1(a * 34.0) - 0.5) * 0.025;
  float tint = smoothstep(0.0, 0.07, e), body = smoothstep(0.05, 0.26, e);
  float g0 = texture(uSk, p).r;
  vec3 sk = mix(vec3(0.15, 0.155, 0.17), vec3(0.588, 0.588, 0.573), mix(1.0, g0, smoothstep(0.0, 0.7, uSkIn * 1.7 - fbm(a * 7.0) * 0.6 - g0 * 0.4)));
  // 先是一层透明的水彩罩在铅笔线上，再慢慢长出颜料的厚度
  vec3 hue = clamp(c / max(lum, 0.12), 0.0, 2.2);
  vec3 wet = sk * mix(vec3(1.0), hue, 0.68) * (1.0 - 0.16 * exp(-pow((e - 0.02) / 0.022, 2.0)));
  c = mix(sk, mix(wet, c * (1.0 + 0.22 * (1.0 - body)), body), tint);` : ''}
  o = vec4(c, 1.0);
}`;
  }

  // 雪、雨、尘、叶子、萤火：位置全由编号和时间算出来，不用每帧传数据
  const VS_BIT = `#version 300 es
layout(location=0) in vec2 a; out vec2 q; out float al; flat out float tw;
uniform vec4 uCrop, uBox; uniform vec2 uVel, uSize; uniform float uAsp, uT, uWander, uTwinkle, uStretch, uSpin;
float h(float n){ return fract(sin(n * 127.1 + 11.7) * 43758.5453); }
void main(){
  float i = float(gl_InstanceID), z = h(i + 0.3), sp = 0.55 + 0.9 * z; tw = h(i + 5.1);
  vec2 bs = uBox.zw - uBox.xy;
  vec2 f = fract(vec2(h(i), h(i + 0.7)) + uVel * sp * uT / (bs * vec2(uAsp, 1.0)));
  vec2 p = uBox.xy + f * bs + uWander * vec2(sin(uT * (0.3 + 0.5 * tw) + i), cos(uT * (0.23 + 0.4 * z) + i * 2.0));
  al = smoothstep(0.0, 0.12, f.x) * smoothstep(1.0, 0.88, f.x) * smoothstep(0.0, 0.12, f.y) * smoothstep(1.0, 0.88, f.y);
  al *= mix(1.0, pow(0.5 + 0.5 * sin(uT * (0.7 + tw) + i * 3.0), 3.0), uTwinkle);
  float s = mix(uSize.x, uSize.y, z * z) / 1000.0, ang = uSpin > 0.0 ? uT * uSpin * (tw - 0.5) * 2.0 + i : atan(uVel.x, -uVel.y);
  q = a * 2.0 - 1.0;
  vec2 k = q * vec2(s * (uSpin > 0.0 ? 0.35 + 0.65 * abs(cos(uT * uSpin * 0.7 + i)) : 1.0), s * uStretch);
  k = vec2(k.x * cos(ang) - k.y * sin(ang), k.x * sin(ang) + k.y * cos(ang));
  p += k / vec2(uAsp, 1.0);
  vec2 c = (p - uCrop.xy) / uCrop.zw; gl_Position = vec4(c.x * 2.0 - 1.0, 1.0 - c.y * 2.0, 0.0, 1.0);
}`;
  const FS_BIT = `#version 300 es
precision highp float; in vec2 q; in float al; flat in float tw; out vec4 o; uniform vec4 uCol; uniform float uAdd, uSpin;
void main(){ float r = dot(q, q); float k = uSpin > 0.0 ? smoothstep(1.0, 0.7, abs(q.x) + q.y * q.y) : exp(-r * 2.2) * smoothstep(1.0, 0.6, r);
  k *= al * uCol.a; o = vec4(uCol.rgb * (uSpin > 0.0 ? 0.75 + 0.5 * tw : 1.0) * k, k * (1.0 - uAdd)); }`;

  // ================= 场景 =================
  function create({ stage, shape, base, fps = 30, onIntroDone = () => {}, log = () => {} }) {
    stage.innerHTML = '<canvas></canvas><div class="scrim"></div><div class="words"></div>';
    stage.style.background = PAPER;
    const [cv, scrim, words] = stage.children;
    const gl = cv.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'low-power' });
    cv.addEventListener('webglcontextlost', () => setTimeout(() => location.reload(), 800));
    const S = { cur: null, gen: 0, t: 0, intro: -1, paused: false, fps, noise: null, bit: null };

    function program(vs, fs) {
      const p = gl.createProgram();
      for (const [t, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
        const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i).name; u[a] = gl.getUniformLocation(p, a); }
      return { p, u };
    }
    function texture(src, { gray, repeat, w, h } = {}) {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      if (w) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, src);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gray ? gl.R8 : gl.RGBA8, gray ? gl.RED : gl.RGBA, gl.UNSIGNED_BYTE, src);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      return t;
    }
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    S.bit = program(VS_BIT, FS_BIT);
    { // 平滑噪声贴图：每格 4 像素、三次插值，重复起来没有接缝
      const N = 64, K = 4, g = Float32Array.from({ length: N * N }, Math.random), px = new Uint8Array(N * K * N * K * 4), ease = x => x * x * (3 - 2 * x);
      for (let y = 0; y < N * K; y++) for (let x = 0; x < N * K; x++) {
        const i = x / K | 0, j = y / K | 0, u = ease(x / K - i), v = ease(y / K - j), at = (a, b) => g[(b % N) * N + a % N];
        px[(y * N * K + x) * 4] = 255 * ((at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v);
      }
      S.noise = texture(px, { w: N * K, h: N * K, repeat: true });
    }

    // 四种会动的区域各占一个通道，画在很小的画布上，放大后边缘自然是软的
    function maskTexture(m) {
      const W = 160, H = 160, out = new Uint8Array(W * H * 4), c = document.createElement('canvas'); c.width = W; c.height = H;
      const x = c.getContext('2d', { willReadFrequently: true });
      const fill = (polys, color) => { x.fillStyle = color; for (const p of polys || []) { x.beginPath(); p.forEach(([a, b]) => x.lineTo(a * W, b * H)); x.fill(); } };
      ['water', 'sway', 'fog', 'light'].forEach((k, ch) => {
        if (!m[k]) return;
        x.fillStyle = '#000'; x.fillRect(0, 0, W, H); fill(m[k].area, '#fff'); fill(m[k].except, '#000');
        const d = x.getImageData(0, 0, W, H).data, a = Float32Array.from({ length: W * H }, (_, i) => d[i * 4]), R = m[k].soft ?? 3;
        for (const [step, len, lines, stride] of [[1, W, H, W], [W, H, W, 1], [1, W, H, W], [W, H, W, 1]]) for (let n = 0; n < lines; n++) {
          const row = Array.from({ length: len }, (_, i) => a[n * stride + i * step]);
          for (let i = 0; i < len; i++) { let s = 0; for (let j = -R; j <= R; j++) s += row[Math.min(len - 1, Math.max(0, i + j))]; a[n * stride + i * step] = s / (2 * R + 1); }
        }
        for (let i = 0; i < W * H; i++) out[i * 4 + ch] = a[i];
      });
      return texture(out, { w: W, h: H });
    }

    const load = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('读不到 ' + src)); i.src = src; });
    const wait = ms => new Promise(r => setTimeout(r, ms));

    function resize() {
      const w = stage.clientWidth, h = stage.clientHeight, k = Math.min(devicePixelRatio || 1, 2);
      cv.width = Math.round(w * k); cv.height = Math.round(h * k);
      if (S.cur) { layout(S.cur.entry); S.dirty = true; }
    }
    function crop(img) {
      const A = cv.width / cv.height, z = 0.985, [fx, fy] = S.cur.look.focus || [0.5, 0.5];
      const w = Math.min(1, A / img.asp) * z, h = Math.min(1, img.asp / A) * z;
      return [(1 - w) * fx, (1 - h) * fy, w, h];
    }

    // ================= 字 =================
    // 每天一套只含当天用字的小字体，读齐了才排字，中途不会换字体；读不到就用系统的宋体、楷体
    async function typeset(e) {
      const read = url => new Promise((ok, no) => { const x = new XMLHttpRequest(); x.open('GET', url); x.responseType = 'arraybuffer'; x.onload = () => (x.response && x.response.byteLength && (x.status === 200 || x.status === 0) ? ok(x.response) : no(new Error('读不到 ' + url))); x.onerror = () => no(new Error('读不到 ' + url)); x.send(); });
      const t = e.type || {}, faces = [];
      const all = Promise.all([...new Set([t.font, t.orig, t.by])].filter(Boolean).map(async n => {
        try { faces.push(await new FontFace(family(e, n), await read(`${base}${e.date}/${n}.woff`)).load()); } catch (err) { log(err.message); }
      }));
      await Promise.race([all, wait(8000)]);
      return faces;
    }
    const family = (e, n) => `d${e.date}-${n}`;

    // 墨色不匀：毛笔顺着笔势有枯有润，铅字是细小的麻点，其余只有一点点深浅
    const GRAIN = { brush: [0.62, 3, 14], fangsong: [0.76, 2.2, 2.2], rustic: [0.68, 2.6, 3.4], pen: [0.68, 2.4, 3], song: [0.84, 3, 3] };
    const grains = {};
    function grain(font) {
      const [low, sx, sy] = GRAIN[font] || GRAIN.song, N = 256;
      if (grains[font]) return grains[font];
      const c = document.createElement('canvas'); c.width = c.height = N;
      const x = c.getContext('2d'), im = x.createImageData(N, N), gx = Math.round(N / sx), gy = Math.round(N / sy);
      let k = 7; const g = Float32Array.from({ length: gx * gy }, () => (k = (k * 16807) % 2147483647) / 2147483647); // 固定的种子，每次画出来一样
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const u = i * gx / N, v = j * gy / N, a = u | 0, b = v | 0, at = (p, q) => g[(q % gy) * gx + p % gx], fu = u - a, fv = v - b;
        const n = (at(a, b) * (1 - fu) + at(a + 1, b) * fu) * (1 - fv) + (at(a, b + 1) * (1 - fu) + at(a + 1, b + 1) * fu) * fv;
        im.data[(j * N + i) * 4 + 3] = 255 * (low + (1 - low) * Math.min(1, Math.max(0, (n - 0.12) * 2.6)));
      }
      x.putImageData(im, 0, 0);
      return (grains[font] = `url(${c.toDataURL()})`);
    }

    function layout(e) {
      const L = { ...e.type, ...e[shape].text }, W = stage.clientWidth, H = stage.clientHeight, v = L.dir === 'v';
      if (W / H > 2) Object.assign(L, e[shape].ultrawide);
      const face = n => `"${family(e, n)}", ${n === 'brush' ? '"Kaiti SC", ' : ''}"Songti SC", serif`, font = (e.type || {}).font;
      words.className = `words ${v ? 'v' : 'h'} ${font} ${L.align || ''}`;
      const unit = shape === 'tall' ? W * 0.062 : H * 0.039, size = L.size || 1;
      words.style.cssText = `--by:${unit * 0.52}px;--orig:${unit * 0.6 * Math.min(size, 1.15)}px;color:${L.color || '#fffcf4'};font-size:${unit * size}px;left:${L.x * 100}%;top:${L.y * 100}%`;
      scrim.style.background = `radial-gradient(ellipse ${v ? '26% 62%' : shape === 'tall' ? '80% 26%' : '36% 46%'} at ${(L.sx ?? L.x) * 100}% ${L.y * 100}%, rgba(8,12,18,${L.shade ?? 0.42}), rgba(8,12,18,${(L.shade ?? 0.42) * 0.45}) 55%, transparent)`;
      words.innerHTML = '<div class="body"></div>';
      const body = words.firstChild; body.style.webkitMaskImage = body.style.maskImage = grain(font);
      if (L.lead) body.style.setProperty('--lead', L.lead);
      const add = (cls, line, by, i) => {
        const row = document.createElement('div'); row.className = cls; row.style.fontFamily = face(by.face); if (by.lang) row.lang = by.lang;
        if (by.main && L.big && L.big[0] === i) row.style.fontSize = `${L.big[1]}em`; // 一张里最多一行跟别的不一样大
        const parts = by.words ? line.split(/(?<= )/) : [...line];
        parts.forEach((c, j) => {
          const s = document.createElement('span'); s.textContent = c; if (c === '·' && by.face === 'pen') s.style.margin = '0 .25em';
          if (by.face === 'song' && '“”'.includes(c)) s.style[c === '“' ? 'marginLeft' : 'marginRight'] = '-.42em'; // 弯引号占满一格，空得太开
          s.style.setProperty('--d', `${(by.at + j * by.step).toFixed(2)}s`); row.append(s);
        });
        if (/^[《“„]/.test(line) && !v) row.style.marginLeft = '-.5em'; // 开头的书名号、引号悬出去，字才对齐
        if (L.indent && by.main) row.style[v ? 'marginTop' : 'marginLeft'] = `${L.indent[i] || 0}em`;
        (by.main ? body : words).append(row);
        if (L.align === 'center' && !v) { // 居中按字算：行尾的标点和最后一个字的字距悬在外面
          const n = by.words ? 0 : line.match(/[，。、？！；：”’」]*$/)[0].length, all = [...row.children];
          const out = all.slice(all.length - n).reduce((w, c) => w + c.offsetWidth, 0) + parseFloat(getComputedStyle(row).letterSpacing);
          all[all.length - 1].style.marginRight = `${-out}px`;
        }
        by.at += by.gap + parts.length * by.step;
      };
      const T = e.type || {}, t = { at: 0, step: 0.09, gap: 0.45, main: true, face: T.font };
      (L.lines || e.text).forEach((l, i) => add('line', l, t, i));
      const ja = e.lang === 'ja', o = { at: t.at, step: ja ? 0.04 : 0.07, gap: 0.15, words: !ja, lang: e.lang, face: T.orig };
      (L.original || e.original || []).forEach((l, i) => add(i ? 'orig' : 'orig first', l, o, i));
      const b = { at: o.at + 0.2, step: 0.02, gap: 0.1, face: T.by };
      const old = v && !/\d/.test(e.year), sp = (...a) => a.filter(Boolean).join('　'); // 竖排的古诗文，朝代跟在作者后面
      add('by first', sp(e.by, old && e.year), b, 0); add('by', sp(e.work, !old && e.year, e.translator), b, 1);
    }

    // ================= 换到某一天 =================
    async function show(entry, intro) {
      const gen = ++S.gen, look = entry[shape], dir = `${base}${entry.date}/${shape}`;
      // 先把新画读好再收旧画；读不到就让旧画继续挂着
      const [col, sk, faces] = await Promise.all([load(dir + '.jpg'), intro ? load(dir + '-sketch.jpg') : null, typeset(entry)]);
      if (gen !== S.gen) return;
      if (S.cur) { stage.classList.remove('lit', 'said'); await wait(1800); if (gen !== S.gen) return; free(S.cur); }
      const m = look.motion || {}; faces.forEach(f => document.fonts.add(f));
      S.cur = {
        entry, look, m, faces, asp: col.naturalWidth / col.naturalHeight, col: texture(col), sk: sk && texture(sk, { gray: true }), mask: maskTexture(m),
        still: program(VS, paintShader(m, look.seed, false)), opening: intro ? program(VS, paintShader(m, look.seed, true)) : null,
      };
      S.intro = intro ? 0 : -1; stage.classList.toggle('slow', intro); resize();
      stage.classList.add('lit'); if (!intro) stage.classList.add('said');
    }
    function free(c) {
      c.faces.forEach(f => document.fonts.delete(f));
      for (const t of [c.col, c.sk, c.mask]) if (t) gl.deleteTexture(t);
      for (const p of [c.still, c.opening]) if (p) gl.deleteProgram(p.p);
      S.cur = null;
    }

    // ================= 主循环 =================
    const ease = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
    function draw() {
      const c = S.cur, t = S.intro, on = t >= 0, P = on ? c.opening : c.still, cr = crop(c);
      gl.viewport(0, 0, cv.width, cv.height); gl.disable(gl.BLEND); gl.useProgram(P.p);
      [['uCol', c.col], ['uMask', c.mask], ['uNoise', S.noise], ['uSk', c.sk]].forEach(([n, x], i) => { if (!P.u[n]) return; gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, x); gl.uniform1i(P.u[n], i); });
      gl.uniform4fv(P.u.uCrop, cr); gl.uniform1f(P.u.uAsp, c.asp); gl.uniform1f(P.u.uT, S.t);
      const alive = on ? ease((t - INTRO.seed - 4) / 6) : 1;
      gl.uniform1f(P.u.uAlive, alive);
      if (on) {
        const k = Math.min(1, Math.max(0, (t - INTRO.seed) / (INTRO.spread - INTRO.seed)));
        const far = Math.hypot(Math.max(c.look.seed[0], 1 - c.look.seed[0]) * c.asp, Math.max(c.look.seed[1], 1 - c.look.seed[1]));
        gl.uniform1f(P.u.uSkIn, ease(t / INTRO.sketch));
        gl.uniform1f(P.u.uR, -0.06 + 0.13 * ease((t - INTRO.sketch) / 1.6) + (far * 1.3 + 0.55) * k * k * (1.6 - 0.6 * k));
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      if (!c.m.bits || alive <= 0) return;
      const B = S.bit; gl.useProgram(B.p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform4fv(B.u.uCrop, cr); gl.uniform1f(B.u.uAsp, c.asp); gl.uniform1f(B.u.uT, S.t);
      for (const b of c.m.bits) {
        gl.uniform4fv(B.u.uBox, b.box || [-0.05, -0.05, 1.05, 1.05]); gl.uniform2fv(B.u.uVel, b.vel || [0, 0]); gl.uniform2fv(B.u.uSize, b.size);
        gl.uniform1f(B.u.uWander, b.wander || 0); gl.uniform1f(B.u.uTwinkle, b.twinkle || 0); gl.uniform1f(B.u.uStretch, b.stretch || 1); gl.uniform1f(B.u.uSpin, b.spin || 0);
        gl.uniform4f(B.u.uCol, ...b.color, (b.alpha ?? 0.6) * alive); gl.uniform1f(B.u.uAdd, b.add ? 1 : 0);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, b.n);
      }
    }
    let last = performance.now(), acc = 0;
    // 开场按画出来的帧往前走：桌面被窗口盖住、系统停了画面时，开场也停在原处，等看得见再继续
    function step(dt) {
      S.t += dt;
      if (S.intro >= 0) {
        S.intro += dt;
        if (S.intro > INTRO.text) stage.classList.add('said');
        if (S.intro >= INTRO.end) {
          S.intro = -1; gl.deleteTexture(S.cur.sk); gl.deleteProgram(S.cur.opening.p); S.cur.sk = S.cur.opening = null;
          onIntroDone(S.cur.entry.date);
        }
      }
      draw();
    }
    function frame(now) {
      requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      if (!S.cur || !stage.classList.contains('lit')) return;
      if (S.dirty) { S.dirty = false; draw(); }
      if (S.paused || S.still) return;
      acc += dt; if (acc < 1 / S.fps - 0.002) return;
      step(Math.min(0.1, acc)); acc = 0;
    }
    addEventListener('resize', resize);
    requestAnimationFrame(frame);
    // 显示某天该看的那条；它的图读不到就往前退一条，还是同一条就不动。返回最后显示的那条
    async function showDay(list, day, intro) {
      for (let rest = list, e; rest.length; rest = rest.filter(x => x !== e)) {
        e = pick(rest, day);
        if (!intro && S.cur && S.cur.entry.date === e.date) return e;
        try { await show(e, intro); return e; } catch (err) { log(err.message); }
      }
    }
    return {
      showDay,
      set paused(v) { S.paused = v; }, set fps(v) { S.fps = v; },
      set still(v) { S.still = v; S.dirty = true; }, // 减弱动态效果：只画一帧
      seek(sec) { S.intro = 0; stage.classList.toggle('said', sec > INTRO.text); S.paused = true; S.t = sec; S.intro = sec; draw(); }, // 截连续帧用
    };
  }

  window.Daily = { create, pick, today, INTRO };
})();
