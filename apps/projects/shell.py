from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status

from apps.users.views import CsrfExemptSessionAuthentication
from apps.users.models import WorkspaceMember, get_or_create_subscription


PLATFORM_STUDIOS = [
    {
        "id": "dashboard",
        "name": "Project Dashboard",
        "label_bn": "প্রজেক্ট ড্যাশবোর্ড",
        "icon": "📁",
        "url": "/dashboard/",
        "status": "active",
        "module": "M04",
        "category": "core",
    },
    {
        "id": "simple_story",
        "name": "1-Click Story Studio",
        "label_bn": "১-ক্লিক গল্প স্টুডিও",
        "icon": "🚀",
        "url": "/create/",
        "status": "active",
        "module": "M56",
        "category": "ai",
    },
    {
        "id": "animation_2d",
        "name": "2D Animation Studio",
        "label_bn": "2D অ্যানিমেশন স্টুডিও",
        "icon": "🎨",
        "url": "/studio/",
        "status": "active",
        "module": "M27",
        "category": "animation",
    },
    {
        "id": "studio_3d",
        "name": "3D Creation Studio",
        "label_bn": "3D স্টুডিও",
        "icon": "🧸",
        "url": "/studio-3d/",
        "status": "active",
        "module": "M40",
        "category": "3d",
    },
    {
        "id": "graphic_design",
        "name": "Graphic Design Studio",
        "label_bn": "গ্রাফিক ডিজাইন",
        "icon": "📐",
        "url": None,
        "status": "planned",
        "module": "M07",
        "category": "graphics",
    },
    {
        "id": "scientific_illustration",
        "name": "Scientific Illustration",
        "label_bn": "সায়েন্টিফিক ইলাস্ট্রেশন",
        "icon": "🧬",
        "url": None,
        "status": "planned",
        "module": "M17",
        "category": "science",
    },
    {
        "id": "video_editor",
        "name": "Video Editing Studio",
        "label_bn": "ভিডিও এডিটিং স্টুডিও",
        "icon": "🎞️",
        "url": None,
        "status": "planned",
        "module": "M33",
        "category": "video",
    },
    {
        "id": "data_viz",
        "name": "Data & Infographics",
        "label_bn": "ডাটা ও ইনফোগ্রাফিক্স",
        "icon": "📊",
        "url": None,
        "status": "planned",
        "module": "M51",
        "category": "specialized",
    },
]


class PlatformShellAPIView(APIView):
    """
    GET /api/platform/shell/
    M02 Application Shell bootstrap endpoint: returns authenticated user state,
    active RBAC workspaces, and the live studio registry (including admin console for staff).
    """
    authentication_classes = [CsrfExemptSessionAuthentication]

    def get(self, request):
        studios = list(PLATFORM_STUDIOS)
        user_payload = {"authenticated": False, "username": None, "is_staff": False, "subscription": None}
        workspaces = []

        if request.user.is_authenticated:
            sub = get_or_create_subscription(request.user)
            is_admin = bool(request.user.is_staff or request.user.is_superuser)
            user_payload = {
                "authenticated": True,
                "username": request.user.username,
                "email": request.user.email,
                "is_staff": is_admin,
                "subscription": sub.to_dict(),
            }
            memberships = WorkspaceMember.objects.select_related("workspace").filter(user=request.user)
            workspaces = [
                {
                    "id": m.workspace.id,
                    "name": m.workspace.name,
                    "role": m.role,
                }
                for m in memberships
            ]
            if is_admin:
                studios.append({
                    "id": "admin_panel",
                    "name": "SaaS Admin & RBAC",
                    "label_bn": "অ্যাডমিন ও RBAC কনসোল",
                    "icon": "🛡️",
                    "url": "/admin-panel/",
                    "status": "active",
                    "module": "M70",
                    "category": "admin",
                })

        return Response(
            {
                "platform": "vmaker",
                "shell_version": "M02-1.0",
                "user": user_payload,
                "workspaces": workspaces,
                "studios": studios,
            },
            status=status.HTTP_200_OK,
        )
