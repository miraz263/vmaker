from django.contrib import admin
from django.urls import path, include
from django.conf import settings
from django.conf.urls.static import static
from django.shortcuts import render, redirect
from django.http import JsonResponse
from django.db import connection

from rest_framework.routers import DefaultRouter
from apps.projects.views import ProjectViewSet
from apps.stories.views import StoryViewSet

router = DefaultRouter()
router.register(r"projects", ProjectViewSet, basename="project")
router.register(r"stories", StoryViewSet, basename="story")


def healthz_view(request):
    """Production healthcheck verifying PostgreSQL & Redis connectivity."""
    checks = {"database": "ok", "redis": "ok"}
    status_code = 200
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
    except Exception:
        checks["database"] = "unavailable"
        status_code = 503

    try:
        import redis as redis_lib
        r = redis_lib.from_url(settings.CELERY_BROKER_URL, socket_connect_timeout=2)
        r.ping()
    except Exception:
        checks["redis"] = "unavailable"
        status_code = 503

    return JsonResponse({"status": "ok" if status_code == 200 else "degraded", "checks": checks}, status=status_code)


def landing_view(request):
    return render(request, "landing.html")


def app_shell_view(request):
    return render(request, "app_shell.html")


def auth_page_view(request):
    return render(request, "auth.html")


def design_system_view(request):
    return render(request, "design_system.html")


def canvas_studio_view(request):
    return render(request, "canvas_studio.html", {"studio_mode": "graphic"})


def scientific_studio_view(request):
    return render(request, "canvas_studio.html", {"studio_mode": "scientific"})


def diagram_studio_view(request):
    return render(request, "canvas_studio.html", {"studio_mode": "diagram"})


def character_studio_view(request):
    return render(request, "canvas_studio.html", {"studio_mode": "character"})


def simple_studio_view(request):
    return render(request, "simple_studio.html")


def dashboard_view(request):
    return render(request, "dashboard.html")


def admin_panel_view(request):
    return render(request, "admin_panel.html")


def flow_studio_view(request):
    return render(request, "flow_studio.html")


def studio_3d_view(request):
    return render(request, "studio_3d.html")


def scene_editor_view(request):
    return render(request, "scene_editor.html")


urlpatterns = [
    path("", landing_view, name="landing"),
    path("app/", app_shell_view, name="app_shell"),
    path("auth/", auth_page_view, name="auth_page"),
    path("design-system/", design_system_view, name="design_system"),
    path("canvas/", canvas_studio_view, name="canvas_studio"),
    path("scientific/", scientific_studio_view, name="scientific_studio"),
    path("diagram/", diagram_studio_view, name="diagram_studio"),
    path("characters/", character_studio_view, name="character_studio"),
    path("create/", simple_studio_view, name="simple_studio"),
    path("dashboard/", dashboard_view, name="dashboard"),
    path("admin-panel/", admin_panel_view, name="admin_panel"),
    path("healthz/", healthz_view, name="healthz"),
    path("studio/", flow_studio_view, name="flow_studio_page"),
    path("studio-3d/", studio_3d_view, name="studio_3d_page"),
    path("admin/", admin.site.urls),

    path("api/", include(router.urls)),
    path("", include("apps.users.urls")),
    path("", include("apps.projects.urls")),
    path("", include("apps.scenes.urls")),
    path("", include("apps.audio.urls")),
    path("", include("apps.assets.urls")),
    path("", include("apps.renderer.urls")),

    path("editor/", scene_editor_view, name="scene_editor"),
]

if settings.DEBUG:
    urlpatterns += static(
        settings.MEDIA_URL,
        document_root=settings.MEDIA_ROOT
    )
