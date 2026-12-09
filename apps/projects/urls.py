from django.urls import path
from .views import (
    StudioStoryToScenesAPIView,
    StudioAIScriptAPIView,
    StudioProjectListSaveAPIView,
    StudioProjectDetailAPIView,
)

urlpatterns = [
    path("api/studio/story-to-scenes/", StudioStoryToScenesAPIView.as_view(), name="studio-story-to-scenes"),
    path("api/studio/ai-script/", StudioAIScriptAPIView.as_view(), name="studio-ai-script"),
    path("api/studio/projects/", StudioProjectListSaveAPIView.as_view(), name="studio-projects-list-save"),
    path("api/studio/projects/<int:project_id>/", StudioProjectDetailAPIView.as_view(), name="studio-project-detail"),
]
