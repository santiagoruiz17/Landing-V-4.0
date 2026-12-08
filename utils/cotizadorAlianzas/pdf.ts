import jsPDF from 'jspdf';
import { fechaLarga } from '../cotizador/calculos';
import type { ResultadoCredito } from '../cotizador/calculos';
import type { ResultadoArrendamientoAlianza } from './calculos';
import { TASA_CREDITO_SIMPLE_ALIANZAS } from './calculos';

const VERDE: [number, number, number] = [0, 110, 72];
const TINTA: [number, number, number] = [9, 13, 22];
const GRIS: [number, number, number] = [82, 96, 119];
const LINEA: [number, number, number] = [226, 232, 240];
const FILA_PAR: [number, number, number] = [246, 248, 247];

const M = 16;
const LOGO_RATIO = 3300 / 960; // ancho / alto del logo oficial (public/email-logo.png)
const LOGO_W = 56;
const PIE_ALTO = 16; // espacio reservado para el pie de página en cada hoja

export interface DatosAsesor {
  nombre: string;
  correo: string;
  telefono: string;
}

export interface DatosCliente {
  nombre: string;
  telefono: string;
  correo: string;
}

export interface DatosUnidad {
  modelo: string;
  anio: string;
  specs: string;
}

export interface CotizacionAlianzaInput {
  tipo: 'simple' | 'arrendamiento';
  valorUnidad: number;
  asesor: DatosAsesor;
  cliente: DatosCliente;
  unidad: DatosUnidad;
  credito?: ResultadoCredito & { plazo: number };
  arrendamientos?: ResultadoArrendamientoAlianza[];
  enganche?: { monto: number };
}

// Formato sin "$" usado en la tabla de arrendamiento del machote real.
function fmtPlano(n: number): string {
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Formato con "$" usado en la tabla de amortización de crédito simple del machote real.
function fmtDinero(n: number): string {
  return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function sanitizarArchivo(s: string): string {
  return s.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim();
}

// "7 DE DICIEMBRE DE 2026" → "7 de diciembre de 2026" — el formato usado en el machote de Word.
function fechaMachote(): string {
  return fechaLarga(new Date().toISOString().slice(0, 10)).toLowerCase();
}

async function cargarLogo(): Promise<string | null> {
  try {
    const res = await fetch('/email-logo.png');
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((ok) => {
      const fr = new FileReader();
      fr.onloadend = () => ok(fr.result as string);
      fr.onerror = () => ok(null);
      fr.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

interface Contexto { doc: jsPDF; W: number; logo: string | null }

// Encabezado completo (logo + fecha), usado solo en la primera página. La fecha va alineada a la
// derecha y nunca se trunca ni rompe el diseño: aunque el mes sea más largo ("septiembre" vs
// "mayo"), el texto simplemente crece hacia la izquierda, lejos del logo.
function encabezadoPrincipal(c: Contexto): number {
  const { doc, W, logo } = c;
  doc.setFillColor(...VERDE);
  doc.rect(0, 0, W, 3, 'F');
  if (logo) doc.addImage(logo, 'PNG', M - 4, 8, LOGO_W, LOGO_W / LOGO_RATIO, undefined, 'FAST');
  else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(...TINTA);
    doc.text('Firma 7 · SOC Asesores', M, 18);
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(...TINTA);
  doc.text(fechaMachote(), W - M, 18, { align: 'right' });

  const y = 8 + LOGO_W / LOGO_RATIO + 6;
  doc.setDrawColor(...VERDE);
  doc.setLineWidth(0.4);
  doc.line(M, y, W - M, y);
  return y + 10;
}

// Encabezado reducido para páginas de continuación (tabla de amortización larga).
function encabezadoContinuacion(c: Contexto): number {
  const { doc, W, logo } = c;
  doc.setFillColor(...VERDE);
  doc.rect(0, 0, W, 3, 'F');
  if (logo) doc.addImage(logo, 'PNG', M - 4, 7, 38, 38 / LOGO_RATIO, undefined, 'FAST');
  return 7 + 38 / LOGO_RATIO + 6;
}

function pie(doc: jsPDF, W: number) {
  const H = doc.internal.pageSize.getHeight();
  const total = doc.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    doc.setDrawColor(...LINEA);
    doc.setLineWidth(0.3);
    doc.line(M, H - 14, W - M, H - 14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...VERDE);
    doc.text('Juntos, lo hacemos real', M, H - 9);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...GRIS);
    doc.text('firma7.com', W / 2, H - 9, { align: 'center' });
    if (total > 1) doc.text(`Página ${i} de ${total}`, W - M, H - 9, { align: 'right' });
    doc.setFillColor(...VERDE);
    doc.rect(0, H - 2.2, W, 2.2, 'F');
  }
}

function parrafo(doc: jsPDF, texto: string, x: number, y: number, ancho: number, opts?: { tamano?: number; cursiva?: boolean; interlineado?: number }): number {
  const tamano = opts?.tamano ?? 10.5;
  const interlineado = opts?.interlineado ?? tamano * 0.46;
  doc.setFont('helvetica', opts?.cursiva ? 'italic' : 'normal');
  doc.setFontSize(tamano);
  doc.setTextColor(...TINTA);
  const lineas = doc.splitTextToSize(texto, ancho);
  doc.text(lineas, x, y);
  return y + lineas.length * interlineado + 3.5;
}

export interface ResultadoPdfCotizacionAlianza {
  nombreArchivo: string;
  archivoBase64: string;
}

// Convierte los bytes del PDF a base64 para poder enviarlos como adjunto por correo
// (el archivo ya se descargó local vía doc.save(); esto es la misma data, solo recodificada).
function bytesABase64(bytes: Uint8Array): string {
  let binario = '';
  for (let i = 0; i < bytes.length; i++) binario += String.fromCharCode(bytes[i]);
  return btoa(binario);
}

export async function generarPdfCotizacionAlianza(input: CotizacionAlianzaInput): Promise<ResultadoPdfCotizacionAlianza> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const anchoTexto = W - 2 * M;
  const logo = await cargarLogo();
  const ctx: Contexto = { doc, W, logo };

  let y = encabezadoPrincipal(ctx);

  const nombreCliente = input.cliente.nombre || 'Cliente';
  const unidadTexto = `${input.unidad.modelo || 'unidad'}${input.unidad.anio ? ' ' + input.unidad.anio : ''}`;
  const valorTexto = fmtDinero(input.valorUnidad).replace('.00', '');

  // Bloque de cliente (como en el machote de Word: nombre en negritas antes del saludo).
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...TINTA);
  doc.text(nombreCliente, M, y);
  y += 9;

  // Salutación
  y = parrafo(doc, `Estimado ${nombreCliente}:`, M, y, anchoTexto, { tamano: 10.5 });
  y += 2;

  // Cuerpo de la carta: texto tal cual el machote de Word, para ambos productos.
  const tipoTexto = input.tipo === 'arrendamiento' ? 'arrendamiento' : 'crédito simple';
  const specsTexto = input.unidad.specs.trim() || 'sin especificaciones adicionales';
  y = parrafo(
    doc,
    'Para nosotros es un gusto saludarte. Sabemos que contar con acceso a capital de manera ágil y con condiciones transparentes es fundamental para el crecimiento, la operación y los proyectos estratégicos de cualquier negocio.',
    M, y, anchoTexto,
  );
  const engancheTexto = input.tipo === 'simple' && input.enganche
    ? ` con enganche de: ${fmtDinero(input.enganche.monto).replace('.00', '')}`
    : '';
  y = parrafo(
    doc,
    `Con el objetivo de brindarte un panorama claro sobre el tipo de soluciones que manejamos, hemos preparado el siguiente escenario preliminar de ${tipoTexto} para la compra de la unidad ${unidadTexto} con las siguientes especificaciones: ${specsTexto} con un precio de ${valorTexto} (IVA incluido)${engancheTexto}, la tabla sería de la siguiente forma:`,
    M, y, anchoTexto,
  );
  y += 3;

  if (input.tipo === 'arrendamiento') {
    const arr = (input.arrendamientos ?? []).slice().sort((a, b) => a.plazo - b.plazo);
    const nCols = arr.length;
    const colLabelW = 48;
    const colW = (anchoTexto - colLabelW) / Math.max(nCols, 1);

    function filaTabla(label: string, getValor: (r: ResultadoArrendamientoAlianza) => number, destacada = false, bold = false) {
      doc.setFont('helvetica', bold || destacada ? 'bold' : 'normal');
      doc.setFontSize(9);
      doc.setTextColor(...(destacada ? VERDE : TINTA));
      doc.text(label, M, y);
      arr.forEach((r, i) => {
        const x = M + colLabelW + colW * (i + 1) - 2;
        doc.text(fmtPlano(getValor(r)), x, y, { align: 'right' });
      });
      y += 7;
    }

    // Encabezado PLAZO
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...TINTA);
    doc.text('PLAZO :', M, y);
    arr.forEach((r, i) => {
      const x = M + colLabelW + colW * (i + 1) - 2;
      doc.text(`${r.plazo} MESES`, x, y, { align: 'right' });
    });
    y += 9;

    filaTabla('RENTA MENSUAL SIN I.V.A. :', r => r.rentaMensualSinIva);
    y += 6;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...TINTA);
    doc.text('P A G O   I N I C I A L', W / 2, y, { align: 'center' });
    y += 9;

    filaTabla('1ª RENTA ADELANTADA :', r => r.primeraRentaAdelantada);
    filaTabla('REGISTRO DE CONTRATO :', r => r.registroContrato);
    filaTabla('COMISIÓN DE APERTURA :', r => r.comisionApertura);
    filaTabla('16 % I.V.A. :', r => r.ivaPagoInicial);
    filaTabla('DEPOSITO EN GARANTIA :', r => r.depositoGarantia);
    filaTabla('PAGO INICIAL TOTAL :', r => r.pagoInicialTotal, true);
    y += 6;
    filaTabla('V. E. R. SIN I.V.A. :', r => r.valorResidual, false, true);
    y += 8;
  } else if (input.credito) {
    const c = input.credito;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...TINTA);
    doc.text(`Producto: Crédito Simple     Tasa: ${(TASA_CREDITO_SIMPLE_ALIANZAS * 100).toFixed(0)}%     Plazo: ${c.plazo} meses`, M, y);
    y += 7;

    doc.setFillColor(...VERDE);
    doc.roundedRect(M, y, anchoTexto, 9, 1.5, 1.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(255, 255, 255);
    doc.text('TABLA DE AMORTIZACIÓN', W / 2, y + 6, { align: 'center' });
    y += 12;

    const cols = [
      { label: '#', w: 9, align: 'left' as const, get: (f: typeof c.filas[number]) => String(f.n) },
      { label: 'SALDO INICIAL', w: 27, align: 'right' as const, get: (f: typeof c.filas[number]) => fmtDinero(f.saldoInicial) },
      { label: 'INTERÉS DEL PERIODO', w: 27, align: 'right' as const, get: (f: typeof c.filas[number]) => fmtDinero(f.interes) },
      { label: 'CAPITAL DEL PERIODO', w: 27, align: 'right' as const, get: (f: typeof c.filas[number]) => fmtDinero(f.capital) },
      { label: 'IVA', w: 20, align: 'right' as const, get: (f: typeof c.filas[number]) => fmtDinero(f.iva) },
      { label: 'PAGO MENSUAL', w: 27, align: 'right' as const, get: (f: typeof c.filas[number]) => fmtDinero(f.pago) },
      { label: 'SALDO FINAL', w: 27, align: 'right' as const, get: (f: typeof c.filas[number]) => fmtDinero(f.saldoFinal) },
    ];
    const totalColsW = cols.reduce((s, col) => s + col.w, 0);
    const escala = anchoTexto / totalColsW;

    const H_FILA = 7;
    const H_ENCABEZADO = 10;
    const Y_TOPE = doc.internal.pageSize.getHeight() - PIE_ALTO - H_FILA;

    function encabezadoTabla() {
      doc.setFillColor(...VERDE);
      doc.rect(M, y, anchoTexto, H_ENCABEZADO, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(255, 255, 255);
      let x = M;
      cols.forEach(col => {
        const w = col.w * escala;
        const lineas = doc.splitTextToSize(col.label, w - 3);
        const yTexto = y + H_ENCABEZADO / 2 + (lineas.length > 1 ? -1 : 1.3);
        doc.text(lineas, col.align === 'right' ? x + w - 2 : x + 2, yTexto, { align: col.align === 'right' ? 'right' : 'left' });
        x += w;
      });
      y += H_ENCABEZADO;
    }

    encabezadoTabla();
    c.filas.forEach((f, i) => {
      if (y > Y_TOPE) {
        doc.addPage();
        y = encabezadoContinuacion(ctx);
        encabezadoTabla();
      }
      if (i % 2 === 1) {
        doc.setFillColor(...FILA_PAR);
        doc.rect(M, y, anchoTexto, H_FILA, 'F');
      }
      let x = M;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(...TINTA);
      cols.forEach(col => {
        const w = col.w * escala;
        doc.text(col.get(f), col.align === 'right' ? x + w - 2 : x + 2, y + H_FILA / 2 + 1.5, { align: col.align === 'right' ? 'right' : 'left' });
        x += w;
      });
      doc.setDrawColor(...LINEA);
      doc.setLineWidth(0.1);
      doc.line(M, y + H_FILA, M + anchoTexto, y + H_FILA);
      y += H_FILA;
    });

    y += 5;
  }

  // Cierre + firma + nota aclaratoria: se miden como un solo bloque (texto tal cual el machote de
  // Word, para ambos productos) para que solo salten de página cuando de verdad no caben juntos,
  // en vez de dejar una segunda hoja casi vacía por un margen de seguridad fijo de más.
  const TEXTO_CIERRE_1 = 'Agradecemos de antemano el tiempo que tomes para revisar esta proyección. Nuestro objetivo es siempre ofrecerte herramientas competitivas que hagan sentido con los números de tu negocio.';
  const TEXTO_CIERRE_2 = 'Quedo a tu disposición.';
  const TEXTO_NOTA = 'Nota Aclaratoria: El presente documento, así como la tabla de amortización adjunta, son estrictamente un ejercicio informativo y no derivan de un análisis crediticio previo. Las condiciones finales (tasa, plazos y montos) dependerán de la evaluación financiera de la empresa por parte del comité de crédito y de las políticas vigentes de la institución. Este documento no constituye una oferta vinculante ni una autorización formal.';

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  const lineasCierre1 = doc.splitTextToSize(TEXTO_CIERRE_1, anchoTexto).length;
  const lineasCierre2 = doc.splitTextToSize(TEXTO_CIERRE_2, anchoTexto).length;
  doc.setFontSize(9);
  const lineasNota = doc.splitTextToSize(TEXTO_NOTA, anchoTexto).length;

  const alturaCierre = (lineasCierre1 * 10.5 * 0.46 + 3.5) + (lineasCierre2 * 10.5 * 0.46 + 3.5);
  const alturaFirma = 5 + 4.5 + 7;
  const alturaNota = lineasNota * 9 * 0.46 + 3.5;

  if (y + alturaCierre + alturaFirma + alturaNota > doc.internal.pageSize.getHeight() - PIE_ALTO) {
    doc.addPage();
    y = encabezadoContinuacion(ctx);
  }

  y = parrafo(doc, TEXTO_CIERRE_1, M, y, anchoTexto);
  y = parrafo(doc, TEXTO_CIERRE_2, M, y, anchoTexto);

  // Firma: datos de contacto del asesor que cotiza (nombre, correo, teléfono en líneas separadas).
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...TINTA);
  doc.text(input.asesor.nombre || 'Por capturar', M, y);
  y += 5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(...GRIS);
  doc.text(input.asesor.correo || 'Por capturar', M, y);
  y += 4.5;
  doc.text(input.asesor.telefono || 'Por capturar', M, y);
  y += 7;

  y = parrafo(doc, TEXTO_NOTA, M, y, anchoTexto, { cursiva: true, tamano: 9 });

  pie(doc, W);

  const tipoLabel = input.tipo === 'simple' ? 'Crédito Simple' : 'Arrendamiento';
  const nombreArchivo = sanitizarArchivo(`Cotización ${tipoLabel}_${unidadTexto}_${nombreCliente}`);
  doc.save(`${nombreArchivo}.pdf`);

  return {
    nombreArchivo: `${nombreArchivo}.pdf`,
    archivoBase64: bytesABase64(new Uint8Array(doc.output('arraybuffer'))),
  };
}
