from django.contrib import admin
from .models import Project, ProjectVersion


@admin.register(Project)
class ProjectAdmin(admin.ModelAdmin):
    list_display = ("id", "title", "owner", "style", "status", "updated_at")
    list_filter = ("style", "status")
    search_fields = ("title", "owner__username")


@admin.register(ProjectVersion)
class ProjectVersionAdmin(admin.ModelAdmin):
    list_display = ("project", "version_number", "label", "created_by", "created_at")
    search_fields = ("project__title", "label")
