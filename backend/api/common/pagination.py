from rest_framework.pagination import PageNumberPagination
from rest_framework.exceptions import ValidationError


class PaginacionPagina(PageNumberPagination):
    # Conserva el tamaño de clientes anteriores; las tablas HTTP solicitan bloques de 40.
    page_size = 2
    page_size_query_param = "page_size"
    max_page_size = 40
    # El contrato público solo admite páginas numéricas, no el alias interno de DRF.
    last_page_strings = ()

    def get_page_size(self, request):
        values = request.query_params.getlist(self.page_size_query_param)
        if values:
            if len(values) != 1 or len(values[0]) > 2 or not values[0].isascii() or not values[0].isdigit() or not 1 <= int(values[0]) <= self.max_page_size:
                raise ValidationError({'page_size': ['Usa un tamaño de página entre 1 y 40.']})
            return int(values[0])
        return self.page_size

    def paginate_queryset(self, queryset, request, view=None):
        if hasattr(queryset, "order_by"):
            queryset = queryset.order_by("id")
        return super().paginate_queryset(queryset, request, view)
