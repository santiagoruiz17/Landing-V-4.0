import React from 'react';

// Logo real de Firma 7 (SOC | FIRMA 7). Usar 'verde' sobre fondos blancos/claros
// y 'blanco' sobre fondos oscuros (footer, tarjetas bg-ink, etc.) — nunca la
// insignia "F7" genérica.
interface Props {
  variante: 'verde' | 'blanco';
  className?: string;
}

export const FirmaLogo: React.FC<Props> = ({ variante, className = 'h-8' }) => (
  <img
    src={variante === 'verde' ? '/images/logo-firma7-verde.png' : '/images/logo-firma7-blanco.png'}
    alt="Firma 7 · SOC Asesores"
    className={`${className} w-auto object-contain`}
  />
);
