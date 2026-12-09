from django.urls import path
from .shell import PlatformShellAPIView, PlatformTemplateDetailAPIView
from .views import (
    StudioStoryToScenesAPIView,
    StudioAIScriptAPIView,
    StudioProjectListSaveAPIView,
    StudioProjectDetailAPIView,
    StudioProjectDuplicateAPIView,
    ProjectVersionListCreateAPIView,
    ProjectVersionRestoreAPIView,
)

urlpatterns = [
    path("api/platform/shell/", PlatformShellAPIView.as_view(), name="platform-shell"),
    path("api/platform/templates/<str:template_id>/", PlatformTemplateDetailAPIView.as_view(), name="platform-template-detail"),
    path("api/studio/story-to-scenes/", StudioStoryToScenesAPIView.as_view(), name="studio-story-to-scenes"),
    path("api/studio/ai-script/", StudioAIScriptAPIView.as_view(), name="studio-ai-script"),
    path("api/studio/projects/", StudioProjectListSaveAPIView.as_view(), name="studio-projects-list-save"),
    path("api/studio/projects/<int:project_id>/", StudioProjectDetailAPIView.as_view(), name="studio-project-detail"),
    path("api/studio/projects/<int:project_id>/duplicate/", StudioProjectDuplicateAPIView.as_view(), name="studio-project-duplicate"),
    path("api/studio/projects/<int:project_id>/versions/", ProjectVersionListCreateAPIView.as_view(), name="project-versions"),
    path("api/studio/projects/<int:project_id>/versions/<int:version_id>/restore/", ProjectVersionRestoreAPIView.as_view(), name="project-version-restore"),
]
