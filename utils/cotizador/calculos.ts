// Cálculos del cotizador interno (/cotizador). Réplica de "TABLA DE AMORTIZACION.xlsx" (hoja de crédito simple con IVA sobre intereses).
// El arrendamiento con tasas se calcula en el servidor (RPC admin_cotizar_arrendamiento) porque las tasas son confidenciales.

export const IVA = 0.16;

export interface FilaAmortizacion {
  n: number;
  saldoInicial: number;
  interes: number;
  capital: number;
  iva: number;
  pago: number;
  saldoFinal: number;
}

export interface EntradaCredito {
  valor: number;         // precio de la unidad
  enganchePct: number;   // 0.10 = 10 %
  tasaAnual: number;     // 0.25 = 25 %
  plazo: number;         // meses
  comisionPct: number;   // comisión por apertura sobre el monto financiado (0.02 = 2 %)
}

export interface ResultadoCredito {
  valor: number;
  enganche: number;
  financiado: number;
  comision: number;
  pagoInicial: number;      // enganche + comisión por apertura
  pagoFijo: number;         // capital + interés (sin IVA)
  primerPago: number;       // primer mensualidad con IVA
  filas: FilaAmortizacion[];
  totalIntereses: number;
  totalIva: number;
  totalPagos: number;
  costoFinanciero: number;  // intereses + IVA de intereses + comisión
}

// Pago fijo de capital + interés (equivale a -PMT de Excel).
export function pagoFijo(monto: number, tasaAnual: number, plazo: number): number {
  const r = tasaAnual / 12;
  if (r === 0) return monto / plazo;
  return (monto * r) / (1 - Math.pow(1 + r, -plazo));
}

export function calcularCredito(e: EntradaCredito): ResultadoCredito {
  const enganche = e.valor * e.enganchePct;
  const financiado = e.valor - enganche;
  const comision = financiado * e.comisionPct;
  const pmt = pagoFijo(financiado, e.tasaAnual, e.plazo);
  const filas: FilaAmortizacion[] = [];
  let saldo = financiado;
  for (let n = 1; n <= e.plazo; n++) {
    const interes = saldo * (e.tasaAnual / 12);
    const capital = n === e.plazo ? saldo : pmt - interes; // la última cuota liquida el saldo exacto
    const iva = interes * IVA;
    const pago = interes + capital + iva;
    const saldoFinal = Math.max(saldo - capital, 0);
    filas.push({ n, saldoInicial: saldo, interes, capital, iva, pago, saldoFinal });
    saldo = saldoFinal;
  }
  const totalIntereses = filas.reduce((s, f) => s + f.interes, 0);
  const totalIva = filas.reduce((s, f) => s + f.iva, 0);
  const totalPagos = filas.reduce((s, f) => s + f.pago, 0);
  return {
    valor: e.valor,
    enganche,
    financiado,
    comision,
    pagoInicial: enganche + comision,
    pagoFijo: pmt,
    primerPago: filas[0]?.pago ?? 0,
    filas,
    totalIntereses,
    totalIva,
    totalPagos,
    costoFinanciero: totalIntereses + totalIva + comision,
  };
}

// ── Arrendamiento ───────────────────────────────────────────────────────────

export interface PlazoArrendamiento {
  plazo: number;
  tasa?: number;
  residual?: number;
  costoCotizacion?: number;
  renta: number;
  pagoAnticipadoSinIva?: number;
  primeraRentaAdelantada?: number;
  registroContrato?: number;
  comisionApertura?: number;
  ivaPagoInicial?: number;
  depositoGarantia?: number;
  pagoInicialTotal: number;
  ver?: number;
  rentasPorPlazo?: number;
  ahorroFiscal?: number;
  desembolsoTotal?: number;
}

export const CLAVES_EQUIPO: { clave: number; nombre: string }[] = [
  { clave: 1, nombre: 'Automóviles plan normal' },
  { clave: 3, nombre: 'Equipo de cómputo' },
  { clave: 4, nombre: 'Mobiliario y equipo de oficina' },
  { clave: 5, nombre: 'Maquinaria' },
  { clave: 6, nombre: 'Maquinaria especializada' },
];

export const fmt = (n: number | undefined | null, decimales = 2): string =>
  n === undefined || n === null || Number.isNaN(n)
    ? ''
    : (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: decimales, maximumFractionDigits: decimales });

export const fmtPct = (n: number, decimales = 2): string => (n * 100).toFixed(decimales).replace(/\.?0+$/, '') + '%';

// Texto de la fecha como en las cotizaciones: "5 DE NOVIEMBRE DE 2026"
const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
export function fechaLarga(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return '';
  return `${d} DE ${MESES[m - 1]} DE ${y}`;
}
export function fechaCorta(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return '';
  return `${d}/${MESES[m - 1].slice(0, 3)}/${y}`;
}
