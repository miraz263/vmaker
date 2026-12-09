from django.urls import path
from .views import (
    Asset3DListView,
    AnimationClipListView,
    CartoonAsset2DListCreateView,
    CartoonAsset2DDetailView,
    VectorizeImageAPIView,
)

urlpatterns = [
    path("api/assets/2d/", CartoonAsset2DListCreateView.as_view(), name="assets-2d-list-create"),
    path("api/assets/2d/<int:asset_id>/", CartoonAsset2DDetailView.as_view(), name="assets-2d-detail"),
    path("api/assets/vectorize/", VectorizeImageAPIView.as_view(), name="assets-vectorize"),
    path("api/assets/3d/", Asset3DListView.as_view(), name="assets-3d-list"),
    path("api/assets/animations/", AnimationClipListView.as_view(), name="assets-animations-list"),
]
