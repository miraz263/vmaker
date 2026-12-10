import threading
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status

from apps.projects.models import Project
from apps.scenes.models import Scene
from apps.users.models import get_or_create_subscription
from apps.users.views import CsrfExemptSessionAuthentication
from .models import RenderJob
from .serializers import RenderJobSerializer
from .tasks import render_project_video_task, render_ai_3d_video_task


class ConvertWebmToMp4APIView(APIView):
    """
    POST /api/renderer/convert-webm-to-mp4/
    Converts a browser-recorded 3D WebGL WebM video (with voice + BGM + subtitles)
    into a YouTube/mobile-ready H.264 + AAC MP4 file via FFmpeg.
    """
    authentication_classes = [CsrfExemptSessionAuthentication]
    throttle_scope = "render"

    def post(self, request):
        import os, uuid, tempfile, subprocess
        from django.conf import settings

        video_file = request.FILES.get("video")
        if not video_file:
            return Response({"error": "No video file uploaded."}, status=status.HTTP_400_BAD_REQUEST)

        rel_dir = "videos/renders"
        abs_dir = os.path.join(settings.MEDIA_ROOT, rel_dir)
        os.makedirs(abs_dir, exist_ok=True)
        out_name = f"studio3d_{uuid.uuid4().hex[:8]}.mp4"
        abs_out = os.path.join(abs_dir, out_name)
        rel_out = f"{rel_dir}/{out_name}"

        with tempfile.NamedTemporaryFile(suffix=".webm", delete=False) as tmp:
            for chunk in video_file.chunks():
                tmp.write(chunk)
            tmp_path = tmp.name

        try:
            res = subprocess.run(
                [
                    "ffmpeg", "-y", "-i", tmp_path,
                    "-c:v", "libx264", "-preset", "fast", "-crf", "20", "-pix_fmt", "yuv420p",
                    "-c:a", "aac", "-b:a", "192k",
                    "-movflags", "+faststart",
                    abs_out,
                ],
                capture_output=True, text=True, timeout=120
            )
            if res.returncode != 0:
                return Response(
                    {"error": f"FFmpeg conversion failed: {res.stderr[-300:]}"},
                    status=status.HTTP_500_INTERNAL_SERVER_ERROR
                )
        finally:
            if os.path.exists(tmp_path):
                os.remove(tmp_path)

        video_url = settings.MEDIA_URL.rstrip("/") + "/" + rel_out
        return Response({"video_url": video_url, "filename": out_name}, status=status.HTTP_201_CREATED)


class ExportAI3DVideoAPIView(APIView):
    """
    POST /api/renderer/ai-video-export/
    Option A: Dispatches a true Pixar/Cocomelon 3D AI Video generation job (via fal.ai).
    """
    authentication_classes = [CsrfExemptSessionAuthentication]
    throttle_scope = "render"

    def post(self, request):
        import os
        if not request.user.is_authenticated:
            return Response(
                {"error": "AI 3D Pixar ভিডিও রেন্ডার করতে আগে লগইন করুন।", "code": "AUTH_REQUIRED"},
                status=status.HTTP_401_UNAUTHORIZED
            )
        sub = get_or_create_subscription(request.user)
        if sub.remaining_renders <= 0:
            return Response(
                {"error": "এই মাসের রেন্ডার লিমিট শেষ! প্ল্যান আপগ্রেড করুন।", "code": "QUOTA_EXCEEDED"},
                status=status.HTTP_402_PAYMENT_REQUIRED
            )
        if not os.getenv("FAL_KEY", "").strip():
            return Response(
                {
                    "error": "AI 3D Pixar ভিডিওর জন্য .env ফাইলে FAL_KEY (fal.ai API key) সেট করুন। ফ্রি 3D মোডের জন্য নিচের 'Record 3D WebGL Video' বাটন ব্যবহার করতে পারেন।",
                    "code": "FAL_KEY_MISSING",
                },
                status=status.HTTP_400_BAD_REQUEST
            )

        title = (request.data.get("title") or "3D Pixar Kids Cartoon").strip()
        aspect_ratio = request.data.get("aspect_ratio") or "9:16"
        voice = request.data.get("voice") or "bn-BD-NabanitaNeural"
        scenes_payload = request.data.get("scenes") or []
        if not scenes_payload:
            return Response({"error": "At least one scene is required."}, status=status.HTTP_400_BAD_REQUEST)

        owner = request.user if request.user.is_authenticated else None
        project = Project.objects.create(title=title, style="pixar_3d", owner=owner)
        for idx, sc in enumerate(scenes_payload, start=1):
            dialogue = (sc.get("dialogue") or "").strip()
            Scene.objects.create(
                project=project,
                order=idx,
                data={
                    "title": sc.get("title") or f"Scene {idx}",
                    "dialogue": dialogue,
                    "narration": {"text": dialogue},
                    "ai_prompt": sc.get("ai_prompt") or "",
                    "biome": sc.get("biome") or "forest",
                    "action": sc.get("action") or "dance",
                    "speaker": sc.get("speaker") or "narrator_female",
                }
            )

        job = RenderJob.objects.create(
            project=project,
            resolution="1080p",
            fps=24,
            status="QUEUED",
            progress=0,
        )

        render_options = {
            "aspect_ratio": aspect_ratio,
            "voice": voice,
        }
        try:
            render_ai_3d_video_task.delay(str(job.id), render_options)
        except Exception:
            threading.Thread(
                target=render_ai_3d_video_task,
                args=(str(job.id), render_options),
                daemon=True
            ).start()

        return Response(
            {
                "job_id": job.id,
                "project_id": project.id,
                "status": job.status,
                "status_url": f"/api/render-jobs/{job.id}/",
            },
            status=status.HTTP_202_ACCEPTED
        )


class ExportStudioVideoAPIView(APIView):
    """
    POST /api/renderer/export-studio/
    Accepts the live Bangla Cartoon Studio payload (title, moral, voice, weather,
    bgm_enabled, scenes[]), enforces subscription quota & watermark, persists
    Project & Scenes in PostgreSQL, and dispatches a real 1080p animated MP4 render job.
    """
    authentication_classes = [CsrfExemptSessionAuthentication]
    throttle_scope = "render"

    def post(self, request):
        title = (request.data.get("title") or "কচ্ছপের জয়").strip()
        subtitle = (request.data.get("subtitle") or "ছোটদের মজার ও শিক্ষণীয় কার্টুন গল্প").strip()
        moral = (request.data.get("moral") or "ধৈর্য, অধ্যবসায় ও পরিশ্রমই প্রকৃত সাফল্যের চাবিকাঠি।").strip()
        voice = request.data.get("voice") or "bn-BD-NabanitaNeural"
        weather = request.data.get("weather") or "sun"
        biome = request.data.get("biome") or "forest"
        bg_image_url = request.data.get("bgImageUrl") or ""
        aspect_ratio = request.data.get("aspect_ratio") or "16:9"
        bgm_enabled = bool(request.data.get("bgm_enabled", True))
        bgm_style = request.data.get("bgm_style") or "storybook_flute"
        plan_tier = (request.data.get("plan_tier") or "pro").lower()
        watermark_enabled = bool(request.data.get("watermark_enabled", plan_tier == "free"))
        resolution = request.data.get("resolution", "1080p")
        fps = int(request.data.get("fps", 24))
        scenes_payload = request.data.get("scenes") or []

        if not scenes_payload:
            return Response(
                {"error": "At least one scene is required to render a video."},
                status=status.HTTP_400_BAD_REQUEST
            )

        # Enforce SaaS Subscription Quota & Watermark (anonymous guests are capped at free 720p + watermark!)
        sub = None
        owner = None
        if request.user.is_authenticated:
            owner = request.user
            sub = get_or_create_subscription(request.user)
            if sub.remaining_renders <= 0:
                return Response(
                    {
                        "error": "এই মাসের ফ্রি ভিডিও লিমিট শেষ! আরও ভিডিও বানাতে Creator বা Studio Pro প্ল্যানে আপগ্রেড করুন।",
                        "code": "QUOTA_EXCEEDED",
                        "subscription": sub.to_dict(),
                    },
                    status=status.HTTP_402_PAYMENT_REQUIRED
                )
            watermark_enabled = sub.has_watermark
            if sub.max_resolution == "720p" and resolution == "1080p":
                resolution = "720p"
        else:
            # Strict free-tier cap for unauthenticated guests
            watermark_enabled = True
            resolution = "720p"

        project = Project.objects.create(title=title, owner=owner)

        for idx, sc in enumerate(scenes_payload, start=1):
            dialogue = (sc.get("dialogue") or "").strip()
            Scene.objects.create(
                project=project,
                order=idx,
                data={
                    "title": sc.get("title") or f"দৃশ্য {idx}",
                    "dialogue": dialogue,
                    "narration": {"text": dialogue},
                    "duration": float(sc.get("duration", 6.5)),
                    "camera": sc.get("camera", "wide"),
                    "transition": sc.get("transition", "fade"),
                    "emotion": sc.get("emotion", "neutral"),
                    "lighting": sc.get("lighting", "morning"),
                    "weather": sc.get("weather", weather),
                    "biome": sc.get("biome", biome),
                    "bgImageUrl": sc.get("bgImageUrl", bg_image_url),
                    "speaker": sc.get("speaker") or "",
                    "sfx": sc.get("sfx") or "none",
                    "sfx_track_id": sc.get("sfx_track_id") or None,
                    "chars": sc.get("chars", []),
                    "props": sc.get("props", []),
                    "texts": sc.get("texts", []),
                }
            )

        job = RenderJob.objects.create(
            project=project,
            resolution=resolution,
            fps=fps,
            status="QUEUED",
            progress=0,
        )

        render_options = {
            "title": title,
            "subtitle": subtitle,
            "moral": moral,
            "voice": voice,
            "weather": weather,
            "biome": biome,
            "bgImageUrl": bg_image_url,
            "aspect_ratio": aspect_ratio,
            "bgm_enabled": bgm_enabled,
            "bgm_style": bgm_style,
            "bgm_track_id": request.data.get("bgm_track_id") or None,
            "watermark_enabled": watermark_enabled,
            "watermark_text": request.data.get("watermark_text") or "vmaker.studio • FREE",
            "intro_duration": float(request.data.get("intro_duration", 3.0)),
            "outro_duration": float(request.data.get("outro_duration", 4.0)),
        }

        try:
            render_project_video_task.delay(str(job.id), render_options)
        except Exception:
            threading.Thread(
                target=render_project_video_task,
                args=(str(job.id), render_options),
                daemon=True
            ).start()

        if sub is not None:
            sub.consume_render()

        return Response(
            {
                "job_id": job.id,
                "project_id": project.id,
                "status": job.status,
                "progress": job.progress,
                "resolution": resolution,
                "watermark_enabled": watermark_enabled,
                "remaining_renders": sub.remaining_renders if sub is not None else None,
                "status_url": f"/api/render-jobs/{job.id}/",
            },
            status=status.HTTP_202_ACCEPTED
        )


class StartRenderAPIView(APIView):
    """
    POST /api/projects/<project_id>/render/
    Dispatches a background render job for the project's scenes.
    """
    authentication_classes = [CsrfExemptSessionAuthentication]
    throttle_scope = "render"

    def post(self, request, project_id):
        try:
            project = Project.objects.get(id=project_id)
        except Project.DoesNotExist:
            return Response(
                {"error": "Project not found"},
                status=status.HTTP_404_NOT_FOUND
            )
        if project.owner_id and (not request.user.is_authenticated or project.owner_id != request.user.id):
            return Response({"error": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)

        resolution = request.data.get("resolution", "1080p")
        fps = int(request.data.get("fps", 24))

        job = RenderJob.objects.create(
            project=project,
            resolution=resolution,
            fps=fps,
            status="QUEUED",
            progress=0
        )

        # Dispatch Celery task
        try:
            render_project_video_task.delay(str(job.id))
        except Exception:
            # Fallback for dev environments where Celery/Redis worker is offline: run in thread
            threading.Thread(
                target=render_project_video_task,
                args=(str(job.id),),
                daemon=True
            ).start()

        return Response(
            {
                "job_id": job.id,
                "project_id": project.id,
                "status": job.status,
                "progress": job.progress,
                "status_url": f"/api/render-jobs/{job.id}/"
            },
            status=status.HTTP_202_ACCEPTED
        )


class RenderJobStatusAPIView(APIView):
    """
    GET /api/render-jobs/<job_id>/
    Polls real-time rendering status and progress (0% - 100%).
    """
    authentication_classes = [CsrfExemptSessionAuthentication]

    def get(self, request, job_id):
        try:
            job = RenderJob.objects.select_related("project").get(id=job_id)
        except RenderJob.DoesNotExist:
            return Response(
                {"error": "Render job not found"},
                status=status.HTTP_404_NOT_FOUND
            )

        if job.project.owner_id and (not request.user.is_authenticated or job.project.owner_id != request.user.id):
            return Response({"error": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)

        serializer = RenderJobSerializer(job)
        return Response(serializer.data, status=status.HTTP_200_OK)


class ProjectRenderHistoryAPIView(APIView):
    """
    GET /api/projects/<project_id>/renders/
    Lists past render jobs for a project.
    """
    authentication_classes = [CsrfExemptSessionAuthentication]

    def get(self, request, project_id):
        try:
            project = Project.objects.get(id=project_id)
        except Project.DoesNotExist:
            return Response({"error": "Project not found"}, status=status.HTTP_404_NOT_FOUND)
        if project.owner_id and (not request.user.is_authenticated or project.owner_id != request.user.id):
            return Response({"error": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)
        jobs = RenderJob.objects.filter(project_id=project_id)
        serializer = RenderJobSerializer(jobs, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)


def _fmt_srt_time(seconds: float) -> str:
    ms_total = max(0, int(round(seconds * 1000)))
    hours = ms_total // 3_600_000
    minutes = (ms_total % 3_600_000) // 60_000
    secs = (ms_total % 60_000) // 1000
    ms = ms_total % 1000
    return f"{hours:02d}:{minutes:02d}:{secs:02d},{ms:03d}"


class RenderJobSubtitlesSRTAPIView(APIView):
    """
    GET /api/render-jobs/<uuid:job_id>/subtitles.srt
    Exports synchronized UTF-8 .srt closed captions for YouTube/Facebook/LMS uploads.
    """
    authentication_classes = [CsrfExemptSessionAuthentication]

    def get(self, request, job_id):
        from django.http import HttpResponse
        try:
            job = RenderJob.objects.select_related("project").get(id=job_id)
        except RenderJob.DoesNotExist:
            return Response({"error": "Render job not found"}, status=status.HTTP_404_NOT_FOUND)
        if job.project.owner_id and (not request.user.is_authenticated or job.project.owner_id != request.user.id):
            return Response({"error": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)

        # Intro title card is 2.6s in cartoon_renderer.py
        cursor = 2.6
        srt_blocks = []
        scenes = job.project.scenes.all().order_by("order", "created_at")
        for idx, sc in enumerate(scenes, start=1):
            data = sc.data or {}
            text = (data.get("dialogue") or (data.get("narration") or {}).get("text") or "").strip()
            dur = max(1.0, float(data.get("duration") or 5.0))
            if text:
                srt_blocks.append(f"{idx}\n{_fmt_srt_time(cursor)} --> {_fmt_srt_time(cursor + dur - 0.1)}\n{text}\n")
            cursor += dur

        content = "\n".join(srt_blocks)
        resp = HttpResponse(content, content_type="text/plain; charset=utf-8")
        resp["Content-Disposition"] = f'attachment; filename="storymotion_{str(job.id)[:8]}.srt"'
        return resp


class RenderJobExportGifAPIView(APIView):
    """
    GET /api/render-jobs/<uuid:job_id>/export.gif
    Converts a completed render MP4 into a palette-optimized 640px 12fps animated GIF.
    """
    authentication_classes = [CsrfExemptSessionAuthentication]
    throttle_scope = "render"

    def get(self, request, job_id):
        import os
        import subprocess
        from django.http import FileResponse
        try:
            job = RenderJob.objects.select_related("project").get(id=job_id)
        except RenderJob.DoesNotExist:
            return Response({"error": "Render job not found"}, status=status.HTTP_404_NOT_FOUND)
        if job.project.owner_id and (not request.user.is_authenticated or job.project.owner_id != request.user.id):
            return Response({"error": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)
        if job.status != "COMPLETED" or not job.output_file:
            return Response({"error": "Render job is not completed yet."}, status=status.HTTP_400_BAD_REQUEST)

        mp4_path = job.output_file.path
        if not os.path.exists(mp4_path):
            return Response({"error": "Rendered MP4 file not found."}, status=status.HTTP_404_NOT_FOUND)

        gif_path = mp4_path.rsplit(".", 1)[0] + ".gif"
        if not os.path.exists(gif_path):
            vf = "fps=12,scale=640:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse"
            proc = subprocess.run(
                ["ffmpeg", "-y", "-t", "20", "-i", mp4_path, "-vf", vf, gif_path],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=90,
            )
            if proc.returncode != 0 or not os.path.exists(gif_path):
                return Response({"error": "GIF conversion failed."}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

        resp = FileResponse(open(gif_path, "rb"), content_type="image/gif")
        resp["Content-Disposition"] = f'attachment; filename="storymotion_{str(job.id)[:8]}.gif"'
        return resp
