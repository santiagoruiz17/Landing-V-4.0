// Motor de cálculo del Cotizador Exclusivo para Alianzas (/cotizador-alianzas).
// Crédito Simple reutiliza el motor ya validado contra documentos reales (ver utils/cotizador/calculos.ts).
// Arrendamiento usa una tasa y valor residual de referencia (rangos de mercado, no de una
// institución específica) — las tasas reales por alianza son confidenciales y viven en el
// cotizador interno (/cotizador, RPC admin_cotizar_arrendamiento).
import { calcularCredito, IVA, type ResultadoCredito } from '../cotizador/calculos';

export const TASA_CREDITO_SIMPLE_ALIANZAS = 0.25;

export function cotizarCreditoSimpleAlianza(
  monto: number, plazo: number, enganchePct: number,
): ResultadoCredito {
  return calcularCredito({
    valor: monto,
    enganchePct,
    tasaAnual: TASA_CREDITO_SIMPLE_ALIANZAS,
    plazo,
    comisionPct: 0,
  });
}

export const TASA_ARRENDAMIENTO_ALIANZAS = 0.21;
export const COMISION_APERTURA_ARRENDAMIENTO = 0.03;

// Valor residual de referencia por plazo (rangos típicos de mercado).
const VALOR_RESIDUAL_PCT: Record<number, number> = {
  12: 0.40,
  24: 0.30,
  36: 0.20,
  48: 0.15,
};

export interface ResultadoArrendamientoAlianza {
  valor: number;
  plazo: number;
  tasaAnual: number;
  rentaMensualSinIva: number;
  rentaMensualConIva: number;
  primeraRentaAdelantada: number;
  registroContrato: number;
  comisionApertura: number;
  ivaPagoInicial: number;
  depositoGarantia: number;
  pagoInicialTotal: number;
  valorResidual: number;
  valorResidualPct: number;
}

export function cotizarArrendamientoAlianza(monto: number, plazo: number): ResultadoArrendamientoAlianza {
  const r = TASA_ARRENDAMIENTO_ALIANZAS / 12;
  const vrPct = VALOR_RESIDUAL_PCT[plazo] ?? 0.20;
  const valorResidual = monto * vrPct;
  const valorPresenteResidual = valorResidual / Math.pow(1 + r, plazo);
  const baseAmortizar = monto - valorPresenteResidual;
  const rentaMensualSinIva = r === 0
    ? baseAmortizar / plazo
    : (baseAmortizar * r * Math.pow(1 + r, plazo)) / (Math.pow(1 + r, plazo) - 1);
  const rentaMensualConIva = rentaMensualSinIva * (1 + IVA);

  const comisionApertura = monto * COMISION_APERTURA_ARRENDAMIENTO;
  // Registro de contrato: no se cobra en las cotizaciones de referencia (se deja en 0, como en el machote real).
  const registroContrato = 0;
  // 1ª renta adelantada: igual a la renta mensual sin IVA.
  const primeraRentaAdelantada = rentaMensualSinIva;
  // Depósito en garantía: equivalente a una renta mensual (sin IVA), práctica común del mercado.
  const depositoGarantia = rentaMensualSinIva;
  // El IVA del pago inicial grava la comisión de apertura y la primera renta (el depósito, al ser
  // reembolsable, no causa IVA).
  const ivaPagoInicial = (comisionApertura + primeraRentaAdelantada) * IVA;
  const pagoInicialTotal = primeraRentaAdelantada + registroContrato + comisionApertura + ivaPagoInicial + depositoGarantia;

  return {
    valor: monto,
    plazo,
    tasaAnual: TASA_ARRENDAMIENTO_ALIANZAS,
    rentaMensualSinIva,
    rentaMensualConIva,
    primeraRentaAdelantada,
    registroContrato,
    comisionApertura,
    ivaPagoInicial,
    depositoGarantia,
    pagoInicialTotal,
    valorResidual,
    valorResidualPct: vrPct,
  };
}
