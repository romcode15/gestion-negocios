export interface PlanMembresia {
  id: number; codigo: string; nombre: string; precio_mensual: string; moneda: string; descripcion: string; beneficios: string[]
}
export interface SolicitudPlan { id: number; negocio_id: number; plan: PlanMembresia; estado: 'pendiente' | 'reemplazada'; creada_en: string }
export interface CatalogoPlanes { planes: PlanMembresia[]; solicitud: SolicitudPlan | null }
