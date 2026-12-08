import React from 'react';

// Iconos Material Symbols Outlined — idénticos a los del diseño de Stitch
// (ver public del proyecto: la fuente se carga en index.html). Usar el mismo
// nombre de icono que aparece en los archivos code.html exportados de Stitch.
interface Props {
  name: string;
  className?: string;
  size?: number;
}

export const Icon: React.FC<Props> = ({ name, className = '', size }) => (
  <span className={`material-symbols-outlined ${className}`} style={size ? { fontSize: size } : undefined}>
    {name}
  </span>
);
