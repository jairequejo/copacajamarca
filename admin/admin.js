import { supabase } from '../assets/js/supabase.js';
import { loadTorneoActual, grupoDelPartido, horaPeru, isoPeru } from './torneo-actual.js?v=1';
import { initCampeonatos } from './campeonatos.js?v=1';
import { initAdminPanel } from './admin-panel.js?v=8';
import { initKnockoutAdmin } from './eliminatorias-admin.js?v=37';
import { initFichasPendientes } from './fichas-pendientes.js?v=2';
import { initAppSettings } from './app-update.js?v=1';
import { loadCarnetPeople, carnetPersonName, carnetFileName } from './carnets-data.js?v=1';

document.addEventListener('DOMContentLoaded', () => {
  initKnockoutAdmin();
  initAppSettings();
  const loginView = document.getElementById('login-view');
  const dashboardView = document.getElementById('dashboard');
  const btnLogin = document.getElementById('btn-login');
  const toast = document.getElementById('toast');
  
  // Tabs
  const tabBtns = document.querySelectorAll('.tab-btn');
  const tabContents = document.querySelectorAll('.tab-content');

  // Sanitizador XSS mínimo
  const safe = s => String(s ?? '').replace(/[<>"'&]/g, c =>
    ({'<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','&':'&amp;'}[c]));

  function showToast(msg, error = false) {
    toast.textContent = msg;
    toast.style.background = error ? '#a32334' : '#115239';
    toast.classList.add('show');
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => toast.classList.remove('show'), error ? 6000 : 3500);
  }

  // --- TABS LOGIC ---
  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      tabBtns.forEach(b => b.classList.remove('active'));
      tabContents.forEach(c => c.classList.remove('active'));
      
      btn.classList.add('active');
      document.getElementById(btn.dataset.target).classList.add('active');
    });
  });

  const panel = initAdminPanel(supabase, showToast);
  const fichasPendientes = initFichasPendientes(supabase);
  initCampeonatos(supabase, showToast, { onChange: () => { panel.refresh(); cargarEquiposParaSelect(); } });
  document.querySelector('[data-target="tab-fichas"]')?.addEventListener('click', () => fichasPendientes.refresh());
  document.getElementById('panel-refresh')?.addEventListener('click', () => {
    if (document.getElementById('tab-fichas').classList.contains('active')) fichasPendientes.refresh();
  });
  async function isAdminUser(user) {
    const {data,error}=await supabase.rpc('es_admin_panel');
    if(!error)return data===true;
    if(error.code==='PGRST202')return user.email?.includes('admin');
    throw error;
  }

  // --- AUTH LOGIC ---
  const checkSession = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (session) {
      if (await isAdminUser(session.user)) {
        loginView.style.display = 'none';
        dashboardView.style.display = 'block';
        await panel.start(session);
        cargarEquiposParaSelect(); // solo aquí — no duplicar en submit
      } else {
        showToast('Acceso denegado. No eres Administrador.', true);
        await supabase.auth.signOut();
      }
    }
  };
  checkSession().catch(() => showToast('No se pudo verificar la sesión. Reintenta el ingreso.', true));

  document.getElementById('form-login').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (btnLogin.disabled) return;
    const email = document.getElementById('email-input').value.trim();
    const password = document.getElementById('pass-input').value;

    if (!email || !password) return showToast('Escribe tu correo y contraseña', true);

    btnLogin.innerText = "Verificando...";
    btnLogin.disabled = true;
    try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });

    if (error) {
      showToast('El correo o la contraseña no son correctos', true);
      btnLogin.innerText = "Entrar al panel";
    } else {
      if (await isAdminUser(data.user)) {
        btnLogin.innerText = '¡Entrando!';
        loginView.style.display = 'none';
        dashboardView.style.display = 'block';
        await panel.start(data.session);
        cargarEquiposParaSelect();
      } else {
        showToast('Acceso denegado. No eres Administrador.', true);
        await supabase.auth.signOut();
        btnLogin.innerText = "Entrar al panel";
      }
    }
    } catch(error) { showToast('No se pudo verificar el acceso. Intenta nuevamente.', true); }
    finally { btnLogin.disabled=false; if(dashboardView.style.display!=='block')btnLogin.innerText='Entrar al panel'; }
  });

  // --- LOGOUT ---
  document.getElementById('btn-logout').addEventListener('click', async () => {
    await supabase.auth.signOut();
    location.reload();
  });

  // --- TAB: PROGRAMAR JORNADA ---
  const inputJornada = document.getElementById('input-jornada');
  const progCategoria = document.getElementById('prog-categoria');
  const progTodos = document.getElementById('prog-todos');
  const listaProgramacion = document.getElementById('lista-programacion');
  const btnGuardarProgramacion = document.getElementById('btn-guardar-programacion');
  const LUGARES = ['Grass Sintético El Golazo', 'Grass Sintético Yecilu', 'Grass Sintético El Bosque', 'Estadio Héroes de San Ramón'];
  let partidosProgramacion = [];

  document.getElementById('lista-lugares').innerHTML = LUGARES.map(l => `<option value="${safe(l)}"></option>`).join('');
  document.querySelector('[data-target="tab-programar"]')?.addEventListener('click', cargarProgramacion);
  inputJornada.addEventListener('change', renderProgramacion);
  progCategoria.addEventListener('change', renderProgramacion);

  async function cargarProgramacion() {
    listaProgramacion.innerHTML = '<p class="camp-hint">Buscando partidos…</p>';
    btnGuardarProgramacion.style.display = 'none';
    progTodos.hidden = true;
    try {
      const torneo = await loadTorneoActual(supabase);
      const { data, error } = await supabase
        .from('partidos')
        .select(`id, categoria, jornada, grupo, equipo_local:equipos!partidos_equipo_local_id_fkey(nombre), equipo_visitante:equipos!partidos_equipo_visitante_id_fkey(nombre), cancha, lugar, fecha_hora`)
        .eq('torneo_id', torneo.id)
        .eq('estado', 'PROGRAMADO')
        .order('categoria').order('id');
      if (error) throw error;
      partidosProgramacion = data;
      const llenar = (select, values, todos, label) => {
        const previo = select.value;
        select.innerHTML = (todos ? `<option value="">${todos}</option>` : '') + values.map(v => `<option value="${safe(v)}">${label(v)}</option>`).join('');
        if (values.map(String).includes(previo)) select.value = previo;
      };
      llenar(inputJornada, [...new Set(data.map(p => p.jornada ?? ''))].sort((a, b) => a - b), '', v => v === '' ? 'Sin jornada' : `Jornada ${safe(v)}`);
      llenar(progCategoria, [...new Set(data.map(p => String(p.categoria)))].sort(), 'Todas', safe);
      renderProgramacion();
    } catch (error) {
      listaProgramacion.innerHTML = `<p class="camp-hint">No se pudieron cargar los partidos: ${safe(error.message)}</p>`;
    }
  }

  const visiblesProgramacion = () => partidosProgramacion.filter(p =>
    String(p.jornada ?? '') === inputJornada.value && (!progCategoria.value || String(p.categoria) === progCategoria.value));

  function renderProgramacion() {
    const partidos = visiblesProgramacion();
    btnGuardarProgramacion.style.display = partidos.length ? 'block' : 'none';
    progTodos.hidden = partidos.length < 2;
    listaProgramacion.innerHTML = partidos.map(p => {
      const { fecha, hora } = horaPeru(p.fecha_hora);
      const campo = (label, name, value, attrs) => `<div class="form-group"><label>${label}<input name="${name}" value="${safe(value ?? '')}" ${attrs}></label></div>`;
      return `<div class="prog-item" data-partido="${safe(p.id)}"><h3><small>Categoría ${safe(p.categoria)}${p.grupo ? ` · Grupo ${safe(p.grupo)}` : ''}</small>${safe(p.equipo_local?.nombre || 'Descanso')} vs ${safe(p.equipo_visitante?.nombre || 'Descanso')}</h3><div class="form-grid">
        ${campo('Fecha', 'fecha', fecha, 'type="date"')}${campo('Hora', 'hora', hora, 'type="time"')}
        ${campo('Lugar', 'lugar', p.lugar, 'list="lista-lugares" maxlength="100" autocomplete="off"')}${campo('Cancha', 'cancha', p.cancha, 'list="lista-canchas" maxlength="100" autocomplete="off"')}</div></div>`;
    }).join('') || `<p class="camp-hint">${partidosProgramacion.length ? 'No hay partidos con esta selección.' : 'No hay partidos por jugar en el campeonato actual. Para crearlos, haz el sorteo en Campeonatos.'}</p>`;
  }

  document.getElementById('btn-aplicar-todos').addEventListener('click', () => {
    const fecha = document.getElementById('todos-fecha').value, lugar = document.getElementById('todos-lugar').value.trim();
    if (!fecha && !lugar) return showToast('Elige una fecha o un lugar', true);
    listaProgramacion.querySelectorAll('[data-partido]').forEach(item => {
      if (fecha) item.querySelector('[name=fecha]').value = fecha;
      if (lugar) item.querySelector('[name=lugar]').value = lugar;
    });
    showToast('Aplicado a la lista. Falta la hora de cada partido y guardar.');
  });

  btnGuardarProgramacion.addEventListener('click', async () => {
    const cambios = [];
    for (const item of listaProgramacion.querySelectorAll('[data-partido]')) {
      const partido = partidosProgramacion.find(p => p.id === item.dataset.partido);
      const valor = name => item.querySelector(`[name=${name}]`).value.trim();
      const fecha = valor('fecha'), hora = valor('hora'), antes = horaPeru(partido.fecha_hora);
      if (Boolean(fecha) !== Boolean(hora)) {
        item.querySelector(fecha ? '[name=hora]' : '[name=fecha]').focus();
        return showToast(`Completa la ${fecha ? 'hora' : 'fecha'} de ${partido.equipo_local?.nombre} vs ${partido.equipo_visitante?.nombre}`, true);
      }
      const nuevo = {};
      if (fecha !== antes.fecha || hora !== antes.hora) nuevo.fecha_hora = fecha ? isoPeru(fecha, hora) : null;
      if (valor('lugar') !== (partido.lugar || '')) nuevo.lugar = valor('lugar') || null;
      if (valor('cancha') !== (partido.cancha || '')) nuevo.cancha = valor('cancha') || null;
      if (Object.keys(nuevo).length) cambios.push({ partido, nuevo });
    }
    if (!cambios.length) return showToast('No hay cambios por guardar');
    btnGuardarProgramacion.disabled = true;
    btnGuardarProgramacion.textContent = 'Guardando…';
    const fallidos = [];
    for (const { partido, nuevo } of cambios) {
      const { data, error } = await supabase.from('partidos').update(nuevo).eq('id', partido.id).eq('estado', 'PROGRAMADO').select('id');
      if (error || !data?.length) fallidos.push(partido); else Object.assign(partido, nuevo);
    }
    btnGuardarProgramacion.disabled = false;
    btnGuardarProgramacion.textContent = 'Guardar programación';
    if (fallidos.length) showToast(`${fallidos.length} de ${cambios.length} no se guardaron. Quizá ya empezaron: actualiza e intenta otra vez.`, true);
    else showToast(`Programación guardada: ${cambios.length} partido${cambios.length === 1 ? '' : 's'}.`);
    panel.refresh();
  });

  // --- TAB: SALVAVIDAS ---
  let equiposCargados = [];

  let torneoActual = null;
  const opcionesEquipos = lista => lista.map(eq => `<option value="${safe(eq.id)}">${safe(eq.nombre)}</option>`).join('');
  const selCat = document.getElementById('sel-cat');

  async function cargarEquiposParaSelect() {
    const [equiposRes, torneoRes] = await Promise.allSettled([
      supabase.from('equipos').select('id, nombre').order('nombre'), loadTorneoActual(supabase)
    ]);
    torneoActual = torneoRes.value || null;
    document.getElementById('torneo-actual').textContent = torneoActual
      ? `${torneoActual.nombre}${torneoActual.finalizado_at ? ' · Finalizado' : ''}` : (torneoRes.reason?.message || 'Sin campeonato activo');
    const { data, error } = equiposRes.value || { error: equiposRes.reason };
    if (error) return showToast('No se pudieron cargar los equipos: ' + error.message, true);
    equiposCargados = data;

    // Conserva lo elegido cuando la lista se actualiza.
    const llenar = (id, primera) => {
      const select = document.getElementById(id), previo = select.value;
      select.innerHTML = `<option value="">${primera}</option>` + opcionesEquipos(data);
      select.value = data.some(eq => eq.id === previo) ? previo : '';
    };
    llenar('reg-equipo', 'Sin equipo');
    llenar('dir-equipo', 'Todos los equipos');
    llenar('upload-ficha-equipo', 'Elige un equipo');
    const catPrevia = selCat.value;
    selCat.innerHTML = '<option value="">Elige la categoría</option>' + (torneoActual?.categorias || []).map(c => `<option value="${safe(c)}">${safe(c)}</option>`).join('');
    selCat.value = torneoActual?.categorias.includes(catPrevia) ? catPrevia : '';
    renderEquiposPartido();
  }

  /* Solo ofrece los equipos inscritos en la categoría elegida. */
  function renderEquiposPartido() {
    const inscritos = new Set((torneoActual?.inscripciones || []).filter(i => String(i.categoria) === selCat.value).map(i => i.equipo_id));
    const lista = inscritos.size ? equiposCargados.filter(eq => inscritos.has(eq.id)) : equiposCargados;
    for (const id of ['sel-local', 'sel-visita']) {
      const select = document.getElementById(id), previo = select.value;
      select.innerHTML = '<option value="">Elige el equipo</option>' + opcionesEquipos(lista);
      select.value = lista.some(eq => eq.id === previo) ? previo : '';
    }
  }
  selCat.addEventListener('change', renderEquiposPartido);

  const btnCrear = document.getElementById('btn-crear');
  btnCrear.addEventListener('click', async () => {
    const locId = document.getElementById('sel-local').value;
    const visId = document.getElementById('sel-visita').value;
    const cat = selCat.value;
    const fecha = document.getElementById('sel-fecha').value;
    const jornada = Number(document.getElementById('sel-jornada').value);

    if (!cat) return showToast('Elige la categoría', true);
    if (!Number.isInteger(jornada) || jornada < 1 || jornada > 99) return showToast('Escribe el número de jornada', true);
    if (!locId || !visId) return showToast('Elige los dos equipos', true);
    if (locId === visId) return showToast('Un equipo no puede jugar consigo mismo', true);

    btnCrear.disabled = true;
    try {
      const torneo = await loadTorneoActual(supabase);
      if (torneo.finalizado_at) throw new Error('El campeonato está finalizado. Reábrelo en Campeonatos para crear partidos.');
      const { error } = await supabase.from('partidos').insert([{
        torneo_id: torneo.id, etapa: torneo.etapa, temporada: torneo.temporada,
        equipo_local_id: locId, equipo_visitante_id: visId, categoria: cat,
        grupo: grupoDelPartido(torneo, cat, locId, visId), estado: 'PROGRAMADO', jornada,
        ...(fecha ? { fecha_hora: isoPeru(...fecha.split('T')) } : {})
      }]);
      if (error) throw error;
      showToast('Partido creado. Ya aparece en la mesa.');
      document.getElementById('sel-local').value = '';
      document.getElementById('sel-visita').value = '';
      panel.refresh();
    } catch (error) {
      showToast('No se creó el partido: ' + error.message, true);
    } finally { btnCrear.disabled = false; }
  });

  // --- TAB: IMPORTAR EXCEL ---
  const btnAnalizarExcel = document.getElementById('btn-analizar-excel');
  const btnGuardarExcel = document.getElementById('btn-guardar-excel');
  const importDataText = document.getElementById('import-data');
  const importPreview = document.getElementById('import-preview');
  let parsedExcelData = [];

  // Los resultados importados pasan por aprobación: solo los oficiales suman en Posiciones.
  const meses = { 'enero':1, 'febrero':2, 'marzo':3, 'abril':4, 'mayo':5, 'junio':6, 'julio':7, 'agosto':8, 'septiembre':9, 'octubre':10, 'noviembre':11, 'diciembre':12 };

  function parseSpanishDate(dateStr, timeStr) {
    try {
      // dateStr = "Sábado, 18 de Julio del" o "18/07/"
      let d = null, h = 0, m = 0;
      let dFound = false;

      const dateStrLow = dateStr.toLowerCase();
      const match = dateStrLow.match(/(\d+)\s+de\s+([a-z]+)\s+(?:del?|de)\s+(\d{4})/);
      if (match) {
        const day = parseInt(match[1]);
        const month = meses[match[2]];
        const year = parseInt(match[3]);
        if (month) {
          d = [year, month, day];
          dFound = true;
        }
      } else if (dateStr.includes('/')) {
        const parts = dateStr.split('/');
        if (parts.length >= 3) {
          const y = parseInt(parts[2]);
          d = [y < 100 ? 2000 + y : y, parseInt(parts[1]), parseInt(parts[0])];
          dFound = true;
        }
      }

      if (dFound && timeStr) {
        // timeStr = "8:50 a. m." o "8:50 AM" o "13:00"
        let tLow = timeStr.toLowerCase().replace(/\./g, '').trim();
        const tMatch = tLow.match(/(\d+):(\d+)(?:\s*(a\s*m|p\s*m|am|pm))?/);
        if (tMatch) {
          h = parseInt(tMatch[1]);
          m = parseInt(tMatch[2]);
          const ampm = tMatch[3] ? tMatch[3].replace(/\s/g, '') : null;
          
          if (ampm === 'pm' && h < 12) h += 12;
          if (ampm === 'am' && h === 12) h = 0;
        }
      }
      const dos = n => String(n).padStart(2, '0');
      return dFound ? isoPeru(`${d[0]}-${dos(d[1])}-${dos(d[2])}`, `${dos(h)}:${dos(m)}`) : null;
    } catch(e) {
      return null;
    }
  }

  btnAnalizarExcel.addEventListener('click', async () => {
    const raw = importDataText.value.trim();
    if (!raw) return showToast('Pega los datos primero', true);

    if (equiposCargados.length === 0) {
      await cargarEquiposParaSelect();
    }

    const lines = raw.split('\n');
    parsedExcelData = [];
    let previewHTML = '<strong>Esto es lo que se va a importar:</strong>';
    
    // Identificaremos equipos faltantes
    const missingTeams = new Set();

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      
      const cols = line.split('\t');
      // Si no son suficientes columnas, intentamos con comas (csv fallback)
      const colsDef = cols.length < 5 ? line.split(',') : cols;
      
      if (colsDef.length < 9) {
        previewHTML += `<div>Línea ${i + 1}: ignorada (faltan columnas)</div>`;
        continue;
      }

      // Estructura esperada (12 columnas): FECHA, HORA, LUGAR, CANCHA, LOCAL, VS (ignorado), VISITANTE, CAT, JORNADA, GL, GV, ESTADO
      let fechaStr = colsDef[0]?.trim();
      let horaStr = colsDef[1]?.trim();
      let lugarStr = colsDef[2]?.trim();
      let canchaStr = colsDef[3]?.trim();
      let localStr = colsDef[4]?.trim().toUpperCase();
      let visitaStr = colsDef[6]?.trim().toUpperCase();
      let catStr = colsDef[7]?.trim();
      let jorStr = colsDef[8]?.trim();
      
      let glStr = colsDef[9]?.trim();
      let gvStr = colsDef[10]?.trim();
      let estadoStr = colsDef[11]?.trim()?.toUpperCase() || 'PROGRAMADO';
      
      let jornada = parseInt(jorStr) || 1;
      
      let gl = glStr && glStr !== '' ? parseInt(glStr) : null;
      let gv = gvStr && gvStr !== '' ? parseInt(gvStr) : null;
      
      if (isNaN(gl)) gl = null;
      if (isNaN(gv)) gv = null;

      let estado = estadoStr;
      if (!['PROGRAMADO', 'EN_VIVO', 'EN_REVISION', 'OFICIAL', 'FINALIZADO', 'SUSPENDIDO'].includes(estado)) {
        estado = 'PROGRAMADO';
      }

      if (gl !== null && gv !== null && ['PROGRAMADO', 'FINALIZADO'].includes(estado)) estado = 'EN_REVISION';
      if (!localStr || !visitaStr || localStr === 'LOCAL') continue; // fila vacía o encabezado
      if (!catStr || localStr === visitaStr) {
        previewHTML += `<div>Línea ${i + 1}: ignorada (${catStr ? 'el mismo equipo dos veces' : 'falta la categoría'})</div>`;
        continue;
      }

      let locEq = equiposCargados.find(e => e.nombre.toUpperCase() === localStr);
      let visEq = equiposCargados.find(e => e.nombre.toUpperCase() === visitaStr);

      if (!locEq) missingTeams.add(localStr);
      if (!visEq) missingTeams.add(visitaStr);

      const isoDate = parseSpanishDate(fechaStr, horaStr);

      parsedExcelData.push({
        raw_local: localStr,
        raw_visita: visitaStr,
        categoria: catStr || '',
        lugar: lugarStr || '',
        cancha: canchaStr || '',
        fecha_hora: isoDate,
        goles_local: gl,
        goles_visitante: gv,
        estado: estado,
        jornada: jornada
      });

      previewHTML += `<div>Jornada ${jornada} · Categoría ${safe(catStr)} · ${safe(localStr)} ${gl ?? ''} vs ${gv ?? ''} ${safe(visitaStr)}${isoDate ? '' : ' · sin fecha reconocida'}</div>`;
    }

    importPreview.innerHTML = previewHTML;
    importPreview.style.display = 'block';

    if (parsedExcelData.length > 0) {
      if (missingTeams.size > 0) {
        importPreview.innerHTML += `<br><strong>Equipos nuevos. Revisa que no sean nombres mal escritos, porque se crearán:</strong><br>${Array.from(missingTeams).map(safe).join('<br>')}`;
      }
      btnGuardarExcel.style.display = 'block';
    } else {
      btnGuardarExcel.style.display = 'none';
      showToast('No se encontraron datos válidos', true);
    }
  });

  btnGuardarExcel.addEventListener('click', async () => {
    btnGuardarExcel.innerText = 'Importando...';
    btnGuardarExcel.disabled = true;

    try {
      // 1. Crear equipos faltantes
      const missing = new Set();
      parsedExcelData.forEach(p => {
        if (!equiposCargados.find(e => e.nombre.toUpperCase() === p.raw_local)) missing.add(p.raw_local);
        if (!equiposCargados.find(e => e.nombre.toUpperCase() === p.raw_visita)) missing.add(p.raw_visita);
      });

      if (missing.size > 0) {
        const toInsert = Array.from(missing).map(m => ({ nombre: m }));
        const { error: errInsert } = await supabase.from('equipos').insert(toInsert);
        if (errInsert) throw new Error('Error al crear nuevos equipos: ' + errInsert.message);
        await cargarEquiposParaSelect(); // recargar
      }

      // 2. Preparar los partidos con la edición y el grupo que les corresponde
      const torneo = await loadTorneoActual(supabase);
      if (torneo.finalizado_at) throw new Error('El campeonato está finalizado. Reábrelo en Campeonatos.');
      const idDe = nombre => equiposCargados.find(e => e.nombre.toUpperCase() === nombre)?.id;
      const payload = parsedExcelData.map(({ raw_local, raw_visita, ...p }) => {
        const equipo_local_id = idDe(raw_local), equipo_visitante_id = idDe(raw_visita);
        if (!equipo_local_id || !equipo_visitante_id) throw new Error(`No se encontró a ${raw_local} o ${raw_visita}`);
        return { ...p, equipo_local_id, equipo_visitante_id, torneo_id: torneo.id, etapa: torneo.etapa, temporada: torneo.temporada,
          grupo: grupoDelPartido(torneo, p.categoria, equipo_local_id, equipo_visitante_id) };
      });

      // 3. Insertar partidos
      const { error } = await supabase.from('partidos').insert(payload);
      if (error) throw new Error(error.message);
      panel.refresh();
      cargarEquiposParaSelect();

      showToast(`Importación lista: ${payload.length} partido${payload.length === 1 ? '' : 's'}.`);
      importDataText.value = '';
      importPreview.style.display = 'none';
      btnGuardarExcel.style.display = 'none';
    } catch (err) {
      console.error(err);
      showToast('Error: ' + err.message, true);
    } finally {
      btnGuardarExcel.innerText = 'Confirmar importación';
      btnGuardarExcel.disabled = false;
    }
  });

  // ═══════════════════════════════════════════════
  // --- TAB: DIRECTORIO Y REGISTRO ---
  // ═══════════════════════════════════════════════
  const btnGuardarRegistro = document.querySelector('#form-registro .btn-guardar');
  const dirResultados = document.getElementById('dir-resultados');
  const dirSearch = document.getElementById('dir-search');
  const dirRol = document.getElementById('dir-rol');
  const dirEquipo = document.getElementById('dir-equipo');
  const formRegistro = document.getElementById('form-registro');
  
  let modoEdicion = false;

  document.querySelector('[data-target="tab-directorio"]')?.addEventListener('click', () => {
    cargarDirectorio();
  });

  let pedidoDirectorio = 0;
  async function cargarDirectorio() {
    if (!dirResultados) return;
    const contadorEl = document.getElementById('dir-contador');
    if (contadorEl) contadorEl.textContent = 'Calculando...';
    dirResultados.innerHTML = '<p class="camp-hint">Cargando directorio...</p>';
    
    let query = supabase.from('personas').select('*, equipos(nombre)').order('apellidos').order('nombres');
    
    // Comas y paréntesis tienen significado en la consulta; no forman parte de un nombre.
    const pedido = ++pedidoDirectorio;
    const term = dirSearch.value.replace(/[,()"\\%*]/g, ' ').trim();
    if (term) query = query.or(`dni.eq.${term},dni_qr_impreso.eq.${term},apellidos.ilike.%${term}%,nombres.ilike.%${term}%`);
    if (dirRol.value) query = query.eq('rol', dirRol.value);
    if (dirEquipo.value) query = query.eq('equipo_id', dirEquipo.value);

    const { data, error } = await query;
    if (pedido !== pedidoDirectorio) return; // llegó una búsqueda más reciente

    if (error) {
      if (contadorEl) contadorEl.textContent = 'No se pudo cargar';
      dirResultados.innerHTML = `<p class="camp-hint">Error: ${safe(error.message)}</p>`;
      return;
    }

    if (!data || data.length === 0) {
      if (contadorEl) contadorEl.textContent = '0 resultados encontrados';
      dirResultados.innerHTML = '<p class="camp-hint">No hay registros que coincidan.</p>';
      return;
    }

    if (contadorEl) contadorEl.textContent = `${data.length} resultado(s) encontrado(s)`;

    dirResultados.innerHTML = '';
    data.forEach(p => {
      const card = document.createElement('div');
      card.className = 'dir-card';
      
      const fotoUrl = `https://uzyqpruqiqubwnqttnwf.supabase.co/storage/v1/object/public/dnis/${p.dni}.jpg`;
      card.innerHTML = `
        <img src="${safe(fotoUrl)}" alt="" loading="lazy">
        <div><h4>${safe((p.apellidos ? p.apellidos + ', ' : '') + (p.nombres || ''))}</h4>
          <p>${safe({ JUGADOR: 'Jugador', DELEGADO: 'Delegado', ENTRENADOR: 'Entrenador' }[p.rol] || p.rol)} · DNI ${safe(p.dni)}</p>
          <p>${safe(p.equipos?.nombre || 'Sin equipo')}${p.categorias ? ` · ${safe(p.categorias)}` : ''}</p></div>
        <button type="button" class="panel-secondary btn-editar" aria-label="Editar a ${safe(p.nombres)} ${safe(p.apellidos)}">Editar</button>`;
      card.querySelector('img').addEventListener('error', event => {
        event.target.src = '../assets/img/logo.png'; event.target.style.opacity = '.3';
      }, { once: true });

      card.querySelector('.btn-editar').addEventListener('click', () => {
        modoEdicion = true;
        document.getElementById('reg-dni').value = p.dni;
        document.getElementById('reg-dni').readOnly = true;
        document.getElementById('reg-nombre').value = p.nombres || '';
        document.getElementById('reg-apellido').value = p.apellidos || '';
        document.getElementById('reg-rol').value = p.rol || 'JUGADOR';
        document.getElementById('reg-equipo').value = p.equipo_id || '';
        document.getElementById('reg-cat').value = p.categorias || '';
        document.getElementById('reg-nac').value = p.fecha_nacimiento || '';
        btnGuardarRegistro.innerText = 'Guardar cambios';
        document.getElementById('reg-titulo').textContent = 'Editar persona';
        
        document.getElementById('btn-cancelar-edicion').style.display = 'block';
        document.getElementById('btn-eliminar-registro').style.display = 'block';

        document.getElementById('reg-titulo').scrollIntoView({ behavior: 'smooth', block: 'start' });
      });

      dirResultados.appendChild(card);
    });
  }

  function resetFormulario() {
    formRegistro.reset();
    modoEdicion = false;
    document.getElementById('reg-dni').readOnly = false;
    btnGuardarRegistro.innerText = 'Registrar persona';
    document.getElementById('reg-titulo').textContent = 'Registrar una persona';
    document.getElementById('btn-cancelar-edicion').style.display = 'none';
    document.getElementById('btn-eliminar-registro').style.display = 'none';
  }

  document.getElementById('btn-cancelar-edicion')?.addEventListener('click', resetFormulario);

  document.getElementById('btn-eliminar-registro')?.addEventListener('click', async () => {
    const dni = document.getElementById('reg-dni').value;
    const nombre = document.getElementById('reg-nombre').value;
    if(confirm(`¿Eliminar para siempre a ${nombre} (DNI ${dni})? No se puede deshacer.`)) {
      const { error } = await supabase.from('personas').delete().eq('dni', dni);
      if (error) {
        showToast('No se pudo eliminar: ' + error.message, true);
      } else {
        showToast('Persona eliminada');
        resetFormulario();
        cargarDirectorio();
      }
    }
  });

  [dirSearch, dirRol, dirEquipo].forEach(el => el?.addEventListener('input', () => {
    clearTimeout(window.dirTimeout);
    window.dirTimeout = setTimeout(cargarDirectorio, 300);
  }));

  formRegistro?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const dni = document.getElementById('reg-dni').value.trim();
    const nombres = document.getElementById('reg-nombre').value.trim();
    const apellidos = document.getElementById('reg-apellido').value.trim();

    if (!dni || !nombres || !apellidos) {
      return showToast('Completa DNI, nombres y apellidos', true);
    }

    btnGuardarRegistro.innerText = 'Guardando...';
    btnGuardarRegistro.disabled = true;

    const payload = {
      dni: dni,
      nombres: nombres,
      apellidos: apellidos,
      rol: document.getElementById('reg-rol').value,
      equipo_id: document.getElementById('reg-equipo').value || null,
      categorias: document.getElementById('reg-cat').value.trim() || null,
      fecha_nacimiento: document.getElementById('reg-nac').value || null
    };

    let errorObj;
    if (modoEdicion) {
      const { error } = await supabase.from('personas').update(payload).eq('dni', payload.dni);
      errorObj = error;
    } else {
      const { error } = await supabase.from('personas').insert([payload]);
      errorObj = error;
    }

    if (errorObj) {
      btnGuardarRegistro.innerText = modoEdicion ? 'Guardar cambios' : 'Registrar persona';
      showToast(errorObj.code === '23505' ? 'Ya hay una persona registrada con ese DNI' : 'No se guardó: ' + errorObj.message, true);
    } else {
      showToast(modoEdicion ? 'Datos actualizados' : 'Persona registrada');
      resetFormulario();
      cargarDirectorio();
    }

    btnGuardarRegistro.disabled = false;
  });

  // ═══════════════════════════════════════════════
  // --- TAB: CARNETS ---
  // ═══════════════════════════════════════════════
  const btnGenerarCarnets = document.getElementById('btn-generar-carnets');
  const carnetsStatus = document.getElementById('carnets-status');
  const carnetsPreviewContainer = document.getElementById('carnets-preview-container');
  const carnetsRenderArea = document.getElementById('carnets-render-area');
  const btnDescargarZipCarnets = document.getElementById('btn-descargar-zip-carnets');
  const carnetsSearchInput = document.getElementById('carnets-search');
  const carnetsSelectionSummary = document.getElementById('carnets-selection-summary');
  const btnSeleccionarCarnetsVisibles = document.getElementById('btn-seleccionar-carnets-visibles');
  const btnLimpiarSeleccionCarnets = document.getElementById('btn-limpiar-seleccion-carnets');
  const carnetsDownloadReady = document.getElementById('carnets-download-ready');
  let generandoZipCarnets = false;
  let preparandoCarnets = false;

  const normalizarTextoCarnet = value => String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

  function obtenerItemsCarnet() {
    return Array.from(carnetsRenderArea.querySelectorAll('.carnet-select-item'));
  }

  function asegurarMensajeBusquedaCarnets() {
    let message = document.getElementById('carnets-empty-search');
    if (!message) {
      message = document.createElement('p');
      message.id = 'carnets-empty-search';
      message.textContent = 'No hay carnets que coincidan con la búsqueda.';
      carnetsRenderArea.appendChild(message);
    }
    return message;
  }

  function marcarCarnet(item, selected) {
    item.classList.toggle('is-selected', selected);
    const toggle = item.querySelector('.carnet-select-toggle');
    if (!toggle) return;

    toggle.setAttribute('aria-pressed', String(selected));
    toggle.setAttribute('aria-label', `${selected ? 'Quitar' : 'Seleccionar'} carnet de ${item.dataset.name || 'persona'}`);
    const label = toggle.querySelector('.carnet-select-toggle-text');
    if (label) label.textContent = selected ? 'Seleccionado' : 'Seleccionar';
  }

  function actualizarSeleccionCarnets() {
    const items = obtenerItemsCarnet();
    const visibles = items.filter(item => !item.hidden);
    const seleccionados = items.filter(item => item.classList.contains('is-selected'));
    const seleccionadosVisibles = visibles.filter(item => item.classList.contains('is-selected'));

    carnetsSelectionSummary.innerHTML = `<strong>${seleccionados.length}</strong> seleccionados de ${items.length} &middot; ${visibles.length} visibles`;

    if (!generandoZipCarnets) {
      btnDescargarZipCarnets.disabled = seleccionados.length === 0;
      btnDescargarZipCarnets.innerHTML = seleccionados.length > 0
        ? `Descargar ${seleccionados.length} carnet${seleccionados.length === 1 ? '' : 's'}`
        : 'Selecciona al menos un carnet';
    }

    carnetsSearchInput.disabled = generandoZipCarnets;
    btnSeleccionarCarnetsVisibles.disabled = generandoZipCarnets || visibles.length === 0 || seleccionadosVisibles.length === visibles.length;
    btnLimpiarSeleccionCarnets.disabled = generandoZipCarnets || seleccionados.length === 0;
    asegurarMensajeBusquedaCarnets().style.display = visibles.length === 0 ? 'block' : 'none';
  }

  function filtrarCarnets() {
    const term = normalizarTextoCarnet(carnetsSearchInput.value);
    obtenerItemsCarnet().forEach(item => {
      item.hidden = Boolean(term) && !item.dataset.search.includes(term);
    });
    actualizarSeleccionCarnets();
  }

  carnetsSearchInput?.addEventListener('input', filtrarCarnets);

  btnSeleccionarCarnetsVisibles?.addEventListener('click', () => {
    obtenerItemsCarnet().filter(item => !item.hidden).forEach(item => marcarCarnet(item, true));
    actualizarSeleccionCarnets();
  });

  btnLimpiarSeleccionCarnets?.addEventListener('click', () => {
    obtenerItemsCarnet().forEach(item => marcarCarnet(item, false));
    actualizarSeleccionCarnets();
  });

  carnetsRenderArea?.addEventListener('click', event => {
    const toggle = event.target.closest('.carnet-select-toggle');
    if (!toggle) return;

    const item = toggle.closest('.carnet-select-item');
    marcarCarnet(item, !item.classList.contains('is-selected'));
    actualizarSeleccionCarnets();
  });

  btnDescargarZipCarnets?.addEventListener('click', async () => {
    if (generandoZipCarnets || preparandoCarnets) return;
    generandoZipCarnets = true;
    btnGenerarCarnets.disabled = true;
    btnDescargarZipCarnets.disabled = true;
    actualizarSeleccionCarnets();
    btnDescargarZipCarnets.innerText = 'Preparando PDF…';
    
    try {
      const carnets = carnetsRenderArea.querySelectorAll('.carnet-select-item.is-selected .carnet-box');
      if (carnets.length === 0) {
        showToast('Selecciona al menos un carnet para descargar', true);
        return;
      }

      if (!window.JSZip || !window.jspdf?.jsPDF || !window.html2canvas) {
        throw new Error('No se cargaron las herramientas PDF. Revisa tu conexión y recarga la aplicación.');
      }
      await document.fonts.ready;
      const zip = new window.JSZip();
      const { jsPDF } = window.jspdf;
      
      for (let i = 0; i < carnets.length; i++) {
        const carnet = carnets[i];
        btnDescargarZipCarnets.innerText = `Generando PDF ${i + 1} de ${carnets.length}…`;
        // Export an independent copy so filtering or navigating away cannot hide a PDF.
        const stage = document.createElement('div');
        stage.className = 'carnet-export-staging';
        stage.setAttribute('aria-hidden', 'true');
        const printable = carnet.cloneNode(true);
        const originalCanvases = carnet.querySelectorAll('canvas');
        printable.querySelectorAll('canvas').forEach((canvas, index) => {
          canvas.getContext('2d').drawImage(originalCanvases[index], 0, 0);
        });
        stage.appendChild(printable);
        document.body.appendChild(stage);
        
        let canvas;
        try {
          await Promise.all(Array.from(printable.querySelectorAll('img')).map(img => img.decode().catch(() => {})));
          // Renderizar usando html2canvas desde cero
          canvas = await window.html2canvas(printable, {
            scale: 3, // Alta calidad
            useCORS: true,
            logging: false,
            allowTaint: false,
            backgroundColor: '#ffffff', // Forzar blanco en las esquinas para evitar bugs negros de jsPDF
            width: printable.offsetWidth,
            height: printable.offsetHeight
          });
        } finally {
          stage.remove();
        }
        
        // Exportar a JPEG (más ligero, y el blanco ya tapó las esquinas)
        const imgData = canvas.toDataURL('image/jpeg', 1.0);
        
        // Generar PDF con dimensiones CR80 exactas (54mm x 85.6mm)
        const pdf = new jsPDF({
          orientation: 'portrait',
          unit: 'mm',
          format: [54, 85.6]
        });
        
        // Insertar imagen
        pdf.addImage(imgData, 'JPEG', 0, 0, 54, 85.6);
        const pdfBlob = pdf.output('blob');
        
        const nombreEl = carnet.querySelector('.carnet-nombre');
        const rolEl = carnet.querySelector('.carnet-rol');
        const equipoEl = carnet.querySelector('.carnet-equipo');
        
        zip.file(carnetFileName({
          name: nombreEl?.textContent.trim(), role: rolEl?.textContent.trim(),
          team: equipoEl?.textContent.trim(), dni: carnet.dataset.qr
        }, i + 1), pdfBlob);
      }
      
      btnDescargarZipCarnets.innerText = 'Comprimiendo archivo…';
      const content = await zip.generateAsync({ type: 'blob' });
      if (carnetsDownloadReady.hasAttribute('href')) URL.revokeObjectURL(carnetsDownloadReady.href);
      const downloadUrl = URL.createObjectURL(content);
      carnetsDownloadReady.href = downloadUrl;
      carnetsDownloadReady.download = 'Carnets_CopaCajamarca.zip';
      carnetsDownloadReady.textContent = `Descargar archivo preparado (${carnets.length} carnets)`;
      carnetsDownloadReady.hidden = false;
      carnetsDownloadReady.click();
      
      showToast(`Descarga iniciada: ${carnets.length} carnet${carnets.length === 1 ? '' : 's'}`);
      
    } catch (err) {
      console.error(err);
      showToast('Error al generar ZIP: ' + err.message, true);
    } finally {
      generandoZipCarnets = false;
      btnGenerarCarnets.disabled = false;
      actualizarSeleccionCarnets();
    }
  });

  btnGenerarCarnets?.addEventListener('click', async () => {
    if (preparandoCarnets || generandoZipCarnets) return;
    preparandoCarnets = true;
    btnGenerarCarnets.disabled = true;
    btnDescargarZipCarnets.disabled = true;
    carnetsDownloadReady.hidden = true;
    if (carnetsDownloadReady.hasAttribute('href')) {
      URL.revokeObjectURL(carnetsDownloadReady.href);
      carnetsDownloadReady.removeAttribute('href');
    }
    try {
      if (!window.QRCode) throw new Error('No se cargó la herramienta QR. Revisa tu conexión y recarga la aplicación.');
      carnetsStatus.style.display = 'block';
      carnetsStatus.textContent = 'Descargando base de datos y renderizando...';
      carnetsPreviewContainer.style.display = 'none';
      carnetsRenderArea.innerHTML = '';
      carnetsSearchInput.value = '';

      const data = await loadCarnetPeople(supabase);

      if (!data || data.length === 0) {
        carnetsStatus.textContent = 'No hay personas disponibles para carnets. Revisa los registros y roles en Directorio.';
        return;
      }

      const docFrag = document.createDocumentFragment();
    
      data.forEach(p => {
        const isRed = p.rol === 'ENTRENADOR';
        const className = isRed ? 'carnet-rojo' : 'carnet-azul';
      
        const item = document.createElement('div');
        item.className = 'carnet-select-item is-selected';
        item.dataset.name = carnetPersonName(p);
        item.dataset.search = normalizarTextoCarnet([
          carnetPersonName(p),
          p.dni,
          p.rol,
          p.equipos?.nombre
        ].join(' '));

        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'carnet-select-toggle';
        toggle.setAttribute('aria-pressed', 'true');
        toggle.setAttribute('aria-label', `Quitar carnet de ${carnetPersonName(p)}`);
        toggle.innerHTML = '<span class="carnet-select-icon" aria-hidden="true">✓</span><span class="carnet-select-toggle-text">Seleccionado</span>';

        const carnet = document.createElement('div');
        carnet.className = `carnet-box ${className}`;

        // Preview records use local artwork; production retains the DNI photo source.
        const fotoUrl = p.foto_url || `https://uzyqpruqiqubwnqttnwf.supabase.co/storage/v1/object/public/dnis/${encodeURIComponent(p.dni)}.jpg`;
      
        carnet.innerHTML = `
          <div class="carnet-header-band">
            <span class="carnet-header-band-text">CREDENCIAL OFICIAL · COPA CAJAMARCA</span>
          </div>
          <div class="carnet-top">
            <img class="carnet-foto" src="${safe(fotoUrl)}" crossorigin="anonymous" alt="Foto de ${safe(carnetPersonName(p))}">
          </div>
          <div class="carnet-bottom">
            <div class="carnet-rol">${safe(p.rol)}</div>
            <div class="carnet-nombre">${safe(carnetPersonName(p))}</div>
          
            <div style="flex: 1; min-height: 2px;"></div> <!-- Spacer superior -->
          
            <div class="carnet-equipo">${safe(p.equipos?.nombre || 'Independiente')}</div>
            <div class="carnet-logos-footer">
              ${p.equipos?.logo_url ? `<img class="team-logo" src="${safe(p.equipos.logo_url)}" crossorigin="anonymous" onerror="this.style.display='none'">` : ''}
              <div class="carnet-qr"></div>
            </div>
          
            <div style="flex: 1; min-height: 2px;"></div> <!-- Spacer inferior -->
          </div>
          <div class="carnet-footer">DNI: ${safe(p.dni)} &middot; PERSONAL E INTRANSFERIBLE</div>
        `;
        carnet.querySelector('.carnet-foto').addEventListener('error', event => {
          const image = event.currentTarget;
          image.className = 'carnet-logo';
          image.alt = 'Copa Cajamarca';
          image.src = '../assets/img/logo-sin-anio.png';
        }, { once: true });
        item.append(toggle, carnet);
        docFrag.appendChild(item);
      
        // Store the DOM node and data for later generation
        carnet.dataset.qr = p.dni;
      });

      carnetsRenderArea.appendChild(docFrag);
      asegurarMensajeBusquedaCarnets();
      carnetsStatus.style.display = 'none';
      carnetsPreviewContainer.style.display = 'block';
      actualizarSeleccionCarnets();

      // Generar los QRs después de que el DOM sea visible (para evitar fallos de offsetWidth = 0)
      {
        const qrElements = carnetsRenderArea.querySelectorAll('.carnet-box');
      
        qrElements.forEach(box => {
          const dni = box.dataset.qr;
          if (!dni) return;
          const qrContainer = box.querySelector('.carnet-qr');
          qrContainer.innerHTML = ''; // Limpiar por si acaso
          // El usuario requiere que el QR apunte rígidamente a producción con el dominio .com
          const qrData = `https://copacajamarca.com/fichas/index.html?dni=${encodeURIComponent(dni)}`;
          new QRCode(qrContainer, {
            text: qrData,
            width: 128,
            height: 128,
            colorDark : "#000000",
            colorLight : "#ffffff",
            correctLevel : QRCode.CorrectLevel.L
          });
        });
        showToast(`Se prepararon ${data.length} carnets para impresión`);
      }
    } catch (error) {
      carnetsPreviewContainer.style.display = 'none';
      carnetsStatus.style.display = 'block';
      carnetsStatus.textContent = `No se pudieron preparar los carnets: ${error.message || 'revisa la conexión e inténtalo de nuevo.'}`;
      showToast('No se pudieron preparar los carnets', true);
    } finally {
      preparandoCarnets = false;
      btnGenerarCarnets.disabled = false;
    }
  });



  // ═══════════════════════════════════════════════
  // --- TAB: BOLETERÍA — Configurar PIN ---
  // ═══════════════════════════════════════════════
  const pinDisplay  = document.getElementById('pin-display');
  const btnVerPin   = document.getElementById('btn-ver-pin');
  const btnGuardarPin = document.getElementById('btn-guardar-pin');
  const newPinBoxes = document.querySelectorAll('.new-pin-box');

  let pinVisible = false;
  let pinActual  = null; // se carga desde Supabase al abrir la tab

  // Cargar PIN actual desde config
  async function cargarPinActual() {
    pinDisplay.textContent = '••••';
    pinVisible = false;
    if (btnVerPin) btnVerPin.textContent = 'Ver PIN';

    const { data, error } = await supabase
      .from('config')
      .select('valor')
      .eq('clave', 'boleteria_pin')
      .single();

    if (error || !data) {
      pinActual = null;
      pinDisplay.textContent = '—';
      showToast('Error al leer el PIN desde la BD', true);
      return;
    }
    pinActual = data.valor;
  }

  // Ver/ocultar PIN actual
  if (btnVerPin) {
    btnVerPin.addEventListener('click', () => {
      if (!pinActual) {
        showToast('Cargando PIN…');
        cargarPinActual();
        return;
      }
      pinVisible = !pinVisible;
      pinDisplay.textContent = pinVisible ? pinActual : '••••';
      btnVerPin.textContent  = pinVisible ? 'Ocultar' : 'Ver PIN';
    });
  }

  // Navegación OTP entre cajas del nuevo PIN
  newPinBoxes.forEach((box, i) => {
    box.addEventListener('input', () => {
      box.value = box.value.replace(/[^0-9]/g, '');
      if (box.value && i < newPinBoxes.length - 1) {
        newPinBoxes[i + 1].focus();
      }
    });
    box.addEventListener('keydown', e => {
      if (e.key === 'Backspace' && !box.value && i > 0) {
        newPinBoxes[i - 1].focus();
        newPinBoxes[i - 1].value = '';
        newPinBoxes[i - 1].style.borderColor = '';
      }
    });
  });

  // Guardar nuevo PIN en Supabase
  if (btnGuardarPin) {
    btnGuardarPin.addEventListener('click', async () => {
      const nuevoPin = Array.from(newPinBoxes).map(b => b.value).join('');
      if (nuevoPin.length < 4 || !/^\d{4}$/.test(nuevoPin)) {
        showToast('El PIN debe ser de 4 dígitos numéricos', true);
        return;
      }

      btnGuardarPin.textContent = 'Guardando...';
      btnGuardarPin.disabled = true;

      const { error } = await supabase
        .from('config')
        .upsert({ clave: 'boleteria_pin', valor: nuevoPin }, { onConflict: 'clave' });

      if (error) {
        showToast('Error al guardar: ' + error.message, true);
      } else {
        pinActual = nuevoPin;
        pinDisplay.textContent = '••••';
        pinVisible = false;
        if (btnVerPin) btnVerPin.textContent = 'Ver PIN';
        newPinBoxes.forEach(b => {
          b.value = '';
          b.style.borderColor = '';
        });
        showToast(`PIN actualizado a: ${nuevoPin}`);
      }

      btnGuardarPin.textContent = 'Guardar nuevo PIN';
      btnGuardarPin.disabled = false;
    });
  }

  // Cargar PIN automáticamente cuando el usuario abre la tab de Boletería
  document.querySelector('[data-target="tab-boleteria"]')?.addEventListener('click', () => {
    if (!pinActual) cargarPinActual();
  });

  // --- TAB: FICHAS (AVANZADO) ---
  const fichaEquipoSelect = document.getElementById('upload-ficha-equipo');
  const fichaContainer = document.getElementById('fichas-lista-categorias');

  if (fichaEquipoSelect && fichaContainer) {
    fichaEquipoSelect.addEventListener('change', async () => {
      const equipoId = fichaEquipoSelect.value;
      fichaContainer.innerHTML = '';
      if (!equipoId) return;

      const eq = equiposCargados.find(e => e.id === equipoId);
      if (!eq) return;

      fichaContainer.innerHTML = '<p>Revisando estado de fichas...</p>';

      const { data: inscripcionesEq } = await supabase
        .from('inscripciones_equipos')
        .select('categoria')
        .eq('equipo_id', equipoId)
        .eq('torneo_id', torneoActual?.id ?? '00000000-0000-0000-0000-000000000000');
      
      const catsArray = inscripcionesEq ? inscripcionesEq.map(i => i.categoria) : [];

      if (catsArray.length === 0) {
        fichaContainer.innerHTML = '<p class="camp-hint">El equipo no tiene categorías inscritas en el campeonato actual. Agrégalo en Campeonatos.</p>';
        return;
      }

      fichaContainer.innerHTML = '<p>Revisando estado de fichas...</p>';

      // Consultar lista de archivos del bucket para este equipo
      const { data: filesList, error } = await supabase.storage.from('fichas').list('', {
        search: equipoId
      });

      fichaContainer.innerHTML = '';

      if (error) {
        fichaContainer.innerHTML = '<p class="camp-hint">No se pudieron consultar las fichas. Reintenta.</p>';
        return;
      }

      const uploadedFiles = new Set(filesList.map(f => f.name));

      catsArray.forEach(cat => {
        const expectedFilename = `${equipoId}_${cat}.pdf`;
        const exists = uploadedFiles.has(expectedFilename);
        const fileUrl = `https://uzyqpruqiqubwnqttnwf.supabase.co/storage/v1/object/public/fichas/${expectedFilename}`;

        const card = document.createElement('div');
        card.className = 'ficha-card';
        const uiHtml = `
          <div class="ficha-card-head"><b>${safe(cat)}</b><span class="${exists ? 'ficha-ok' : 'ficha-falta'}">${exists ? 'Subida' : 'Pendiente'}</span></div>
          ${exists ? `<div class="camp-actions" style="margin:0"><a href="../fichas/visor.html?v=2&file=${encodeURIComponent(fileUrl + '?t=' + Date.now())}" target="_blank" rel="noopener" class="panel-secondary">Ver PDF</a><button type="button" class="btn-peligro btn-delete-ficha">Eliminar</button></div>` : ''}
          <div class="form-group" style="margin:0"><label>${exists ? 'Reemplazar' : 'Subir'} PDF<input type="file" class="file-upload-ficha" accept="application/pdf"></label></div>
          <button type="button" class="btn-guardar btn-subir-ficha" style="display:none;">${exists ? 'Reemplazar ficha' : 'Subir ficha'}</button>
          <div class="ficha-upload-status" role="status"></div>`;

        card.innerHTML = uiHtml;
        fichaContainer.appendChild(card);

        // Lógica de archivo y subida
        const fileInput = card.querySelector('.file-upload-ficha');
        const btnSubir = card.querySelector('.btn-subir-ficha');
        const statusEl = card.querySelector('.ficha-upload-status');
        let selectedFile = null;

        fileInput.addEventListener('change', (e) => {
          selectedFile = e.target.files[0];
          btnSubir.style.display = selectedFile ? 'block' : 'none';
        });

        btnSubir.addEventListener('click', async () => {
          if (!selectedFile) return;
          btnSubir.disabled = true;
          btnSubir.innerText = 'Subiendo…';
          statusEl.innerText = 'Transfiriendo...';

          try {
            const { error: upErr } = await supabase.storage.from('fichas').upload(expectedFilename, selectedFile, {
              cacheControl: '0',
              upsert: true,
              contentType: selectedFile.type || 'application/pdf'
            });
            if (upErr) throw upErr;
            showToast('Ficha subida con éxito');
            fichasPendientes.refresh();
            fichaEquipoSelect.dispatchEvent(new Event('change')); // Refrescar UI
          } catch (err) {
            statusEl.innerText = 'Error: ' + err.message;
            btnSubir.disabled = false;
            btnSubir.innerText = 'Reintentar';
          }
        });

        // Lógica de eliminación
        if (exists) {
          const btnDelete = card.querySelector('.btn-delete-ficha');
          btnDelete.addEventListener('click', async () => {
            if (!confirm(`¿Eliminar la ficha de la categoría ${cat}? No se puede deshacer.`)) return;
            
            btnDelete.disabled = true;
            btnDelete.innerText = 'Eliminando…';
            
            try {
              const { error: delErr } = await supabase.storage.from('fichas').remove([expectedFilename]);
              if (delErr) throw delErr;
              showToast('Ficha eliminada');
              fichasPendientes.refresh();
              fichaEquipoSelect.dispatchEvent(new Event('change')); // Refrescar UI
            } catch (err) {
              showToast('No se eliminó: ' + err.message, true);
              btnDelete.disabled = false;
              btnDelete.innerText = 'Eliminar';
            }
          });
        }
      });
    });
  }

});
