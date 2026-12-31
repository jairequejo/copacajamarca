import { supabase } from '../assets/js/supabase.js';
import { loadMesaMatches, saveMesaMatch, mesaError } from './mesa-data.js?v=3';

document.addEventListener('DOMContentLoaded', () => {
  const loginView = document.getElementById('login-view');
  const dashboardView = document.getElementById('dashboard');
  const btnLogin = document.getElementById('btn-login');
  const partidosList = document.getElementById('partidos-list');
  const toast = document.getElementById('toast');

  // Sanitizador XSS mínimo
  const safe = s => String(s ?? '').replace(/[<>"'&]/g, c =>
    ({'<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','&':'&amp;'}[c]));

  function showToast(msg, error = false) {
    toast.textContent = msg;
    toast.classList.toggle('error', error);
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 3000);
  }

  async function isMesaUser(user) {
    const { data, error } = await supabase.rpc('es_mesa_control');
    if (!error) return data === true;
    if (error.code === 'PGRST202') return /mesa/i.test(user.email || '');
    throw error;
  }

  // Verificamos si ya hay sesión activa
  const checkSession = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (session) {
      if (await isMesaUser(session.user)) {
        loginView.style.display = 'none';
        dashboardView.style.display = 'block';
        cargarPartidos();
      } else {
        showToast('Acceso denegado. No eres personal de Mesa.', true);
        await supabase.auth.signOut();
      }
    }
  };
  checkSession().catch(error => showToast(mesaError(error), true));

  // --- LOGIN CON SUPABASE AUTH REAL ---
  document.getElementById('form-login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('email-input').value.trim();
    const password = document.getElementById('pass-input').value;

    if (!email || !password) {
      showToast('Ingresa correo y contraseña', true);
      return;
    }

    btnLogin.innerText = "Autenticando...";
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });

    if (error) {
      showToast('Credenciales incorrectas', true);
      btnLogin.innerText = "Ingresar";
    } else {
      if (await isMesaUser(data.user)) {
        btnLogin.innerText = '¡Entrando!';
        setTimeout(() => {
          loginView.style.display = 'none';
          dashboardView.style.display = 'block';
          cargarPartidos();
        }, 800);
      } else {
        showToast('Acceso denegado. No eres personal de Mesa.', true);
        await supabase.auth.signOut();
        btnLogin.innerText = "Ingresar";
      }
    }
  });

  document.getElementById('btn-logout').addEventListener('click', async () => {
    await supabase.auth.signOut();
    location.reload();
  });

  // --- CARGAR PARTIDOS ---
  let allPartidosData = [];
  let loadingMatches = false;
  const pendingMatches = new Set();
  const drafts = new Map();
  partidosList.addEventListener('input', event => {
    const control = event.target;
    const key = control.closest('.partido-card')?.dataset.id;
    if (key && control.id) drafts.set(control.id, { key, value:control.value });
  });
  const findMatch = key => allPartidosData.find(match => match.key === key);
  const notice = document.getElementById('mesa-status');

  async function cargarPartidos(background = false) {
    if (loadingMatches || pendingMatches.size) return;
    loadingMatches = true;
    document.getElementById('btn-refresh-mesa').disabled = true;
    if (!allPartidosData.length && background !== true) partidosList.textContent = 'Cargando partidos…';
    try {
      const { matches, warning } = await loadMesaMatches(supabase);
      if (pendingMatches.size) return;
      const unchanged = JSON.stringify(matches) === JSON.stringify(allPartidosData);
      allPartidosData = matches;
      notice.textContent = warning;
      notice.hidden = !warning;
      if (background === true && unchanged) return;
      construirFiltros(matches);
      aplicarFiltros();
    } catch (error) {
      notice.textContent = mesaError(error);
      notice.hidden = false;
      if (!allPartidosData.length) partidosList.textContent = 'No se pudieron cargar los partidos. Pulsa Actualizar para reintentar.';
    } finally {
      loadingMatches = false;
      document.getElementById('btn-refresh-mesa').disabled = false;
    }
  }
  document.getElementById('btn-refresh-mesa').addEventListener('click', cargarPartidos);
  function refreshVisibleMesa() {
    if (document.visibilityState === 'hidden' || dashboardView.style.display !== 'block') return;
    cargarPartidos(true);
  }
  setInterval(refreshVisibleMesa, 30000);
  window.addEventListener('focus', refreshVisibleMesa);
  window.addEventListener('online', refreshVisibleMesa);
  document.addEventListener('visibilitychange', refreshVisibleMesa);

  function construirFiltros(data) {
    const filterContainer = document.getElementById('filters-container');
    const selDia = document.getElementById('filter-dia');
    const selLugar = document.getElementById('filter-lugar');
    const selCat = document.getElementById('filter-cat');
    if(!filterContainer) return;

    filterContainer.style.display = 'grid';

    const dias = new Set();
    const lugares = new Set();
    const cats = new Set();

    data.forEach(p => {
      if(p.fecha_hora) {
        const d = new Date(p.fecha_hora);
        const dayStr = d.toLocaleDateString('es-PE', { weekday:'long', day:'numeric', month:'long', timeZone:'America/Lima' });
        dias.add(dayStr);
      }
      if(p.lugar) lugares.add(p.lugar);
      if(p.categoria) cats.add(p.categoria);
    });

    const prevDia = selDia.value;
    const prevLugar = selLugar.value;
    const prevCat = selCat.value;

    selDia.innerHTML = '<option value="todos">Todos los días</option>';
    selLugar.innerHTML = '<option value="todos">Todos los lugares</option>';
    selCat.innerHTML = '<option value="todos">Categorías</option>';

    [...dias].forEach(d => selDia.insertAdjacentHTML('beforeend', `<option value="${d}">${d.charAt(0).toUpperCase() + d.slice(1)}</option>`));
    [...lugares].forEach(l => selLugar.insertAdjacentHTML('beforeend', `<option value="${safe(l)}">${safe(l)}</option>`));
    [...cats].forEach(c => selCat.insertAdjacentHTML('beforeend', `<option value="${safe(c)}">${safe(c)}</option>`));

    if (prevDia && [...dias].includes(prevDia)) selDia.value = prevDia;
    if (prevLugar && [...lugares].includes(prevLugar)) selLugar.value = prevLugar;
    if (prevCat && [...cats].includes(prevCat)) selCat.value = prevCat;

    selDia.onchange = aplicarFiltros;
    selLugar.onchange = aplicarFiltros;
    selCat.onchange = aplicarFiltros;
    const selEstado = document.getElementById('filter-estado');
    if (selEstado) selEstado.onchange = aplicarFiltros;
  }

  function aplicarFiltros() {
    const diaVal = document.getElementById('filter-dia')?.value || 'todos';
    const lugarVal = document.getElementById('filter-lugar')?.value || 'todos';
    const catVal = document.getElementById('filter-cat')?.value || 'todos';
    const estadoVal = document.getElementById('filter-estado')?.value || 'todos';

    const filtrados = allPartidosData.filter(p => {
      let matchDia = true;
      if(diaVal !== 'todos' && p.fecha_hora) {
        const d = new Date(p.fecha_hora);
        const pDia = d.toLocaleDateString('es-PE', { weekday:'long', day:'numeric', month:'long', timeZone:'America/Lima' });
        if(pDia !== diaVal) matchDia = false;
      } else if (diaVal !== 'todos' && !p.fecha_hora) {
        matchDia = false;
      }

      let matchLugar = true;
      if(lugarVal !== 'todos' && p.lugar !== lugarVal) matchLugar = false;

      let matchCat = true;
      if(catVal !== 'todos' && String(p.categoria) !== catVal) matchCat = false;

      let matchEstado = true;
      if (estadoVal !== 'todos') {
        if (estadoVal === 'FINALIZADOS' && (p.estado !== 'EN_REVISION' && p.estado !== 'OFICIAL')) matchEstado = false;
        if (estadoVal !== 'FINALIZADOS' && p.estado !== estadoVal) matchEstado = false;
      }

      return matchDia && matchLugar && matchCat && matchEstado;
    });

    renderizarPartidos(filtrados);
  }

  const ESTADOS = { PROGRAMADO:['Pendiente',''], EN_VIVO:['En vivo','vivo'], EN_REVISION:['En revisión','revision'], OFICIAL:['Oficial',''] };

  function renderizarPartidos(partidos) {
    const currentScrollY = window.scrollY;
    
    // Antifragile: fijar la altura actual para evitar el salto brusco (scroll jump)
    const currentHeight = partidosList.offsetHeight;
    partidosList.style.minHeight = currentHeight + 'px';
    
    partidosList.innerHTML = '';
    
    const resumenTbody = document.getElementById('resumen-tbody');
    if (resumenTbody) resumenTbody.innerHTML = '';
    
    const mainFragment = document.createDocumentFragment();
    const resumenFragment = document.createDocumentFragment();
    partidos.forEach(p => {
      // Parse hora
      let horaTexto = "Sin hora";
      if (p.fecha_hora) {
        const d = new Date(p.fecha_hora);
        horaTexto = d.toLocaleString('es-PE', { weekday:'short', day:'numeric', month:'short', hour:'numeric', minute:'2-digit', hour12:true, timeZone:'America/Lima' });
      }

      const estadoUpper = (p.estado || '').toUpperCase();
      const isFinalizado = estadoUpper === 'EN_REVISION';
      const isOficial = estadoUpper === 'OFICIAL';
      const isLocked = isFinalizado || isOficial;
      const isProgramado = estadoUpper === 'PROGRAMADO';

      // Render '-' if programado, else use DB value or default to 0
      const gl = isProgramado ? '-' : (p.goles_local !== null ? p.goles_local : 0);
      const gv = isProgramado ? '-' : (p.goles_visitante !== null ? p.goles_visitante : 0);

      const card = document.createElement('div');
      card.className = 'partido-card';
      card.dataset.id = p.key;
      card.dataset.golesLocal = gl;
      card.dataset.golesVisita = gv;
      const local = safe(p.equipo_local?.nombre || 'Local');
      const visita = safe(p.equipo_visitante?.nombre || 'Visita');
      const [estadoTexto, estadoClase] = ESTADOS[estadoUpper] || [estadoUpper, ''];
      const detalle = [p.cancha, p.lugar, p.categoria && `Cat.\u00a0${p.categoria}`, p.fase_label].filter(Boolean).map(safe).join(' · ');
      const cabecera = `<div class="m-head"><p><b>${safe(horaTexto)}</b>${detalle}</p><span class="m-estado ${estadoClase}">${safe(estadoTexto)}</span></div>`;
      const fila = (nombre, id, team, goles) => `
        <div class="equipo-row">
          <div class="equipo-name">${nombre}</div>
          <div class="score-controls">
            <button type="button" class="btn-score minus" data-team="${team}" aria-label="Quitar un gol a ${nombre}">−</button>
            <div class="score-display" id="${id}-${p.key}">${goles}</div>
            <button type="button" class="btn-score plus" data-team="${team}" aria-label="Sumar un gol a ${nombre}">+</button>
          </div>
        </div>`;

      if (isLocked) {
        card.innerHTML = `${cabecera}
          <div class="m-marcador"><span>${local}</span><strong>${gl} - ${gv}</strong><span>${visita}</span></div>
          ${p.tipo_partido==='ELIMINATORIA'&&p.penales_local!=null?`<p class="m-penales">Penales: ${safe(p.penales_local)} - ${safe(p.penales_visitante)}</p>`:''}
          ${p.reclamo ? `<div class="m-reclamo"><strong>Reclamo:</strong> ${safe(p.reclamo)}</div>` : ''}
          ${isOficial ? '<p class="mesa-official-note">Resultado oficial. Las correcciones se solicitan al administrador.</p>' : ''}
          ${isFinalizado ? '<button type="button" class="btn btn-line" data-action="editar">Editar resultado o reclamo</button>' : ''}
        `;
      } else if (isProgramado) {
        card.innerHTML = `${cabecera}
          <div class="m-marcador"><span>${local}</span><strong class="vs">VS</strong><span>${visita}</span></div>
          <button type="button" class="btn btn-main" data-action="envivo">Iniciar partido</button>
        `;
      } else {
        const opcion = motivo => `<option value="${motivo}" ${p.reclamo?.includes(motivo) ? 'selected' : ''}>${motivo}</option>`;
        card.innerHTML = `${cabecera}
          ${fila(local, 'local', 'local', gl)}
          ${fila(visita, 'visita', 'visitante', gv)}
          ${p.tipo_partido==='ELIMINATORIA' ? `
            <fieldset class="mesa-penalties">
              <legend>Tanda de penales</legend>
              <p>Solo si el marcador está empatado. Guarda la tanda antes de salir.</p>
              <label>${local}<input class="field" id="pen-local-${p.key}" type="number" min="0" max="99" step="1" inputmode="numeric" value="${safe(p.penales_local??'')}" data-penalty-control aria-label="Penales local"></label>
              <label>${visita}<input class="field" id="pen-visita-${p.key}" type="number" min="0" max="99" step="1" inputmode="numeric" value="${safe(p.penales_visitante??'')}" data-penalty-control aria-label="Penales visitante"></label>
              <button type="button" class="btn btn-navy" data-action="penales" data-penalty-control>Guardar penales</button>
            </fieldset>
          ` : ''}
          <div id="caja-reclamo-${p.key}" class="caja-reclamo" style="display:${p.reclamo ? 'block' : 'none'}">
            <label>Motivo del reclamo
              <select class="field" id="tipo-reclamo-${p.key}">
                <option value="">Selecciona el motivo</option>
                ${['DNI Vencido','Niño sin DNI jugando','Niño de otra categoría','Otros'].map(opcion).join('')}
              </select>
            </label>
            <label>Detalle
              <input class="field" type="text" id="reclamo-${p.key}" placeholder="Explica el reclamo" maxlength="1000" value="${safe(p.reclamo ? p.reclamo.replace(/\[.*?\]\s*/, '') : '')}">
            </label>
          </div>
          <button type="button" class="btn btn-line btn-toggle-reclamo" style="display:${p.reclamo ? 'none' : 'block'}">Añadir reclamo</button>
          <button type="button" class="btn btn-main" data-action="finalizar">Finalizar partido</button>
          <button type="button" class="btn btn-quiet" data-action="envivo">Volver a pendiente</button>
        `;
      }
      syncPenaltyControls(card, p);
      const savePenalties = card.querySelector('[data-action="penales"]');
      savePenalties?.addEventListener('click', () => guardarPenales(p.key));
      mainFragment.appendChild(card);

      // Delegación de eventos — sin window.*
      const btnEnVivo = card.querySelector('[data-action="envivo"]');
      if (btnEnVivo) {
        btnEnVivo.addEventListener('click', () => marcarEnVivo(p.key, btnEnVivo, p.goles_local, p.goles_visitante));
      }
      
      const btnEditar = card.querySelector('[data-action="editar"]');
      if (btnEditar) btnEditar.addEventListener('click', () => editarPartido(p.key, btnEditar));
      
      const btnFinalizar = card.querySelector('[data-action="finalizar"]');
      if (btnFinalizar) btnFinalizar.addEventListener('click', () => finalizarPartido(p.key));

      const btnToggleReclamo = card.querySelector('.btn-toggle-reclamo');
      if (btnToggleReclamo) {
        btnToggleReclamo.addEventListener('click', () => {
          document.getElementById(`caja-reclamo-${p.key}`).style.display = 'block';
          btnToggleReclamo.style.display = 'none';
        });
      }

      const btnAumentarLocal = card.querySelector('.btn-score.plus[data-team="local"]');
      const btnQuitarLocal = card.querySelector('.btn-score.minus[data-team="local"]');
      const btnAumentarVisita = card.querySelector('.btn-score.plus[data-team="visitante"]');
      const btnQuitarVisita = card.querySelector('.btn-score.minus[data-team="visitante"]');

      if (btnAumentarLocal) btnAumentarLocal.addEventListener('click', () => actualizarGol(p.key, 'local', 1));
      if (btnQuitarLocal) btnQuitarLocal.addEventListener('click', () => actualizarGol(p.key, 'local', -1));
      if (btnAumentarVisita) btnAumentarVisita.addEventListener('click', () => actualizarGol(p.key, 'visita', 1));
      if (btnQuitarVisita) btnQuitarVisita.addEventListener('click', () => actualizarGol(p.key, 'visita', -1));
      
      if (resumenTbody) {
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td class="r-hora">${safe(horaTexto)}<small>${safe(p.cancha || '')}</small></td>
          <td class="r-cat">${safe(p.categoria || '')}${p.fase_label?'<small>'+safe(p.fase_label)+'</small>':''}</td>
          <td class="r-local">${local}</td>
          <td class="r-score">${isProgramado ? 'VS' : `${gl} - ${gv}`}${p.tipo_partido==='ELIMINATORIA' && p.penales_local!=null ? `<small>Penales ${safe(p.penales_local)} - ${safe(p.penales_visitante)}</small>` : ''}</td>
          <td>${visita}</td>
          <td class="r-estado"><span class="m-estado ${estadoClase}">${safe(estadoTexto)}</span></td>
        `;
        resumenFragment.appendChild(tr);
      }
    });

    if (!partidos.length) partidosList.textContent = 'No hay partidos para estos filtros.';
    partidosList.appendChild(mainFragment);
    if (resumenTbody) resumenTbody.appendChild(resumenFragment);
    for (const [id, draft] of drafts) {
      if (!findMatch(draft.key)) { drafts.delete(id); continue; }
      const input = document.getElementById(id);
      if (input) {
        input.value = draft.value;
        const claimBox = input.closest('[id^="caja-reclamo-"]');
        if (claimBox) claimBox.style.display = 'block';
      }
    }

    // Permitir que el DOM termine de dibujar antes de devolver el scroll (Safari iOS requiere mayor retraso)
    requestAnimationFrame(() => {
      setTimeout(() => {
        window.scrollTo(0, currentScrollY);
        partidosList.style.minHeight = 'auto';
      }, 150); // 150ms fuerza a WebKit (Safari) a procesar el reflow del DOM primero
    });
  }

  const btnToggleView = document.getElementById('btn-toggle-view');
  if (btnToggleView) {
    const resumenContainer = document.getElementById('resumen-container');
    btnToggleView.addEventListener('click', () => {
      const isResumenVisible = resumenContainer.style.display === 'block';
      resumenContainer.style.display = isResumenVisible ? 'none' : 'block';
      partidosList.style.display = isResumenVisible ? 'block' : 'none';
      btnToggleView.textContent = isResumenVisible ? 'Ver tabla' : 'Ver tarjetas';
    });
  }

  function syncPenaltyControls(card, match) {
    const enabled = match.estado === 'EN_VIVO' && match.goles_local === match.goles_visitante;
    card.querySelectorAll('[data-penalty-control]').forEach(control => { control.disabled = !enabled; });
  }

  function penaltyValues(key) {
    const value = side => {
      const input = document.getElementById(`pen-${side}-${key}`)?.value.trim() ?? '';
      return input === '' ? null : Number(input);
    };
    return { penales_local:value('local'), penales_visitante:value('visita') };
  }

  async function changeMatch(key, action, refresh = true) {
    if (pendingMatches.has(key)) return;
    const match = findMatch(key);
    if (!match) return;
    pendingMatches.add(key);
    const card = document.querySelector(`.partido-card[data-id="${key}"]`);
    const controls = Array.from(card.querySelectorAll('button,input,select'));
    const previous = controls.map(control => control.disabled);
    controls.forEach(control => { control.disabled = true; });
    let saved = false;
    try {
      await action(match, card);
      saved = true;
    } catch (error) {
      const message = mesaError(error);
      showToast(message, true);
      notice.textContent = message;
      notice.hidden = false;
    } finally {
      controls.forEach((control,index) => { control.disabled = previous[index]; });
      syncPenaltyControls(card, match);
      pendingMatches.delete(key);
    }
    if (saved && refresh) await cargarPartidos();
  }

  async function editarPartido(key) {
    if (!confirm('¿Volver a abrir este partido para editar el resultado o reclamo?')) return;
    await changeMatch(key, async match => {
      await saveMesaMatch(supabase, match, { estado:'EN_VIVO' });
      showToast('Partido abierto para edición.');
    });
  }

  async function marcarEnVivo(key) {
    const match = findMatch(key);
    if (match?.estado === 'EN_VIVO' && !confirm('¿Volver a pendiente y borrar el marcador de este partido?')) return;
    await changeMatch(key, async match => {
      const estado = match.estado === 'EN_VIVO' ? 'PROGRAMADO' : 'EN_VIVO';
      await saveMesaMatch(supabase, match, {
        estado, goles_local:match.goles_local ?? 0, goles_visitante:match.goles_visitante ?? 0,
      });
      showToast(estado === 'EN_VIVO' ? 'Partido marcado como EN VIVO' : 'Partido pendiente');
    });
  }

  async function actualizarGol(key, tipo, cantidad) {
    await changeMatch(key, async (match, card) => {
      const field = tipo === 'local' ? 'goles_local' : 'goles_visitante';
      const changes = { estado:'EN_VIVO', [field]:Math.max(0, (match[field] ?? 0) + cantidad) };
      const next = { ...match, ...changes };
      if (match.tipo_partido === 'ELIMINATORIA' && next.goles_local !== next.goles_visitante) {
        Object.assign(changes, { penales_local:null, penales_visitante:null });
      }
      await saveMesaMatch(supabase, match, changes);
      document.getElementById(`local-${key}`).textContent = match.goles_local;
      document.getElementById(`visita-${key}`).textContent = match.goles_visitante;
      if (match.tipo_partido === 'ELIMINATORIA' && match.goles_local !== match.goles_visitante) {
        card.querySelectorAll('input[data-penalty-control]').forEach(input => { input.value = ''; });
        drafts.delete(`pen-local-${key}`);
        drafts.delete(`pen-visita-${key}`);
      }
    }, false);
  }

  async function guardarPenales(key) {
    const penalties = penaltyValues(key);
    await changeMatch(key, async match => {
      await saveMesaMatch(supabase, match, { estado:'EN_VIVO', ...penalties });
      drafts.delete(`pen-local-${key}`);
      drafts.delete(`pen-visita-${key}`);
      showToast('Penales guardados.');
    }, false);
  }

  async function finalizarPartido(key) {
    if (!confirm('¿Enviar el resultado y el reclamo a revisión del administrador?')) return;
    const tipo = document.getElementById(`tipo-reclamo-${key}`)?.value || '';
    const texto = document.getElementById(`reclamo-${key}`)?.value.trim() || '';
    const reclamo = `${tipo && tipo !== 'Otros' ? `[${tipo}] ` : ''}${texto}`.trim();
    const penalties = penaltyValues(key);
    await changeMatch(key, async match => {
      await saveMesaMatch(supabase, match, {
        estado:'EN_REVISION', reclamo,
        ...(match.tipo_partido === 'ELIMINATORIA' ? penalties : {}),
      });
      showToast('Partido enviado a revisión.');
      for (const [id, draft] of drafts) if (draft.key === key) drafts.delete(id);
    });
  }
});
