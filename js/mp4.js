'use strict';

/* Küçük bir MP4 (ISO BMFF) paketleyici: H.264 / VP9 video, AAC / Opus ses.
   İzin biçimi: { type, codec, timescale, description, width, height, sampleRate, channels,
                  samples: [{ data, pts, duration, key }] } */
App.mp4 = (() => {
  const concat = parts => {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let offset = 0;
    for (const p of parts) { out.set(p, offset); offset += p.length; }
    return out;
  };
  /* Büyük-uçlu tamsayı; negatif değerler ikiye tümleyen olur */
  const int = (value, bytes) => {
    const a = new Uint8Array(bytes);
    for (let i = bytes - 1; i >= 0; i--) {
      a[i] = ((value % 256) + 256) % 256;
      value = Math.floor(value / 256);
    }
    return a;
  };
  const u8 = v => int(v, 1), u16 = v => int(v, 2), u24 = v => int(v, 3), u32 = v => int(v, 4);
  const str = s => Uint8Array.from(s, c => c.charCodeAt(0));
  const zeros = n => new Uint8Array(n);
  const box = (type, ...parts) => {
    const body = concat(parts);
    return concat([u32(body.length + 8), str(type), body]);
  };
  const full = (type, version, flags, ...parts) => box(type, u8(version), u24(flags), ...parts);
  const table = rows => concat([u32(rows.length), ...rows.map(row => concat(row.map(u32)))]);
  const MATRIX = concat([0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].map(u32));

  const runs = values => {
    const out = [];
    for (const v of values) {
      const last = out[out.length - 1];
      if (last && last[1] === v) last[0]++;
      else out.push([1, v]);
    }
    return out;
  };

  const sampleEntry = track => {
    if (track.type === 'video') {
      let config;
      if (track.codec.startsWith('avc1')) {
        if (!track.description) throw new Error('H.264 ayar bilgisi alınamadı');
        config = box('avcC', track.description);
      } else {
        config = full('vpcC', 1, 0, u8(0), u8(41), u8(0x82), u8(1), u8(1), u8(1), u16(0));
      }
      return box(track.codec.startsWith('avc1') ? 'avc1' : 'vp09',
        zeros(6), u16(1), zeros(16), u16(track.width), u16(track.height),
        u32(0x480000), u32(0x480000), u32(0), u16(1), zeros(32), u16(24), u16(0xffff), config);
    }
    const base = [zeros(6), u16(1), zeros(8), u16(track.channels), u16(16), u32(0), u32(track.sampleRate * 65536)];
    if (track.codec === 'opus') {
      const d = track.description;
      const preSkip = d && d.length >= 12 ? d[10] | (d[11] << 8) : 312;
      return box('Opus', ...base,
        box('dOps', u8(0), u8(track.channels), u16(preSkip), u32(track.sampleRate), u16(0), u8(0)));
    }
    const asc = track.description || Uint8Array.of(0x11, 0x90); // AAC-LC, 48 kHz, stereo
    const descriptor = (tag, body) => concat([u8(tag), u8(body.length), body]);
    const decoder = descriptor(4, concat([u8(0x40), u8(0x15), u24(0), u32(192000), u32(192000), descriptor(5, asc)]));
    return box('mp4a', ...base,
      full('esds', 0, 0, descriptor(3, concat([u16(1), u8(0), decoder, descriptor(6, u8(2))]))));
  };

  /* Çözme zamanlarını ve kare kayması değerlerini hesapla */
  const prepare = track => {
    const s = track.samples;
    if (track.type === 'video') {
      const sorted = s.map(x => x.pts).sort((a, b) => a - b);
      const base = sorted[0];
      s.forEach((x, i) => {
        x.dts = sorted[i] - base;
        x.offset = x.pts - sorted[i];
        x.delta = i + 1 < s.length ? sorted[i + 1] - sorted[i] : x.duration;
      });
    } else {
      let t = 0;
      for (const x of s) { x.dts = t; x.offset = 0; x.delta = x.duration; t += x.duration; }
    }
    track.length = s.reduce((n, x) => n + x.delta, 0);
  };

  const trak = (track, id) => {
    const video = track.type === 'video';
    const s = track.samples;
    const movieDuration = Math.round(track.length / track.timescale * 1000);

    const stbl = [
      full('stsd', 0, 0, u32(1), sampleEntry(track)),
      full('stts', 0, 0, table(runs(s.map(x => x.delta))))
    ];
    if (s.some(x => x.offset)) stbl.push(full('ctts', 1, 0, table(runs(s.map(x => x.offset)))));
    if (video) stbl.push(full('stss', 0, 0, table(s.map((x, i) => (x.key ? [i + 1] : null)).filter(Boolean))));
    const stsc = [];
    track.chunks.forEach((chunk, i) => {
      if (!stsc.length || stsc[stsc.length - 1][1] !== chunk.count) stsc.push([i + 1, chunk.count, 1]);
    });
    stbl.push(
      full('stsc', 0, 0, table(stsc)),
      full('stsz', 0, 0, u32(0), u32(s.length), concat(s.map(x => u32(x.data.length)))),
      full('stco', 0, 0, table(track.chunks.map(c => [c.offset])))
    );

    return box('trak',
      full('tkhd', 0, 7, u32(0), u32(0), u32(id), u32(0), u32(movieDuration), zeros(8), u16(0), u16(0),
        u16(video ? 0 : 0x100), u16(0), MATRIX,
        u32(video ? track.width * 65536 : 0), u32(video ? track.height * 65536 : 0)),
      box('mdia',
        full('mdhd', 0, 0, u32(0), u32(0), u32(track.timescale), u32(track.length), u16(0x55c4), u16(0)),
        full('hdlr', 0, 0, u32(0), str(video ? 'vide' : 'soun'), zeros(12), str(video ? 'Video\0' : 'Ses\0')),
        box('minf',
          video ? full('vmhd', 0, 1, zeros(8)) : full('smhd', 0, 0, zeros(4)),
          box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))),
          box('stbl', ...stbl))));
  };

  const build = tracks => {
    tracks.forEach(prepare);

    // Ses ve görüntüyü yarım saniyelik bloklar halinde iç içe yerleştir
    const order = [];
    tracks.forEach((track, ti) => track.samples.forEach(sample =>
      order.push({ ti, sample, slot: Math.floor(sample.dts / track.timescale * 2) })));
    order.sort((a, b) => a.slot - b.slot || a.ti - b.ti || a.sample.dts - b.sample.dts);

    tracks.forEach(t => { t.chunks = []; });
    let size = 0, last = null;
    for (const item of order) {
      const chunks = tracks[item.ti].chunks;
      if (!last || last.ti !== item.ti || last.slot !== item.slot) chunks.push({ relative: size, offset: 0, count: 0 });
      chunks[chunks.length - 1].count++;
      size += item.sample.data.length;
      last = item;
    }
    if (size > 0xfff00000) throw new Error('Dosya 4 GB sınırını aşıyor; daha düşük kalite seç.');

    const ftyp = box('ftyp', str('isom'), u32(0x200), str('isom'), str('iso2'), str('mp41'));
    const moov = () => {
      const duration = Math.max(...tracks.map(t => Math.round(t.length / t.timescale * 1000)));
      return box('moov',
        full('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(duration), u32(0x10000), u16(0x100), zeros(10), MATRIX, zeros(24), u32(tracks.length + 1)),
        ...tracks.map((t, i) => trak(t, i + 1)));
    };
    // Konumlar moov boyutuna bağlı: önce boyutu ölç, sonra gerçek konumlarla yeniden yaz
    const dataStart = ftyp.length + moov().length + 8;
    for (const t of tracks) for (const c of t.chunks) c.offset = dataStart + c.relative;

    return new Blob([ftyp, moov(), u32(size + 8), str('mdat'), ...order.map(o => o.sample.data)], { type: 'video/mp4' });
  };

  return { build };
})();
