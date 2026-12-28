-- Fix: expediente moral se marcaba "completo" sin ningún accionista registrado (2026-12-28)
-- Bug: _lead_resumen_documentos calculaba los documentos requeridos del accionista con un JOIN
-- contra lead_accionistas. Si el cliente nunca registró ningún accionista, ese JOIN no generaba
-- ningún requisito -> el cron revisar_expedientes_completos (cada 5 min) marcaba el expediente
-- como completo y avisaba al equipo, aunque el paso de Accionistas nunca se hubiera llenado.
-- Afectó al menos 3 leads: Francisco Cristopher Hernandez Gutierrez (2026-12-28),
-- Laura Estrada Zomera (2026-08-26) y Jose Luis Muñoz (2026-08-18).
--
-- Fix: si es persona moral y no hay ningún accionista registrado, se inserta un requisito
-- ('accionista_pendiente') que nunca se puede subir como documento -> el expediente queda
-- "faltan" hasta que el cliente registre al menos un accionista.

create or replace function public._lead_resumen_documentos(p_lead_id uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_moral boolean;
  v_distinto boolean;
  v_pasos boolean;
  v_n_acc int;
  v_total int;
  v_subidos int;
  v_faltan text[];
begin
  select coalesce(constitucion = 'Persona Moral', false), coalesce(domicilio_fiscal_distinto, false)
    into v_moral, v_distinto
    from public.leads where id = p_lead_id;
  select coalesce((select docs_por_pasos_activo from public.site_config limit 1), false) into v_pasos;

  create temporary table if not exists _exp_docs (tipo text, slot int, etiqueta text) on commit drop;
  truncate _exp_docs;

  insert into _exp_docs values
    ('constancia_situacion_fiscal', 1, 'Constancia de situación fiscal'),
    ('declaracion_anual', 1, public._document_label('declaracion_anual', 1));

  if v_pasos then
    -- Reglas del paso a paso: acuse aparte; domicilio operativo siempre; fiscal solo si es distinto
    insert into _exp_docs values
      ('acuse_declaracion_anual', 1, public._document_label('acuse_declaracion_anual', 1)),
      ('comprobante_domicilio_operativo', 1, 'Comprobante de domicilio operativo');
    if v_distinto then
      insert into _exp_docs values ('comprobante_domicilio_fiscal', 1, 'Comprobante de domicilio fiscal');
    end if;
  else
    -- Reglas del formulario anterior
    insert into _exp_docs values ('comprobante_domicilio_fiscal', 1, 'Comprobante de domicilio fiscal');
  end if;

  if v_moral then
    insert into _exp_docs values ('acta_constitutiva', 1, 'Acta constitutiva');
    if not v_pasos then
      insert into _exp_docs values ('comprobante_domicilio_operativo', 1, 'Comprobante de domicilio operativo');
    end if;
    select count(*) into v_n_acc from public.lead_accionistas where lead_id = p_lead_id;

    if v_n_acc = 0 then
      insert into _exp_docs values ('accionista_pendiente', 1, 'Registrar al menos un accionista (mínimo el representante legal)');
    else
      -- Representante legal (y, con el paso a paso, también el accionista mayoritario) o el único accionista
      insert into _exp_docs
      select x.tipo, a.slot_index + x.off, x.etq || ' (' || coalesce(nullif(a.nombre, ''), 'accionista ' || a.slot_index) || ')'
      from public.lead_accionistas a
      cross join (values
        ('ine_accionista', 0, 'INE del accionista — frente'),
        ('ine_accionista', 100, 'INE del accionista — reverso'),
        ('comprobante_domicilio_accionista', 0, 'Comprobante de domicilio del accionista'),
        ('constancia_situacion_fiscal_accionista', 0, 'Constancia fiscal del accionista')
      ) as x(tipo, off, etq)
      where a.lead_id = p_lead_id
        and (a.es_representante_legal or (v_pasos and a.es_mayoritario) or v_n_acc = 1);
    end if;
  else
    insert into _exp_docs values
      ('ine', 1, 'INE — frente'),
      ('ine', 2, 'INE — reverso'),
      ('comprobante_domicilio_particular', 1, 'Comprobante de domicilio particular');
    if v_pasos then
      insert into _exp_docs values ('comprobante_domicilio_operativo', 1, 'Comprobante de domicilio operativo');
    end if;
  end if;

  -- Estados de cuenta: 6 meses por cada banco que el cliente usó (con nombre guardado o con archivos subidos).
  -- Si no hay ninguno todavía, se espera uno.
  insert into _exp_docs
  select 'estado_cuenta', b.slot * 10 + m,
         'Estado de cuenta ' || coalesce(nullif(b.nombre, ''), 'banco ' || b.slot) || ' — mes ' || m
  from (
    select g.slot, (select nullif(x.nombre_banco, '') from public.lead_bancos x where x.lead_id = p_lead_id and x.slot_index = g.slot) as nombre
    from (
      select slot_index::int as slot from public.lead_bancos where lead_id = p_lead_id and nullif(nombre_banco, '') is not null
      union
      select (slot_index / 10)::int from public.lead_documentos where lead_id = p_lead_id and tipo_documento = 'estado_cuenta'
    ) g
    union all
    select 1, null
    where not exists (select 1 from public.lead_bancos where lead_id = p_lead_id and nullif(nombre_banco, '') is not null)
      and not exists (select 1 from public.lead_documentos where lead_id = p_lead_id and tipo_documento = 'estado_cuenta')
  ) b
  cross join generate_series(1, 6) as m;

  select count(*) into v_total from _exp_docs;
  select count(*) into v_subidos
    from _exp_docs e
    where exists (select 1 from public.lead_documentos d where d.lead_id = p_lead_id and d.tipo_documento = e.tipo and d.slot_index = e.slot);
  select coalesce(array_agg(e.etiqueta order by e.tipo, e.slot), '{}') into v_faltan
    from _exp_docs e
    where not exists (select 1 from public.lead_documentos d where d.lead_id = p_lead_id and d.tipo_documento = e.tipo and d.slot_index = e.slot);

  return jsonb_build_object('total', v_total, 'subidos', v_subidos, 'faltan', to_jsonb(v_faltan));
end;
$function$;
