import { EnlaceModulo } from '../../../app/routes/EnlaceModulo'

// Solo explica y enlaza. Esta pantalla nunca ejecuta la transición: requiere
// su propio permiso, revisión del saldo, versión y clave de operación.
export function TransicionLotesAviso({ guardado }: { guardado: boolean }) {
  return <aside className="configuracion-aviso" aria-labelledby="transicion-lotes-titulo">
    <h3 id="transicion-lotes-titulo">Stock existente y lotes</h3>
    <p>Habilitar lotes en el negocio no convierte ningún stock ni obliga a todos los productos a usarlos.
      Cada producto decide si controla lotes. Un producto que ya tiene saldo debe pasar por la
      <strong> transición auditada</strong>: se distribuye exactamente su existencia actual entre lotes identificados,
      sin aumentar el total ni reescribir movimientos o ventas anteriores.</p>
    <p>Los productos nuevos pueden indicar control de lotes desde el alta, porque empiezan sin saldo.
      Una vez que un producto tiene lotes, su política no vuelve silenciosamente a stock básico.</p>
    {guardado
      ? <p>La transición se realiza producto por producto desde inventario, con el permiso <code>transicionar_lotes</code>.{' '}
        <EnlaceModulo modulo="existencias">Ir a Existencias</EnlaceModulo></p>
      : <p>Guarda primero la configuración; después la transición se realiza producto por producto desde inventario.</p>}
  </aside>
}
