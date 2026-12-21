from django.db import transaction
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework.response import Response
from rest_framework.views import APIView
from api.common.access import resolver_contexto_negocio
from api.common.permissions import TienePermisoNegocio
from api.common.schema import ErrorSerializer
from api.sucursales.services import exigir_administrador_general
from negocios.models import Negocio
from negocios.planes import PlanMembresia, SolicitudPlan
from .serializers import CatalogoSerializer, PedirPlanSerializer, PlanSerializer, SolicitudSerializer


class SuscripcionView(APIView):
    permission_classes = [TienePermisoNegocio]
    permisos_por_metodo = {'GET': 'consultar_suscripcion', 'POST': 'solicitar_suscripcion'}

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        exigir_administrador_general(self.contexto_negocio)

    @extend_schema(tags=['Suscripciones'], responses={200: CatalogoSerializer, 403: ErrorSerializer})
    def get(self, request, negocio_id):
        solicitud = SolicitudPlan.objects.filter(negocio_id=negocio_id, estado='pendiente').select_related('plan').first()
        return Response({'planes': PlanSerializer(PlanMembresia.objects.filter(activo=True), many=True).data, 'solicitud': SolicitudSerializer(solicitud).data if solicitud else None})

    @extend_schema(tags=['Suscripciones'], request=PedirPlanSerializer, responses={201: SolicitudSerializer, 400: ErrorSerializer, 403: ErrorSerializer, 404: ErrorSerializer}, description='Registra una solicitud; no realiza cobros ni activa automáticamente una suscripción. Repetir el mismo plan conserva la solicitud pendiente.')
    @transaction.atomic
    def post(self, request, negocio_id):
        entrada = PedirPlanSerializer(data=request.data)
        entrada.is_valid(raise_exception=True)
        Negocio.objects.select_for_update().get(pk=negocio_id)
        contexto = resolver_contexto_negocio(request.user, negocio_id, 'solicitar_suscripcion')
        exigir_administrador_general(contexto)
        plan = get_object_or_404(PlanMembresia, pk=entrada.validated_data['plan_id'], activo=True)
        actual = SolicitudPlan.objects.filter(negocio_id=negocio_id, estado='pendiente').select_related('plan').first()
        if actual and actual.plan_id == plan.pk:
            return Response(SolicitudSerializer(actual).data, status=201)
        if actual:
            actual.estado = 'reemplazada'
            actual.save(update_fields=['estado'])
        nueva = SolicitudPlan.objects.create(negocio_id=negocio_id, plan=plan, solicitante=request.user)
        return Response(SolicitudSerializer(nueva).data, status=201)
