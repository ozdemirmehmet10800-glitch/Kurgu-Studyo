'use strict';

/* Ses efektleri, üretilen ses kitaplığı, ritim bulma ve seslendirme kaydı */
App.audio = (() => {
  const SAMPLE_RATE = 48000;
  const { rnd } = App.fx;

  const VOICE = {
    none: 'Yok', echo: 'Yankı', reverb: 'Salon', cave: 'Mağara', phone: 'Telefon', radio: 'Telsiz',
    bass: 'Bas güçlü', treble: 'Tiz güçlü', water: 'Su altı', robot: 'Robot', clear: 'Net konuşma'
  };

  const impulse = (ctx, seconds, decay) => {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < length; i++) data[i] = (rnd(i + ch * 100003) * 2 - 1) * Math.pow(1 - i / length, decay);
    }
    return buffer;
  };

  /* Canlı önizleme ve dışa aktarma için aynı efekt zinciri */
  const chain = (ctx, type) => {
    const input = ctx.createGain(), output = ctx.createGain();
    const sources = [];
    const filter = (kind, frequency, extra = {}) => {
      const f = ctx.createBiquadFilter();
      f.type = kind;
      f.frequency.value = frequency;
      for (const [k, v] of Object.entries(extra)) f[k].value = v;
      return f;
    };
    const gain = value => { const g = ctx.createGain(); g.gain.value = value; return g; };
    const series = (...nodes) => nodes.reduce((a, b) => { a.connect(b); return b; });
    const echo = (time, feedback, wet) => {
      const delay = ctx.createDelay(2), back = gain(feedback);
      delay.delayTime.value = time;
      input.connect(delay);
      delay.connect(back).connect(delay);
      series(delay, gain(wet), output);
    };
    const room = (seconds, decay, wet) => {
      const convolver = ctx.createConvolver();
      convolver.buffer = impulse(ctx, seconds, decay);
      series(input, convolver, gain(wet), output);
    };

    switch (type) {
      case 'echo': input.connect(output); echo(0.26, 0.42, 0.55); break;
      case 'reverb': series(input, gain(0.85), output); room(1.6, 3, 0.35); break;
      case 'cave': series(input, gain(0.7), output); room(3.4, 2, 0.5); echo(0.4, 0.35, 0.25); break;
      case 'phone': series(input, filter('highpass', 450), filter('highpass', 450), filter('lowpass', 2800), filter('lowpass', 2800), gain(1.7), output); break;
      case 'radio': {
        const shaper = ctx.createWaveShaper();
        shaper.curve = Float32Array.from({ length: 1024 }, (_, i) => Math.tanh((i / 511.5 - 1) * 5) * 0.65);
        series(input, filter('highpass', 600), shaper, filter('lowpass', 3600), output);
        break;
      }
      case 'bass': series(input, filter('lowshelf', 190, { gain: 11 }), gain(0.8), output); break;
      case 'treble': series(input, filter('highshelf', 3200, { gain: 10 }), gain(0.85), output); break;
      case 'water': series(input, filter('lowpass', 480, { Q: 6 }), output); break;
      case 'robot': {
        const ring = gain(0);
        const oscillator = ctx.createOscillator();
        oscillator.frequency.value = 55;
        oscillator.connect(ring.gain);
        oscillator.start();
        sources.push(oscillator);
        series(input, ring, gain(1.5), output);
        break;
      }
      case 'clear': {
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -26;
        compressor.ratio.value = 4;
        series(input, filter('highpass', 110), filter('highpass', 80), filter('peaking', 2800, { gain: 5, Q: 0.9 }), compressor, gain(1.25), output);
        break;
      }
      default: input.connect(output);
    }
    return {
      input, output,
      dispose: () => { sources.forEach(s => s.stop()); input.disconnect(); output.disconnect(); }
    };
  };

  /* ---------- WAV ---------- */
  const wavFile = (buffer, name) => {
    const channels = buffer.numberOfChannels, frames = buffer.length;
    const view = new DataView(new ArrayBuffer(44 + frames * channels * 2));
    const text = (o, s) => [...s].forEach((c, i) => view.setUint8(o + i, c.charCodeAt(0)));
    text(0, 'RIFF'); view.setUint32(4, 36 + frames * channels * 2, true); text(8, 'WAVEfmt ');
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, channels, true);
    view.setUint32(24, buffer.sampleRate, true); view.setUint32(28, buffer.sampleRate * channels * 2, true);
    view.setUint16(32, channels * 2, true); view.setUint16(34, 16, true); text(36, 'data');
    view.setUint32(40, frames * channels * 2, true);
    const data = Array.from({ length: channels }, (_, ch) => buffer.getChannelData(ch));
    let offset = 44;
    for (let i = 0; i < frames; i++) {
      for (let ch = 0; ch < channels; ch++, offset += 2) {
        view.setInt16(offset, Math.max(-1, Math.min(1, data[ch][i])) * 32767, true);
      }
    }
    return new File([view.buffer], name, { type: 'audio/wav' });
  };

  /* ---------- Üretilen ses efektleri (telifsiz) ---------- */
  const synth = (seconds, build) => {
    const ctx = new OfflineAudioContext(2, Math.ceil(seconds * SAMPLE_RATE), SAMPLE_RATE);
    const tone = (type, from, to, start, length, level) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(from, start);
      o.frequency.exponentialRampToValueAtTime(to, start + length);
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(level, start + Math.min(0.015, length / 4));
      g.gain.exponentialRampToValueAtTime(0.0001, start + length);
      o.connect(g).connect(ctx.destination);
      o.start(start);
      o.stop(start + length);
    };
    const hiss = (start, length, level, kind, from, to, peak = 0.5) => {
      const b = ctx.createBuffer(1, Math.ceil(length * SAMPLE_RATE), SAMPLE_RATE);
      const d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = rnd(i + 7) * 2 - 1;
      const source = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      source.buffer = b;
      f.type = kind;
      f.Q.value = 1.2;
      f.frequency.setValueAtTime(from, start);
      f.frequency.exponentialRampToValueAtTime(to, start + length);
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(level, start + length * peak);
      g.gain.exponentialRampToValueAtTime(0.0001, start + length);
      source.connect(f).connect(g).connect(ctx.destination);
      source.start(start);
    };
    build(tone, hiss);
    return ctx.startRendering();
  };

  const SFX = {
    whoosh: ['Vuşş', '🌬️', 0.7, (t, n) => n(0, 0.7, 0.9, 'bandpass', 200, 4000)],
    swipe: ['Kaydırma', '👆', 0.3, (t, n) => n(0, 0.3, 0.7, 'highpass', 1500, 7000)],
    pop: ['Pop', '🫧', 0.15, t => t('sine', 750, 180, 0, 0.14, 0.8)],
    click: ['Tık', '🖱️', 0.08, (t, n) => n(0, 0.04, 0.8, 'highpass', 2500, 2500, 0.05)],
    ding: ['Ding', '🔔', 1.2, t => { t('sine', 1320, 1318, 0, 1.15, 0.45); t('sine', 1980, 1976, 0, 0.8, 0.2); }],
    success: ['Başarı', '✅', 0.8, t => [523, 659, 784, 1047].forEach((f, i) => t('triangle', f, f, i * 0.11, 0.4, 0.4))],
    error: ['Hata', '⛔', 0.5, t => { t('square', 160, 150, 0, 0.2, 0.3); t('square', 130, 120, 0.24, 0.24, 0.3); }],
    boom: ['Patlama', '💥', 1.4, (t, n) => { t('sine', 110, 30, 0, 1.3, 0.9); n(0, 1, 0.7, 'lowpass', 900, 60, 0.02); }],
    riser: ['Yükseliş', '📈', 2, (t, n) => { t('sawtooth', 110, 880, 0, 2, 0.18); n(0, 2, 0.35, 'bandpass', 300, 6000, 0.95); }],
    laser: ['Lazer', '🔫', 0.35, t => t('square', 1800, 120, 0, 0.33, 0.3)],
    camera: ['Deklanşör', '📸', 0.3, (t, n) => { n(0, 0.05, 0.8, 'bandpass', 3000, 2000, 0.1); n(0.13, 0.08, 0.7, 'bandpass', 2000, 1200, 0.1); }],
    heart: ['Kalp atışı', '❤️', 1.6, t => [0, 0.28, 0.85, 1.13].forEach(s => t('sine', 90, 45, s, 0.2, 0.9))],
    beep: ['Bip', '📟', 0.25, t => t('sine', 1000, 1000, 0, 0.22, 0.5)],
    typing: ['Klavye', '⌨️', 1.2, (t, n) => { for (let i = 0; i < 11; i++) n(i * 0.1 + rnd(i) * 0.04, 0.035, 0.6, 'bandpass', 2200 + rnd(i + 3) * 1800, 1500, 0.08); }]
  };

  const sfxFile = async key => {
    const [name, , seconds, build] = SFX[key];
    return wavFile(await synth(seconds, build), `${name}.wav`);
  };

  /* ---------- Üretilen fon müzikleri (telifsiz) ---------- */
  /* [ad, simge, vuruş/dakika, akorlar (do'ya göre yarım ses), davul tarzı] */
  const MUSIC = {
    happy: ['Neşeli', '😊', 116, [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]], 'pop'],
    chill: ['Sakin', '🌙', 80, [[9, 12, 16], [5, 9, 12], [0, 4, 7], [7, 11, 14]], 'soft'],
    energy: ['Hareketli', '⚡', 128, [[9, 12, 16], [7, 11, 14], [5, 9, 12], [7, 11, 14]], 'dance'],
    cinema: ['Sinematik', '🎬', 70, [[2, 5, 9], [-2, 2, 5], [5, 9, 12], [0, 4, 7]], 'epic'],
    birthday: ['Kutlama', '🎂', 124, [[0, 4, 7], [5, 9, 12], [7, 11, 14], [0, 4, 7]], 'pop']
  };
  const pitch = semitones => 261.63 * 2 ** (semitones / 12);

  const compose = async key => {
    const [, , bpm, chords, kit] = MUSIC[key];
    const beat = 60 / bpm, bar = beat * 4;
    const bars = Math.max(8, Math.round(32 / bar / 4) * 4);
    const buffer = await synth(bars * bar + 0.5, (tone, hiss) => {
      for (let b = 0; b < bars; b++) {
        const chord = chords[b % chords.length], at = b * bar;
        for (const note of chord) tone('triangle', pitch(note), pitch(note), at, bar, kit === 'soft' || kit === 'epic' ? 0.14 : 0.07);
        for (let n = 0; n < 4; n++) {
          const t = at + n * beat;
          const root = pitch(chord[0] - 24);
          if (kit !== 'epic' || n === 0) tone('sine', root, root, t, kit === 'epic' ? bar * 0.95 : beat * 0.85, 0.26);
          const kick = kit === 'dance' || (kit === 'epic' ? n === 0 : n % 2 === 0);
          if (kick) tone('sine', 140, 42, t, 0.22, kit === 'soft' ? 0.4 : 0.75);
          if (n % 2 === 1 && kit !== 'epic') hiss(t, kit === 'soft' ? 0.08 : 0.16, kit === 'soft' ? 0.12 : 0.34, 'bandpass', 1900, 1400, 0.04);
          if (kit === 'pop' || kit === 'dance') hiss(t + beat / 2, 0.05, 0.16, 'highpass', 7000, 8000, 0.05);
          // Melodi: akor seslerinde dolaşan sekizlik notalar
          for (let half = 0; half < 2; half++) {
            if (kit === 'epic' || (kit === 'soft' && half === 1)) continue;
            const step = (b * 3 + n * 2 + half) % 5;
            const note = chord[step % 3] + (step > 2 ? 24 : 12);
            tone(kit === 'dance' ? 'sawtooth' : 'sine', pitch(note), pitch(note), t + half * beat / 2, beat * 0.45, kit === 'dance' ? 0.05 : 0.11);
          }
        }
        if (kit === 'epic') hiss(at + bar * 0.75, bar * 0.25, 0.16, 'bandpass', 200, 3000, 0.95);
      }
    });
    // Tepe düzeyi eşitle ve sonu yumuşat
    let peak = 0;
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) for (const v of buffer.getChannelData(ch)) peak = Math.max(peak, Math.abs(v));
    const gain = 0.8 / (peak || 1), fade = SAMPLE_RATE;
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < data.length; i++) data[i] *= gain * Math.min(1, (data.length - i) / fade);
    }
    return buffer;
  };
  const musicFile = async key => wavFile(await compose(key), `${MUSIC[key][0]} müzik.wav`);

  /* ---------- Ritim bulma ---------- */
  /* Verilen kaynak aralığındaki vuruşların kaynak saniyelerini döndürür */
  const beats = (buffer, from, to) => {
    const data = buffer.getChannelData(0);
    const size = 1024, rate = buffer.sampleRate;
    const first = Math.floor(from * rate / size), last = Math.floor(Math.min(data.length, to * rate) / size);
    const energy = [];
    for (let f = first; f < last; f++) {
      let sum = 0;
      for (let i = f * size; i < (f + 1) * size; i++) sum += data[i] * data[i];
      energy.push(Math.sqrt(sum / size));
    }
    const rise = energy.map((e, i) => (i ? Math.max(0, e - energy[i - 1]) : 0));
    const strongest = Math.max(...rise, 0);
    const found = [];
    const window = 22;
    for (let i = 1; i < rise.length - 1; i++) {
      const near = rise.slice(Math.max(0, i - window), i + window);
      const mean = near.reduce((a, b) => a + b, 0) / near.length;
      if (rise[i] < mean * 2 + strongest * 0.08 || rise[i] < rise[i - 1] || rise[i] < rise[i + 1]) continue;
      const time = (first + i) * size / rate;
      if (!found.length || time - found[found.length - 1] > 0.28) found.push(time);
    }
    return found;
  };

  /* ---------- Seslendirme kaydı ---------- */
  let recording = null;

  const startRecording = async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    const recorder = new MediaRecorder(stream);
    const parts = [];
    recorder.ondataavailable = e => parts.push(e.data);
    recorder.start(250);
    recording = {
      stop: () => new Promise(resolve => {
        recorder.onstop = () => {
          stream.getTracks().forEach(t => t.stop());
          resolve(new File(parts, `Seslendirme ${new Date().toLocaleTimeString('tr').replace(/:/g, '.')}.webm`, { type: 'audio/webm' }));
        };
        recorder.stop();
      })
    };
  };

  const stopRecording = async () => {
    const current = recording;
    recording = null;
    return current?.stop();
  };

  return { MUSIC, musicFile, SAMPLE_RATE, VOICE, SFX, chain, wavFile, sfxFile, beats, startRecording, stopRecording, isRecording: () => !!recording };
})();
