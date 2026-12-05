"""Infraestructura de pasos; el comando F4 lo publicará B12 cuando estén implementados.

Pasos disponibles: catalogos.aplicar_catalogos (B5, #124), productos.aplicar_productos (B6, #125).
"""
from .pasos import aplicar_paso

__all__ = ["aplicar_paso"]
