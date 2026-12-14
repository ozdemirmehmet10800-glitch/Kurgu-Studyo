'use strict';

/* Birden çok proje (taslak): kaydetme, açma, kopyalama, silme.
   Depo: kv/index = [{id, name, updated, duration}], kv/p:<id> = proje, kv/current = id */
App.projects = (() => {
  const { h, uid, modal, confirmBox, toast, fmtTime } = App.util;
  const state = App.state;
  const S = state.S;
  const { db } = App.media;
  let index = [];

  const key = id => `p:${id}`;
  const meta = project => ({
    id: project.id, name: project.name, updated: Date.now(),
    duration: project.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0)
  });

  const save = async project => {
    const entry = meta(project);
    index = [entry, ...index.filter(p => p.id !== project.id)];
    await db.put('kv', project, key(project.id));
    await db.put('kv', index, 'index');
    await db.put('kv', project.id, 'current');
  };

  /* Tek projeli eski sürümden kalan kaydı taşı */
  const migrateOld = async () => {
    const old = await db.get('kv', 'project');
    const records = await db.all('assets');
    if (!old && !records.some(r => !r.projects)) return;
    const project = { ...state.newProject(), ...old };
    project.id = old?.id || uid('proj');
    for (const record of records.filter(r => !r.projects)) {
      record.projects = [project.id];
      await db.put('assets', record);
    }
    await save(project);
    await db.delete('kv', 'project');
  };

  const show = async project => {
    await App.media.restore(project.id);
    state.load(project);
    await state.flush();
    if (state.duration() > 0) App.timeline.fitAll();
  };

  /* Yükleme sırasında düzenleme kaydın üzerine yazmasın */
  const locked = async task => {
    App.player.pause();
    document.body.inert = true;
    try { await task(); }
    finally { document.body.inert = false; }
  };

  const init = () => locked(async () => {
    try {
      index = await db.get('kv', 'index') || [];
      await migrateOld();
      const current = await db.get('kv', 'current');
      const id = index.some(p => p.id === current) ? current : index[0]?.id;
      const project = id && await db.get('kv', key(id));
      await show(project || state.newProject());
    } catch (err) {
      console.warn(err);
      toast('Kayıtlı projeler okunamadı; tarayıcı depolaması kapalı olabilir.', true);
      state.load(null);
    }
  });

  const switchTo = id => locked(async () => {
    await state.flush();
    const project = await db.get('kv', key(id));
    if (!project) return toast('Proje bulunamadı.', true);
    await show(project);
  });

  const create = () => locked(async () => {
    await state.flush();
    const project = state.newProject();
    let n = 1;
    while (index.some(p => p.name === project.name)) project.name = `Adsız proje ${++n}`;
    await show(project);
  });

  const duplicate = async id => {
    await state.flush();
    const source = await db.get('kv', key(id));
    const copy = { ...source, id: uid('proj'), name: `${source.name} (kopya)` };
    await App.media.shareWith(id, copy.id);
    const current = S.project;
    await save(copy);
    await save(current);
  };

  const remove = async id => {
    const wasCurrent = id === S.project.id;
    if (wasCurrent) await state.flush();
    await App.media.dropProject(id);
    await db.delete('kv', key(id));
    index = index.filter(p => p.id !== id);
    await db.put('kv', index, 'index');
    if (!wasCurrent) return;
    await locked(async () => {
      const next = index[0] && await db.get('kv', key(index[0].id));
      await show(next || state.newProject());
    });
  };

  const open = async () => {
    await state.flush();
    const list = h('div', { class: 'project-list' });
    const m = modal(
      h('h2', {}, 'Projeler'),
      h('button', { class: 'btn primary', onclick: async () => { m.close(); await create(); } }, '+ Yeni proje'),
      list,
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => m.close() }, 'Kapat')));
    const render = () => list.replaceChildren(...index.slice().sort((a, b) => b.updated - a.updated).map(p => {
      const current = p.id === S.project.id;
      return h('div', { class: 'project-row' + (current ? ' current' : '') },
        h('div', { class: 'info' },
          h('b', {}, p.name),
          h('span', { class: 'muted' }, `${fmtTime(p.duration).slice(0, 5)} · ${new Date(p.updated).toLocaleString('tr', { dateStyle: 'medium', timeStyle: 'short' })}`)),
        h('button', { class: 'btn', disabled: current, onclick: async () => { m.close(); await switchTo(p.id); } }, current ? 'Açık' : 'Aç'),
        h('button', { class: 'btn', onclick: async () => { await duplicate(p.id); render(); } }, 'Kopyala'),
        h('button', {
          class: 'btn ghost',
          onclick: async () => {
            if (!await confirmBox('Proje silinsin mi?', `"${p.name}" ve yalnızca bu projede kullanılan medya silinecek. Bilgisayarındaki asıl dosyalar etkilenmez.`, 'Sil')) return;
            await remove(p.id);
            render();
          }
        }, 'Sil'));
    }));
    render();
  };

  return { init, save, open, create, switchTo, duplicate, remove };
})();
