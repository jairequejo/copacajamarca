-- Las vistas consultan tablas con los permisos del usuario que las lee.
-- Torneos solo expone la edición activa al sitio y a las mesas.
grant select on public.torneos to anon, authenticated;
create policy torneos_read_active on public.torneos
  for select to anon, authenticated using (estado = 'ACTIVO');

alter view public.view_torneo_activo set (security_invoker = true);
alter view public.view_posiciones set (security_invoker = true);
