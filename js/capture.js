'use strict';

/* Ekran ve kamera kaydı: kayıt bitince medyaya ve zaman çizelgesine eklenir */
App.capture = (() => {
  const { h, toast, modal } = App.util;
  const state = App.state;
  const TYPES = ['video/webm;codecs=vp8,opus', 'video/webm'];

  const stopAll = streams => streams.forEach(s => s?.getTracks().forEach(t => t.stop()));

  /* Birden çok ses kaynağını tek ize indir */
  const mix = streams => {
    const sources = streams.filter(s => s?.getAudioTracks().length);
    if (sources.length < 2) return { track: sources[0]?.getAudioTracks()[0] || null, close: () => {} };
    const context = new AudioContext();
    const out = context.createMediaStreamDestination();
    for (const s of sources) context.createMediaStreamSource(s).connect(out);
    context.resume();
    return { track: out.stream.getAudioTracks()[0], close: () => context.close() };
  };

  const record = (stream, name) => {
    const recorder = new MediaRecorder(stream, {
      mimeType: TYPES.find(t => MediaRecorder.isTypeSupported(t)),
      videoBitsPerSecond: 8e6, audioBitsPerSecond: 160000
    });
    const parts = [];
    recorder.ondataavailable = e => e.data.size && parts.push(e.data);
    recorder.start(500);
    return () => new Promise(resolve => {
      const file = () => new File(parts, `${name} ${new Date().toLocaleTimeString('tr').replace(/:/g, '.')}.webm`, { type: 'video/webm' });
      if (recorder.state === 'inactive') return resolve(file());
      recorder.onstop = () => resolve(file());
      recorder.stop();
    });
  };

  const timer = () => {
    const el = h('div', { class: 'rec-time' }, '00:00');
    const start = performance.now();
    const id = setInterval(() => {
      const s = Math.floor((performance.now() - start) / 1000);
      el.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    }, 250);
    return { el, stop: () => clearInterval(id) };
  };

  const add = async file => {
    const [asset] = await App.media.importFiles([file]);
    if (!asset) return;
    state.addFromAsset(asset.id);
    toast('Kayıt medyaya ve zaman çizelgesine eklendi.');
  };

  const explain = (err, what) => {
    console.warn(err);
    toast(err.name === 'NotAllowedError' ? `${what} için izin verilmedi.` : `${what} açılamadı: ${err.message}`, true);
  };

  /* Kameranın üstünde yukarı doğru akan konuşma metni */
  const prompter = view => {
    const text = h('textarea', { rows: 3, placeholder: 'Prompter metni (isteğe bağlı): kayıt sırasında kameranın üstünde akar', 'aria-label': 'Prompter metni' });
    const speed = h('input', { type: 'range', min: 10, max: 120, value: 35, 'aria-label': 'Akış hızı' });
    const scroll = h('div', { class: 'prompter-text' });
    const layer = h('div', { class: 'prompter', hidden: true, title: 'Dokun: durdur / sürdür' }, scroll);
    let frame = 0, offset = 0, last = 0, held = false;
    layer.addEventListener('click', () => { held = !held; layer.classList.toggle('held', held); });
    const tick = now => {
      if (!held) offset += (now - last) / 1000 * Number(speed.value);
      last = now;
      scroll.style.transform = `translateY(${-Math.min(offset, scroll.offsetHeight)}px)`;
      frame = requestAnimationFrame(tick);
    };
    return {
      text,
      view: h('div', { class: 'cam-wrap' }, view, layer),
      speed: h('div', { class: 'row wide' }, h('label', {}, 'Akış hızı'), speed),
      start: () => {
        if (!text.value.trim()) return false;
        scroll.textContent = text.value.trim();
        layer.hidden = false;
        offset = 0;
        last = performance.now();
        frame = requestAnimationFrame(tick);
        return true;
      },
      stop: () => cancelAnimationFrame(frame)
    };
  };

  /* Kayıt sürerken gösterilen pencere */
  const running = (m, title, stream, name, cleanup, view, extra) => {
    const finishRecording = record(stream, name);
    const clock = timer();
    let ended = false;
    const finish = async keep => {
      if (ended) return;
      ended = true;
      clock.stop();
      const file = await finishRecording();
      cleanup();
      m.close();
      if (keep) await add(file);
    };
    // Tarayıcının "Paylaşımı durdur" düğmesi de kaydı bitirir
    stream.getVideoTracks()[0].addEventListener('ended', () => finish(true));
    m.el.replaceChildren(...[
      h('h2', {}, title), view, clock.el, extra,
      h('div', { class: 'actions' },
        h('button', { class: 'btn', onclick: () => finish(false) }, 'İptal et'),
        h('button', { class: 'btn danger', onclick: () => finish(true) }, '■ Kaydı bitir'))
    ].filter(Boolean));
  };

  const screen = () => {
    if (!navigator.mediaDevices?.getDisplayMedia) return toast('Bu tarayıcı ekran kaydını desteklemiyor.', true);
    App.player.pause();
    const mic = h('input', { type: 'checkbox', checked: true });
    const m = modal();
    const start = async () => {
      let display, voice;
      try {
        display = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true });
      } catch (err) { return explain(err, 'Ekran kaydı'); }
      if (mic.checked) {
        try {
          voice = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        } catch (err) { explain(err, 'Mikrofon'); }
      }
      const sound = mix([display, voice]);
      const stream = new MediaStream([...display.getVideoTracks(), ...(sound.track ? [sound.track] : [])]);
      running(m, 'Ekran kaydediliyor', stream, 'Ekran kaydı', () => { sound.close(); stopAll([display, voice]); });
    };
    m.el.append(
      h('h2', {}, 'Ekran kaydı'),
      h('label', { class: 'check' }, mic, 'Mikrofonu da kaydet'),
      h('p', { class: 'muted' }, 'Başlat deyince açılan pencereden ekranı veya bir pencereyi seç. Bilgisayarın sesini de almak istersen oradaki ses paylaşımını işaretle.'),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', onclick: m.close }, 'Vazgeç'),
        h('button', { class: 'btn primary', onclick: start }, 'Başlat')));
  };

  const camera = async () => {
    App.player.pause();
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: { echoCancellation: true, noiseSuppression: true }
      });
    } catch (err) { return explain(err, 'Kamera ve mikrofon'); }
    const view = h('video', { class: 'rec-view mirror', muted: true, autoplay: true, playsInline: true });
    view.srcObject = stream;
    const m = modal();
    const close = () => { stopAll([stream]); m.close(); };
    const script = prompter(view);
    const begin = () => {
      const scrolling = script.start();
      running(m, 'Kamera kaydediliyor', stream, 'Kamera', () => { script.stop(); stopAll([stream]); },
        script.view, scrolling ? script.speed : null);
      view.play().catch(() => {});
    };
    m.el.append(
      h('h2', {}, 'Kamera kaydı'), script.view, script.text,
      h('p', { class: 'muted' }, 'Önizleme ayna görüntüsüdür; kaydedilen video düz olur. Prompter yazısı videoya kaydedilmez.'),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', onclick: close }, 'Vazgeç'),
        h('button', { class: 'btn primary', onclick: begin }, '● Kaydı başlat')));
    view.play().catch(() => {});
  };

  return { screen, camera };
})();
