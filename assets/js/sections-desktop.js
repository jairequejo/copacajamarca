// Mejora progresiva: agrega el escudo junto al nombre de cada equipo, en todos los tamaños.
const target = document.querySelector('#matchesList, #fixtureContent, #standingsContainer');
const teamSelector = '.team.local, .team.visitante, .match-team, .team-name-pos';
const normalize = value => value.trim().normalize('NFC').toLocaleUpperCase('es-PE').replace(/\s+/g, ' ');

async function loadLogos() {
  const { supabase } = await import('./supabase.js');
  const { data, error } = await supabase.from('equipos').select('nombre, logo_url').not('logo_url', 'is', null);
  if (error) throw error;
  const logos = new Map();
  for (const team of data || []) {
    try {
      const url = new URL(team.logo_url, location.href);
      if (url.protocol === 'https:' || url.origin === location.origin) logos.set(normalize(team.nombre), url.href);
    } catch { /* Un escudo inválido no debe impedir leer los resultados. */ }
  }
  return logos;
}

function decorate(logos) {
  for (const team of target.querySelectorAll(teamSelector)) {
    if (team.querySelector('.desktop-team-logo')) continue;
    const src = logos.get(normalize(team.textContent));
    if (!src) continue;
    const img = document.createElement('img');
    img.className = 'desktop-team-logo';
    img.hidden = true;
    img.alt = '';
    img.width = 44;
    img.height = 44;
    img.loading = 'lazy';
    img.src = src;
    img.addEventListener('error', () => { img.style.setProperty('display', 'none', 'important'); }, { once: true });
    team.prepend(img);
  }
}

if (target) {
  try {
    const logos = await loadLogos();
    const options = { childList: true, subtree: true };
    const observer = new MutationObserver(() => {
      observer.disconnect();
      decorate(logos);
      observer.observe(target, options);
    });
    decorate(logos);
    observer.observe(target, options);
  } catch (error) {
    console.warn('No se pudieron cargar los escudos.', error.message);
  }
}
