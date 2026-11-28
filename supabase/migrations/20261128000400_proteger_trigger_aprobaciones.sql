-- Solo el motor de PostgreSQL invoca esta función mediante sus triggers.
revoke all on function public.registrar_aprobacion_admin()
  from public, anon, authenticated;
