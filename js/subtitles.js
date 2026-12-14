'use strict';

/* Alt yazılar: elle ekleme, SRT/VTT içe ve dışa aktarma */
App.subtitles = (() => {
  const { toast, h } = App.util;
  const state = App.state;
  const S = state.S;

  const STYLE = { size: 56, bold: true, stroke: 0, bg: 55, shadow: 0, font: 'Segoe UI' };
  const Y = 0.36;

  const seconds = stamp => stamp.trim().split(/\s+/)[0].replace(',', '.').split(':')
    .reduce((total, part) => total * 60 + Number(part), 0);

  const parse = text => text.replace(/\r/g, '').split(/\n\s*\n/).flatMap(block => {
    const lines = block.split('\n');
    const index = lines.findIndex(l => l.includes('-->'));
    if (index < 0) return [];
    const [a, b] = lines[index].split('-->');
    const start = seconds(a), end = seconds(b);
    const content = lines.slice(index + 1).join('\n').replace(/<[^>]*>|\{\\[^}]*\}/g, '').trim();
    return Number.isFinite(start) && end > start && content ? [{ start, end, content }] : [];
  });

  const stamp = t => {
    const ms = Math.round(t * 1000);
    const p = (n, w = 2) => String(n).padStart(w, '0');
    return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
  };

  const serialize = items => items
    .map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.content}\n`).join('\n');

  const list = () => S.project.clips.filter(c => c.kind === 'text' && c.caption).sort((a, b) => a.start - b.start);

  /* Yeni alt yazı, mevcut alt yazıların biçimini kullanır */
  const template = () => {
    const first = list()[0];
    return first ? { text: { ...first.text }, y: first.y } : { text: { ...state.TEXT_DEFAULTS, ...STYLE }, y: Y };
  };

  const add = () => {
    const { text, y } = template();
    const existing = list();
    const free = id => state.isFree(id, S.time, 2.5);
    const trackId = existing.map(c => c.trackId).find(free);
    state.addText({ ...text, content: 'Alt yazı', y }, { caption: true, duration: 2.5, ...(trackId ? { trackId } : {}) });
  };

  const importFile = async file => {
    const items = parse(await file.text());
    if (!items.length) return toast('Dosyada alt yazı bulunamadı. SRT veya VTT dosyası seç.', true);
    const { text, y } = template();
    const track = state.addTrack('visual');
    let cursor = 0;
    for (const item of items.sort((a, b) => a.start - b.start)) {
      const start = Math.max(item.start, cursor);
      if (item.end - start < state.MIN_DUR) continue;
      S.project.clips.push(state.makeClip({
        kind: 'text', caption: true, trackId: track.id, start, duration: item.end - start, y,
        text: { ...text, content: item.content }
      }));
      cursor = item.end;
    }
    state.commit();
    toast(`${items.length} alt yazı eklendi.`);
  };

  const download = () => {
    const items = list().map(c => ({ start: c.start, end: state.endOf(c), content: c.text.content }));
    if (!items.length) return toast('Dışa aktarılacak alt yazı yok.');
    // Baştaki BOM, Türkçe karakterlerin her oynatıcıda doğru okunmasını sağlar
    const url = URL.createObjectURL(new Blob([String.fromCharCode(0xfeff) + serialize(items)], { type: 'text/plain' }));
    h('a', { href: url, download: `${App.util.fileName(S.project.name)}.srt` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast('SRT dosyası İndirilenler klasörüne kaydediliyor.');
  };

  const styleAll = source => {
    for (const c of list()) {
      if (c === source) continue;
      c.text = { ...source.text, content: c.text.content };
      Object.assign(c, { x: source.x, y: source.y, scale: source.scale });
      c.anim = { ...source.anim };
    }
    state.commit();
    toast('Biçim tüm alt yazılara uygulandı.');
  };

  return { parse, serialize, list, add, importFile, download, styleAll };
})();
