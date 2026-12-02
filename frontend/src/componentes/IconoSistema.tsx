type NombreIcono = 'inicio' | 'plan' | 'informe' | 'administracion' | 'correo';

const trazos = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

const caminos: Record<NombreIcono, React.ReactNode> = {
  inicio: <path {...trazos} d="m3.5 10 8.5-7 8.5 7v9a1.5 1.5 0 0 1-1.5 1.5h-5v-6h-4v6h-5A1.5 1.5 0 0 1 3.5 19z" />,
  plan: <path {...trazos} d="M7 3.5h7l5 5V20a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 6 20V5a1.5 1.5 0 0 1 1-1.5zm7 0V9h5m-10 5h8m-8 4h6" />,
  informe: <path {...trazos} d="M4.5 4v16h16M8 15l3.5-3.5 3 2.5 5-6" />,
  administracion: <path {...trazos} d="M12 12a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zm-7 8a7 7 0 0 1 14 0m-1-14 1.5-1.5m-1.5 1.5L19.5 8" />,
  correo: <path {...trazos} d="M3.5 5.5h17v13h-17zm.5 1 8 6.5 8-6.5" />,
};

export default function IconoSistema({
  nombre,
  className = 'h-5 w-5',
}: {
  nombre: NombreIcono;
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={`icono-entrada shrink-0 ${className}`}
      fill="none"
    >
      {caminos[nombre]}
    </svg>
  );
}
