interface PrecioProductoProps {
  precio: number;
  className?: string;
}

export function PrecioProducto({ precio, className }: PrecioProductoProps) {
  const precioFormateado = new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
  }).format(precio);

  return (
    <span className={className} aria-label={`Precio: ${precioFormateado}`}>
      {precioFormateado}
    </span>
  );
}
