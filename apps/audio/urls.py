from django.urls import path
from .views import (
    VoiceListAPIView,
    PreviewVoiceAPIView,
    GenerateSceneAudioAPIView,
    SceneAudioDetailAPIView,
    AudioLibraryListCreateView,
    AudioLibraryDetailView,
)

urlpatterns = [
    path("api/audio/voices/", VoiceListAPIView.as_view(), name="audio-voices"),
    path("api/audio/preview/", PreviewVoiceAPIView.as_view(), name="audio-preview"),
    path("api/audio/library/", AudioLibraryListCreateView.as_view(), name="audio-library-list-create"),
    path("api/audio/library/<int:track_id>/", AudioLibraryDetailView.as_view(), name="audio-library-detail"),
    path("api/scenes/<int:scene_id>/generate-audio/", GenerateSceneAudioAPIView.as_view(), name="scene-generate-audio"),
    path("api/scenes/<int:scene_id>/audio/", SceneAudioDetailAPIView.as_view(), name="scene-audio-detail"),
]
