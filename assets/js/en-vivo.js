// "En vivo" solo aparece en los menús mientras hay al menos un partido en juego.
import { supabase } from './supabase.js';
import { activeTournamentId } from './eliminatorias-data.js?v=4';

const root = document.documentElement;
const show = live => root.classList.toggle('hay-vivo', live);

async function countLive(table, tournamentId) {
  let query = supabase.from(table).select('id', { count: 'exact', head: true }).eq('torneo_id', tournamentId).eq('estado', 'EN_VIVO');
  if (table === 'eliminatorias_partidos') query = query.is('archivado_at', null);
  const { count, error } = await query;
  if (error) throw error;
  return count || 0;
}

async function check() {
  if (document.hidden) return;
  try {
    const id = await activeTournamentId();
    const counts = await Promise.all(['partidos', 'eliminatorias_partidos'].map(table => countLive(table, id)));
    show(counts.some(count => count > 0));
  } catch (error) {
    // Ante un error de red se conserva el último estado conocido.
    console.warn('No se pudo consultar si hay partidos en vivo.', error.message);
  }
}

check();
setInterval(check, 60000);
document.addEventListener('visibilitychange', check);
