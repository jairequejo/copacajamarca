import { supabase } from './supabase.js';
export async function activeTournamentId() {
  const { data, error } = await supabase.from('view_torneo_activo').select('id').single();
  if (error) throw error;
  return data.id;
}
export async function loadKnockoutResults() {
  const id = await activeTournamentId();
  const response = await supabase.from('eliminatorias_partidos').select('*,equipo_local:equipos!eliminatorias_partidos_equipo_local_id_fkey(nombre,logo_url),equipo_visitante:equipos!eliminatorias_partidos_equipo_visitante_id_fkey(nombre,logo_url)').eq('torneo_id', id).is('archivado_at', null);
  if (response.error && ['PGRST205', '42P01'].includes(response.error.code)) return { records: [], available: false };
  if (response.error) throw response.error;
  return { records: response.data || [], available: true };
}
export function tournamentFor(category, matches) {
  const ids = [...new Set(matches.filter(m => String(m.categoria) === String(category)).map(m => m.torneo_id).filter(Boolean))];
  return ids.length === 1 ? ids[0] : null;
}

export async function loadMatchesWithMetadata(fields) {
  const id = await activeTournamentId();
  const result=await supabase.from('partidos').select(`${fields},etapa,temporada`).eq('torneo_id', id);
  if(['42703','PGRST204'].includes(result.error?.code)&&/\b(etapa|temporada)\b/.test(result.error.message)) {
    return supabase.from('partidos').select(fields).eq('torneo_id', id);
  }
  return result;
}
