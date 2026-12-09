from django.contrib import admin
from .models import RenderJob


@admin.register(RenderJob)
class RenderJobAdmin(admin.ModelAdmin):
    list_display = ("id", "project", "status", "progress", "resolution", "fps", "created_at", "completed_at")
    list_filter = ("status", "resolution")
    search_fields = ("project__title", "id")
