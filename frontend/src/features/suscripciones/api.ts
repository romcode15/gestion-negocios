import { contextoNegocio, request } from '../../api/client'
import type { RequestOptions } from '../../api/contracts'
import type { CatalogoPlanes, SolicitudPlan } from './types'
export function obtenerPlanes(negocioId: number, options: RequestOptions = {}): Promise<CatalogoPlanes> {
  return request({ method: 'GET', path: contextoNegocio(negocioId) + '/suscripcion/', ...options })
}
export function solicitarPlan(negocioId: number, planId: number, options: RequestOptions = {}): Promise<SolicitudPlan> {
  return request({ method: 'POST', path: contextoNegocio(negocioId) + '/suscripcion/', body: { plan_id: planId }, ...options })
}
