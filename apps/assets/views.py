import re
from django.core.files.base import ContentFile
from rest_framework.views import APIView
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from rest_framework.response import Response
from rest_framework import status

from apps.users.views import CsrfExemptSessionAuthentication
from .models import Asset3D, AnimationClip, CartoonAsset2D
from .serializers import Asset3DSerializer, AnimationClipSerializer, CartoonAsset2DSerializer


ALLOWED_2D_EXTENSIONS = {".png", ".svg", ".jpg", ".jpeg", ".webp", ".json"}


def _sanitize_svg_bytes(raw_bytes: bytes) -> bytes:
    """Strip <script>, <foreignObject>, inline on*= event handlers, and javascript: URIs from SVGs."""
    text = raw_bytes.decode("utf-8", errors="ignore")
    text = re.sub(r"<\s*script[^>]*>.*?<\s*/\s*script\s*>", "", text, flags=re.IGNORECASE | re.DOTALL)
    text = re.sub(r"<\s*foreignObject[^>]*>.*?<\s*/\s*foreignObject\s*>", "", text, flags=re.IGNORECASE | re.DOTALL)
    text = re.sub(r"\s+on[a-z]+\s*=\s*(\"[^\"]*\"|'[^']*'|[^\s>]+)", "", text, flags=re.IGNORECASE)
    text = re.sub(r"javascript\s*:", "", text, flags=re.IGNORECASE)
    return text.encode("utf-8")


class CartoonAsset2DListCreateView(APIView):
    """
    GET /api/assets/2d/?kind=character|background|prop
    POST /api/assets/2d/ (multipart upload: name, kind, image)
    """
    authentication_classes = [CsrfExemptSessionAuthentication]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get(self, request):
        kind = request.query_params.get("kind")
        if request.user.is_authenticated:
            qs = CartoonAsset2D.objects.filter(owner=request.user)
        else:
            qs = CartoonAsset2D.objects.filter(owner__isnull=True)
        if kind:
            qs = qs.filter(kind=kind)
        return Response(CartoonAsset2DSerializer(qs, many=True).data, status=status.HTTP_200_OK)

    def post(self, request):
        name = (request.data.get("name") or "").strip()
        kind = request.data.get("kind") or "character"
        image = request.FILES.get("image")

        if not name or not image:
            return Response(
                {"error": "Both 'name' and 'image' file are required."},
                status=status.HTTP_400_BAD_REQUEST
            )

        ext = "." + image.name.rsplit(".", 1)[-1].lower() if "." in image.name else ""
        if ext not in ALLOWED_2D_EXTENSIONS:
            return Response(
                {"error": f"Unsupported file type '{ext}'. Allowed: PNG, SVG, JPG, WEBP, Lottie JSON."},
                status=status.HTTP_400_BAD_REQUEST
            )

        if ext == ".svg":
            clean_svg = _sanitize_svg_bytes(image.read())
            image = ContentFile(clean_svg, name=image.name)

        owner = request.user if request.user.is_authenticated else None
        asset = CartoonAsset2D.objects.create(
            owner=owner,
            name=name,
            kind=kind if kind in {"character", "background", "prop"} else "character",
            image=image,
            metadata=request.data.get("metadata") if isinstance(request.data.get("metadata"), dict) else {},
        )
        return Response(CartoonAsset2DSerializer(asset).data, status=status.HTTP_201_CREATED)


class CartoonAsset2DDetailView(APIView):
    """DELETE /api/assets/2d/<asset_id>/"""
    authentication_classes = [CsrfExemptSessionAuthentication]

    def delete(self, request, asset_id):
        try:
            asset = CartoonAsset2D.objects.get(id=asset_id)
        except CartoonAsset2D.DoesNotExist:
            return Response({"error": "Asset not found"}, status=status.HTTP_404_NOT_FOUND)
        if asset.owner_id and (not request.user.is_authenticated or asset.owner_id != request.user.id):
            return Response({"error": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)
        asset.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


ALLOWED_3D_EXTENSIONS = {".glb", ".gltf"}


class Asset3DListView(APIView):
    """
    GET /api/assets/3d/?category=character|environment|prop
    POST /api/assets/3d/ (multipart upload: name, category, file=.glb/.gltf)
    """
    authentication_classes = [CsrfExemptSessionAuthentication]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get(self, request):
        category = request.query_params.get("category")
        queryset = Asset3D.objects.all().order_by("-created_at")
        if category:
            queryset = queryset.filter(category=category)

        serializer = Asset3DSerializer(queryset, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)

    def post(self, request):
        if not request.user.is_authenticated:
            return Response(
                {"error": "3D মডেল আপলোড করতে আগে লগইন করুন।"},
                status=status.HTTP_401_UNAUTHORIZED
            )
        name = (request.data.get("name") or "").strip()
        category = (request.data.get("category") or "character").strip()
        model_file = request.FILES.get("file")

        if not name or not model_file:
            return Response(
                {"error": "Both 'name' and 3D 'file' (.glb/.gltf) are required."},
                status=status.HTTP_400_BAD_REQUEST
            )

        ext = "." + model_file.name.rsplit(".", 1)[-1].lower() if "." in model_file.name else ""
        if ext not in ALLOWED_3D_EXTENSIONS:
            return Response(
                {"error": f"Unsupported 3D format '{ext}'. Allowed: .glb, .gltf"},
                status=status.HTTP_400_BAD_REQUEST
            )

        if Asset3D.objects.filter(name=name).exists() and not request.user.is_staff:
            return Response(
                {"error": f"3D asset '{name}' already exists. Please choose a unique name."},
                status=status.HTTP_409_CONFLICT
            )

        asset, _ = Asset3D.objects.update_or_create(
            name=name,
            defaults={
                "category": category if category in {"character", "environment", "prop"} else "character",
                "file": model_file,
                "has_visemes": True,
            }
        )
        return Response(Asset3DSerializer(asset).data, status=status.HTTP_201_CREATED)


class AnimationClipListView(APIView):
    """
    GET /api/assets/animations/
    Lists all available skeletal animation tracks
    """
    def get(self, request):
        clips = AnimationClip.objects.all()
        serializer = AnimationClipSerializer(clips, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)
