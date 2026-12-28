begin;
create table public.tipos_equipos (
 nombre text primary key check (nombre=upper(btrim(nombre)) and char_length(nombre) between 1 and 100)
);
alter table public.tipos_equipos enable row level security;
revoke all on public.tipos_equipos from public, anon, authenticated;
grant select,insert on public.tipos_equipos to authenticated;
create policy tipos_equipos_lectura on public.tipos_equipos for select to authenticated using (
 exists(select 1 from public.usuarios_disponibilidad u where u.usuario_id=(select auth.uid()) and u.activo)
);
create policy tipos_equipos_alta_admin on public.tipos_equipos for insert to authenticated with check (
 exists(select 1 from public.usuarios_disponibilidad u where u.usuario_id=(select auth.uid()) and u.activo and u.rol='admin')
);
insert into public.tipos_equipos(nombre)
select distinct upper(btrim(tipo_equipo)) from public.equipos where nullif(btrim(tipo_equipo),'') is not null and length(btrim(tipo_equipo))<=100 on conflict do nothing;

-- Existing admin clients may continue to enter a new type directly in the equipment form.
-- All authenticated non-admin actors, including a Tower calling the registration RPC, can only use existing types.
create function flota_privada.validar_tipo_equipo_v63() returns trigger language plpgsql set search_path='' as $$
declare actor uuid := auth.uid(); nombre_tipo text; admin_actor boolean;
begin
 if tg_op='UPDATE' and new.tipo_equipo is not distinct from old.tipo_equipo then return new; end if;
 nombre_tipo:=nullif(upper(btrim(new.tipo_equipo)),'');
 if nombre_tipo is null then
   if tg_op='INSERT' then raise exception 'Selecciona un tipo de equipo' using errcode='23514'; end if;
   raise exception 'No se puede quitar un tipo asignado; selecciona un tipo existente' using errcode='23514';
 end if;
 if length(nombre_tipo)>100 then raise exception 'El tipo de equipo excede 100 caracteres'; end if;
 if not exists(select 1 from public.tipos_equipos t where t.nombre=nombre_tipo) then
   admin_actor:=exists(select 1 from public.usuarios_disponibilidad u where u.usuario_id=actor and u.activo and u.rol='admin');
   if not admin_actor and not (actor is null and current_user not in ('anon','authenticated')) then
     raise exception 'Solo el administrador puede agregar tipos de equipo nuevos' using errcode='42501';
   end if;
   insert into public.tipos_equipos(nombre) values(nombre_tipo) on conflict do nothing;
 end if;
 new.tipo_equipo:=nombre_tipo;
 return new;
end $$;
revoke all on function flota_privada.validar_tipo_equipo_v63() from public, anon, authenticated;
create trigger equipos_catalogo_tipo_v63 before insert or update of tipo_equipo on public.equipos for each row execute function flota_privada.validar_tipo_equipo_v63();

create function flota_privada.sync_tipo_equipo_v63() returns trigger language plpgsql security definer set search_path='' as $$
declare uid uuid;
begin
 for uid in select usuario_id from public.usuarios_disponibilidad where activo order by usuario_id loop
   update public.flota_sync set catalogo=catalogo+1 where usuario_id=uid;
 end loop;
 return null;
end $$;
revoke all on function flota_privada.sync_tipo_equipo_v63() from public, anon, authenticated;
create trigger tipos_equipos_sync_v63 after insert on public.tipos_equipos for each row execute function flota_privada.sync_tipo_equipo_v63();

create schema flota_alta_privada;
revoke all on schema flota_alta_privada from public, anon, authenticated;
-- Dedicated registration function: only permitted form fields are accepted;
-- no access to any existing unassigned equipment, user account or history is granted.
create function flota_alta_privada.registrar_equipo_v63(p_numero text,p_tipo text,p_categoria text,p_ubicacion text,p_frente text,p_icono_id text,p_icono_color text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); actor_role text; new_id uuid;
begin
 if actor is null then raise exception 'Inicia sesión' using errcode='42501'; end if;
 select rol into actor_role from public.usuarios_disponibilidad where usuario_id=actor and activo;
 if actor_role is null or actor_role not in ('admin','torre_control') then raise exception 'Tu rol no permite registrar equipos' using errcode='42501'; end if;
 if char_length(btrim(coalesce(p_numero,''))) not between 1 and 40 then raise exception 'Indica un número de equipo válido'; end if;
 if char_length(btrim(coalesce(p_tipo,''))) not between 1 and 100 then raise exception 'Selecciona un tipo de equipo'; end if;
 if p_categoria is null or p_categoria not in ('PRINCIPAL','AUXILIAR','IMPLEMENTO') then raise exception 'Selecciona una categoría válida'; end if;
 if char_length(coalesce(p_ubicacion,''))>120 or char_length(coalesce(p_frente,''))>100 then raise exception 'Ubicación o frente demasiado largo'; end if;
 -- Validate the actual account even though the function is running with elevated rights.
 if actor_role='torre_control' and not exists(select 1 from public.tipos_equipos where nombre=upper(btrim(p_tipo))) then raise exception 'Solo el administrador puede agregar tipos de equipo nuevos' using errcode='42501'; end if;
 insert into public.equipos(numero_equipo,tipo_equipo,categoria,ubicacion,frente,icono_id,icono_color)
 values(upper(btrim(p_numero)),upper(btrim(p_tipo)),p_categoria,nullif(btrim(p_ubicacion),''),nullif(btrim(p_frente),''),nullif(p_icono_id,''),nullif(p_icono_color,'')) returning id into new_id;
 if actor_role='torre_control' then
   update public.usuarios_disponibilidad set equipos_asignados=array_append(equipos_asignados,new_id) where usuario_id=actor and activo and rol='torre_control';
   if not found then raise exception 'La cuenta cambió de permisos, vuelve a iniciar sesión' using errcode='42501'; end if;
 end if;
 return new_id;
end $$;
revoke all on function flota_alta_privada.registrar_equipo_v63(text,text,text,text,text,text,text) from public, anon, authenticated;
grant usage on schema flota_alta_privada to authenticated;
grant execute on function flota_alta_privada.registrar_equipo_v63(text,text,text,text,text,text,text) to authenticated;
create function public.rpc_registrar_equipo_v63(p_numero text,p_tipo text,p_categoria text,p_ubicacion text,p_frente text,p_icono_id text,p_icono_color text)
returns uuid language sql security invoker set search_path='' as $$ select flota_alta_privada.registrar_equipo_v63(p_numero,p_tipo,p_categoria,p_ubicacion,p_frente,p_icono_id,p_icono_color) $$;
revoke all on function public.rpc_registrar_equipo_v63(text,text,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.rpc_registrar_equipo_v63(text,text,text,text,text,text,text) to authenticated;
commit;
