-- Permisos más estrictos sobre perfiles y pautas. No toca datos ni artículos.
-- Se puede ejecutar varias veces.

-- 1) El rol de un perfil solo lo cambia un administrador o el servidor.
create or replace function public.proteger_rol_perfil()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role
     and coalesce(auth.role(), '') in ('anon', 'authenticated')
     and not public.is_admin() then
    raise exception 'Solo un administrador puede cambiar el rol' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists proteger_rol_perfil on public.profiles;
create trigger proteger_rol_perfil
  before update on public.profiles
  for each row execute function public.proteger_rol_perfil();

-- 2) Las solicitudes de pauta entran por /api/pauta (clave de servicio), así
--    que nadie más que un administrador inserta directamente en la tabla.
drop policy if exists ad_insert_public on public.ad_submissions;

-- 3) Datos de contacto y de pago del anunciante: solo el servidor. El panel ya
--    los lee con la clave de servicio.
revoke select on public.ad_submissions from anon, authenticated;
grant select (
  id, created_at, advertiser_name, company, target_url, media_type, media_url,
  status, start_date, end_date, zones, sort_order
) on public.ad_submissions to anon, authenticated;
