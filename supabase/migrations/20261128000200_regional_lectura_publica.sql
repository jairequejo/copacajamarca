-- El sitio público solo puede leer los partidos del campeonato activo.
-- La regla restrictiva se combina con las políticas de lectura existentes.
create policy partidos_anon_torneo_activo on public.partidos
  as restrictive for select to anon
  using (torneo_id in (select id from public.view_torneo_activo));

create policy eliminatorias_anon_torneo_activo on public.eliminatorias_partidos
  as restrictive for select to anon
  using (torneo_id in (select id from public.view_torneo_activo)
         and archivado_at is null);
