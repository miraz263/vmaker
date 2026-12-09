from django.urls import path
from .views import (
    StartRenderAPIView,
    ExportStudioVideoAPIView,
    ExportAI3DVideoAPIView,
    ConvertWebmToMp4APIView,
    RenderJobStatusAPIView,
    ProjectRenderHistoryAPIView,
    RenderJobSubtitlesSRTAPIView,
    RenderJobExportGifAPIView,
)

urlpatterns = [
    path("api/renderer/export-studio/", ExportStudioVideoAPIView.as_view(), name="export-studio-video"),
    path("api/renderer/ai-video-export/", ExportAI3DVideoAPIView.as_view(), name="export-ai-3d-video"),
    path("api/renderer/convert-webm-to-mp4/", ConvertWebmToMp4APIView.as_view(), name="convert-webm-to-mp4"),
    path("api/projects/<int:project_id>/render/", StartRenderAPIView.as_view(), name="start-project-render"),
    path("api/projects/<int:project_id>/renders/", ProjectRenderHistoryAPIView.as_view(), name="project-render-history"),
    path("api/render-jobs/<uuid:job_id>/", RenderJobStatusAPIView.as_view(), name="render-job-status"),
    path("api/render-jobs/<uuid:job_id>/subtitles.srt", RenderJobSubtitlesSRTAPIView.as_view(), name="render-job-srt"),
    path("api/render-jobs/<uuid:job_id>/export.gif", RenderJobExportGifAPIView.as_view(), name="render-job-gif"),
]
