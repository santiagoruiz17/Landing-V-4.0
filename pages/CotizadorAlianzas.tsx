import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../components/home/Icon';
import { FirmaLogo } from '../components/home/FirmaLogo';
import { useSEO } from '../hooks/useSEO';
import { supabase } from '../lib/supabase';
import { EMAIL_REGEX, soloDigitos10 } from '../lib/validation';
import { fmt } from '../utils/cotizador/calculos';
import { cotizarCreditoSimpleAlianza, cotizarArrendamientoAlianza, TASA_CREDITO_SIMPLE_ALIANZAS } from '../utils/cotizadorAlianzas/calculos';
import { generarPdfCotizacionAlianza } from '../utils/cotizadorAlianzas/pdf';

type TipoCotizacion = 'simple' | 'arrendamiento';

const TERMS_SIMPLE = [12, 24, 36];
const TERMS_ARRENDAMIENTO = [12, 24, 36, 48];

const inputCls = (hasError?: boolean) =>
  `w-full px-3.5 py-2.5 rounded-xl bg-canvas border ${hasError ? 'border-red-400' : 'border-line'} text-sm text-ink focus:outline-none focus:border-brand transition-colors`;

function soloNumeros(value: string): string {
  const raw = value.replace(/[^\d]/g, '');
  return raw ? Number(raw).toLocaleString('en-US') : '';
}
function numeroDe(value: string): number {
  return Number(value.replace(/[^\d]/g, '')) || 0;
}

export const CotizadorAlianzas: React.FC = () => {
  useSEO({
    title: 'Cotizador Exclusivo para Alianzas | Firma 7',
    description: 'Genera cotizaciones institucionales de Crédito Simple y Arrendamiento para tus clientes.',
    canonical: 'https://firma7.com/cotizador-alianzas',
    noindex: true,
  });

  const [folio] = useState(() => `F7-ALZ-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`);

  const [tipo, setTipo] = useState<TipoCotizacion>('simple');
  const [plazo, setPlazo] = useState(24);
  const [plazosArrendamiento, setPlazosArrendamiento] = useState<number[]>([24]);

  // Asesor
  const [asesorNombre, setAsesorNombre] = useState('');
  const [asesorCorreo, setAsesorCorreo] = useState('');
  const [asesorTelefono, setAsesorTelefono] = useState('');

  // Cliente
  const [cliName, setCliName] = useState('');
  const [cliPhone, setCliPhone] = useState('');
  const [cliEmail, setCliEmail] = useState('');

  // Unidad
  const [unitModel, setUnitModel] = useState('');
  const [unitYear, setUnitYear] = useState('2026');
  const [unitSpecs, setUnitSpecs] = useState('');
  const [unitValue, setUnitValue] = useState('1,200,000');

  // Enganche (solo crédito simple)
  const [chkEnganche, setChkEnganche] = useState(false);
  const [enganchePctRaw, setEnganchePctRaw] = useState('20');
  const [engancheMontoRaw, setEngancheMontoRaw] = useState('240,000');
  const montoEditandoRef = useRef(false);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [ready, setReady] = useState(false);

  const valorUnidad = numeroDe(unitValue);

  const enganchePctNum = enganchePctRaw.trim() === '' ? NaN : Number(enganchePctRaw);
  const enganchePctValido = !Number.isNaN(enganchePctNum) && enganchePctNum >= 0 && enganchePctNum <= 90;
  const engancheMontoCalc = enganchePctValido ? valorUnidad * (enganchePctNum / 100) : 0;
  const enganchePctAplicado = tipo === 'simple' && chkEnganche && enganchePctValido ? enganchePctNum / 100 : 0;
  const engancheMonto = valorUnidad * enganchePctAplicado;

  // Mantiene sincronizado el campo de monto cuando el usuario edita el porcentaje (o cambia el
  // valor de la unidad); se omite el ciclo cuando el cambio vino del propio campo de monto.
  useEffect(() => {
    if (montoEditandoRef.current) { montoEditandoRef.current = false; return; }
    setEngancheMontoRaw(enganchePctValido ? Math.round(engancheMontoCalc).toLocaleString('en-US') : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enganchePctRaw, valorUnidad]);

  function onEngancheMontoChange(raw: string) {
    const formateado = soloNumeros(raw);
    montoEditandoRef.current = true;
    setEngancheMontoRaw(formateado);
    if (formateado.trim() === '') {
      setEnganchePctRaw('');
    } else {
      const monto = numeroDe(formateado);
      const pct = valorUnidad > 0 ? (monto / valorUnidad) * 100 : 0;
      setEnganchePctRaw(String(Math.round(Math.min(90, Math.max(0, pct)) * 100) / 100));
    }
  }

  const anioUnidad = Number(unitYear) || 0;
  const arrendamientoHabilitado = anioUnidad >= 2015 && anioUnidad <= 2027;

  // Plazo máximo de arrendamiento según el año de la unidad: 2015 solo admite hasta 24 meses,
  // 2016 hasta 36 meses, y de 2017 en adelante se permiten todos los plazos.
  const terminosArrendamiento = anioUnidad === 2015
    ? [12, 24]
    : anioUnidad === 2016
    ? [12, 24, 36]
    : TERMS_ARRENDAMIENTO;

  useEffect(() => {
    if (!arrendamientoHabilitado && tipo === 'arrendamiento') {
      setTipo('simple');
      setPlazo(24);
    }
  }, [arrendamientoHabilitado, tipo]);

  useEffect(() => {
    setPlazosArrendamiento(prev => {
      const filtrados = prev.filter(p => terminosArrendamiento.includes(p));
      return filtrados.length > 0 ? filtrados : [terminosArrendamiento[0]];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [terminosArrendamiento.join(',')]);

  const terminos = tipo === 'arrendamiento' ? terminosArrendamiento : TERMS_SIMPLE;
  const plazoValido = terminos.includes(plazo) ? plazo : terminos[1];

  const plazosSeleccionados = plazosArrendamiento.length > 0 ? [...plazosArrendamiento].sort((a, b) => a - b) : [terminosArrendamiento[0]];

  function toggleResultado(p: number) {
    setPlazosArrendamiento(prev => prev.includes(p) ? prev.filter(x => x !== p) : [...prev, p]);
  }

  function describirPlazos(lista: number[]): string {
    if (lista.length === 1) return `Plazo: ${lista[0]} meses`;
    return `Plazos: ${lista.slice(0, -1).join(', ')} y ${lista[lista.length - 1]} meses`;
  }

  const resultadoCredito = useMemo(
    () => cotizarCreditoSimpleAlianza(valorUnidad, plazoValido, enganchePctAplicado),
    [valorUnidad, plazoValido, enganchePctAplicado],
  );
  const resultadosArrendamiento = useMemo(
    () => plazosSeleccionados.map(p => cotizarArrendamientoAlianza(valorUnidad, p)),
    [valorUnidad, plazosSeleccionados.join(',')],
  );

  const [generando, setGenerando] = useState(false);
  const [correoEnviado, setCorreoEnviado] = useState(false);

  async function generarCotizacion() {
    const e: Record<string, string> = {};

    if (!asesorNombre.trim()) e.asesorNombre = 'Ingresa el nombre del asesor.';
    if (!EMAIL_REGEX.test(asesorCorreo.trim())) e.asesorCorreo = 'Correo electrónico inválido.';
    if (asesorTelefono.length !== 10) e.asesorTelefono = 'Ingresa 10 dígitos válidos.';

    if (!cliName.trim()) e.cliName = 'Ingresa el nombre del cliente.';
    if (cliPhone.length !== 10) e.cliPhone = 'Ingresa 10 dígitos válidos.';
    if (!EMAIL_REGEX.test(cliEmail.trim())) e.cliEmail = 'Correo electrónico inválido.';

    if (!unitModel.trim()) e.unitModel = 'Ingresa el modelo de la unidad.';
    if (!unitSpecs.trim()) e.unitSpecs = 'Ingresa las especificaciones de la unidad.';
    if (valorUnidad <= 0) e.unitValue = 'Por favor ingresa un valor a la unidad.';

    if (tipo === 'simple' && chkEnganche && !enganchePctValido) {
      e.enganche = 'Ingresa un porcentaje de enganche válido (0 a 90%).';
    }

    if (Object.keys(e).length > 0) e.form = 'Completa los campos marcados en rojo.';

    setErrors(e);
    setReady(false);
    if (Object.keys(e).length > 0) return;

    setGenerando(true);
    setCorreoEnviado(false);
    try {
      const { nombreArchivo, archivoBase64 } = await generarPdfCotizacionAlianza({
        tipo,
        valorUnidad,
        asesor: { nombre: asesorNombre.trim(), correo: asesorCorreo.trim(), telefono: asesorTelefono },
        cliente: { nombre: cliName.trim(), telefono: cliPhone, correo: cliEmail.trim() },
        unidad: { modelo: unitModel.trim(), anio: unitYear.trim(), specs: unitSpecs.trim() },
        credito: tipo === 'simple' ? { ...resultadoCredito, plazo: plazoValido } : undefined,
        arrendamientos: tipo === 'arrendamiento' ? resultadosArrendamiento : undefined,
        enganche: tipo === 'simple' && chkEnganche && enganchePctValido ? { monto: engancheMonto } : undefined,
      });
      setReady(true);

      // Correo al cliente con la cotización adjunta — mejor esfuerzo: si falla, la
      // descarga local ya ocurrió y no se bloquea al asesor por un error de correo.
      try {
        const { data } = await supabase.rpc('enviar_cotizacion_alianza_email', {
          p_nombre_cliente: cliName.trim(),
          p_correo_cliente: cliEmail.trim(),
          p_tipo: tipo,
          p_modelo: unitModel.trim(),
          p_anio: unitYear.trim(),
          p_valor_unidad: valorUnidad,
          p_pago_mensual: pagoMensual,
          p_plazo: plazoResumen,
          p_asesor_nombre: asesorNombre.trim(),
          p_pdf_base64: archivoBase64,
          p_pdf_filename: nombreArchivo,
        });
        setCorreoEnviado(!!(data as { sent?: boolean } | null)?.sent);
      } catch (err) {
        console.warn('No se pudo enviar el correo de la cotización al cliente:', err);
      }
    } finally {
      setGenerando(false);
    }
  }

  // Si hay un solo plazo de arrendamiento elegido, el resumen muestra ese plazo; si hay varios
  // (o ninguno), se queda fijo en 24 meses como referencia general.
  const plazoResumenArrendamiento = plazosSeleccionados.length === 1 ? plazosSeleccionados[0] : 24;
  const resultadoResumenArrendamiento = plazosSeleccionados.length === 1
    ? resultadosArrendamiento[0]
    : resultadosArrendamiento.find(r => r.plazo === 24) ?? resultadosArrendamiento[0];
  const plazoResumen = tipo === 'arrendamiento' ? plazoResumenArrendamiento : plazoValido;

  const pagoMensual = tipo === 'arrendamiento'
    ? resultadoResumenArrendamiento?.rentaMensualConIva ?? 0
    : resultadoCredito.primerPago;

  return (
    <div className="min-h-screen bg-canvas text-ink font-jakarta">
      {/* Hero Intro */}
      <section className="max-w-[1200px] mx-auto px-6 pt-12 pb-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="max-w-2xl space-y-2.5">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-brand-soft border border-brand/20 text-xs font-mono-brand font-semibold text-brand">
              <span>HERRAMIENTA EXCLUSIVA PARA ALIANZAS COMERCIALES</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-ink leading-tight">
              Cotizador de <span className="text-brand">Crédito Simple y Arrendamiento</span>
            </h1>
            <p className="text-sm sm:text-base text-muted leading-relaxed">
              Captura los datos de tu cliente y de la unidad para generar al instante la cotización institucional lista para entregar.
            </p>
          </div>
        </div>
      </section>

      {/* Main Bento: Form + Live Preview */}
      <section className="max-w-[1440px] mx-auto px-6 pb-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">

          {/* Left Form Card */}
          <div className="lg:col-span-5 bg-white border border-line rounded-3xl p-6 sm:p-8 space-y-6">
            <div className="border-b border-line pb-4 flex items-center justify-between">
              <div>
                <span className="font-mono-brand text-[11px] uppercase text-brand font-semibold">Captura de Cotización</span>
                <h2 className="text-xl font-bold text-ink mt-0.5">Datos del cliente y unidad</h2>
              </div>
              <Icon name="calculate" className="text-brand !text-[22px]" />
            </div>

            {/* Asesor que cotiza */}
            <div className="space-y-3">
              <span className="font-mono-brand text-[10px] uppercase text-muted font-semibold block">1. Datos del Asesor</span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-1">
                  <label className="block text-xs font-semibold text-ink mb-1">Nombre</label>
                  <input value={asesorNombre} onChange={e => setAsesorNombre(e.target.value)} placeholder="Tu nombre" className={inputCls(!!errors.asesorNombre)} />
                  {errors.asesorNombre && <p className="text-[11px] text-red-600 font-medium mt-1">{errors.asesorNombre}</p>}
                </div>
                <div className="sm:col-span-1">
                  <label className="block text-xs font-semibold text-ink mb-1">Correo</label>
                  <input type="email" value={asesorCorreo} onChange={e => setAsesorCorreo(e.target.value)} placeholder="tu@firma7.com" className={inputCls(!!errors.asesorCorreo)} />
                  {errors.asesorCorreo && <p className="text-[11px] text-red-600 font-medium mt-1">{errors.asesorCorreo}</p>}
                </div>
                <div className="sm:col-span-1">
                  <label className="block text-xs font-semibold text-ink mb-1">Teléfono (10 dígitos)</label>
                  <input
                    type="tel" inputMode="numeric" maxLength={10} value={asesorTelefono}
                    onChange={e => setAsesorTelefono(soloDigitos10(e.target.value))} placeholder="2221018592"
                    className={`${inputCls(!!errors.asesorTelefono)} font-mono`}
                  />
                  {errors.asesorTelefono && <p className="text-[11px] text-red-600 font-medium mt-1">{errors.asesorTelefono}</p>}
                </div>
              </div>
            </div>

            {/* Client Info */}
            <div className="space-y-3 pt-2 border-t border-line">
              <span className="font-mono-brand text-[10px] uppercase text-muted font-semibold block">2. Datos del Cliente</span>
              <div>
                <label className="block text-xs font-semibold text-ink mb-1">Nombre del cliente</label>
                <input value={cliName} onChange={e => setCliName(e.target.value)} placeholder="Ej. Roberto Sánchez Villarreal" className={inputCls(!!errors.cliName)} />
                {errors.cliName && <p className="text-[11px] text-red-600 font-medium mt-1">{errors.cliName}</p>}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">Teléfono (10 dígitos)</label>
                  <input
                    type="tel" maxLength={10} inputMode="numeric" value={cliPhone}
                    onChange={e => setCliPhone(soloDigitos10(e.target.value))} placeholder="2221018592"
                    className={`${inputCls(!!errors.cliPhone)} font-mono`}
                  />
                  {errors.cliPhone && <p className="text-[11px] text-red-600 font-medium mt-1">{errors.cliPhone}</p>}
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">Correo electrónico</label>
                  <input type="email" value={cliEmail} onChange={e => setCliEmail(e.target.value)} placeholder="cliente@empresa.com.mx" className={inputCls(!!errors.cliEmail)} />
                  {errors.cliEmail && <p className="text-[11px] text-red-600 font-medium mt-1">{errors.cliEmail}</p>}
                </div>
              </div>
            </div>

            {/* Unit Info */}
            <div className="space-y-3 pt-2 border-t border-line">
              <span className="font-mono-brand text-[10px] uppercase text-muted font-semibold block">3. Datos de la Unidad</span>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-8">
                  <label className="block text-xs font-semibold text-ink mb-1">Modelo</label>
                  <input value={unitModel} onChange={e => setUnitModel(e.target.value)} placeholder="Ej. Kenworth T680 / Toyota Hilux" className={inputCls(!!errors.unitModel)} />
                  {errors.unitModel && <p className="text-[11px] text-red-600 font-medium mt-1">{errors.unitModel}</p>}
                </div>
                <div className="sm:col-span-4">
                  <label className="block text-xs font-semibold text-ink mb-1">Año</label>
                  <input
                    type="text" inputMode="numeric" maxLength={4} value={unitYear}
                    onChange={e => setUnitYear(e.target.value.replace(/[^\d]/g, '').slice(0, 4))}
                    placeholder="2026" className={`${inputCls()} font-mono`}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-ink mb-1">Especificaciones de la unidad</label>
                <textarea
                  rows={2} value={unitSpecs} onChange={e => setUnitSpecs(e.target.value)}
                  placeholder="Ej. Tractocamión 6x4, motor Cummins X15, transmisión automática 12 vel., camarote..."
                  className={`${inputCls(!!errors.unitSpecs)} resize-none`}
                />
                {errors.unitSpecs && <p className="text-[11px] text-red-600 font-medium mt-1">{errors.unitSpecs}</p>}
              </div>
            </div>

            {/* Product Type Selector */}
            <div className="space-y-2 pt-2 border-t border-line">
              <span className="font-mono-brand text-[10px] uppercase text-muted font-semibold block">4. Tipo de Financiamiento</span>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button" onClick={() => { setTipo('simple'); setPlazo(24); }}
                  className={`p-3.5 rounded-2xl text-left border transition-all ${tipo === 'simple' ? 'bg-brand-soft border-brand/40' : 'bg-canvas border-line hover:border-brand'}`}
                >
                  <span className={`font-bold text-sm block ${tipo === 'simple' ? 'text-brand' : 'text-ink'}`}>Crédito Simple</span>
                  <span className="text-[11px] text-muted block mt-0.5">Plazos: 12, 24 y 36 meses</span>
                </button>
                <button
                  type="button" disabled={!arrendamientoHabilitado}
                  onClick={() => { if (arrendamientoHabilitado) { setTipo('arrendamiento'); setPlazo(24); } }}
                  className={`p-3.5 rounded-2xl text-left border transition-all ${
                    !arrendamientoHabilitado
                      ? 'bg-canvas border-line opacity-50 cursor-not-allowed'
                      : tipo === 'arrendamiento' ? 'bg-brand-soft border-brand/40' : 'bg-canvas border-line hover:border-brand'
                  }`}
                >
                  <span className={`font-bold text-sm block ${tipo === 'arrendamiento' && arrendamientoHabilitado ? 'text-brand' : 'text-ink'}`}>Arrendamiento</span>
                  <span className="text-[11px] text-muted block mt-0.5">
                    {arrendamientoHabilitado ? describirPlazos(terminosArrendamiento) : 'Disponible solo para unidades 2015–2027'}
                  </span>
                </button>
              </div>
            </div>

            {/* Financial Parameters */}
            <div className="space-y-4 pt-2 border-t border-line">
              <span className="font-mono-brand text-[10px] uppercase text-muted font-semibold block">5. Valor y Plazo</span>
              <div>
                <label className="block text-xs font-semibold text-ink mb-1">Valor con IVA (MXN)</label>
                <input
                  inputMode="numeric" value={unitValue}
                  onChange={e => setUnitValue(soloNumeros(e.target.value))}
                  className={`${inputCls(!!errors.unitValue)} font-mono font-bold`}
                />
                {errors.unitValue && <p className="text-[11px] text-red-600 font-medium mt-1">{errors.unitValue}</p>}
              </div>

              {tipo === 'simple' && (
                <div className="p-4 rounded-2xl bg-canvas border border-line space-y-3">
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input type="checkbox" checked={chkEnganche} onChange={e => setChkEnganche(e.target.checked)} className="w-4 h-4 rounded border-line accent-emerald-700 cursor-pointer" />
                    <span className="text-xs font-semibold text-ink">¿Aplica enganche?</span>
                  </label>
                  {chkEnganche && (
                    <div className="pt-1 space-y-1.5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-ink mb-1">Cantidad de enganche (MXN)</label>
                          <input
                            inputMode="numeric" value={engancheMontoRaw}
                            onChange={e => onEngancheMontoChange(e.target.value)}
                            className={`w-full px-3.5 py-2.5 rounded-xl bg-white border ${!enganchePctValido ? 'border-red-400' : 'border-line'} font-mono text-xs font-bold text-ink focus:outline-none focus:border-brand`}
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-ink mb-1">Porcentaje de enganche (%)</label>
                          <input
                            type="text" inputMode="decimal" value={enganchePctRaw}
                            onChange={e => setEnganchePctRaw(e.target.value.replace(/[^\d.]/g, ''))}
                            className={`w-full px-3.5 py-2.5 rounded-xl bg-white border ${!enganchePctValido ? 'border-red-400' : 'border-line'} font-mono text-xs font-bold text-brand focus:outline-none`}
                          />
                        </div>
                      </div>
                      {!enganchePctValido && (
                        <p className="text-[11px] text-red-600 font-medium">Ingresa un porcentaje de enganche (0 a 90%).</p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {tipo === 'arrendamiento' ? (
                <div>
                  <span className="block text-xs font-semibold text-ink mb-2">Plazos a cotizar (puedes elegir varios)</span>
                  <div className="grid gap-2.5 grid-cols-2 sm:grid-cols-4">
                    {terminos.map(t => (
                      <button
                        key={t} type="button" onClick={() => toggleResultado(t)}
                        className={`py-2.5 rounded-xl text-xs font-mono-brand transition-colors ${
                          plazosArrendamiento.includes(t) ? 'bg-brand-soft border border-brand/40 font-bold text-brand' : 'bg-canvas border border-line font-semibold text-ink hover:border-brand'
                        }`}
                      >
                        {t} meses
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div>
                  <span className="block text-xs font-semibold text-ink mb-2">Plazo seleccionado</span>
                  <div className="grid gap-2.5 grid-cols-3">
                    {terminos.map(t => (
                      <button
                        key={t} type="button" onClick={() => setPlazo(t)}
                        className={`py-2.5 rounded-xl text-xs font-mono-brand transition-colors ${
                          plazoValido === t ? 'bg-brand-soft border border-brand/40 font-bold text-brand' : 'bg-canvas border border-line font-semibold text-ink hover:border-brand'
                        }`}
                      >
                        {t} meses
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {errors.form && <p className="text-xs font-semibold text-red-600 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">{errors.form}</p>}
            {ready && Object.keys(errors).length === 0 && (
              <div className="text-xs font-semibold text-brand bg-brand-soft border border-brand/30 rounded-xl px-3.5 py-2.5 flex items-center gap-2">
                <Icon name="check_circle" className="!text-[18px]" />
                <span>
                  Cotización generada con los datos del cliente y la unidad.
                  {correoEnviado && ' Se envió por correo electrónico al cliente.'}
                </span>
              </div>
            )}

            <button
              type="button" onClick={generarCotizacion} disabled={generando}
              className="inline-flex items-center justify-center gap-2 w-full py-3.5 rounded-xl bg-brand hover:bg-brand-hover disabled:opacity-60 text-white text-xs font-semibold transition-colors"
            >
              <Icon name={generando ? 'progress_activity' : 'picture_as_pdf'} className={`!text-[18px] ${generando ? 'animate-spin' : ''}`} />
              {generando ? 'Generando…' : 'Generar cotización'}
            </button>
          </div>

          {/* Right Live Quote Preview */}
          <div className="lg:col-span-7 space-y-4">
            <div className="bg-white border border-line rounded-3xl p-6 sm:p-8 shadow-sm space-y-6">
              <div className="flex items-start justify-between border-b border-line pb-5">
                <div className="flex items-center gap-3">
                  <FirmaLogo variante="verde" className="h-8" />
                  <div>
                    <div className="font-mono-brand text-[10px] uppercase text-brand font-semibold">Cotización Institucional</div>
                  </div>
                </div>
                <div className="text-right">
                  <span className="font-mono-brand text-[10px] uppercase text-muted block">Folio</span>
                  <span className="font-mono-brand text-xs font-bold text-ink">{folio}</span>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-ink text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <span className="inline-block px-2.5 py-0.5 rounded-md bg-brand text-white font-mono-brand text-[10px] uppercase font-semibold">
                    {tipo === 'arrendamiento' ? 'Arrendamiento' : 'Crédito Simple'}
                  </span>
                  <div className="text-xs text-slate-300 mt-2">{tipo === 'arrendamiento' ? 'Renta mensual estimada (con IVA)' : 'Pago mensual estimado'}</div>
                  <div className="font-mono-brand text-2xl sm:text-3xl font-bold text-emerald-400 mt-0.5">{fmt(pagoMensual, 0)}</div>
                </div>
                <div className="sm:text-right space-y-1">
                  <div className="text-[11px] text-slate-300">Valor con IVA</div>
                  <div className="font-mono-brand text-sm font-bold text-white">{fmt(valorUnidad, 0)}</div>
                  {tipo === 'simple' && chkEnganche && enganchePctValido && (
                    <div className="font-mono-brand text-[11px] text-slate-300">Enganche: <span className="text-white font-semibold">{fmt(engancheMonto, 0)} ({enganchePctNum}%)</span></div>
                  )}
                  <div className="font-mono-brand text-xs text-emerald-400 font-semibold">Plazo: {plazoResumen} meses</div>
                </div>
              </div>

              <div className="space-y-2">
                <span className="font-mono-brand text-[10px] uppercase text-muted font-semibold block">Datos del Cliente</span>
                <div className="border border-line rounded-2xl divide-y divide-line text-xs">
                  <div className="flex items-center justify-between px-4 py-2.5">
                    <span className="text-muted">Nombre completo</span>
                    <span className="font-semibold text-ink text-right">{cliName.trim() || 'Por capturar'}</span>
                  </div>
                  <div className="flex items-center justify-between px-4 py-2.5">
                    <span className="text-muted">Teléfono</span>
                    <span className="font-mono font-semibold text-ink text-right">{cliPhone || 'Por capturar'}</span>
                  </div>
                  <div className="flex items-center justify-between px-4 py-2.5">
                    <span className="text-muted">Correo electrónico</span>
                    <span className="font-semibold text-ink text-right">{cliEmail.trim() || 'Por capturar'}</span>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <span className="font-mono-brand text-[10px] uppercase text-muted font-semibold block">Ficha Técnica de la Unidad</span>
                <div className="border border-line rounded-2xl divide-y divide-line text-xs">
                  <div className="flex items-center justify-between px-4 py-2.5">
                    <span className="text-muted">Modelo</span>
                    <span className="font-semibold text-ink text-right">{unitModel.trim() || 'Por capturar'}</span>
                  </div>
                  <div className="flex items-center justify-between px-4 py-2.5">
                    <span className="text-muted">Año</span>
                    <span className="font-mono font-semibold text-ink text-right">{unitYear.trim() || '2026'}</span>
                  </div>
                  <div className="px-4 py-3 space-y-1">
                    <span className="text-muted block">Especificaciones</span>
                    <span className="font-medium text-ink block leading-relaxed">{unitSpecs.trim() || 'Sin especificaciones capturadas aún.'}</span>
                  </div>
                </div>
              </div>

              {tipo === 'arrendamiento' && resultadosArrendamiento.length > 0 && (
                <div className="space-y-2">
                  <span className="font-mono-brand text-[10px] uppercase text-muted font-semibold block">Tabla de Arrendamiento</span>

                  {/* Varios plazos lado a lado no caben con cifras legibles en pantallas angostas
                      (se truncaban); en mobile se muestra una tarjeta por plazo en su lugar. */}
                  <table className="hidden sm:table w-full table-fixed text-xs border border-line rounded-2xl overflow-hidden">
                    <colgroup>
                      <col style={{ width: '30%' }} />
                      {resultadosArrendamiento.map(r => <col key={r.plazo} style={{ width: `${70 / resultadosArrendamiento.length}%` }} />)}
                    </colgroup>
                    <thead>
                      <tr className="bg-ink text-white">
                        <th className="px-4 py-3 text-left font-semibold">PLAZO</th>
                        {resultadosArrendamiento.map(r => (
                          <th key={r.plazo} className="px-4 py-3 text-right font-mono-brand font-semibold">{r.plazo}m</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      <tr className="bg-canvas">
                        <td className="px-4 py-2.5 font-semibold text-ink truncate" colSpan={resultadosArrendamiento.length + 1}>RENTA MENSUAL SIN I.V.A.</td>
                      </tr>
                      <tr>
                        <td className="px-4 py-3 text-muted"></td>
                        {resultadosArrendamiento.map(r => (
                          <td key={r.plazo} className="px-4 py-3 text-right font-mono text-ink truncate">{fmt(r.rentaMensualSinIva, 2)}</td>
                        ))}
                      </tr>
                      <tr className="bg-ink">
                        <td className="px-4 py-2.5 font-bold text-white tracking-widest truncate" colSpan={resultadosArrendamiento.length + 1}>PAGO INICIAL</td>
                      </tr>
                      {([
                        ['1ª renta adelantada', (r: typeof resultadosArrendamiento[number]) => r.primeraRentaAdelantada],
                        ['Registro de contrato', (r: typeof resultadosArrendamiento[number]) => r.registroContrato],
                        ['Comisión de apertura', (r: typeof resultadosArrendamiento[number]) => r.comisionApertura],
                        ['16% I.V.A.', (r: typeof resultadosArrendamiento[number]) => r.ivaPagoInicial],
                        ['Depósito en garantía', (r: typeof resultadosArrendamiento[number]) => r.depositoGarantia],
                      ] as const).map(([label, getVal]) => (
                        <tr key={label}>
                          <td className="px-4 py-3 text-muted truncate">{label}</td>
                          {resultadosArrendamiento.map(r => (
                            <td key={r.plazo} className="px-4 py-3 text-right font-mono text-ink truncate">{fmt(getVal(r), 2)}</td>
                          ))}
                        </tr>
                      ))}
                      <tr className="bg-brand-soft">
                        <td className="px-4 py-3 font-bold text-brand truncate">PAGO INICIAL TOTAL</td>
                        {resultadosArrendamiento.map(r => (
                          <td key={r.plazo} className="px-4 py-3 text-right font-mono font-bold text-brand truncate">{fmt(r.pagoInicialTotal, 2)}</td>
                        ))}
                      </tr>
                      <tr>
                        <td className="px-4 py-3 font-semibold text-ink truncate">V.E.R. SIN I.V.A.</td>
                        {resultadosArrendamiento.map(r => (
                          <td key={r.plazo} className="px-4 py-3 text-right font-mono font-semibold text-ink truncate">{fmt(r.valorResidual, 2)}</td>
                        ))}
                      </tr>
                    </tbody>
                  </table>

                  <div className="sm:hidden space-y-3">
                    {resultadosArrendamiento.map(r => (
                      <div key={r.plazo} className="border border-line rounded-2xl overflow-hidden">
                        <div className="bg-ink text-white px-4 py-2.5 flex items-center justify-between">
                          <span className="font-mono-brand text-xs font-bold">PLAZO: {r.plazo} MESES</span>
                          <span className="font-mono text-xs">{fmt(r.rentaMensualSinIva, 2)}<span className="text-slate-300"> /mes sin IVA</span></span>
                        </div>
                        <div className="divide-y divide-line text-xs">
                          {([
                            ['1ª renta adelantada', r.primeraRentaAdelantada],
                            ['Registro de contrato', r.registroContrato],
                            ['Comisión de apertura', r.comisionApertura],
                            ['16% I.V.A.', r.ivaPagoInicial],
                            ['Depósito en garantía', r.depositoGarantia],
                          ] as const).map(([label, valor]) => (
                            <div key={label} className="flex items-center justify-between px-4 py-2">
                              <span className="text-muted">{label}</span>
                              <span className="font-mono text-ink">{fmt(valor, 2)}</span>
                            </div>
                          ))}
                          <div className="flex items-center justify-between px-4 py-2.5 bg-brand-soft">
                            <span className="font-bold text-brand">Pago inicial total</span>
                            <span className="font-mono font-bold text-brand">{fmt(r.pagoInicialTotal, 2)}</span>
                          </div>
                          <div className="flex items-center justify-between px-4 py-2">
                            <span className="font-semibold text-ink">V.E.R. sin I.V.A.</span>
                            <span className="font-mono font-semibold text-ink">{fmt(r.valorResidual, 2)}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {tipo === 'simple' && (
                <div className="space-y-2">
                  <span className="font-mono-brand text-[10px] uppercase text-muted font-semibold block">
                    Producto: Crédito Simple · Tasa: {(TASA_CREDITO_SIMPLE_ALIANZAS * 100).toFixed(0)}% · Plazo: {plazoValido} meses
                  </span>
                  <div className="p-3 rounded-xl bg-brand-soft border border-brand/20 text-center">
                    <span className="font-mono-brand text-xs font-bold text-brand tracking-widest">TABLA DE AMORTIZACIÓN</span>
                  </div>
                  <div className="max-h-[28rem] overflow-y-auto border border-line rounded-2xl">
                    <table className="w-full table-fixed text-[9px] sm:text-xs">
                      <thead className="sticky top-0">
                        <tr className="bg-ink text-white">
                          <th className="w-[10%] sm:w-[7%] px-1.5 sm:px-3.5 py-2 sm:py-3 text-left font-semibold">#</th>
                          <th className="hidden sm:table-cell sm:w-[15%] px-3.5 py-3 text-right font-semibold">Saldo inicial</th>
                          <th className="hidden sm:table-cell sm:w-[15%] px-3.5 py-3 text-right font-semibold">Interés</th>
                          <th className="w-[30%] sm:w-[15%] px-1.5 sm:px-3.5 py-2 sm:py-3 text-right font-semibold truncate">Capital</th>
                          <th className="hidden sm:table-cell sm:w-[12%] px-3.5 py-3 text-right font-semibold">IVA</th>
                          <th className="w-[30%] sm:w-[16%] px-1.5 sm:px-3.5 py-2 sm:py-3 text-right font-semibold truncate">Pago mens.</th>
                          <th className="w-[30%] sm:w-[20%] px-1.5 sm:px-3.5 py-2 sm:py-3 text-right font-semibold truncate">Saldo final</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {resultadoCredito.filas.map(f => (
                          <tr key={f.n} className="odd:bg-canvas/50">
                            <td className="px-1.5 sm:px-3.5 py-2 sm:py-2.5 font-mono text-ink">{f.n}</td>
                            <td className="hidden sm:table-cell px-3.5 py-2.5 text-right font-mono text-ink">{fmt(f.saldoInicial, 2)}</td>
                            <td className="hidden sm:table-cell px-3.5 py-2.5 text-right font-mono text-ink">{fmt(f.interes, 2)}</td>
                            <td className="px-1.5 sm:px-3.5 py-2 sm:py-2.5 text-right font-mono text-ink truncate">{fmt(f.capital, 2)}</td>
                            <td className="hidden sm:table-cell px-3.5 py-2.5 text-right font-mono text-ink">{fmt(f.iva, 2)}</td>
                            <td className="px-1.5 sm:px-3.5 py-2 sm:py-2.5 text-right font-mono font-semibold text-brand truncate">{fmt(f.pago, 2)}</td>
                            <td className="px-1.5 sm:px-3.5 py-2 sm:py-2.5 text-right font-mono text-ink truncate">{fmt(f.saldoFinal, 2)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="sm:hidden text-[10px] text-muted leading-relaxed">
                    Vista simplificada para pantallas pequeñas. La tabla completa (saldo inicial, interés e IVA) se incluye en el PDF.
                  </p>
                </div>
              )}

              <div className="p-4 rounded-2xl bg-canvas border border-line text-[11px] text-muted leading-relaxed">
                Cotización informativa elaborada a través de la red de alianzas de <strong className="text-ink">Firma 7 · SOC Asesores</strong> (cobertura nacional, asesoría sin costo). Sujeta a dictamen y análisis documental ante nuestras más de 20 instituciones financieras bajo contrato.
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
