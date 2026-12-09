from django.urls import path
from .views import (
    Asset3DListView,
    AnimationClipListView,
    CartoonAsset2DListCreateView,
    CartoonAsset2DDetailView,
    VectorizeImageAPIView,
)
from .free_media import (
    GenerateFreeCharacterAPIView,
    GenerateFreePictureAPIView,
    FreeStockSearchAPIView,
    ImportFreeMediaURLAPIView,
)

urlpatterns = [
    path("api/assets/2d/", CartoonAsset2DListCreateView.as_view(), name="assets-2d-list-create"),
    path("api/assets/2d/<int:asset_id>/", CartoonAsset2DDetailView.as_view(), name="assets-2d-detail"),
    path("api/assets/vectorize/", VectorizeImageAPIView.as_view(), name="assets-vectorize"),
    path("api/assets/generate-character/", GenerateFreeCharacterAPIView.as_view(), name="assets-generate-character"),
    path("api/assets/generate-picture/", GenerateFreePictureAPIView.as_view(), name="assets-generate-picture"),
    path("api/assets/free-stock/", FreeStockSearchAPIView.as_view(), name="assets-free-stock"),
    path("api/assets/import-url/", ImportFreeMediaURLAPIView.as_view(), name="assets-import-url"),
    path("api/assets/3d/", Asset3DListView.as_view(), name="assets-3d-list"),
    path("api/assets/animations/", AnimationClipListView.as_view(), name="assets-animations-list"),
]
