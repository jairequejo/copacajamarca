import { supabase } from '../assets/js/supabase.js';

document.addEventListener('DOMContentLoaded', () => {
  const loginView = document.getElementById('login-view');
  const dashboardView = document.getElementById('dashboard');
  const btnLogin = document.getElementById('btn-login');
  const toast = document.getElementById('toast');
  const btnLogout = document.getElementById('btn-logout');
  
  const delNombre = document.getElementById('del-nombre');
  const delEquipo = document.getElementById('del-equipo');
  const delLogo = document.getElementById('del-logo');
  
  const searchInput = document.getElementById('search-input');
  
  const searchResults = document.getElementById('search-results');
  
  const btnBack = document.getElementById('btn-back');
  const sectionTitle = document.getElementById('section-title');
  const searchSection = document.getElementById('search-section');
  
  const viewEquipos = document.getElementById('view-equipos');
  const viewCategorias = document.getElementById('view-categorias');
  const viewJugadores = document.getElementById('view-jugadores');
  let currentView = 'equipos';
  let currentTeam = null;
  let loggedUser = null;
  let currentCat = null;
  let temporaryMode = false;

  const safe = s => String(s ?? '').replace(/[<>"'&]/g, c => ({'<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','&':'&amp;'}[c]));

  function showToast(msg) {
    toast.textContent = msg;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 3000);
  }

  const dniSingle = document.getElementById('dni-input-single');
  const hiddenDni = document.getElementById('dni-input');

  if (dniSingle) {
    dniSingle.addEventListener('input', () => {
      dniSingle.value = dniSingle.value.replace(/[^0-9]/g, '');
      hiddenDni.value = dniSingle.value;
    });
  }

  // El acceso temporal muestra solo PDFs ya publicados del torneo activo.
  // No consulta personas ni enlaza imágenes de documentos de identidad.
  async function openTemporaryFichas() {
    btnLogin.textContent = 'CARGANDO...';
    btnLogin.disabled = true;
    try {
      const { data: tournament, error: tournamentError } = await supabase
        .from('view_torneo_activo').select('id,nombre').single();
      if (tournamentError) throw tournamentError;
      const { data: registrations, error: registrationsError } = await supabase
        .from('inscripciones_equipos').select('equipo_id,categoria').eq('torneo_id', tournament.id);
      if (registrationsError) throw registrationsError;
      const ids = [...new Set((registrations || []).map(row => row.equipo_id).filter(Boolean))];
      const { data: teams, error: teamsError } = ids.length
        ? await supabase.from('equipos').select('id,nombre,logo_url').in('id', ids)
        : { data: [], error: null };
      if (teamsError) throw teamsError;

      const categories = new Map();
      for (const row of registrations || []) {
        if (!categories.has(row.equipo_id)) categories.set(row.equipo_id, new Set());
        categories.get(row.equipo_id).add(row.categoria);
      }

      temporaryMode = true;
      loginView.style.display = 'none';
      dashboardView.style.display = 'block';
      btnLogout.style.display = 'block';
      const bottomNav = document.querySelector('.bottom-nav');
      if (bottomNav) bottomNav.style.display = 'flex';
      delNombre.textContent = 'ACCESO TEMPORAL';
      delEquipo.textContent = `${tournament.nombre} · fichas publicadas`;
      delLogo.src = '../assets/img/logo.png';
      delLogo.style.display = 'block';
      searchSection.style.display = 'none';
      sectionTitle.textContent = 'FICHAS FOTOGRÁFICAS PUBLICADAS';
      viewEquipos.style.display = 'grid';
      viewCategorias.style.display = 'none';
      viewJugadores.style.display = 'none';
      btnBack.style.display = 'none';
      currentView = 'equipos';
      viewEquipos.replaceChildren();

      for (const team of (teams || []).sort((a, b) => a.nombre.localeCompare(b.nombre))) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'grid-card';
        card.innerHTML = `<img src="${safe(team.logo_url || '../assets/img/logo.png')}" alt="" onerror="this.src='../assets/img/logo.png'"><h4>${safe(team.nombre)}</h4>`;
        card.addEventListener('click', () => {
          currentTeam = team;
          currentView = 'categorias';
          sectionTitle.textContent = `FICHAS · ${team.nombre}`;
          btnBack.style.display = 'block';
          viewEquipos.style.display = 'none';
          viewCategorias.style.display = 'grid';
          viewCategorias.replaceChildren();
          for (const cat of [...(categories.get(team.id) || [])].sort()) {
            const category = document.createElement('button');
            category.type = 'button';
            category.className = 'grid-card';
            category.innerHTML = `<div style="font-size:3rem;font-family:'Bebas Neue';color:var(--gold)">${safe(cat)}</div><h4>VER FICHA PDF</h4>`;
            category.addEventListener('click', async () => {
              currentView = 'jugadores';
              currentCat = cat;
              sectionTitle.textContent = `${team.nombre} · ${cat}`;
              viewCategorias.style.display = 'none';
              viewJugadores.style.display = 'flex';
              viewJugadores.textContent = 'Verificando ficha publicada...';
              const fileName = `${team.id}_${cat}.pdf`;
              const fichaUrl = `https://uzyqpruqiqubwnqttnwf.supabase.co/storage/v1/object/public/fichas/${encodeURIComponent(fileName)}`;
              try {
                const response = await fetch(fichaUrl, { method: 'HEAD' });
                if (!response.ok) throw new Error('Ficha no publicada');
                const link = document.createElement('a');
                link.className = 'btn-ficha-general';
                link.href = `../fichas/visor.html?v=2&file=${encodeURIComponent(fichaUrl)}`;
                link.target = '_blank';
                link.rel = 'noopener';
                link.textContent = 'VER FICHA FOTOGRÁFICA (PDF)';
                viewJugadores.replaceChildren(link);
              } catch {
                viewJugadores.textContent = 'Aún no se ha publicado la ficha de esta categoría.';
              }
            });
            viewCategorias.appendChild(category);
          }
        });
        viewEquipos.appendChild(card);
      }
      if (!teams?.length) viewEquipos.textContent = 'No hay equipos inscritos en el campeonato activo.';
    } catch (error) {
      console.error('[Fichas temporales]', error);
      showToast('No se pudieron cargar las fichas. Intenta nuevamente.');
    } finally {
      btnLogin.textContent = 'AUTENTICAR';
      btnLogin.disabled = false;
    }
  }

  async function buscarResponsable(dni, priorizarQrImpreso) {
    const columnas = priorizarQrImpreso
      ? ['dni_qr_impreso', 'dni']
      : ['dni', 'dni_qr_impreso'];

    for (const columna of columnas) {
      const resultado = await supabase
        .from('personas')
        .select('dni, nombres, apellidos, rol, equipo_id, equipos(nombre, logo_url)')
        .eq(columna, dni)
        .in('rol', ['DELEGADO', 'ENTRENADOR'])
        .maybeSingle();
      if (resultado.error || resultado.data) return resultado;
    }

    return { data: null, error: null };
  }

  async function performLogin(dni, isAuto = false, priorizarQrImpreso = false) {
  try {
    if (!/^\d{8}$/.test(dni)) {
      localStorage.removeItem('fichas_dni');
      localStorage.removeItem('fichas_dni_resuelto');
      showToast('Ingrese un DNI válido de 8 dígitos');
      return;
    }
    if (!isAuto) {
      btnLogin.innerText = "VALIDANDO...";
      btnLogin.disabled = true;
    }
    
    const { data, error } = await buscarResponsable(dni, priorizarQrImpreso);

    if (error) {
      btnLogin.innerText = "AUTENTICAR";
      btnLogin.disabled = false;
      showToast('Error de conexión');
      return;
    }

    if (!data) {
      btnLogin.innerText = "AUTENTICAR";
      btnLogin.disabled = false;
      localStorage.removeItem('fichas_dni'); // Clear invalid saved DNI
      localStorage.removeItem('fichas_dni_resuelto');
      if (!isAuto) showToast('DNI no registrado como delegado o entrenador');
      return;
    }

    btnLogin.innerText = "¡VALIDADO!";
    // Guardar el DNI actual resuelto, no el código histórico del QR.
    localStorage.setItem('fichas_dni', data.dni);
    localStorage.setItem('fichas_dni_resuelto', '1');
    loggedUser = data;
    
    setTimeout(() => {
      loginView.style.display = 'none';
      dashboardView.style.display = 'block';
      btnLogout.style.display = 'block';
      
      const bNav = document.querySelector('.bottom-nav');
      if (bNav) bNav.style.display = 'flex';
      
      const rolLabel = data.rol === 'ENTRENADOR' ? 'Entrenador' : 'Delegado';
      delNombre.innerText = `HOLA, ${(data.nombres || '').split(' ')[0].toUpperCase()}`;
      delEquipo.innerText = `${rolLabel}: ${data.equipos?.nombre || 'SIN EQUIPO'}`;
      
      if (data.equipos?.logo_url) {
        delLogo.src = data.equipos.logo_url;
        delLogo.style.display = 'block';
      }

      loadEquipos();
    }, isAuto ? 0 : 500);
  } catch (err) { alert("performLogin error: " + err.message); }
  }

  // AUTO LOGIN VIA URL OR LOCALSTORAGE
  const urlParams = new URLSearchParams(window.location.search);
  const urlDni = urlParams.get('dni');
  
  if (urlDni) {
    try {
        if (dniSingle) {
          dniSingle.value = urlDni;
          hiddenDni.value = urlDni;
        }
        
        window.history.replaceState({}, document.title, window.location.pathname);
        performLogin(urlDni, true, true).catch(err => alert("Login err: " + err.message));
    } catch(e) {
        alert("Auto login error: " + e.message);
    }
  } else {
    const savedDni = localStorage.getItem('fichas_dni');
    if (savedDni && localStorage.getItem('fichas_dni_resuelto') === '1') {
      performLogin(savedDni, true);
    } else if (savedDni) {
      // La sesión anterior no indica a cuál persona correspondía un DNI duplicado.
      localStorage.removeItem('fichas_dni');
    }
  }

  document.getElementById('form-login').addEventListener('submit', async (e) => {
    e.preventDefault();
    document.activeElement.blur();
    
    const dni = hiddenDni.value;
    if (dni === '000000000') {
      await openTemporaryFichas();
      return;
    }
    if (!/^\d{8}$/.test(dni)) {
      showToast('Ingrese un DNI de 8 dígitos o un acceso temporal válido');
      return;
    }

    await performLogin(dni, false);
  });

  btnLogout.addEventListener('click', () => {
    localStorage.removeItem('fichas_dni');
    localStorage.removeItem('fichas_dni_resuelto');
    location.reload();
  });

  // BUSCADOR RAPIDO
  
  let searchTimeout;
  
  // Close autocomplete on click outside
  document.addEventListener('click', (e) => {
    if (!searchInput.contains(e.target) && !searchResults.contains(e.target)) {
      searchResults.style.display = 'none';
    }
  });

  searchInput.addEventListener('focus', () => {
    if (searchResults.innerHTML.trim() !== '') {
      searchResults.style.display = 'flex';
    }
  });

  searchInput.addEventListener('input', (e) => {
    const term = e.target.value.trim();
    if (!term || term.length < 3) {
      searchResults.innerHTML = '';
      searchResults.style.display = 'none';
      return;
    }
    
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(async () => {
      searchResults.style.display = 'flex';
      searchResults.innerHTML = '<div style="padding:16px; text-align:center; color:var(--navy); font-weight:600;">Buscando...</div>';

      const { data, error } = await supabase
        .from('personas')
        .select('dni, nombres, apellidos, categorias, fecha_nacimiento, equipos(nombre)')
        .eq('rol', 'JUGADOR')
        .or(`dni.eq.${term},dni_qr_impreso.eq.${term},nombres.ilike.%${term}%,apellidos.ilike.%${term}%`)
        .limit(10);

      if (error) {
        searchResults.innerHTML = '<div style="padding:16px; text-align:center; color:#ef4444;">Error en búsqueda</div>';
        return;
      }

      if (data.length === 0) {
        searchResults.innerHTML = '<div style="padding:16px; text-align:center; color:var(--navy);">No se encontraron jugadores</div>';
        return;
      }

      searchResults.innerHTML = '';
      data.forEach(jugador => {
        const fotoUrl = `https://uzyqpruqiqubwnqttnwf.supabase.co/storage/v1/object/public/dnis/${jugador.dni}.jpg`;
        
        let edad = 'N/A';
        if (jugador.fecha_nacimiento) {
          const diff = Date.now() - new Date(jugador.fecha_nacimiento).getTime();
          edad = Math.floor(diff / (1000 * 60 * 60 * 24 * 365.25));
        }

        const div = document.createElement('div');
        div.className = 'autocomplete-item';
        div.innerHTML = `
          <img src="${safe(fotoUrl)}" class="autocomplete-img" onerror="this.src='../assets/img/logo.png'; this.style.opacity='0.3';">
          <div class="autocomplete-info">
            <h4>${safe((jugador.apellidos ? jugador.apellidos + ", " : "") + (jugador.nombres || ""))}</h4>
            <p>${safe(jugador.dni)} | ${edad} años | Cat: ${safe(jugador.categorias || 'N/A')} | ${safe(jugador.equipos?.nombre || 'Libre')}</p>
          </div>
        `;
        div.addEventListener('click', () => {
          window.open(fotoUrl, '_blank');
        });
        searchResults.appendChild(div);
      });
    }, 400); // Debounce 400ms
  });


  // EXPLORADOR
  async function loadEquipos() {
    viewEquipos.innerHTML = '<p style="color:#fff;">Cargando equipos...</p>';
    const { data, error } = await supabase.from('equipos').select('id, nombre, logo_url').order('nombre');
    if (error || !data) {
      viewEquipos.innerHTML = '<p style="color:#fff;">No se pudieron cargar los equipos.</p>';
      return;
    }

    viewEquipos.innerHTML = '';
    data.forEach(eq => {
      const card = document.createElement('div');
      card.className = 'grid-card';
      const logo = eq.logo_url || '../assets/img/logo.png';
      card.innerHTML = `
        <img src="${safe(logo)}" alt="Logo" onerror="this.src='../assets/img/logo.png'">
        <h4>${safe(eq.nombre)}</h4>
      `;
      card.addEventListener('click', () => selectEquipo(eq));
      viewEquipos.appendChild(card);
    });
  }
  async function selectEquipo(eq) {
    currentTeam = eq;
    currentView = 'categorias';
    const logoUrl = eq.logo_url || '../assets/img/logo.png';
    sectionTitle.innerHTML = `<div style="display:flex; align-items:center; gap:12px;"><img src="${safe(logoUrl)}" style="height:40px; width:auto; object-fit:contain;" onerror="this.src='../assets/img/logo.png'"> <span>${safe(eq.nombre)}</span></div>`;
    btnBack.style.display = 'block';
    searchSection.style.display = 'none'; // Ocultar buscador al explorar a fondo
    
    viewEquipos.style.display = 'none';
    viewCategorias.style.display = 'grid';
    viewJugadores.style.display = 'none';
    
    viewCategorias.innerHTML = '';

    viewCategorias.innerHTML = '<p style="color:#fff;">Cargando categorías...</p>';

    const { data: inscripcionesEq } = await supabase
      .from('inscripciones_equipos')
      .select('categoria')
      .eq('equipo_id', eq.id);
    
    viewCategorias.innerHTML = '';
    const catsArray = inscripcionesEq ? inscripcionesEq.map(i => i.categoria) : [];

    if (catsArray.length === 0) {
      viewCategorias.innerHTML = '<p style="color:#fff;">Este equipo no tiene categorías inscritas.</p>';
      return;
    }

    catsArray.sort().forEach(c => {
      const card = document.createElement('div');
      card.className = 'grid-card';
      card.innerHTML = `
        <div style="font-size:3rem; font-family:'Bebas Neue'; color:var(--gold); line-height:1; margin-bottom:10px;">${safe(c)}</div>
        <h4>VER JUGADORES</h4>
      `;
      card.addEventListener('click', () => selectCategoria(c));
      viewCategorias.appendChild(card);
    });
  }

  async function selectCategoria(cat) {
    currentView = 'jugadores';
    currentCat = cat;
    const logoUrl = currentTeam.logo_url || '../assets/img/logo.png';
    sectionTitle.innerHTML = `<div style="display:flex; align-items:center; gap:12px;"><img src="${safe(logoUrl)}" style="height:40px; width:auto; object-fit:contain;" onerror="this.src='../assets/img/logo.png'"> <span>${cat} - ${safe(currentTeam.nombre)}</span></div>`;
    
    viewCategorias.style.display = 'none';
    
    if (loggedUser && loggedUser.equipo_id === currentTeam.id) {
      
      } else {
      
    }
    
    viewJugadores.style.display = 'flex';
    
    viewJugadores.innerHTML = '<p style="color:#fff;">Cargando jugadores...</p>';

    const { data: players } = await supabase
      .from('personas')
      .select('*')
      .eq('equipo_id', currentTeam.id)
      .eq('rol', 'JUGADOR')
      .eq('categorias', cat);

    viewJugadores.innerHTML = '';

    const fichaUrl = `https://uzyqpruqiqubwnqttnwf.supabase.co/storage/v1/object/public/fichas/${currentTeam.id}_${cat}.pdf`;
    const fichaBtn = document.createElement('a');
    fichaBtn.className = 'btn-ficha-general';
    fichaBtn.target = '_blank';
    fichaBtn.href = `../fichas/visor.html?v=2&file=${encodeURIComponent(fichaUrl)}`;
    fichaBtn.innerText = '📄 VER FICHA FOTOGRÁFICA (PDF)';
    viewJugadores.appendChild(fichaBtn);

    if (!players || players.length === 0) {
      const msg = document.createElement('p');
      msg.style.color = '#fff';
      msg.innerText = 'Verificando ficha...';
      viewJugadores.appendChild(msg);

      try {
        const resp = await fetch(fichaUrl, { method: 'HEAD' });
        if (resp.ok) {
          msg.innerText = 'Ficha fotográfica disponible (Cargada en PDF).';
        } else {
          msg.innerText = 'Aún no se ha registrado la ficha en esta categoría.';
        }
      } catch (e) {
        msg.innerText = 'Aún no se ha registrado la ficha en esta categoría.';
      }
      return;
    }

    players.sort((a,b) => (a.apellidos || '').localeCompare(b.apellidos || ''));
    
    players.forEach(p => {
      const card = document.createElement('div');
      card.className = 'jugador-card';
      const fotoUrl = `https://uzyqpruqiqubwnqttnwf.supabase.co/storage/v1/object/public/dnis/${p.dni}.jpg`;
      
      let edad = 'N/A';
      if (p.fecha_nacimiento) {
        const diff = Date.now() - new Date(p.fecha_nacimiento).getTime();
        edad = Math.floor(diff / (1000 * 60 * 60 * 24 * 365.25));
      }

      card.innerHTML = `
        <img src="${safe(fotoUrl)}" class="jugador-foto" alt="Foto" onerror="this.src='../assets/img/logo.png'; this.style.opacity='0.3';">
        <div class="jugador-info">
          <h4>${safe((p.apellidos ? p.apellidos + ", " : "") + (p.nombres || ""))}</h4>
          <p>DNI: <strong>${safe(p.dni)}</strong></p>
          <p>Edad: <strong>${edad} años</strong> (F. Nac: ${safe(p.fecha_nacimiento || 'N/A')})</p>
          <a href="${safe(fotoUrl)}" download="${safe(p.dni)}.jpg" target="_blank" class="btn-action">⬇️ Descargar DNI</a>
        </div>
      `;
      viewJugadores.appendChild(card);
    });
  }

  btnBack.addEventListener('click', () => {
    if (currentView === 'jugadores') {
      currentView = 'categorias';
      const logoUrl = currentTeam.logo_url || '../assets/img/logo.png';
      sectionTitle.innerHTML = `<div style="display:flex; align-items:center; gap:12px;"><img src="${safe(logoUrl)}" style="height:40px; width:auto; object-fit:contain;" onerror="this.src='../assets/img/logo.png'"> <span>${safe(currentTeam.nombre)}</span></div>`;
      viewJugadores.style.display = 'none';
      
      viewCategorias.style.display = 'grid';
    } else if (currentView === 'categorias') {
      currentView = 'equipos';
      sectionTitle.innerText = `EXPLORAR EQUIPOS PARTICIPANTES`;
      btnBack.style.display = 'none';
      searchSection.style.display = temporaryMode ? 'none' : 'block'; // El acceso temporal no permite buscar personas.
      viewCategorias.style.display = 'none';
      viewEquipos.style.display = 'grid';
    }
  });

  // Ocultar bottom-nav en mobile cuando se abre el teclado (focus en inputs)
  const bottomNav = document.querySelector('.bottom-nav');
  document.addEventListener('focusin', (e) => {
    if (e.target.tagName === 'INPUT') {
      if (bottomNav) bottomNav.style.display = 'none';
      if (loginView && e.target.closest('#login-view')) {
        loginView.classList.add('keyboard-active');
        // Scroll slightly after layout changes to keep inputs visible
        setTimeout(() => { window.scrollBy(0, 150); }, 150);
      }
    }
  });
  document.addEventListener('focusout', (e) => {
    if (e.target.tagName === 'INPUT') {
      if (bottomNav) bottomNav.style.display = 'flex';
      if (loginView) loginView.classList.remove('keyboard-active');
    }
  });

});
