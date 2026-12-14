'use strict';

/* Telefon görünümü (mobil kurgu düzeni): altta araç çubuğu, paneller alttan açılan sayfa,
   zaman çizelgesinde ortada sabit çizgi. Dar ekranda kendiliğinden, bilgisayarda düğmeyle açılır. */
App.mobile = (() => {
  const { h, icon } = App.util;
  const state = App.state;
  const S = state.S;
  const KEY = 'kurgu-telefon';
  const narrow = window.matchMedia('(max-width: 760px)');
  let forced = false;
  let on = false;
  let bar, head, title, addButton, toggle;
  let sheet = null;     // null | { type: 'library' | 'inspector', tab }
  let known = 0;        // sayfa açıkken yeni klip eklenip eklenmediğini anlamak için

  const active = () => on;

  /* ---------- Alttan açılan sayfa ---------- */
  const close = () => {
    if (!sheet) return;
    sheet = null;
    App.library.stopSample();
    document.activeElement?.blur();
    document.body.classList.remove('sheet-open', 'sheet-library', 'sheet-inspector');
    renderBar();
  };

  const open = (type, tab, label) => {
    App.player.pause();
    sheet = { type, tab };
    known = S.project.clips.length;
    document.body.classList.remove('sheet-library', 'sheet-inspector');
    document.body.classList.add('sheet-open', `sheet-${type}`);
    title.textContent = label;
    if (type === 'library') App.library.show(tab);
    else App.inspector.show(tab);
  };

  /* ---------- Araç çubuğu ---------- */
  const item = (name, label, onclick) => h('button', { onclick }, h('span', { html: icon(name) }), label);
  const panel = (name, label, tab) => item(name, label, () => open('inspector', tab, label));
  const shelf = (name, label, tab) => item(name, label, () => open('library', tab, label));

  const split = () => item('split', 'Böl', () => state.splitAt());
  const remove = () => item('trash', 'Sil', () => state.remove());
  const copy = () => item('copy', 'Çoğalt', () => state.duplicate());

  const mainItems = () => [
    shelf('media', 'Medya', 'media'),
    shelf('audio', 'Ses', 'audio'),
    shelf('text', 'Metin', 'text'),
    shelf('caption', 'Alt yazı', 'caption'),
    shelf('sticker', 'Çıkartma', 'sticker'),
    shelf('effect', 'Efekt', 'effect'),
    shelf('filter', 'Filtre', 'filter'),
    shelf('transition', 'Geçiş', 'transition'),
    item('anim', 'Şablon', () => App.create.openTemplates()),
    panel('ratio', 'Arka plan', null),
    item('marker', 'İşaret', () => state.toggleMarker())
  ];

  const clipItems = clip => {
    if (state.selectionIds().length > 1) return [remove(), copy(), panel('adjust', 'Toplu', null)];
    switch (clip.kind) {
      case 'video': return [split(), panel('speed', 'Hız', 'speed'), panel('volume', 'Ses', 'audio'), panel('anim', 'Animasyon', 'anim'), remove(),
        panel('person', 'Arka plan', 'chroma'), panel('filter', 'Renk', 'filter'), panel('effect', 'Kalite', 'quality'), panel('adjust', 'Temel', 'view'), panel('crop', 'Kırp', 'crop'),
        panel('mask', 'Maske', 'mask'), copy(), item('freeze', 'Dondur', () => App.tools.freeze())];
      case 'image': return [split(), panel('anim', 'Animasyon', 'anim'), panel('person', 'Arka plan', 'chroma'), panel('filter', 'Renk', 'filter'), panel('effect', 'Kalite', 'quality'), remove(),
        panel('adjust', 'Temel', 'view'), panel('crop', 'Kırp', 'crop'), panel('mask', 'Maske', 'mask'), copy()];
      case 'audio': return [split(), panel('volume', 'Ses', 'audio'), panel('speed', 'Hız', 'speed'), remove(), copy()];
      case 'text': return [panel('text', 'Düzenle', 'text'), split(), panel('anim', 'Animasyon', 'anim'), panel('adjust', 'Konum', 'view'), remove(), copy()];
      case 'sticker': return [panel('sticker', 'Çıkartma', 'sticker'), split(), panel('anim', 'Animasyon', 'anim'), panel('adjust', 'Konum', 'view'), remove(), copy()];
      case 'censor': return [panel('mask', 'Kapatma', 'censor'), split(), panel('adjust', 'Konum', 'view'), remove(), copy()];
      default: return [panel('effect', 'Efekt', 'effect'), split(), remove(), copy()];
    }
  };

  function renderBar() {
    if (!bar) return;
    const clip = state.selected();
    const key = clip ? `${clip.id}:${state.selectionIds().length > 1}` : '';
    const scroll = bar.dataset.for === key ? bar.scrollLeft : 0;
    bar.dataset.for = key;
    bar.replaceChildren(...(clip
      ? [h('button', { class: 'back', title: 'Seçimi bırak', onclick: () => state.select(null), html: icon('back') }), ...clipItems(clip)]
      : mainItems()));
    bar.scrollLeft = scroll;
  }

  /* ---------- Açma / kapama ---------- */
  const apply = () => {
    const next = forced || narrow.matches;
    // Dar bir pencerede görünüm zorunlu; düğmeye gerek yok
    toggle.hidden = narrow.matches;
    toggle.classList.toggle('on', forced);
    if (next === on) return;
    on = next;
    if (!on) close();
    document.body.classList.toggle('phone', on);
    document.documentElement.classList.toggle('phone-frame', on && !narrow.matches);
    renderBar();
    App.library.show();
    App.timeline.render();
    App.preview.fit();
  };

  const init = () => {
    try { forced = localStorage.getItem(KEY) === '1'; } catch { /* depo kapalı */ }
    toggle = h('button', {
      id: 'btnPhone', class: 'icon-btn', title: 'Telefon görünümünü aç / kapat', html: icon('phone'),
      onclick: e => {
        forced = !forced;
        try { localStorage.setItem(KEY, forced ? '1' : '0'); } catch { /* yok say */ }
        e.currentTarget.blur();
        apply();
      }
    });
    document.getElementById('btnProjects').before(toggle);

    bar = h('nav', { id: 'phoneBar', 'aria-label': 'Araçlar' });
    title = h('b');
    head = h('div', { id: 'sheetHead' }, title, h('button', { title: 'Tamam', onclick: close, html: icon('check') }));
    addButton = h('button', { id: 'phoneAdd', title: 'Video veya fotoğraf ekle', onclick: () => App.library.pickMedia(), html: icon('plus') });
    document.body.append(bar, head);
    document.getElementById('timelinePanel').append(addButton);

    App.on('select', () => {
      if (!on) return;
      if (sheet?.type === 'inspector' && sheet.tab && !state.selected()) close();
      renderBar();
    });
    App.on('change', () => {
      if (!on) return;
      // Listeden bir şey eklenince zaman çizelgesine dön; yazıda doğrudan düzenlemeye geç
      if (sheet?.type === 'library' && sheet.tab !== 'caption' && S.project.clips.length > known) {
        const clip = state.selected();
        if (clip?.kind === 'text') open('inspector', 'text', 'Metin');
        else close();
      }
      known = S.project.clips.length;
      renderBar();
    });
    narrow.addEventListener('change', apply);
    apply();
    renderBar();
  };

  return { init, active, open, close };
})();
