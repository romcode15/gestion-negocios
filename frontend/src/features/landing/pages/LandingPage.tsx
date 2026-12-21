import type { ReactNode } from 'react'
import { BrandSymbol } from '../../../components/ui/BrandSymbol'
import { ThemeToggle } from '../../../components/ui/ThemeToggle'
import '../landing.css'

/** Lleva al formulario de acceso de la portada y enfoca el usuario. */
function irAlAcceso() {
  const acceso = document.getElementById('acceso')
  const reducir = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  acceso?.scrollIntoView?.({ behavior: reducir ? 'auto' : 'smooth', block: 'center' })
  acceso?.querySelector<HTMLInputElement>('[name="username"]')?.focus({ preventScroll: true })
}

type Icono = 'negocios' | 'roles' | 'catalogo' | 'inventario' | 'ventas' | 'ajustes' | 'historial' | 'archivos'
  | 'escudo' | 'capas' | 'candado' | 'repetir' | 'servidor'

function Icon({ name }: { name: Icono }) {
  const trazos: Record<Icono, ReactNode> = {
    negocios: <><path d="M3 21h18" /><path d="M5 21V7l7-4 7 4v14" /><path d="M9 21v-6h6v6" /><path d="M9 10h.01M15 10h.01" /></>,
    roles: <><circle cx="9" cy="8" r="3.2" /><path d="M3 20c.6-3.4 3-5.4 6-5.4s5.4 2 6 5.4" /><path d="M16 4.5a3 3 0 0 1 0 6M18.5 14.8c1.4.7 2.3 2.4 2.5 5.2" /></>,
    catalogo: <><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z" /><circle cx="7.5" cy="7.5" r="1.3" /></>,
    inventario: <><path d="M21 8 12 3 3 8v8l9 5 9-5V8Z" /><path d="m3 8 9 5 9-5M12 13v8" /></>,
    ventas: <><circle cx="9" cy="20" r="1.4" /><circle cx="18" cy="20" r="1.4" /><path d="M2 3h3l2.6 12.2a2 2 0 0 0 2 1.6h8.2a2 2 0 0 0 2-1.5L21.5 8H6" /></>,
    ajustes: <><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></>,
    historial: <><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5M12 7v5l3 2" /></>,
    archivos: <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-6-6Z" /><path d="M14 3v6h6M8 14h8M8 17h5" /></>,
    escudo: <><path d="M12 3 4 6v6c0 4.6 3.4 8.4 8 9 4.6-.6 8-4.4 8-9V6l-8-3Z" /><path d="m9 12 2 2 4-4" /></>,
    capas: <><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 13 9 5 9-5" /></>,
    candado: <><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></>,
    repetir: <><path d="M17 2l4 4-4 4" /><path d="M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4" /><path d="M21 13v2a3 3 0 0 1-3 3H3" /></>,
    servidor: <><rect x="3" y="4" width="18" height="7" rx="2" /><rect x="3" y="13" width="18" height="7" rx="2" /><path d="M7 7.5h.01M7 16.5h.01" /></>,
  }
  return <svg className="landing-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{trazos[name]}</svg>
}

const ANIO = new Date().getFullYear()
const NEGOCIOS = ['Tiendas', 'Ferreterías', 'Farmacias', 'Restaurantes', 'Sucursales']

const FUNCIONES: { icon: Icono; titulo: string; texto: string }[] = [
  { icon: 'negocios', titulo: 'Negocios y sucursales', texto: 'Administra la sede principal y crea sucursales. Cada local conserva sus propios datos y su equipo.' },
  { icon: 'roles', titulo: 'Roles y permisos', texto: 'Crea roles como Cajero o Bodeguero y decide qué puede hacer cada persona en cada negocio.' },
  { icon: 'catalogo', titulo: 'Catálogo completo', texto: 'Productos con categorías, marcas, fabricantes, atributos, presentaciones y códigos de barras.' },
  { icon: 'inventario', titulo: 'Inventario por lotes', texto: 'Entradas, salidas y ajustes con lotes y fechas de vencimiento. Diferencia el stock físico del vendible.' },
  { icon: 'ventas', titulo: 'Ventas con carrito', texto: 'Vende por unidad o por presentación, con precios exactos y descuento automático del lote que vence primero.' },
  { icon: 'ajustes', titulo: 'Configuración por negocio', texto: 'Cada negocio activa solo lo que usa: unidades de medida, lotes, vencimientos, imágenes y más.' },
  { icon: 'historial', titulo: 'Historial y anulaciones', texto: 'Cada movimiento queda registrado. Una venta anulada devuelve el stock al lote del que salió.' },
  { icon: 'archivos', titulo: 'Imágenes y documentos', texto: 'Fotos y fichas en PDF por producto, guardadas de forma privada y revisadas antes de aceptarlas.' },
]

const PASOS = [
  { titulo: 'Se crea el negocio', texto: 'El superadministrador registra el negocio y asigna a su administrador.' },
  { titulo: 'Se configura', texto: 'El administrador elige las funciones, carga el catálogo y crea los roles de su equipo.' },
  { titulo: 'El equipo trabaja', texto: 'Cada persona entra con su cuenta y ve solo lo que su rol le permite: vender, recibir stock o consultar.' },
  { titulo: 'Todo queda registrado', texto: 'Ventas, movimientos y anulaciones forman un historial que se puede revisar en cualquier momento.' },
]

const ROLES = [
  { titulo: 'Superadministrador', texto: 'Gestiona la plataforma, crea negocios y asigna a sus administradores.' },
  { titulo: 'Administrador de negocio', texto: 'Dirige la sede principal, crea sucursales y administra a todo su equipo.' },
  { titulo: 'Administrador de sucursal', texto: 'Administra su local sin acceder a otros locales sin autorización.' },
  { titulo: 'Roles personalizados', texto: 'Cajero, bodeguero o consulta: cada negocio los crea con los permisos justos.' },
]

const SEGURIDAD: { icon: Icono; titulo: string; texto: string }[] = [
  { icon: 'capas', titulo: 'Datos separados', texto: 'Cada negocio ve únicamente su información, aunque todos compartan la misma plataforma.' },
  { icon: 'escudo', titulo: 'Permisos en el servidor', texto: 'Ocultar un botón no basta: el servidor valida el permiso en cada operación.' },
  { icon: 'candado', titulo: 'Sesiones protegidas', texto: 'Inicio de sesión con cookies seguras y protección contra peticiones falsificadas.' },
  { icon: 'repetir', titulo: 'Sin duplicados', texto: 'Si una venta o un movimiento se envía dos veces por mala conexión, se registra una sola vez.' },
]

const PREGUNTAS = [
  { pregunta: '¿Cómo obtengo una cuenta?', respuesta: 'Las cuentas las crea el administrador de tu negocio o el superadministrador de la plataforma. No hay registro público: así cada persona entra solo a los negocios que le corresponden.' },
  { pregunta: '¿Puedo trabajar en varios negocios con la misma cuenta?', respuesta: 'Sí. Una misma cuenta puede pertenecer a varios negocios con un rol distinto en cada uno; por ejemplo, administradora en una ferretería y cajera en una tienda.' },
  { pregunta: '¿Qué pasa con los productos que vencen?', respuesta: 'Si el negocio controla lotes y vencimientos, el sistema muestra los lotes próximos a vencer y no ofrece para la venta el stock vencido.' },
  { pregunta: '¿Se puede vender por caja o por paquete?', respuesta: 'Sí. Cada producto puede tener presentaciones, como una caja de 12 unidades, con su propio precio. El inventario se descuenta en la unidad base para que siempre cuadre.' },
  { pregunta: '¿Qué ocurre si anulo una venta?', respuesta: 'La anulación devuelve las cantidades al inventario, al mismo lote del que salieron, y queda registrada en el historial.' },
]

const TECNOLOGIAS = [
  { nombre: 'React + TypeScript', detalle: 'Interfaz' },
  { nombre: 'Django REST Framework', detalle: 'API y reglas de negocio' },
  { nombre: 'PostgreSQL', detalle: 'Base de datos' },
]

function Producto() {
  // Ilustración con datos ficticios de cómo se ve un producto en el sistema.
  return <div className="landing-preview" aria-hidden="true">
    <div className="landing-preview-head">
      <span className="landing-preview-dot" /><span className="landing-preview-dot" /><span className="landing-preview-dot" />
      <span className="landing-preview-title">Producto · Farmacia</span>
    </div>
    <div className="landing-preview-body">
      <div className="landing-preview-row">
        <div>
          <p className="landing-preview-name">Alcohol antiséptico</p>
          <p className="landing-preview-meta">SKU ALC-001 · Litro · Lotes y vencimiento</p>
        </div>
        <span className="landing-badge landing-badge-ok">Activo</span>
      </div>
      <div className="landing-preview-grid">
        <div><span>Stock físico</span><strong>42,000</strong></div>
        <div><span>Vendible</span><strong>38,000</strong></div>
        <div><span>No vendible</span><strong>4,000</strong></div>
      </div>
      <p className="landing-preview-label">Presentaciones</p>
      <ul className="landing-preview-list">
        <li><span>Frasco 250 ml</span><span>0,25 L</span><strong>$1,20</strong></li>
        <li><span>Frasco 1 L</span><span>1 L</span><strong>$4,00</strong></li>
      </ul>
      <p className="landing-preview-label">Lotes</p>
      <ul className="landing-preview-list">
        <li><span>L-2027-03</span><span>vence mar 2027</span><span className="landing-badge landing-badge-ok">Vigente</span></li>
        <li><span>L-2027-01</span><span>vence ene 2027</span><span className="landing-badge landing-badge-warn">Próximo</span></li>
        <li><span>L-2026-11</span><span>venció nov 2026</span><span className="landing-badge landing-badge-bad">Vencido</span></li>
      </ul>
    </div>
  </div>
}

/** Portada pública. `acceso` es la tarjeta de inicio de sesión real (formulario y avisos de sesión). */
export function LandingPage({ acceso }: { acceso: ReactNode }) {
  return <div className="landing">
    <header className="landing-header">
      <div className="landing-container landing-header-inner">
        <a className="landing-brand" href="#inicio">
          <span className="landing-brand-logo"><BrandSymbol /></span>
          <span>Gestión de Negocios</span>
        </a>
        <nav className="landing-nav" aria-label="Secciones de la portada">
          <a href="#funciones">Funciones</a>
          <a href="#como-funciona">Cómo funciona</a>
          <a href="#seguridad">Seguridad</a>
          <a href="#preguntas">Preguntas</a>
        </nav>
        <div className="landing-header-actions">
          <ThemeToggle />
          <button type="button" className="landing-btn landing-btn-primary landing-btn-sm" onClick={irAlAcceso}>Iniciar sesión</button>
        </div>
      </div>
    </header>

    <main id="contenido" tabIndex={-1}>
      <section id="inicio" className="landing-hero" aria-labelledby="landing-titulo">
        <div className="landing-container landing-hero-grid">
          <div className="landing-hero-copy">
            <p className="landing-eyebrow">Plataforma multi-negocio</p>
            <h1 id="landing-titulo">Todos tus negocios, <span>en un solo lugar</span></h1>
            <p className="landing-lead">Catálogo, inventario por lotes, ventas y equipo de trabajo para tiendas, ferreterías, farmacias y restaurantes. Cada negocio con sus propios datos y cada persona con los permisos justos.</p>
            <div className="landing-cta">
              <button type="button" className="landing-btn landing-btn-primary" onClick={irAlAcceso}>
                Ingresar a mi cuenta
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M12 5l7 7-7 7" /></svg>
              </button>
              <a className="landing-btn landing-btn-ghost" href="#funciones">Conocer las funciones</a>
            </div>
            <ul className="landing-checks">
              <li>Una cuenta para varios negocios</li>
              <li>Stock vendible sin productos vencidos</li>
              <li>Historial de cada operación</li>
            </ul>
          </div>
          <div className="landing-hero-access" id="acceso">{acceso}</div>
        </div>
      </section>

      <section className="landing-strip" aria-label="Tipos de negocio">
        <div className="landing-container landing-strip-inner">
          <span className="landing-strip-label">Pensado para</span>
          <ul>{NEGOCIOS.map((negocio) => <li key={negocio}>{negocio}</li>)}</ul>
        </div>
      </section>

      <section id="funciones" className="landing-section" aria-labelledby="funciones-titulo">
        <div className="landing-container">
          <div className="landing-section-head">
            <p className="landing-eyebrow">Funciones</p>
            <h2 id="funciones-titulo">Todo lo que tu negocio necesita para operar</h2>
            <p>Desde el alta de un producto hasta la venta y su anulación, cada paso está conectado y queda registrado.</p>
          </div>
          <ul className="landing-features">
            {FUNCIONES.map((funcion) => <li key={funcion.titulo} className="landing-card">
              <span className="landing-card-icon"><Icon name={funcion.icon} /></span>
              <h3>{funcion.titulo}</h3>
              <p>{funcion.texto}</p>
            </li>)}
          </ul>
        </div>
      </section>

      <section className="landing-section landing-section-alt" aria-labelledby="detalle-titulo">
        <div className="landing-container landing-split">
          <div>
            <p className="landing-eyebrow">Productos e inventario</p>
            <h2 id="detalle-titulo">Un producto, todos sus detalles</h2>
            <p>Cada producto guarda lo que realmente importa para venderlo y controlarlo bien:</p>
            <ul className="landing-list">
              <li><strong>Presentaciones:</strong> vende por unidad, caja o frasco, cada una con su precio.</li>
              <li><strong>Lotes y vencimientos:</strong> el sistema separa el stock vendible del vencido.</li>
              <li><strong>Códigos de barras:</strong> búsqueda inmediata, sin confundir negocios.</li>
              <li><strong>Atributos:</strong> datos propios de cada categoría, como material o potencia.</li>
            </ul>
          </div>
          <Producto />
        </div>
      </section>

      <section id="como-funciona" className="landing-section" aria-labelledby="pasos-titulo">
        <div className="landing-container">
          <div className="landing-section-head">
            <p className="landing-eyebrow">Cómo funciona</p>
            <h2 id="pasos-titulo">De la creación del negocio a la primera venta</h2>
          </div>
          <ol className="landing-steps">
            {PASOS.map((paso, indice) => <li key={paso.titulo} className="landing-step">
              <span className="landing-step-number">{indice + 1}</span>
              <h3>{paso.titulo}</h3>
              <p>{paso.texto}</p>
            </li>)}
          </ol>
        </div>
      </section>

      <section className="landing-section landing-section-alt" aria-labelledby="roles-titulo">
        <div className="landing-container">
          <div className="landing-section-head">
            <p className="landing-eyebrow">Equipo de trabajo</p>
            <h2 id="roles-titulo">Cada persona, con el acceso justo</h2>
            <p>Los permisos se asignan por negocio. Una misma cuenta puede tener un rol distinto en cada uno.</p>
          </div>
          <ul className="landing-roles">
            {ROLES.map((rol) => <li key={rol.titulo} className="landing-card landing-role">
              <span className="landing-card-icon"><Icon name="roles" /></span>
              <div><h3>{rol.titulo}</h3><p>{rol.texto}</p></div>
            </li>)}
          </ul>
        </div>
      </section>

      <section id="seguridad" className="landing-section" aria-labelledby="seguridad-titulo">
        <div className="landing-container">
          <div className="landing-section-head">
            <p className="landing-eyebrow">Seguridad</p>
            <h2 id="seguridad-titulo">Tu información, protegida en cada operación</h2>
          </div>
          <ul className="landing-features landing-features-4">
            {SEGURIDAD.map((punto) => <li key={punto.titulo} className="landing-card">
              <span className="landing-card-icon"><Icon name={punto.icon} /></span>
              <h3>{punto.titulo}</h3>
              <p>{punto.texto}</p>
            </li>)}
          </ul>
          <div className="landing-tech" aria-label="Tecnologías">
            <span className="landing-tech-label"><Icon name="servidor" />Construido con</span>
            <ul>{TECNOLOGIAS.map((tecnologia) => <li key={tecnologia.nombre}><strong>{tecnologia.nombre}</strong><span>{tecnologia.detalle}</span></li>)}</ul>
          </div>
        </div>
      </section>

      <section id="preguntas" className="landing-section landing-section-alt" aria-labelledby="preguntas-titulo">
        <div className="landing-container landing-faq-wrap">
          <div className="landing-section-head">
            <p className="landing-eyebrow">Preguntas frecuentes</p>
            <h2 id="preguntas-titulo">Resolvemos tus dudas</h2>
          </div>
          <div className="landing-faq">
            {PREGUNTAS.map((item) => <details key={item.pregunta}>
              <summary>{item.pregunta}</summary>
              <p>{item.respuesta}</p>
            </details>)}
          </div>
        </div>
      </section>

      <section className="landing-final" aria-labelledby="final-titulo">
        <div className="landing-container landing-final-inner">
          <h2 id="final-titulo">¿Ya tienes una cuenta?</h2>
          <p>Ingresa y continúa con el trabajo de tus negocios.</p>
          <button type="button" className="landing-btn landing-btn-light" onClick={irAlAcceso}>Iniciar sesión</button>
        </div>
      </section>
    </main>

    <footer className="landing-footer">
      <div className="landing-container landing-footer-inner">
        <span className="landing-brand"><span className="landing-brand-logo"><BrandSymbol /></span><span>Gestión de Negocios</span></span>
        <p>Proyecto académico de Aplicaciones Web · {ANIO}</p>
      </div>
    </footer>
  </div>
}
