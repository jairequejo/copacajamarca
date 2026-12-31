// Vista por equipo: todos los partidos de una academia, en todas sus categorías.
import { loadMatches, matchRow, crest, escapeHTML, isLive, isUpcoming, isPlayed, teamKey } from './partidos.js?v=2';

const select = document.getElementById('teamSelect');
const view = document.getElementById('teamView');
const requested = () => teamKey(new URLSearchParams(location.search).get('equipo'));
let matches = [];

const plays = (match, team) => [match.local, match.visitante].some(name => teamKey(name) === team);
const group = (title, rows) => rows.length ? `<h3>${title}</h3><ul class="p-list">${rows.map(matchRow).join('')}</ul>` : '';

function render() {
  const team = requested();
  select.value = team;
  document.body.classList.toggle('ver-equipo', Boolean(team));
  view.hidden = !team;
  if (!team) return;
  const own = matches.filter(match => plays(match, team));
  const first = own.find(match => teamKey(match.local) === team) || own[0];
  const logo = first && (teamKey(first.local) === team ? first.logoLocal : first.logoVisitante);
  view.innerHTML = `<header>${crest(logo, 96)}<h2>${escapeHTML(team)}</h2></header>${own.length
    ? group('En vivo', own.filter(isLive)) + group('Próximos partidos', own.filter(match => isUpcoming(match))) + group('Resultados', own.filter(isPlayed).reverse())
    : '<p>Este equipo no tiene partidos en la etapa actual.</p>'}<button type="button" class="empty-link" data-all>Ver todos los equipos</button>`;
}

function choose(team) {
  const url = new URL(location.href);
  if (team) url.searchParams.set('equipo', team);
  else url.searchParams.delete('equipo');
  history.pushState(history.state, '', url);
  render();
  if (!team) select.focus();
}

select.addEventListener('change', () => choose(select.value));
view.addEventListener('click', event => { if (event.target.closest('[data-all]')) choose(''); });
addEventListener('popstate', render);

try {
  matches = await loadMatches();
  const teams = new Set(matches.flatMap(match => [match.local, match.visitante]).filter(name => name !== 'Por definir').map(teamKey));
  if (requested()) teams.add(requested());
  select.append(...[...teams].sort((a, b) => a.localeCompare(b, 'es')).map(name => new Option(name, name)));
  render();
} catch (error) {
  console.error('No se pudo cargar la búsqueda por equipo:', error);
  document.querySelector('.team-picker').hidden = true;
}
