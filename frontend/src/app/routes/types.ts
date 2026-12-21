import type { ComponentType } from 'react'
export interface EntradaModulo {
  id: 'suscripciones' | 'auth' | 'negocios' | 'roles' | 'membresias' | 'categorias' | 'productos' | 'existencias' | 'movimientos' | 'nueva-venta' | 'ventas' | 'configuracion' | 'marcas' | 'fabricantes' | 'sucursales' | 'clientes'
  label: string
  path: string
  Page: ComponentType
  ambito: 'publico' | 'plataforma' | 'negocio'
  permiso: string
  permisosAlternativos?: string[]
}
