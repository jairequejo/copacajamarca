import { escapeHTML as e } from './panel-model.js?v=2';
import { draw, drawProblem } from './sorteo.js?v=1';

const SQL_FILE = '../supabase/migrations/20261230000100_campeonatos_admin.sql';
const SQL_EDITOR = 'https://supabase.com/dashboard/project/uzyqpruqiqubwnqttnwf/sql/new';
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const notInstalled = error => ['PGRST202', '42883'].includes(error?.code);

export function initCampeonatos(client, say, { onChange = () => {} } = {}) {
  const root = document.getElementById('camp-root'), teamsRoot = document.getElementById('equipos-root');
  let torneos = [], equipos = [], detalle = null, abierto = null, categoria = '', nuevas = new Set();
  let sorteo = null, opciones = { groups: 1, twoLegs: false }, busqueda = '', ocupado = false, pedido = 0;

  async function rpc(name, args) {
    const { data, error } = await client.rpc(name, args);
    if (error) throw error;
    return data;
  }
  const crest = team => team?.logo_url
    ? `<img class="camp-crest" src="${e(team.logo_url)}" alt="" loading="lazy">`
    : `<span class="camp-crest camp-crest-empty" aria-hidden="true">${e((team?.nombre || '?').slice(0, 1))}</span>`;
  const teamById = id => equipos.find(t => t.id === id) || detalle?.inscripciones.find(i => i.equipo_id === id) || { nombre: '?' };

  /* Evita dobles clics y muestra siempre el motivo de un fallo. */
  async function run(button, task) {
    if (ocupado) return false;
    ocupado = true;
    if (button) button.disabled = true;
    try { await task(); return true; }
    catch (error) {
      say(notInstalled(error) ? 'Falta activar la gestión de campeonatos. Mira las instrucciones en Campeonatos.' : (error.message || 'No se pudo guardar. Reintenta.'), true);
      return false;
    }
    finally { ocupado = false; if (button?.isConnected) button.disabled = false; }
  }

  function dialog(title, body, submitText, onSubmit) {
    const d = document.createElement('dialog');
    d.className = 'panel-dialog';
    d.setAttribute('aria-label', title);
    d.innerHTML = `<div class="panel-dialog-head"><h2>${e(title)}</h2><button type="button" data-close aria-label="Cerrar">×</button></div><form>${body}<p class="panel-form-message" role="alert"></p><button type="submit" class="panel-primary">${e(submitText)}</button></form>`;
    document.body.append(d);
    d.querySelector('[data-close]').addEventListener('click', () => d.close());
    d.addEventListener('close', () => d.remove(), { once: true });
    d.querySelector('form').addEventListener('submit', async event => {
      event.preventDefault();
      const button = d.querySelector('[type=submit]'), message = d.querySelector('[role=alert]');
      if (button.disabled) return;
      button.disabled = true;
      message.textContent = '';
      try { await onSubmit(new FormData(event.target), d); d.close(); }
      catch (error) { message.textContent = error.message || 'No se pudo guardar. Reintenta.'; button.disabled = false; }
    });
    d.showModal();
    return d;
  }
  const confirmar = (title, text, action, task) => dialog(title, `<p class="dialog-description">${e(text)}</p>`, action, task);

  // ─── Lista de campeonatos ───────────────────────────────
  function showSetup() {
    root.innerHTML = `<div class="camp-setup"><h2>Falta un paso para gestionar campeonatos</h2>
      <p>Hay que activar esta función una sola vez en Supabase. No borra equipos, partidos ni resultados.</p>
      <ol><li>Pulsa <b>Copiar código</b>.</li><li>Pulsa <b>Abrir Supabase</b>, pega el código y pulsa <b>Run</b>.</li><li>Vuelve aquí y pulsa <b>Ya lo activé</b>.</li></ol>
      <div class="camp-actions"><button type="button" class="panel-primary" data-act="copy-sql">Copiar código</button><a class="panel-secondary" href="${SQL_EDITOR}" target="_blank" rel="noopener noreferrer">Abrir Supabase</a><button type="button" class="panel-secondary" data-act="reload">Ya lo activé</button></div></div>`;
  }
  const state = t => t.finalizado_at ? '<span class="camp-badge is-done">Finalizado</span>' : t.partidos ? '<span class="camp-badge is-on">En curso</span>' : '<span class="camp-badge">En preparación</span>';
  function renderList() {
    root.innerHTML = `<div class="camp-top"><p class="panel-description">La web muestra un campeonato a la vez. Prepara el siguiente con calma y muéstralo cuando esté listo.</p><button type="button" class="panel-primary" data-act="new">Crear campeonato</button></div>
      <div class="camp-list">${torneos.map(t => `<article class="camp-card${t.activo ? ' is-active' : ''}">
        <div class="camp-badges">${t.activo ? '<span class="camp-badge is-web">Se ve en la web</span>' : '<span class="camp-badge">Oculto</span>'}${state(t)}</div>
        <h2>${e(t.nombre)}</h2>
        <p>${plural(t.equipos, 'equipo', 'equipos')} · ${plural(t.categorias, 'categoría', 'categorías')} · ${plural(t.partidos, 'partido', 'partidos')}${t.pendientes ? ` (${t.pendientes} por jugar o aprobar)` : ''}</p>
        <div class="camp-actions"><button type="button" class="panel-primary" data-act="open" data-id="${e(t.id)}">Equipos y sorteo</button><button type="button" class="panel-secondary" data-act="edit" data-id="${e(t.id)}">Editar nombre</button>
        ${t.activo ? '' : `<button type="button" class="panel-secondary" data-act="activate" data-id="${e(t.id)}">Mostrar en la web</button>`}
        <button type="button" class="panel-secondary" data-act="finish" data-id="${e(t.id)}">${t.finalizado_at ? 'Reabrir' : 'Marcar finalizado'}</button>
        ${!t.activo && !t.partidos ? `<button type="button" class="camp-danger" data-act="delete" data-id="${e(t.id)}">Eliminar</button>` : ''}</div></article>`).join('')}</div>`;
  }
  async function loadList() {
    torneos = await rpc('admin_torneos');
  }
  async function loadTeams() {
    const { data, error } = await client.from('equipos').select('id,nombre,logo_url').order('nombre');
    if (error) throw error;
    equipos = data;
  }
  async function openList() {
    const current = ++pedido;
    abierto = null; sorteo = null;
    root.innerHTML = '<p class="panel-description" role="status">Cargando campeonatos…</p>';
    try {
      await Promise.all([loadList(), loadTeams()]);
      if (current === pedido) renderList();
    } catch (error) {
      if (current !== pedido) return;
      if (notInstalled(error)) showSetup();
      else root.innerHTML = `<div class="camp-setup"><h2>No se pudieron cargar los campeonatos</h2><p>${e(error.message)}</p><button type="button" class="panel-primary" data-act="reload">Reintentar</button></div>`;
    }
  }
  function editTournament(t) {
    const year = new Date().getFullYear() + (new Date().getMonth() > 9 ? 1 : 0);
    dialog(t ? 'Editar campeonato' : 'Crear campeonato', `
      <label>Nombre<input name="nombre" required minlength="3" maxlength="80" placeholder="Copa Cajamarca Apertura ${year}" value="${e(t?.nombre || '')}"></label>
      <label>Etapa<input name="etapa" required minlength="3" maxlength="40" list="etapas" placeholder="Apertura" value="${e(t?.etapa || '')}"></label><datalist id="etapas"><option>Apertura</option><option>Clausura</option><option>Regional</option></datalist>
      <label>Año<input name="temporada" type="number" required min="2000" max="2100" value="${e(t?.temporada || year)}"></label>
      <p class="dialog-description">${t ? 'La etapa y el año aparecen en los banners de eliminatorias.' : 'Se crea oculto. La web no cambia hasta que elijas mostrarlo.'}</p>`,
    t ? 'Guardar cambios' : 'Crear campeonato', async data => {
      const id = await rpc('admin_guardar_torneo', { p_id: t?.id || null, p_nombre: data.get('nombre'), p_etapa: data.get('etapa'), p_temporada: Number(data.get('temporada')) });
      await loadList();
      if (t) { renderList(); say('Campeonato actualizado.'); }
      else { say('Campeonato creado. Ahora agrega sus equipos.'); await openDetail(id); }
      if (t?.activo) onChange();
    });
  }

  // ─── Detalle: categorías, equipos y sorteo ──────────────
  async function openDetail(id) {
    const current = ++pedido;
    abierto = id; sorteo = null; nuevas = new Set(); categoria = ''; busqueda = '';
    root.innerHTML = '<p class="panel-description" role="status">Cargando campeonato…</p>';
    try {
      const data = await rpc('admin_torneo_detalle', { p_torneo: id });
      if (current !== pedido) return;
      detalle = data;
      renderDetail();
    } catch (error) { if (current === pedido) { say(error.message, true); openList(); } }
  }
  async function reloadDetail() {
    detalle = await rpc('admin_torneo_detalle', { p_torneo: abierto });
    sorteo = null;
    await loadList();
    renderDetail();
    if (torneos.find(t => t.id === abierto)?.activo) onChange();
  }
  const categories = () => [...new Set([...detalle.inscripciones, ...detalle.partidos].map(r => String(r.categoria)).concat([...nuevas]))].sort();
  function renderDetail() {
    const t = torneos.find(x => x.id === abierto);
    if (!t) return openList();
    const cats = categories();
    if (!cats.includes(categoria)) categoria = cats[0] || '';
    root.innerHTML = `<button type="button" class="camp-back" data-act="back">← Todos los campeonatos</button>
      <header class="camp-detail-head"><div><div class="camp-badges">${t.activo ? '<span class="camp-badge is-web">Se ve en la web</span>' : '<span class="camp-badge">Oculto</span>'}${state(t)}</div><h2>${e(t.nombre)}</h2></div></header>
      ${t.finalizado_at ? '<p class="camp-note">Este campeonato está finalizado. Para cambiar equipos o sorteos, reábrelo desde la lista.</p>' : ''}
      <div class="camp-cats" role="group" aria-label="Categorías">${cats.map(c => `<button type="button" data-act="cat" data-cat="${e(c)}" aria-pressed="${c === categoria}">${e(c)}</button>`).join('')}${t.finalizado_at ? '' : '<button type="button" class="camp-cat-new" data-act="new-cat">+ Categoría</button>'}</div>
      ${categoria ? renderCategory(t) : '<div class="panel-empty"><h3>Empieza por una categoría</h3><p>Pulsa «+ Categoría» y escribe el año, por ejemplo 2015.</p></div>'}`;
  }
  function renderCategory(t) {
    const rows = detalle.inscripciones.filter(i => String(i.categoria) === categoria);
    const games = detalle.partidos.filter(p => String(p.categoria) === categoria);
    const played = games.some(p => p.estado !== 'PROGRAMADO') || detalle.eliminatorias.map(String).includes(categoria);
    const locked = Boolean(t.finalizado_at);
    const editable = !locked && !games.length;
    const teams = `<section class="camp-panel"><div class="camp-panel-head"><h3>1. Equipos <small>${rows.length}</small></h3>${editable ? '<button type="button" class="panel-primary" data-act="add-teams">Agregar equipos</button>' : ''}</div>
      ${rows.length ? `<ul class="camp-teams">${rows.map(i => `<li>${crest(i)}<span>${e(i.nombre)}</span>${editable ? `<button type="button" data-act="remove-team" data-id="${e(i.id)}" aria-label="Quitar a ${e(i.nombre)}">Quitar</button>` : ''}</li>`).join('')}</ul>` : '<p class="camp-hint">Todavía no hay equipos inscritos en esta categoría.</p>'}</section>`;
    let body;
    if (games.length) body = `${renderGames(rows.map(i => ({ ...i, id: i.equipo_id })), games.map(p => ({ ...p, score: p.goles_local != null && p.estado !== 'PROGRAMADO' ? `${p.goles_local} - ${p.goles_visitante}` : 'vs' })))}
      ${played ? '<p class="camp-hint">Ya hay partidos jugados, por eso el sorteo quedó cerrado.</p>' : locked ? '' : '<div class="camp-actions"><button type="button" class="panel-secondary" data-act="undo-draw">Quitar sorteo</button></div><p class="camp-hint">Para cambiar equipos o repetir el sorteo, primero quítalo. Las fechas se ponen en Programación.</p>'}`;
    else if (locked) body = '<p class="camp-hint">No se sorteó esta categoría.</p>';
    else {
      const problem = drawProblem(rows.length, opciones.groups);
      body = `<div class="camp-options"><fieldset><legend>Formato</legend><label><input type="radio" name="groups" value="1" ${opciones.groups === 1 ? 'checked' : ''}> Una sola tabla</label><label><input type="radio" name="groups" value="2" ${opciones.groups === 2 ? 'checked' : ''}> Dos grupos (A y B)</label></fieldset>
        <fieldset><legend>Partidos</legend><label><input type="radio" name="legs" value="1" ${opciones.twoLegs ? '' : 'checked'}> Solo ida</label><label><input type="radio" name="legs" value="2" ${opciones.twoLegs ? 'checked' : ''}> Ida y vuelta</label></fieldset></div>
        ${problem ? `<p class="camp-hint">${e(problem)}</p>` : rows.length < 4 ? '<p class="camp-hint">Con menos de 4 equipos no habrá semifinales automáticas.</p>' : ''}
        <div class="camp-actions"><button type="button" class="${sorteo ? 'panel-secondary' : 'camp-draw'}" data-act="draw" ${problem ? 'disabled' : ''}>${sorteo ? 'Volver a sortear' : 'Sortear'}</button></div>
        ${sorteo ? `<div class="camp-result">${renderGames(sorteo.groups.flatMap(g => g.teams.map(id => ({ ...teamById(id), id, grupo: g.name }))), sorteo.matches.map(m => ({ jornada: m.jornada, grupo: m.grupo, local: teamById(m.local).nombre, visitante: teamById(m.visitante).nombre, score: 'vs' })), true)}
          <div class="camp-save"><p>Todavía no se guardó. Si estás conforme, guarda para crear ${plural(sorteo.matches.length, 'partido', 'partidos')}.</p><button type="button" class="panel-primary" data-act="save-draw">Guardar sorteo</button></div></div>` : ''}`;
    }
    return `<div class="camp-columns">${teams}<section class="camp-panel"><div class="camp-panel-head"><h3>2. Sorteo <small>Categoría ${e(categoria)}</small></h3></div>${body}</section></div>`;
  }
  function renderGames(teams, games, reveal = false) {
    const names = [...new Set(teams.map(t => t.grupo || ''))].sort();
    let order = 0;
    const groups = names.length > 1 || names[0] || reveal ? `<div class="camp-groups${reveal ? ' is-reveal' : ''}">${names.map(g => `<div><h4>${g ? `Grupo ${e(g)}` : 'Orden del sorteo'}</h4><ol>${teams.filter(t => (t.grupo || '') === g).map(t => `<li style="--i:${order++}">${crest(t)}${e(t.nombre)}</li>`).join('')}</ol></div>`).join('')}</div>` : '';
    const rounds = [...new Set(games.map(p => p.jornada))].sort((a, b) => a - b);
    return groups + rounds.map((r, i) => `<details class="camp-round" ${i ? '' : 'open'}><summary>Jornada ${e(r ?? 'sin número')} <small>${plural(games.filter(p => p.jornada === r).length, 'partido', 'partidos')}</small></summary><ul>${games.filter(p => p.jornada === r).map(p => `<li><span>${e(p.local || 'Descanso')}</span><b>${e(p.score)}</b><span>${e(p.visitante || 'Descanso')}</span></li>`).join('')}</ul></details>`).join('');
  }
  function addTeamsDialog() {
    const used = new Set(detalle.inscripciones.filter(i => String(i.categoria) === categoria).map(i => i.equipo_id));
    const free = equipos.filter(t => !used.has(t.id));
    const cat = categoria;
    const d = dialog(`Agregar equipos a ${cat}`, `<label>Buscar equipo<input type="search" data-find placeholder="Nombre del equipo" autocomplete="off"></label>
      <div class="camp-pick">${free.map(t => `<label data-name="${e(t.nombre.toLowerCase())}"><input type="checkbox" name="equipo" value="${e(t.id)}">${crest(t)}<span>${e(t.nombre)}</span></label>`).join('') || '<p class="camp-hint">Todos los equipos ya están inscritos.</p>'}</div>
      <label>¿No está en la lista? Escribe el equipo nuevo<input name="nuevo" maxlength="60" placeholder="Nombre del equipo nuevo" autocomplete="off"></label>`, 'Agregar', async data => {
      const ids = data.getAll('equipo'), name = String(data.get('nuevo') || '').trim();
      if (!ids.length && !name) throw new Error('Marca al menos un equipo o escribe uno nuevo.');
      if (name) {
        ids.push(await rpc('admin_guardar_equipo', { p_id: null, p_nombre: name, p_logo_url: null }));
        await loadTeams();
      }
      const total = await rpc('admin_inscribir_equipos', { p_torneo: abierto, p_categoria: cat, p_equipos: ids });
      nuevas.delete(cat);
      await reloadDetail();
      say(`${plural(total, 'equipo agregado', 'equipos agregados')}.`);
    });
    d.querySelector('[data-find]').addEventListener('input', event => {
      const term = event.target.value.trim().toLowerCase();
      d.querySelectorAll('.camp-pick label').forEach(label => { label.hidden = !label.dataset.name.includes(term); });
    });
  }

  root.addEventListener('change', event => {
    if (event.target.name === 'groups') opciones.groups = Number(event.target.value);
    else if (event.target.name === 'legs') opciones.twoLegs = event.target.value === '2';
    else return;
    const { name, value } = event.target;
    sorteo = null;
    renderDetail();
    root.querySelector(`input[name="${name}"][value="${value}"]`)?.focus();
  });
  root.addEventListener('click', event => {
    const button = event.target.closest('[data-act]');
    if (!button || button.disabled) return;
    const t = torneos.find(x => x.id === button.dataset.id);
    const actions = {
      reload: openList, back: openList,
      'copy-sql': () => run(button, async () => {
        const response = await fetch(SQL_FILE, { cache: 'no-store' });
        if (!response.ok) throw new Error('No se pudo leer el código. Recarga la página.');
        await navigator.clipboard.writeText(await response.text());
        say('Código copiado. Pégalo en Supabase y pulsa Run.');
      }),
      new: () => editTournament(null), edit: () => editTournament(t), open: () => openDetail(t.id),
      activate: () => confirmar('Mostrar en la web', `La web, las mesas y las fichas pasarán a mostrar «${t.nombre}». ${t.partidos ? '' : 'Aún no tiene partidos, así que Fixture y Posiciones se verán vacíos. '}El campeonato anterior se conserva y puedes volver a mostrarlo.`, 'Mostrar en la web', async () => {
        await rpc('admin_activar_torneo', { p_torneo: t.id });
        await loadList(); renderList(); onChange(); say(`La web ahora muestra ${t.nombre}.`);
      }),
      finish: () => t.finalizado_at
        ? run(button, async () => { await rpc('admin_finalizar_torneo', { p_torneo: t.id, p_finalizado: false }); await loadList(); renderList(); onChange(); say('Campeonato reabierto.'); })
        : confirmar('Marcar como finalizado', `«${t.nombre}» quedará cerrado para nuevos equipos y sorteos. ${t.pendientes ? `Ojo: tiene ${plural(t.pendientes, 'partido', 'partidos')} sin resultado oficial. ` : ''}${t.activo ? 'La web seguirá mostrando sus resultados y campeones. ' : ''}Puedes reabrirlo cuando quieras.`, 'Marcar finalizado', async () => {
          await rpc('admin_finalizar_torneo', { p_torneo: t.id, p_finalizado: true });
          await loadList(); renderList(); onChange(); say('Campeonato finalizado.');
        }),
      delete: () => confirmar('Eliminar campeonato', `Se eliminará «${t.nombre}» y su lista de inscritos. No tiene partidos. Esto no se puede deshacer.`, 'Eliminar', async () => {
        await rpc('admin_eliminar_torneo', { p_torneo: t.id }); await loadList(); renderList(); say('Campeonato eliminado.');
      }),
      cat: () => { categoria = button.dataset.cat; sorteo = null; renderDetail(); root.querySelector('.camp-cats [aria-pressed=true]')?.focus(); },
      'new-cat': () => dialog('Agregar categoría', '<label>Año de la categoría<input name="cat" required maxlength="20" inputmode="numeric" placeholder="2015"></label>', 'Continuar', async data => {
        const value = String(data.get('cat')).trim();
        if (!value) throw new Error('Escribe la categoría.');
        nuevas.add(value); categoria = value; sorteo = null; renderDetail();
      }),
      'add-teams': addTeamsDialog,
      'remove-team': () => run(button, async () => {
        nuevas.add(categoria);
        await rpc('admin_retirar_equipo', { p_inscripcion: button.dataset.id });
        await reloadDetail(); say('Equipo retirado de la categoría.');
      }),
      draw: () => {
        try {
          sorteo = draw(detalle.inscripciones.filter(i => String(i.categoria) === categoria).map(i => i.equipo_id), opciones);
          renderDetail();
          root.querySelector('.camp-result')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        } catch (error) { say(error.message, true); }
      },
      'save-draw': () => run(button, async () => {
        const total = await rpc('admin_guardar_sorteo', { p_torneo: abierto, p_categoria: categoria,
          p_grupos: sorteo.groups.flatMap(g => g.teams.map(equipo_id => ({ equipo_id, grupo: g.name }))),
          p_partidos: sorteo.matches.map(({ local, visitante, jornada }) => ({ local, visitante, jornada })), p_reemplazar: false });
        await reloadDetail(); say(`Sorteo guardado: ${plural(total, 'partido creado', 'partidos creados')}.`);
      }),
      'undo-draw': () => confirmar('Quitar sorteo', `Se quitarán los partidos programados de la categoría ${categoria}, con sus fechas y canchas. Los equipos siguen inscritos.`, 'Quitar sorteo', async () => {
        await rpc('admin_guardar_sorteo', { p_torneo: abierto, p_categoria: categoria, p_partidos: [], p_reemplazar: true,
          p_grupos: detalle.inscripciones.filter(i => String(i.categoria) === categoria).map(i => ({ equipo_id: i.equipo_id, grupo: null })) });
        await reloadDetail(); say('Sorteo retirado.');
      }),
    };
    actions[button.dataset.act]?.();
  });

  // ─── Equipos ────────────────────────────────────────────
  function renderTeams() {
    const term = busqueda.toLowerCase();
    const list = equipos.filter(t => t.nombre.toLowerCase().includes(term));
    teamsRoot.querySelector('.camp-team-grid').innerHTML = list.map(t => `<button type="button" data-team="${e(t.id)}">${crest(t)}<strong>${e(t.nombre)}</strong><span>${t.logo_url ? 'Editar' : 'Falta el escudo'}</span></button>`).join('') || '<p class="camp-hint">No hay equipos con ese nombre.</p>';
    teamsRoot.querySelector('[data-total]').textContent = plural(list.length, 'equipo', 'equipos');
  }
  async function openTeams() {
    busqueda = '';
    teamsRoot.innerHTML = '<div class="camp-top"><label class="camp-search">Buscar equipo<input type="search" placeholder="Nombre del equipo" autocomplete="off"></label><button type="button" class="panel-primary" data-new-team>Agregar equipo</button></div><p class="panel-description" data-total role="status">Cargando equipos…</p><div class="camp-team-grid"></div>';
    try { await loadTeams(); renderTeams(); }
    catch (error) { teamsRoot.querySelector('[data-total]').textContent = `No se pudieron cargar los equipos: ${error.message}`; }
  }
  /* Reduce el escudo a 400 px para que la web cargue rápido. */
  async function prepareCrest(file) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('El escudo debe ser una imagen PNG, JPG o WEBP.');
    if (file.size > 8e6) throw new Error('La imagen pesa más de 8 MB. Usa una más pequeña.');
    const image = await createImageBitmap(file).catch(() => { throw new Error('No se pudo leer la imagen. Prueba con otra.'); });
    const scale = Math.min(1, 400 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', .9));
    if (!blob) throw new Error('No se pudo preparar la imagen. Prueba con otra.');
    return blob;
  }
  function editTeam(team) {
    dialog(team ? 'Editar equipo' : 'Agregar equipo', `${team ? `<div class="camp-team-preview">${crest(team)}</div>` : ''}
      <label>Nombre<input name="nombre" required minlength="2" maxlength="60" value="${e(team?.nombre || '')}" autocomplete="off"></label>
      <label>Escudo ${team?.logo_url ? '(solo si quieres cambiarlo)' : '(opcional)'}<input name="escudo" type="file" accept="image/png,image/jpeg,image/webp"></label>`, team ? 'Guardar cambios' : 'Agregar equipo', async data => {
      try {
        const id = await rpc('admin_guardar_equipo', { p_id: team?.id || null, p_nombre: data.get('nombre'), p_logo_url: null });
        const file = data.get('escudo');
        if (file?.size) {
          let failure;
          try {
            const blob = await prepareCrest(file), path = `${id}-${Date.now()}.webp`;
            const { error } = await client.storage.from('equipos').upload(path, blob, { contentType: 'image/webp', cacheControl: '31536000' });
            if (error) throw error;
            await rpc('admin_guardar_equipo', { p_id: id, p_nombre: data.get('nombre'), p_logo_url: client.storage.from('equipos').getPublicUrl(path).data.publicUrl });
          } catch (error) { failure = error; }
          if (failure) { await loadTeams(); renderTeams(); onChange(); say(`El equipo se guardó, pero no el escudo: ${failure.message}`, true); return; }
        }
      } catch (error) {
        if (notInstalled(error)) throw new Error('Falta activar la gestión de campeonatos. Abre Campeonatos y sigue las instrucciones.');
        throw error;
      }
      await loadTeams(); renderTeams(); onChange(); say(team ? 'Equipo actualizado.' : 'Equipo agregado.');
    });
  }
  teamsRoot.addEventListener('input', event => { if (event.target.type === 'search') { busqueda = event.target.value.trim(); renderTeams(); } });
  teamsRoot.addEventListener('click', event => {
    if (event.target.closest('[data-new-team]')) return editTeam(null);
    const button = event.target.closest('[data-team]');
    if (button) editTeam(equipos.find(t => t.id === button.dataset.team));
  });

  document.querySelector('[data-target="tab-campeonatos"]').addEventListener('click', openList);
  document.querySelector('[data-target="tab-equipos"]').addEventListener('click', openTeams);
  return { openList, openTeams };
}
