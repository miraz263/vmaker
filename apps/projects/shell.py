from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status

from apps.users.views import CsrfExemptSessionAuthentication
from apps.users.models import AuditLog, WorkspaceMember, get_or_create_subscription
from apps.projects.models import Project
from apps.renderer.models import RenderJob
from apps.assets.models import CartoonAsset2D


PLATFORM_STUDIOS = [
    {
        "id": "graphic_design",
        "name": "Graphic Design Studio",
        "description": "High-DPI infinite canvas viewport with adaptive grid, rulers, artboards, and vector design foundation.",
        "icon": "📐",
        "category": "Design",
        "url": "/canvas/",
        "status": "active",
        "module": "M07",
    },
    {
        "id": "scientific_illustration",
        "name": "Scientific Illustration Studio",
        "description": "Publication-grade biological diagrams, cells, and molecular pathways.",
        "icon": "🧬",
        "category": "Science",
        "url": None,
        "status": "coming_soon",
        "module": "M17",
    },
    {
        "id": "diagram_studio",
        "name": "Diagram Studio",
        "description": "Flowcharts, architecture diagrams, mind maps, and smart connectors.",
        "icon": "🔀",
        "category": "Design",
        "url": None,
        "status": "coming_soon",
        "module": "M21",
    },
    {
        "id": "character_animation",
        "name": "Character Animation Studio",
        "description": "Modular character customization, facial emotions, and lip-synced performances.",
        "icon": "🧑",
        "category": "Animation",
        "url": "/studio/",
        "status": "active",
        "module": "M25",
    },
    {
        "id": "animation_2d",
        "name": "2D Animation Studio",
        "description": "Scene-based 2D vector animation, motion paths, transitions, and 4K MP4 export.",
        "icon": "🎨",
        "category": "Animation",
        "url": "/studio/",
        "status": "active",
        "module": "M27",
    },
    {
        "id": "modeling_3d",
        "name": "3D Modeling Studio",
        "description": "Parametric mesh modeling, sculpting, and PBR material editing.",
        "icon": "🧊",
        "category": "3D",
        "url": None,
        "status": "coming_soon",
        "module": "M41",
    },
    {
        "id": "animation_3d",
        "name": "3D Animation Studio",
        "description": "Interactive Three.js skeletal .glb character staging and 3D video capture.",
        "icon": "🧸",
        "category": "3D",
        "url": "/studio-3d/",
        "status": "active",
        "module": "M40",
    },
    {
        "id": "video_editing",
        "name": "Video Editing Studio",
        "description": "Multi-track NLE timeline, audio waveforms, trimming, and effects.",
        "icon": "🎞️",
        "category": "Video",
        "url": None,
        "status": "coming_soon",
        "module": "M33",
    },
    {
        "id": "motion_graphics",
        "name": "Motion Graphics Studio",
        "description": "Kinetic typography, lower thirds, and animated vector callouts.",
        "icon": "✨",
        "category": "Video",
        "url": None,
        "status": "coming_soon",
        "module": "M37",
    },
    {
        "id": "ai_creation",
        "name": "AI Creation Studio",
        "description": "1-Click AI script writer, story-to-video, neural TTS, and Pixar 3D video.",
        "icon": "🤖",
        "category": "AI",
        "url": "/create/",
        "status": "active",
        "module": "M56",
    },
    {
        "id": "medical_viz",
        "name": "Medical Visualization Studio",
        "description": "Layered anatomical systems, clinical diagrams, and pathology figures.",
        "icon": "🩺",
        "category": "Science",
        "url": None,
        "status": "coming_soon",
        "module": "M49",
    },
    {
        "id": "chemistry_viz",
        "name": "Chemistry Visualization Studio",
        "description": "2D/3D molecular structures, SMILES/PDB viewers, and reaction pathways.",
        "icon": "⚗️",
        "category": "Science",
        "url": None,
        "status": "coming_soon",
        "module": "M50",
    },
    {
        "id": "data_viz",
        "name": "Data Visualization Studio",
        "description": "Data-bound charts, animated infographics, and interactive dashboards.",
        "icon": "📊",
        "category": "Data",
        "url": None,
        "status": "coming_soon",
        "module": "M51",
    },
    {
        "id": "presentation_studio",
        "name": "Presentation Studio",
        "description": "Animated slide decks, storytelling layouts, and presenter mode.",
        "icon": "📽️",
        "category": "Business",
        "url": None,
        "status": "coming_soon",
        "module": "M52",
    },
    {
        "id": "interactive_design",
        "name": "Interactive Design Studio",
        "description": "State-machine vector interactions and interactive web/Lottie runtimes.",
        "icon": "⚡",
        "category": "Interactive",
        "url": None,
        "status": "coming_soon",
        "module": "M53",
    },
]

STARTER_TEMPLATES = [
    {"id": "blank_16_9", "title": "Blank 16:9 Widescreen", "studio": "animation_2d", "dimensions": "1920x1080", "category": "Blank"},
    {"id": "blank_9_16", "title": "Blank 9:16 Shorts / Reels", "studio": "animation_2d", "dimensions": "1080x1920", "category": "Blank"},
    {"id": "moral_story", "title": "Bangla Moral Story (Forest)", "studio": "ai_creation", "dimensions": "1920x1080", "category": "Storytelling"},
    {"id": "school_lesson", "title": "Classroom Explainer (School)", "studio": "animation_2d", "dimensions": "1920x1080", "category": "Education"},
    {"id": "dance_3d", "title": "3D Kids Dance Short", "studio": "animation_3d", "dimensions": "1080x1920", "category": "3D"},
]


class PlatformShellAPIView(APIView):
    """
    GET /api/platform/shell/
    M02 Application Shell bootstrap endpoint: returns user profile, workspaces,
    15 studios registry, starter templates, real activity history, storage stats,
    and real render notifications.
    """
    authentication_classes = [CsrfExemptSessionAuthentication]

    def get(self, request):
        studios = list(PLATFORM_STUDIOS)
        user_payload = {
            "authenticated": False,
            "username": None,
            "email": "",
            "first_name": "",
            "last_name": "",
            "is_staff": False,
            "subscription": None,
        }
        workspaces = []
        activity = []
        notifications = []

        if request.user.is_authenticated:
            sub = get_or_create_subscription(request.user)
            is_admin = bool(request.user.is_staff or request.user.is_superuser)
            user_payload = {
                "authenticated": True,
                "username": request.user.username,
                "email": request.user.email,
                "first_name": request.user.first_name,
                "last_name": request.user.last_name,
                "is_staff": is_admin,
                "subscription": sub.to_dict(),
            }
            memberships = list(WorkspaceMember.objects.select_related("workspace").filter(user=request.user))
            ws_ids = [m.workspace_id for m in memberships]
            workspaces = [
                {
                    "id": m.workspace.id,
                    "name": m.workspace.name,
                    "role": m.role,
                    "member_count": m.workspace.members.count(),
                    "project_count": m.workspace.projects.count(),
                    "can_edit": m.has_at_least("editor"),
                }
                for m in memberships
            ]
            proj_qs = Project.objects.filter(owner=request.user)
            shared_count = Project.objects.filter(workspace_id__in=ws_ids).exclude(owner=request.user).count() if ws_ids else 0
            asset_count = CartoonAsset2D.objects.filter(owner=request.user).count()
            recent_jobs = RenderJob.objects.select_related("project").filter(project__owner=request.user)[:8]
            for log in AuditLog.objects.filter(actor=request.user)[:6]:
                activity.append({
                    "type": "audit",
                    "text": f"{log.action}: {log.target}",
                    "created_at": log.created_at.isoformat(),
                })
        else:
            proj_qs = Project.objects.filter(owner__isnull=True, workspace__isnull=True)
            shared_count = 0
            asset_count = CartoonAsset2D.objects.filter(owner__isnull=True).count()
            recent_jobs = RenderJob.objects.select_related("project").filter(project__owner__isnull=True)[:6]

        for j in recent_jobs:
            activity.append({
                "type": "render",
                "text": f"Render {j.status} ({j.resolution}) — {j.project.title}",
                "created_at": j.created_at.isoformat(),
            })
            if j.status in ("COMPLETED", "FAILED"):
                notifications.append({
                    "id": str(j.id),
                    "level": "success" if j.status == "COMPLETED" else "error",
                    "message": f"{j.project.title}: {j.status} ({j.resolution})",
                    "created_at": j.created_at.isoformat(),
                })

        activity.sort(key=lambda x: x["created_at"], reverse=True)

        from vmaker.storage import compute_user_storage_bytes, is_s3_enabled
        used_bytes = compute_user_storage_bytes(request.user)
        storage = {
            "project_count": proj_qs.count(),
            "shared_project_count": shared_count,
            "asset_count": asset_count,
            "storage_used_bytes": used_bytes,
            "storage_used_mb": round(used_bytes / (1024 * 1024), 2),
            "storage_backend": "s3" if is_s3_enabled() else "local",
            "renders_used": user_payload["subscription"]["renders_used"] if user_payload["subscription"] else 0,
            "monthly_limit": user_payload["subscription"]["monthly_limit"] if user_payload["subscription"] else 3,
        }

        return Response(
            {
                "platform": "vmaker",
                "shell_version": "M02-2.0",
                "user": user_payload,
                "workspaces": workspaces,
                "studios": studios,
                "templates": STARTER_TEMPLATES,
                "activity": activity[:10],
                "notifications": notifications[:8],
                "storage": storage,
            },
            status=status.HTTP_200_OK,
        )
