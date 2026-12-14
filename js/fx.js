'use strict';

/* Görüntü işleme: yeşil ekran ve renk (WebGL), maskeler, şekiller ve video efektleri */
App.fx = (() => {
  const { clamp } = App.util;

  /* Aynı karede önizleme ve dışa aktarma aynı sonucu versin diye sabit "rastgele" */
  const rnd = n => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
  const frac = v => v - Math.floor(v);

  const buffers = new Map();
  /* Yeniden kullanılan yardımcı tuval */
  const buffer = (name, w, h) => {
    let canvas = buffers.get(name);
    if (!canvas) { canvas = document.createElement('canvas'); buffers.set(name, canvas); }
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.imageSmoothingEnabled = true;
    ctx.clearRect(0, 0, w, h);
    return { canvas, ctx };
  };

  /* ---------- Yeşil ekran ve gelişmiş renk (WebGL) ---------- */
  const ADJUSTMENTS = ['exposure', 'temperature', 'tint', 'highlights', 'shadows', 'sharpness', 'fade',
    'whites', 'blacks', 'brilliance', 'clarity', 'denoise', 'gainR', 'gainG', 'gainB'];
  const needsProcessing = (filters, chroma) => !!chroma?.on || ADJUSTMENTS.some(k => filters?.[k]);

  const VERTEX = `attribute vec2 p; varying vec2 uv;
    void main() { uv = vec2((p.x + 1.0) / 2.0, (1.0 - p.y) / 2.0); gl_Position = vec4(p, 0.0, 1.0); }`;
  const FRAGMENT = `precision mediump float;
    varying vec2 uv;
    uniform sampler2D tex;
    uniform vec2 texel;
    uniform vec3 keyColor;
    uniform float keyOn, keyStrength, keySoft, keySpill;
    uniform float exposure, temperature, tint, highlights, shadows, sharpness, fade;
    uniform float whites, blacks, brilliance, clarity, denoise, gainR, gainG, gainB;
    vec2 chromaOf(vec3 c) {
      return vec2(-0.1687 * c.r - 0.3313 * c.g + 0.5 * c.b, 0.5 * c.r - 0.4187 * c.g - 0.0813 * c.b);
    }
    void main() {
      vec4 src = texture2D(tex, uv);
      vec3 c = src.rgb;
      float a = src.a;
      if (denoise > 0.0) {
        // Kenarları koruyan yumuşatma: yalnızca rengi yakın komşular karışır
        vec3 sum = c;
        float total = 1.0;
        for (int i = -2; i <= 2; i++) {
          for (int j = -2; j <= 2; j++) {
            if (i == 0 && j == 0) continue;
            vec3 n = texture2D(tex, uv + vec2(float(i), float(j)) * texel * 1.3).rgb;
            vec3 d = n - src.rgb;
            float w = exp(-dot(d, d) / (0.002 + denoise * 0.03)) * (1.0 - 0.12 * float(i * i + j * j) / 2.0);
            sum += n * w;
            total += w;
          }
        }
        c = sum / total;
      }
      if (clarity > 0.0) {
        // Geniş yarıçaplı keskinleştirme: ayrıntıların yerel karşıtlığını artırır
        vec3 wide = vec3(0.0);
        for (int i = 0; i < 8; i++) {
          float angle = float(i) * 0.785398;
          wide += texture2D(tex, uv + vec2(cos(angle), sin(angle)) * texel * 9.0).rgb;
        }
        c = clamp(c + (src.rgb - wide / 8.0) * clarity, 0.0, 1.0);
      }
      if (sharpness > 0.0) {
        vec3 n = texture2D(tex, uv + vec2(texel.x, 0.0)).rgb + texture2D(tex, uv - vec2(texel.x, 0.0)).rgb
               + texture2D(tex, uv + vec2(0.0, texel.y)).rgb + texture2D(tex, uv - vec2(0.0, texel.y)).rgb;
        c = clamp(c + (src.rgb * 4.0 - n) * sharpness, 0.0, 1.0);
      }
      if (keyOn > 0.5) {
        float d = distance(chromaOf(c), chromaOf(keyColor));
        a *= smoothstep(keyStrength, keyStrength + keySoft + 0.001, d);
        float amount = keySpill * (1.0 - smoothstep(keyStrength, keyStrength + keySoft + 0.25, d));
        if (keyColor.g >= keyColor.r && keyColor.g >= keyColor.b) c.g = mix(c.g, min(c.g, max(c.r, c.b)), amount);
        else if (keyColor.b >= keyColor.r) c.b = mix(c.b, min(c.b, max(c.r, c.g)), amount);
        else c.r = mix(c.r, min(c.r, max(c.g, c.b)), amount);
      }
      c *= vec3(1.0 + gainR, 1.0 + gainG, 1.0 + gainB);
      c *= pow(2.0, exposure);
      c.r += temperature * 0.12 + tint * 0.05;
      c.g -= tint * 0.1;
      c.b += tint * 0.05 - temperature * 0.12;
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      c += highlights * 0.3 * smoothstep(0.45, 1.0, l) + shadows * 0.3 * (1.0 - smoothstep(0.0, 0.55, l));
      c += whites * 0.35 * smoothstep(0.65, 1.0, l) + blacks * 0.25 * (1.0 - smoothstep(0.0, 0.35, l));
      if (brilliance != 0.0) {
        c = pow(max(c, 0.0), vec3(1.0 - brilliance * 0.28));
        c = (c - 0.5) * (1.0 + brilliance * 0.12) + 0.5;
      }
      c = mix(c, c * 0.72 + 0.18, fade);
      c = clamp(c, 0.0, 1.0);
      gl_FragColor = vec4(c * a, a);
    }`;

  let glState = null, glFailed = false;

  const initGl = () => {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl', { premultipliedAlpha: true, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL yok');
    const shader = (type, source) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const program = gl.createProgram();
    gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const locations = {};
    const u = name => (locations[name] ??= gl.getUniformLocation(program, name));
    canvas.addEventListener('webglcontextlost', () => { glState = null; });
    return { canvas, gl, u };
  };

  const hexToRgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);

  /* Kaynağı işleyip tuval döndürür; WebGL kullanılamazsa kaynağı aynen döndürür */
  const process = (source, sw, sh, filters, chroma) => {
    if (glFailed) return source;
    try {
      glState ||= initGl();
      const { canvas, gl, u } = glState;
      const k = Math.min(1, 2160 / Math.max(sw, sh));
      const w = Math.max(1, Math.round(sw * k)), h = Math.max(1, Math.round(sh * k));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.uniform2f(u('texel'), 1 / w, 1 / h);
      gl.uniform1f(u('keyOn'), chroma?.on ? 1 : 0);
      if (chroma?.on) {
        gl.uniform3fv(u('keyColor'), hexToRgb(chroma.color));
        gl.uniform1f(u('keyStrength'), chroma.strength / 200);
        gl.uniform1f(u('keySoft'), chroma.softness / 300);
        gl.uniform1f(u('keySpill'), chroma.spill / 100);
      }
      for (const name of ADJUSTMENTS) {
        const value = (filters?.[name] || 0) / 100;
        gl.uniform1f(u(name), name === 'sharpness' ? value * 0.8 : value);
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return canvas;
    } catch (err) {
      console.warn('Görüntü işleme kullanılamıyor:', err);
      glFailed = true;
      return source;
    }
  };

  /* ---------- Şekil yolları ---------- */
  const heartPath = (ctx, r) => {
    ctx.moveTo(0, r * 0.9);
    ctx.bezierCurveTo(-r * 1.5, -r * 0.1, -r * 0.85, -r * 1.2, 0, -r * 0.45);
    ctx.bezierCurveTo(r * 0.85, -r * 1.2, r * 1.5, -r * 0.1, 0, r * 0.9);
    ctx.closePath();
  };
  const polygon = (ctx, points) => {
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  };
  const starPath = (ctx, r, inner = 0.45, spikes = 5) => polygon(ctx, Array.from({ length: spikes * 2 }, (_, i) => {
    const a = -Math.PI / 2 + i * Math.PI / spikes, d = i % 2 ? r * inner : r;
    return [Math.cos(a) * d, Math.sin(a) * d];
  }));

  /* ---------- Maskeler ---------- */
  const MASKS = { none: 'Yok', linear: 'Doğrusal', mirror: 'Bant', circle: 'Daire', rect: 'Dikdörtgen', heart: 'Kalp', star: 'Yıldız' };

  /* w x h boyutlu, merkezi (0,0) olan görüntünün maske yolunu çizer */
  const maskPath = (ctx, mask, w, h) => {
    const s = mask.size, m = Math.min(w, h), far = (w + h) * 3;
    ctx.translate(mask.x * w, mask.y * h);
    ctx.rotate(mask.rotation * Math.PI / 180);
    ctx.beginPath();
    switch (mask.type) {
      case 'linear': ctx.rect(-far, -far, far * 2, far); break;
      case 'mirror': ctx.rect(-far, -s * m / 2, far * 2, s * m); break;
      case 'circle': ctx.arc(0, 0, s * m / 2, 0, Math.PI * 2); break;
      case 'rect': ctx.roundRect(-s * w / 2, -s * h / 2, s * w, s * h, m * 0.04); break;
      case 'heart': heartPath(ctx, s * m / 2); break;
      case 'star': starPath(ctx, s * m / 1.8); break;
    }
  };

  /* ---------- Çıkartmalar ---------- */
  const EMOJIS = ('😀 😂 🤣 😍 🥰 😎 🤩 😜 🤔 😴 😭 😡 🤯 🥳 😱 🙄 👍 👎 👏 🙌 💪 🙏 👀 🫶 ' +
    '❤️ 💔 💯 🔥 ✨ ⭐ 🌟 💥 💫 🎉 🎊 🎁 🎂 🎵 🎬 📸 🏆 🥇 ⚽ 🎮 🚀 ✈️ 🚗 🌍 ' +
    '☀️ 🌙 🌈 ❄️ 🌸 🌹 🍕 🍔 ☕ 🐶 🐱 🦄 💰 💎 📌 ✅ ❌ ❓ ❗ ⚠️ 👉 👈 👆 👇').split(' ');

  const SHAPES = {
    arrow: 'Ok', circle: 'Daire', ring: 'Halka', square: 'Kare', frame: 'Çerçeve', triangle: 'Üçgen',
    heart: 'Kalp', star: 'Yıldız', burst: 'Patlama', bubble: 'Balon', line: 'Çizgi', check: 'Onay', cross: 'Çarpı'
  };

  /* r yarıçaplı alana şekli çizer; {w, h} döndürür */
  const drawShape = (ctx, name, r, color) => {
    ctx.fillStyle = ctx.strokeStyle = color;
    ctx.lineWidth = r * 0.22;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    let w = r * 2, h = r * 2, stroke = false;
    switch (name) {
      case 'arrow': polygon(ctx, [[-r, -r * 0.25], [r * 0.2, -r * 0.25], [r * 0.2, -r * 0.65], [r, 0], [r * 0.2, r * 0.65], [r * 0.2, r * 0.25], [-r, r * 0.25]]); h = r * 1.3; break;
      case 'circle': ctx.arc(0, 0, r, 0, Math.PI * 2); break;
      case 'ring': ctx.arc(0, 0, r * 0.88, 0, Math.PI * 2); stroke = true; break;
      case 'square': ctx.roundRect(-r, -r, r * 2, r * 2, r * 0.15); break;
      case 'frame': ctx.roundRect(-r * 1.3, -r * 0.85, r * 2.6, r * 1.7, r * 0.1); stroke = true; w = r * 2.8; h = r * 1.9; break;
      case 'triangle': polygon(ctx, [[0, -r], [r, r * 0.75], [-r, r * 0.75]]); break;
      case 'heart': heartPath(ctx, r * 0.95); break;
      case 'star': starPath(ctx, r); break;
      case 'burst': starPath(ctx, r, 0.72, 14); break;
      case 'bubble':
        ctx.roundRect(-r * 1.3, -r * 0.85, r * 2.6, r * 1.45, r * 0.4);
        ctx.moveTo(-r * 0.6, r * 0.55); ctx.lineTo(-r * 0.75, r); ctx.lineTo(-r * 0.1, r * 0.55);
        w = r * 2.6; break;
      case 'line': ctx.roundRect(-r * 1.5, -r * 0.1, r * 3, r * 0.2, r * 0.1); w = r * 3; h = r * 0.4; break;
      case 'check': ctx.moveTo(-r * 0.8, 0); ctx.lineTo(-r * 0.2, r * 0.6); ctx.lineTo(r * 0.85, -r * 0.6); stroke = true; break;
      case 'cross': ctx.moveTo(-r * 0.7, -r * 0.7); ctx.lineTo(r * 0.7, r * 0.7); ctx.moveTo(r * 0.7, -r * 0.7); ctx.lineTo(-r * 0.7, r * 0.7); stroke = true; break;
    }
    if (stroke) ctx.stroke();
    else ctx.fill();
    return { w, h };
  };

  /* ---------- Video efektleri ---------- */
  const snapshot = (ctx, name = 'snap') => {
    const b = buffer(name, ctx.canvas.width, ctx.canvas.height);
    b.ctx.drawImage(ctx.canvas, 0, 0);
    return b.canvas;
  };
  const scaled = (ctx, image, W, H, k, dx = 0, dy = 0) =>
    ctx.drawImage(image, (W - W * k) / 2 + dx, (H - H * k) / 2 + dy, W * k, H * k);

  let noiseCanvas;
  const noise = () => {
    if (noiseCanvas) return noiseCanvas;
    noiseCanvas = document.createElement('canvas');
    noiseCanvas.width = noiseCanvas.height = 256;
    const ctx = noiseCanvas.getContext('2d');
    const data = ctx.createImageData(256, 256);
    for (let i = 0; i < 65536; i++) {
      const v = rnd(i) * 255;
      data.data.set([v, v, v, 255], i * 4);
    }
    ctx.putImageData(data, 0, 0);
    return noiseCanvas;
  };

  const grain = (ctx, W, H, n, alpha) => {
    const pattern = ctx.createPattern(noise(), 'repeat');
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = alpha;
    const k = Math.max(1, Math.min(W, H) / 540);
    const dx = rnd(n) * 256, dy = rnd(n + 41) * 256;
    ctx.scale(k, k);
    ctx.translate(-dx, -dy);
    ctx.fillStyle = pattern;
    ctx.fillRect(dx, dy, W / k, H / k);
    ctx.restore();
  };

  /* Yalnızca verilen dikdörtgene film taneciği (renk ayarlarındaki "Tanecik") */
  const grainRect = (ctx, x, y, w, h, n, alpha) => {
    const pattern = ctx.createPattern(noise(), 'repeat');
    pattern.setTransform(new DOMMatrix().translate(rnd(n) * 256, rnd(n + 41) * 256));
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha *= alpha;
    ctx.fillStyle = pattern;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  };

  const rgbSplit = (ctx, W, H, offset) => {
    const source = snapshot(ctx);
    const channel = (name, color) => {
      const b = buffer(name, W, H);
      b.ctx.drawImage(source, 0, 0);
      b.ctx.globalCompositeOperation = 'multiply';
      b.ctx.fillStyle = color;
      b.ctx.fillRect(0, 0, W, H);
      return b.canvas;
    };
    const r = channel('chR', '#f00'), g = channel('chG', '#0f0'), b = channel('chB', '#00f');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(r, offset, 0);
    ctx.drawImage(g, 0, 0);
    ctx.drawImage(b, -offset, 0);
    ctx.globalCompositeOperation = 'source-over';
  };

  const vignette = (ctx, W, H, k) => {
    const outer = Math.hypot(W, H) / 2;
    const g = ctx.createRadialGradient(W / 2, H / 2, outer * 0.3, W / 2, H / 2, outer);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, `rgba(0,0,0,${k})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  };

  /* e: { W, H, t (efektin başından saniye), n (kare no), k (şiddet 0-1), u (ölçü birimi) } */
  const EFFECTS = {
    shake: ['Sarsıntı', '📳', (ctx, { W, H, n, k }) => {
      const s = snapshot(ctx);
      scaled(ctx, s, W, H, 1 + 0.07 * k, (rnd(n) - 0.5) * W * 0.06 * k, (rnd(n + 99) - 0.5) * H * 0.06 * k);
    }],
    zoomPulse: ['Zum nabız', '🔍', (ctx, { W, H, t, k }) => {
      scaled(ctx, snapshot(ctx), W, H, 1 + 0.22 * k * Math.max(0, Math.sin(t * Math.PI * 3.2)) ** 2);
    }],
    glitch: ['Glitch', '⚡', (ctx, { W, H, n, k }) => {
      if (rnd(n * 0.37) < 0.25) return;
      rgbSplit(ctx, W, H, (rnd(n + 5) - 0.5) * W * 0.05 * k);
      const s = snapshot(ctx);
      for (let i = 0; i < 4 + k * 10; i++) {
        const y = rnd(n * 13 + i) * H, h = (0.01 + rnd(n * 7 + i) * 0.07) * H;
        ctx.drawImage(s, 0, y, W, h, (rnd(n * 3 + i) - 0.5) * W * 0.3 * k, y, W, h);
      }
    }],
    rgb: ['RGB kayması', '🌈', (ctx, { W, H, t, k }) => rgbSplit(ctx, W, H, W * 0.016 * k * (1 + 0.6 * Math.sin(t * 9)))],
    vhs: ['VHS', '📼', (ctx, { W, H, t, n, k, u }) => {
      rgbSplit(ctx, W, H, W * 0.006 * k);
      ctx.fillStyle = `rgba(0,0,0,${0.28 * k})`;
      for (let y = 0; y < H; y += 6 * u) ctx.fillRect(0, y, W, 2 * u);
      const y = frac(t * 0.4) * H, band = H * 0.05;
      ctx.drawImage(snapshot(ctx), 0, y, W, band, (rnd(n) - 0.5) * W * 0.04 * k, y, W, band);
      ctx.fillStyle = `rgba(255,255,255,${0.1 * k})`;
      ctx.fillRect(0, y, W, band);
      grain(ctx, W, H, n, 0.35 * k);
    }],
    grain: ['Film greni', '🎞️', (ctx, { W, H, n, k }) => grain(ctx, W, H, n, 0.75 * k)],
    oldFilm: ['Eski film', '📽️', (ctx, { W, H, n, k, u }) => {
      const s = snapshot(ctx);
      ctx.filter = `sepia(${80 * k}%) contrast(${100 + 15 * k}%)`;
      ctx.drawImage(s, 0, 0);
      ctx.filter = 'none';
      grain(ctx, W, H, n, 0.6 * k);
      ctx.fillStyle = `rgba(255,245,220,${0.5 * k})`;
      for (let i = 0; i < 3; i++) if (rnd(n * 5 + i) > 0.5) ctx.fillRect(rnd(n * 11 + i) * W, 0, 1.5 * u, H);
      ctx.fillStyle = `rgba(0,0,0,${rnd(n + 3) * 0.18 * k})`;
      ctx.fillRect(0, 0, W, H);
      vignette(ctx, W, H, 0.8 * k);
    }],
    flash: ['Flaş', '💡', (ctx, { W, H, t, k }) => {
      ctx.fillStyle = `rgba(255,255,255,${k * Math.max(0, 1 - frac(t * 1.6) * 3)})`;
      ctx.fillRect(0, 0, W, H);
    }],
    blur: ['Bulanık', '🌫️', (ctx, { W, H, k, u }) => {
      const s = snapshot(ctx);
      ctx.filter = `blur(${(36 * k * u).toFixed(1)}px)`;
      scaled(ctx, s, W, H, 1 + 0.08 * k);
    }],
    zoomBlur: ['Hız bulanıklığı', '💨', (ctx, { W, H, k }) => {
      const s = snapshot(ctx);
      ctx.globalAlpha = 0.16;
      for (let i = 1; i <= 9; i++) scaled(ctx, s, W, H, 1 + i * 0.022 * k);
    }],
    pixel: ['Piksel', '🟪', (ctx, { W, H, k }) => {
      const block = Math.max(2, Math.min(W, H) * 0.05 * k);
      const small = buffer('pixel', Math.max(1, Math.round(W / block)), Math.max(1, Math.round(H / block)));
      small.ctx.drawImage(ctx.canvas, 0, 0, small.canvas.width, small.canvas.height);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(small.canvas, 0, 0, W, H);
    }],
    mirror: ['Ayna', '🪞', (ctx, { W, H }) => {
      const s = snapshot(ctx);
      ctx.translate(W, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(s, 0, 0, W / 2, H, 0, 0, W / 2, H);
    }],
    grid: ['Dörtlü ekran', '🔳', (ctx, { W, H }) => {
      const s = snapshot(ctx);
      for (let i = 0; i < 4; i++) ctx.drawImage(s, (i % 2) * W / 2, Math.floor(i / 2) * H / 2, W / 2, H / 2);
    }],
    letterbox: ['Sinema bandı', '🎬', (ctx, { W, H, t, k }) => {
      const bar = H * 0.18 * k * Math.min(1, t * 2.5);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, bar);
      ctx.fillRect(0, H - bar, W, bar);
    }],
    vignette: ['Vinyet', '⚫', (ctx, { W, H, k }) => vignette(ctx, W, H, k)],
    snow: ['Kar', '❄️', (ctx, { W, H, t, k, u }) => {
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      for (let i = 0; i < 220 * k; i++) {
        const x = frac(rnd(i) + Math.sin(t * 0.8 + i) * 0.015) * W;
        const y = frac(rnd(i + 500) + t * (0.07 + rnd(i + 900) * 0.13)) * H;
        ctx.beginPath();
        ctx.arc(x, y, (2 + rnd(i + 7) * 6) * u, 0, Math.PI * 2);
        ctx.fill();
      }
    }],
    confetti: ['Konfeti', '🎊', (ctx, { W, H, t, k, u }) => {
      const colors = ['#ff3d6e', '#ffd60a', '#16d9c9', '#7c5cff', '#4cd964', '#ff9500'];
      for (let i = 0; i < 160 * k; i++) {
        ctx.save();
        ctx.translate(frac(rnd(i) + Math.sin(t * 2 + i) * 0.02) * W, frac(rnd(i + 300) + t * (0.18 + rnd(i + 600) * 0.25)) * H);
        ctx.rotate(t * (2 + rnd(i + 2) * 6) + i);
        ctx.fillStyle = colors[i % colors.length];
        ctx.fillRect(-9 * u, -5 * u, 18 * u, 10 * u * Math.abs(Math.sin(t * 5 + i)) + u);
        ctx.restore();
      }
    }],
    sparkle: ['Işıltı', '✨', (ctx, { W, H, t, k, u }) => {
      ctx.fillStyle = '#fff';
      ctx.shadowColor = '#ffe9a8';
      ctx.shadowBlur = 18 * u;
      for (let i = 0; i < 45 * k; i++) {
        const phase = t * 1.4 + rnd(i) * 6, cycle = Math.floor(phase);
        const size = Math.sin(frac(phase) * Math.PI) * (10 + rnd(i + 4) * 22) * u;
        ctx.save();
        ctx.translate(rnd(i + cycle * 17) * W, rnd(i + cycle * 31 + 8) * H);
        ctx.beginPath();
        starPath(ctx, size, 0.18, 4);
        ctx.fill();
        ctx.restore();
      }
    }],
    lightLeak: ['Işık sızıntısı', '🔆', (ctx, { W, H, t, k }) => {
      ctx.globalCompositeOperation = 'screen';
      const spot = (x, y, color) => {
        const g = ctx.createRadialGradient(x, y, 0, x, y, Math.max(W, H) * 0.7);
        g.addColorStop(0, `rgba(${color},${0.75 * k})`);
        g.addColorStop(1, `rgba(${color},0)`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      };
      spot(W * (0.5 + 0.65 * Math.sin(t * 0.9)), H * 0.15, '255,130,40');
      spot(W * (0.5 - 0.6 * Math.cos(t * 0.6)), H * 0.9, '255,40,120');
    }],
    hue: ['Renk döngüsü', '🎨', (ctx, { t, k }) => {
      const s = snapshot(ctx);
      ctx.globalAlpha = k;
      ctx.filter = `hue-rotate(${Math.round((t * 160) % 360)}deg)`;
      ctx.drawImage(s, 0, 0);
    }],
    negative: ['Negatif', '🔄', (ctx, { k }) => {
      const s = snapshot(ctx);
      ctx.filter = `invert(${Math.round(100 * k)}%)`;
      ctx.drawImage(s, 0, 0);
    }]
  };

  const effectName = type => (type === 'adjust' ? 'Ayar katmanı' : EFFECTS[type]?.[0] || 'Efekt');

  const applyEffect = (ctx, type, params) => {
    const effect = EFFECTS[type];
    if (!effect) return;
    ctx.save();
    effect[2](ctx, params);
    ctx.restore();
  };

  return { grainRect, rnd, buffer, needsProcessing, process, maskPath, MASKS, EMOJIS, SHAPES, drawShape, EFFECTS, effectName, applyEffect, snapshot };
})();
