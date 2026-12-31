import { supabase } from './supabase.js';
import { loadMatches, matchRow, crest, escapeHTML, isLive, isUpcoming, isPlayed, teamKey, teamURL } from './partidos.js?v=2';

const block = (title, link, label, content) => `<div class="now-block"><div class="now-head"><h2>${title}</h2><a href="${link}">${label}</a></div>${content}</div>`;
const list = matches => `<ul class="p-list">${matches.map(matchRow).join('')}</ul>`;

function championCard(match) {
  const localWon = match.decision.winnerIndex === 0;
  const [name, rival, logo] = localWon ? [match.local, match.visitante, match.logoLocal] : [match.visitante, match.local, match.logoVisitante];
  const ordered = pair => (localWon ? pair : [...pair].reverse()).join('–');
  const penalties = match.penaltyScore ? `<small>${ordered(match.penaltyScore)} en penales</small>` : '';
  return `<li><a href="/fixture/?cat=${encodeURIComponent(match.categoria)}&fase=eliminatorias"><span class="cat"><small>Categoría</small>${escapeHTML(match.categoria)}</span><span class="disc">${crest(logo, 112)}</span><b>${escapeHTML(name)}</b><span class="final">${escapeHTML(ordered([match.golesLocal, match.golesVisitante]))}${penalties}</span><span class="rival">Final ante ${escapeHTML(rival)}</span></a></li>`;
}

/* Muestra primero lo más urgente para las familias: en juego, luego por jugar, luego campeones. */
function renderMatchCenter(matches) {
  const live = matches.filter(isLive);
  const next = matches.filter(match => isUpcoming(match));
  const finals = matches.filter(match => match.isKnockout && match.phase === 'Final' && isPlayed(match) && match.decision)
    .sort((a, b) => a.categoria.localeCompare(b.categoria));
  const blocks = [];
  if (live.length) blocks.push(block('En vivo ahora', '/vivo/', 'Ver todos los marcadores', list(live.slice(0, 4))));
  if (next.length) blocks.push(block('Próximos partidos', '/fixture/', 'Ver fixture completo', list(next.slice(0, 5))));
  if (finals.length) blocks.push(block(finals.length > 1 ? 'Nuestros campeones' : 'Nuestro campeón', '/fixture/', 'Ver todos los resultados', `<ul class="champs">${finals.map(championCard).join('')}</ul>`));
  if (!blocks.length) {
    const played = matches.filter(isPlayed).reverse().slice(0, 5);
    if (played.length) blocks.push(block('Últimos resultados', '/fixture/', 'Ver fixture completo', list(played)));
  }
  document.getElementById('partidos').hidden = !blocks.length;
  document.getElementById('matchCenter').innerHTML = blocks.join('');
}

/* Primero las academias con partidos en la etapa actual. */
function renderClubs(clubs, matches) {
  const playing = new Set(matches.flatMap(match => [teamKey(match.local), teamKey(match.visitante)]));
  const sorted = [...clubs].sort((a, b) => playing.has(teamKey(b.nombre)) - playing.has(teamKey(a.nombre)));
  document.getElementById('academias').hidden = !sorted.length;
  document.getElementById('clubGrid').innerHTML = sorted
    .map(club => `<li><a href="${escapeHTML(teamURL(club.nombre))}">${crest(club.logo_url, 92)}${escapeHTML(club.nombre)}</a></li>`).join('');
}

/* Desfile de escudos bajo la portada; se duplica para que el giro no tenga corte. */
function renderParade(clubs) {
  if (clubs.length < 6) return;
  const row = clubs.map(club => crest(club.logo_url, 64)).join('');
  const track = document.getElementById('paradeTrack');
  track.innerHTML = row + row;
  track.querySelectorAll('img').forEach(img => { img.alt = ''; img.loading = 'eager'; });
  track.style.animationDuration = `${clubs.length * 2.6}s`;
  document.getElementById('parade').hidden = false;
}

async function loadClubs() {
  const { data, error } = await supabase.from('equipos').select('nombre, logo_url').not('logo_url', 'is', null).order('nombre').limit(60);
  if (error) throw error;
  return data || [];
}

const [matches, clubs] = await Promise.allSettled([loadMatches(), loadClubs()]);
if (matches.status === 'rejected') console.error('Error al cargar partidos:', matches.reason);
if (clubs.status === 'rejected') console.error('Error al cargar academias:', clubs.reason);

if (matches.status === 'fulfilled') renderMatchCenter(matches.value);
else document.getElementById('matchCenter').innerHTML = '<h2>No pudimos cargar los partidos</h2><p>Revisa tu conexión y vuelve a abrir la página.</p>';
renderClubs(clubs.value || [], matches.value || []);
renderParade(clubs.value || []);
