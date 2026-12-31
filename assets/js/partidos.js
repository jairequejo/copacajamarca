// Carga y dibujo de partidos para la portada y la vista por equipo del fixture.
import { supabase } from './supabase.js';
import { activeTournamentId } from './eliminatorias-data.js?v=4';
import { normalizeLiveMatch } from './vivo-model.js?v=1';

const ZONE = 'America/Lima';
export const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const teamKey = name => String(name ?? '').trim().normalize('NFC').toLocaleUpperCase('es-PE').replace(/\s+/g, ' ');
export const teamURL = name => `/fixture/?equipo=${encodeURIComponent(teamKey(name))}`;

export function crest(url, size) {
  return /^https:\/\//.test(url || '') ? `<img src="${escapeHTML(url)}" alt="" width="${size}" height="${size}" loading="lazy">` : '';
}

const teams = table => ['local', 'visitante'].map(side => `equipo_${side}:equipos!${table}_equipo_${side}_id_fkey(nombre,logo_url)`).join(',');

function describe(row, isKnockout) {
  return {
    ...normalizeLiveMatch(row, isKnockout),
    time: Date.parse(row.fecha_hora || '') || null,
    logoLocal: row.equipo_local?.logo_url,
    logoVisitante: row.equipo_visitante?.logo_url,
  };
}

export async function loadMatches() {
  const id = await activeTournamentId();
  const [regular, knockout] = await Promise.all([
    supabase.from('partidos').select(`fecha_hora,lugar,cancha,categoria,jornada,goles_local,goles_visitante,estado,${teams('partidos')}`).eq('torneo_id', id),
    supabase.from('eliminatorias_partidos').select(`fecha_hora,cancha,categoria,fase,goles_local,goles_visitante,penales_local,penales_visitante,estado,${teams('eliminatorias_partidos')}`).eq('torneo_id', id).is('archivado_at', null),
  ]);
  if (regular.error) throw regular.error;
  if (knockout.error && !['PGRST205', '42P01'].includes(knockout.error.code)) throw knockout.error;
  return [
    ...(regular.data || []).map(row => describe(row, false)),
    ...(knockout.data || []).map(row => describe(row, true)),
  ].sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity));
}

/* Un partido sin hora confirmada sigue siendo "próximo"; uno vencido sin resultado, no. */
export const isLive = match => match.estadoStandard === 'En Vivo';
export const isPlayed = match => match.estadoStandard === 'Finalizado';
export const isUpcoming = (match, now = Date.now()) => match.estadoStandard === 'Pendiente' && (match.time === null || match.time > now - 7200000);

function dayText(match) {
  if (match.time === null) return 'Fecha por confirmar';
  return new Intl.DateTimeFormat('es-PE', { timeZone: ZONE, weekday: 'long', day: 'numeric', month: 'short' }).format(match.time);
}

function side(match, key, index) {
  const winner = match.decision?.winnerIndex;
  const state = winner === undefined ? '' : winner === index ? ' gana' : ' pierde';
  return `<span class="p-team${state}">${crest(key === 'local' ? match.logoLocal : match.logoVisitante, 48)}<b>${escapeHTML(match[key])}</b></span>`;
}

export function matchRow(match) {
  const live = isLive(match), played = isPlayed(match);
  const center = live || played
    ? `<strong>${escapeHTML(match.golesLocal)}<i>–</i>${escapeHTML(match.golesVisitante)}</strong>${match.penaltyScore ? `<small>Penales ${match.penaltyScore.join('–')}</small>` : live ? '<small>En vivo</small>' : ''}`
    : `<strong class="p-time">${match.hora ? escapeHTML(match.hora) : 'VS'}</strong>`;
  const place = [match.lugar, match.cancha].filter((text, i, all) => text && all.indexOf(text) === i).join(', ');
  return `<li class="p-row ${live ? 'es-vivo' : played ? 'es-jugado' : 'es-proximo'}">
    <p class="p-meta"><span>Categoría ${escapeHTML(match.categoria)}, ${escapeHTML(match.isKnockout ? match.phase.toLowerCase() : `jornada ${match.jornada}`)}</span><span>${escapeHTML(dayText(match))}</span></p>
    <div class="p-game">${side(match, 'local', 0)}<span class="p-score">${center}</span>${side(match, 'visitante', 1)}</div>
    ${!played && place ? `<p class="p-place">${escapeHTML(place)}</p>` : ''}
  </li>`;
}
