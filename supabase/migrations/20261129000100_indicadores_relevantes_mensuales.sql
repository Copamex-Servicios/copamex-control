begin;

create table private.indicadores_relevantes_mensuales (
  mes date primary key check (extract(day from mes) = 1),
  valores jsonb not null check (jsonb_typeof(valores) = 'object'),
  revision integer not null default 1 check (revision >= 1),
  actualizado_en timestamptz not null default clock_timestamp(),
  actualizado_por uuid
);
alter table private.indicadores_relevantes_mensuales enable row level security;
revoke all on private.indicadores_relevantes_mensuales from public, anon, authenticated, service_role;

-- Carga inicial del informe de octubre de 2026, sin atribuirla a una cuenta.
insert into private.indicadores_relevantes_mensuales(mes, valores)
values ('2026-10-01', '{
  "uf_promedio":940.55, "mezcla_ptar_pct":76, "mezcla_aimsu_pct":24,
  "essity_colector":34343, "agua_pemex":23, "agua_aimsu":131455, "agua_pozo":31111,
  "agua_uf":29157, "agua_ptar":118324, "agua_total":280913, "ptar_colector_diario":3880,
  "aimsu_essity":4683, "vapor_costo":231.57, "vapor_diario":1275, "vapor_impacto":-719571.51,
  "gas_precio":2.5134, "energia_consumo":364391, "energia_diferencia":2982,
  "energia_precio":0.6648, "energia_sentido":"decremento"
}'::jsonb) on conflict (mes) do nothing;

-- Devuelve cantidades como texto para preservar la precisión al pasar por JavaScript.
create function private.presentar_indicadores_relevantes(r private.indicadores_relevantes_mensuales)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('revision', r.revision, 'valores',
    (select jsonb_object_agg(e.key, e.value) from jsonb_each_text(r.valores) e));
$$;
revoke all on function private.presentar_indicadores_relevantes(private.indicadores_relevantes_mensuales)
  from public, anon, authenticated, service_role;

create function public.consultar_indicadores_relevantes(p_mes date, p_incluir_anterior boolean default false)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.es_admin() then
    raise exception using errcode = '42501', message = 'Solo Administración puede consultar los indicadores.';
  end if;
  if p_mes is null or extract(day from p_mes) <> 1 or p_mes < date '0001-02-01' or p_mes > date '9999-12-01' then
    raise exception using errcode = '22023', message = 'Selecciona un mes válido.';
  end if;
  return jsonb_build_object(
    'actual', (select private.presentar_indicadores_relevantes(r)
      from private.indicadores_relevantes_mensuales r where r.mes = p_mes),
    'anterior', case when p_incluir_anterior then
      (select private.presentar_indicadores_relevantes(r) from private.indicadores_relevantes_mensuales r
       where r.mes = (p_mes - interval '1 month')::date) end
  );
end;
$$;

create function public.guardar_indicadores_relevantes(p_mes date, p_valores jsonb, p_revision integer)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  cuenta uuid := auth.uid();
  r private.indicadores_relevantes_mensuales%rowtype;
  clave text;
  dato jsonb;
  texto text;
  decimales integer;
  cantidad numeric;
  cambios jsonb := '{}'::jsonb;
begin
  if cuenta is null or not private.es_admin() then
    raise exception using errcode = '42501', message = 'Solo Administración puede guardar los indicadores.';
  end if;
  if p_mes is null or extract(day from p_mes) <> 1 or p_mes < date '0001-02-01' or p_mes > date '9999-12-01'
    or jsonb_typeof(p_valores) is distinct from 'object' or p_revision < 1 then
    raise exception using errcode = '22023', message = 'Revisa el periodo y los datos del reporte.';
  end if;

  for clave, dato in select key, value from jsonb_each(p_valores) loop
    texto := dato #>> '{}';
    if jsonb_typeof(dato) is distinct from 'string' or length(texto) > 18 then
      raise exception using errcode = '22023', message = 'Se recibió un indicador inválido.';
    end if;
    if clave = 'energia_sentido' then
      if texto not in ('incremento', 'decremento', 'sin cambio') then
        raise exception using errcode = '22023', message = 'El sentido de la diferencia eléctrica no es válido.';
      end if;
      cambios := cambios || jsonb_build_object(clave, texto);
      continue;
    end if;
    decimales := case
      when clave in ('uf_promedio','mezcla_ptar_pct','mezcla_aimsu_pct','vapor_costo','vapor_impacto') then 2
      when clave in ('gas_precio','energia_precio') then 4
      when clave in ('essity_colector','agua_pemex','agua_aimsu','agua_pozo','agua_uf','agua_ptar','agua_total',
        'ptar_colector_diario','aimsu_essity','vapor_diario','energia_consumo','energia_diferencia') then 0
    end;
    if decimales is null or texto !~ '^-?(0|[1-9][0-9]{0,11})([.][0-9]+)?$'
      or (left(texto,1) = '-' and clave <> 'vapor_impacto')
      or length(split_part(texto,'.',2)) > decimales then
      raise exception using errcode = '22023', message = 'Se recibió un indicador numérico inválido.';
    end if;
    cantidad := texto::numeric;
    if clave in ('mezcla_ptar_pct','mezcla_aimsu_pct') and cantidad > 100 then
      raise exception using errcode = '22023', message = 'Los porcentajes deben estar entre 0 y 100.';
    end if;
    cambios := cambios || jsonb_build_object(clave, cantidad);
  end loop;
  if cambios = '{}'::jsonb or (cambios ? 'energia_sentido') <> (cambios ? 'energia_diferencia') then
    raise exception using errcode = '22023', message = 'Captura algún indicador y registra juntos el sentido y la diferencia eléctrica.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('copamex:indicadores-relevantes:' || (p_mes - date '2000-01-01')::text, 0));
  select * into r from private.indicadores_relevantes_mensuales where mes = p_mes;
  if found then
    if r.valores @> cambios then
      return private.presentar_indicadores_relevantes(r);
    end if;
    if r.revision is distinct from p_revision then
      raise exception using errcode = '40001', message = 'Los indicadores cambiaron. Vuelve a importar el Word antes de guardar.';
    end if;
    update private.indicadores_relevantes_mensuales
      set valores = valores || cambios, revision = revision + 1,
          actualizado_en = clock_timestamp(), actualizado_por = cuenta
      where mes = p_mes returning * into r;
  else
    if p_revision is not null then
      raise exception using errcode = '40001', message = 'Los indicadores cambiaron. Vuelve a importar el Word antes de guardar.';
    end if;
    insert into private.indicadores_relevantes_mensuales(mes, valores, actualizado_por)
    values (p_mes, cambios, cuenta) returning * into r;
  end if;
  return private.presentar_indicadores_relevantes(r);
end;
$$;

alter function public.consultar_indicadores_relevantes(date,boolean) owner to postgres;
alter function public.guardar_indicadores_relevantes(date,jsonb,integer) owner to postgres;
revoke all on function public.consultar_indicadores_relevantes(date,boolean),
  public.guardar_indicadores_relevantes(date,jsonb,integer) from public, anon, authenticated, service_role;
grant execute on function public.consultar_indicadores_relevantes(date,boolean),
  public.guardar_indicadores_relevantes(date,jsonb,integer) to authenticated;
notify pgrst, 'reload schema';
commit;
