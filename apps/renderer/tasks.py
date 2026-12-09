import os
import uuid
import threading
from datetime import datetime
from pathlib import Path
from celery import shared_task

try:
    from django.conf import settings
except ImportError:
    settings = None


def get_base_dir() -> Path:
    if settings and hasattr(settings, "BASE_DIR"):
        return Path(settings.BASE_DIR)
    return Path(__file__).resolve().parent.parent.parent


def get_media_root() -> Path:
    if settings and hasattr(settings, "MEDIA_ROOT"):
        return Path(settings.MEDIA_ROOT)
    return get_base_dir() / "media"


def get_media_url() -> str:
    if settings and hasattr(settings, "MEDIA_URL"):
        return settings.MEDIA_URL
    return "/media/"


def _normalize_scene_for_stage(sc, media_root: Path, media_url: str) -> tuple[dict, str]:
    """
    Convert a Django Scene model's JSON data into the normalized payload
    expected by CartoonStage (cartoon_engine.js), and return its local audio path.
    """
    data = sc.data or {}
    narration = data.get("narration", {})
    dialogue = data.get("dialogue") or narration.get("text") or f"দৃশ্য {sc.order}"

    # Normalize characters list (supports both studio format & legacy AI director format)
    chars = data.get("chars")
    if not chars:
        legacy_chars = data.get("characters", [])
        chars = []
        for idx, ch in enumerate(legacy_chars):
            raw_name = str(ch.get("name", "")).lower()
            if "tortoise" in raw_name or "কচ্ছপ" in raw_name:
                ctype = "tortoise"
            elif "rabbit" in raw_name or "hare" in raw_name or "খরগোশ" in raw_name:
                ctype = "hare"
            elif "crow" in raw_name or "কাক" in raw_name:
                ctype = "crow"
            elif "fox" in raw_name or "শিয়াল" in raw_name:
                ctype = "fox"
            else:
                ctype = "tortoise" if idx == 0 else "hare"

            chars.append({
                "type": ctype,
                "x": 0.25 + idx * 0.35,
                "action": ch.get("action", "walk_slow"),
                "facing": 1 if idx == 0 else -1,
            })
        if not chars:
            chars = [{"type": "tortoise", "x": 0.35, "action": "walk_slow", "facing": 1}]

    audio_info = data.get("audio", {})
    audio_rel = audio_info.get("url", "")
    audio_abs = ""
    if audio_rel:
        clean_rel = audio_rel.replace(media_url, "").lstrip("/")
        candidate = media_root / clean_rel
        if candidate.exists():
            audio_abs = str(candidate)

    audio_dur = float(audio_info.get("duration") or 0)
    scene_dur = max(float(data.get("duration", 6.0)), audio_dur + 0.8 if audio_dur > 0 else 6.0)

    stage_scene = {
        "title": data.get("title") or f"দৃশ্য {sc.order}",
        "dialogue": dialogue,
        "duration": round(scene_dur, 2),
        "camera": data.get("camera") if isinstance(data.get("camera"), str) else "wide",
        "lighting": data.get("lighting") if isinstance(data.get("lighting"), str) else "morning",
        "weather": data.get("weather", "sun"),
        "biome": data.get("biome", "forest"),
        "transition": data.get("transition", "fade"),
        "emotion": data.get("emotion", "neutral"),
        "bgImageUrl": data.get("bgImageUrl", ""),
        "chars": chars,
        "props": data.get("props", []),
        "texts": data.get("texts", []),
        "visemes": audio_info.get("visemes", []),
    }
    return stage_scene, audio_abs


@shared_task(bind=True, soft_time_limit=900, time_limit=1000, max_retries=1)
def render_project_video_task(self, job_id: str, render_options: dict | None = None):
    """
    Celery task: Generates Bengali TTS + visemes, renders animated 2D cartoon frames
    at 1080p via Playwright + FFmpeg, mixes ducked BGM, and saves final MP4.
    """
    from .models import RenderJob
    from .cartoon_renderer import render_cartoon_mp4
    from apps.scenes.models import Scene
    from apps.audio.services import create_scene_audio, DEFAULT_VOICE

    options = render_options or {}

    try:
        job = RenderJob.objects.get(id=job_id)
    except RenderJob.DoesNotExist:
        return f"Error: RenderJob {job_id} not found."

    base_dir = get_base_dir()
    media_root = get_media_root()
    media_url = get_media_url()

    try:
        # 1. Fetch scenes (10%)
        job.status = "QUEUED"
        job.progress = 10
        job.save(update_fields=["status", "progress"])

        scenes = list(Scene.objects.filter(project=job.project).order_by("order"))
        if not scenes:
            job.status = "FAILED"
            job.error_message = "No scenes found for this project."
            job.save(update_fields=["status", "error_message"])
            return "Error: No scenes found."

        # 2. Bengali Neural TTS Audio & Viseme Generation (15% -> 40%)
        job.status = "AUDIO_GENERATING"
        job.progress = 15
        job.save(update_fields=["status", "progress"])

        voice = options.get("voice") or DEFAULT_VOICE
        for idx, sc in enumerate(scenes):
            sc_data = sc.data or {}
            audio_info = sc_data.get("audio") or {}
            # Ensure narration.text is populated for create_scene_audio
            if not sc_data.get("narration", {}).get("text") and sc_data.get("dialogue"):
                sc_data["narration"] = {"text": sc_data["dialogue"]}
                sc.data = sc_data
                sc.save(update_fields=["data"])

            scene_speaker = sc_data.get("speaker") or None
            needs_audio = (
                options.get("regenerate_audio", False)
                or not audio_info.get("url")
                or (scene_speaker and audio_info.get("speaker") != scene_speaker)
                or (not scene_speaker and audio_info.get("voice") != voice)
            )
            if needs_audio:
                create_scene_audio(sc, voice=voice, speaker_profile=scene_speaker)
                sc.refresh_from_db()

            job.progress = int(15 + (25 * ((idx + 1) / len(scenes))))
            job.save(update_fields=["progress"])

        # 3. Build timeline & render animated 2D frames + audio mix (45% -> 95%)
        job.status = "SCENE_COMPILING"
        job.progress = 45
        job.save(update_fields=["status", "progress"])

        intro_duration = float(options.get("intro_duration", 3.0))
        outro_duration = float(options.get("outro_duration", 4.0))

        from apps.audio.models import AudioTrackAsset
        bgm_file_path = ""
        bgm_track_id = options.get("bgm_track_id")
        if bgm_track_id:
            t_obj = AudioTrackAsset.objects.filter(id=bgm_track_id, kind="bgm").first()
            if t_obj and t_obj.audio_file and os.path.exists(t_obj.audio_file.path):
                bgm_file_path = t_obj.audio_file.path

        stage_scenes = []
        audio_tracks = []
        sfx_events = []
        cursor = intro_duration

        for sc in scenes:
            stage_scene, audio_abs = _normalize_scene_for_stage(sc, media_root, media_url)
            stage_scenes.append(stage_scene)
            if audio_abs:
                audio_tracks.append({
                    "path": audio_abs,
                    "start": cursor,
                    "duration": stage_scene["duration"],
                })
            scene_sfx = (sc.data or {}).get("sfx")
            sfx_track_id = (sc.data or {}).get("sfx_track_id")
            if sfx_track_id:
                s_obj = AudioTrackAsset.objects.filter(id=sfx_track_id, kind="sfx").first()
                if s_obj and s_obj.audio_file and os.path.exists(s_obj.audio_file.path):
                    sfx_events.append({"file_path": s_obj.audio_file.path, "start": cursor})
            elif scene_sfx and scene_sfx != "none":
                sfx_events.append({
                    "sfx": scene_sfx,
                    "start": cursor,
                })
            cursor += stage_scene["duration"]

        rel_out_dir = "videos/renders"
        abs_out_dir = media_root / rel_out_dir
        os.makedirs(abs_out_dir, exist_ok=True)

        filename = f"project_{job.project_id}_{uuid.uuid4().hex[:8]}.mp4"
        rel_output_path = f"{rel_out_dir}/{filename}"
        abs_output_path = abs_out_dir / filename

        story_config = {
            "resolution": job.resolution,
            "aspect_ratio": options.get("aspect_ratio", "16:9"),
            "fps": job.fps,
            "title": options.get("title") or job.project.title or "কচ্ছপের জয়",
            "subtitle": options.get("subtitle") or "ছোটদের মজার ও শিক্ষণীয় কার্টুন গল্প",
            "moral": options.get("moral") or "ধৈর্য, অধ্যবসায় ও পরিশ্রমই প্রকৃত সাফল্যের চাবিকাঠি।",
            "weather": options.get("weather") or "sun",
            "biome": options.get("biome") or "forest",
            "bgImageUrl": options.get("bgImageUrl") or "",
            "bgm_enabled": options.get("bgm_enabled", True),
            "bgm_style": options.get("bgm_style", "storybook_flute"),
            "bgm_file_path": bgm_file_path,
            "sfx_events": sfx_events,
            "intro_duration": intro_duration,
            "outro_duration": outro_duration,
            "watermark_enabled": bool(options.get("watermark_enabled", False)),
            "watermark_text": options.get("watermark_text", "vmaker.studio • FREE"),
            "media_root": str(media_root),
            "media_url": media_url,
            "scenes": stage_scenes,
        }

        def _update_progress(pct: int):
            status_val = "ENCODING" if pct >= 85 else "SCENE_COMPILING"
            new_pct = min(99, max(job.progress, pct))
            job.status = status_val
            job.progress = new_pct

            def _save():
                RenderJob.objects.filter(id=job.id).update(status=status_val, progress=new_pct)

            t = threading.Thread(target=_save)
            t.start()
            t.join()

        render_cartoon_mp4(
            story_config=story_config,
            scene_audio_tracks=audio_tracks,
            output_mp4_path=str(abs_output_path),
            base_dir=base_dir,
            progress_callback=_update_progress,
        )

        # 4. Job Complete
        job.status = "COMPLETED"
        job.progress = 100
        job.output_file = rel_output_path
        job.video_url = media_url.rstrip("/") + "/" + rel_output_path
        job.completed_at = datetime.now()
        job.save(update_fields=["status", "progress", "output_file", "video_url", "completed_at"])

        return f"Success: Animated 2D cartoon rendered to {rel_output_path}"

    except Exception as e:
        job.status = "FAILED"
        job.error_message = str(e)
        job.save(update_fields=["status", "error_message"])
        print(f"RenderJob {job_id} failed: {e}")
        return f"Error: {e}"


# Option A: AI 3D Pixar Video Generation Task (fal.ai Kling / Hailuo / Veo2)
@shared_task(bind=True, soft_time_limit=420, time_limit=480, max_retries=0)
def render_ai_3d_video_task(self, job_id: str, render_options: dict | None = None):
    """
    Generates true Cocomelon / Pixar 3D animated video clips per scene via fal.ai,
    synthesizes Bengali Neural TTS, and stitches into a 1080p (16:9 or 9:16) MP4.
    """
    import tempfile
    from .models import RenderJob
    from .ai_video import build_pixar_3d_prompt, generate_fal_ai_clip, stitch_ai_clips_with_audio
    from apps.scenes.models import Scene
    from apps.audio.services import create_scene_audio, DEFAULT_VOICE

    options = render_options or {}
    try:
        job = RenderJob.objects.get(id=job_id)
    except RenderJob.DoesNotExist:
        return f"Error: RenderJob {job_id} not found."

    media_root = get_media_root()
    media_url = get_media_url()
    aspect_ratio = options.get("aspect_ratio", "9:16")
    width, height = (1080, 1920) if aspect_ratio == "9:16" else (1920, 1080)

    try:
        job.status = "AUDIO_GENERATING"
        job.progress = 15
        job.save(update_fields=["status", "progress"])

        scenes = list(Scene.objects.filter(project=job.project).order_by("order"))
        if not scenes:
            raise RuntimeError("No scenes found for AI 3D video export.")

        voice = options.get("voice") or DEFAULT_VOICE
        for sc in scenes:
            create_scene_audio(sc, voice=voice, speaker_profile=(sc.data or {}).get("speaker"))
            sc.refresh_from_db()

        job.status = "SCENE_COMPILING"
        job.progress = 35
        job.save(update_fields=["status", "progress"])

        with tempfile.TemporaryDirectory(prefix="vmaker_fal_") as tmpdir:
            clip_entries = []
            for idx, sc in enumerate(scenes):
                d = sc.data or {}
                dialogue = d.get("dialogue") or d.get("narration", {}).get("text") or "Happy 3D kids dancing"
                prompt = d.get("ai_prompt") or build_pixar_3d_prompt(
                    dialogue,
                    biome=d.get("biome", "forest"),
                    action=d.get("action", "dance"),
                    aspect_ratio=aspect_ratio,
                )
                clip_path = os.path.join(tmpdir, f"ai_clip_{idx}.mp4")
                generate_fal_ai_clip(prompt, aspect_ratio=aspect_ratio, output_mp4=clip_path, duration_sec=5)

                audio_rel = (d.get("audio") or {}).get("url", "")
                audio_abs = ""
                if audio_rel:
                    cand = media_root / audio_rel.replace(media_url, "").lstrip("/")
                    if cand.exists():
                        audio_abs = str(cand)

                dur = max(4.5, float((d.get("audio") or {}).get("duration") or 5.0) + 0.4)
                clip_entries.append({
                    "video_path": clip_path,
                    "audio_path": audio_abs,
                    "duration": dur,
                })
                job.progress = int(35 + 45 * ((idx + 1) / len(scenes)))
                job.save(update_fields=["progress"])

            job.status = "ENCODING"
            job.progress = 85
            job.save(update_fields=["status", "progress"])

            rel_out_dir = "videos/renders"
            abs_out_dir = media_root / rel_out_dir
            os.makedirs(abs_out_dir, exist_ok=True)
            filename = f"ai3d_{job.project_id}_{uuid.uuid4().hex[:8]}.mp4"
            rel_output_path = f"{rel_out_dir}/{filename}"
            abs_output_path = abs_out_dir / filename

            stitch_ai_clips_with_audio(
                clip_entries=clip_entries,
                output_mp4_path=str(abs_output_path),
                width=width,
                height=height,
                fps=job.fps,
            )

        job.status = "COMPLETED"
        job.progress = 100
        job.output_file = rel_output_path
        job.video_url = media_url.rstrip("/") + "/" + rel_output_path
        job.completed_at = datetime.now()
        job.save(update_fields=["status", "progress", "output_file", "video_url", "completed_at"])
        return f"Success: AI 3D video rendered to {rel_output_path}"

    except Exception as e:
        job.status = "FAILED"
        job.error_message = str(e)
        job.save(update_fields=["status", "error_message"])
        return f"Error: {e}"


# Legacy backward-compatible function
@shared_task
def render_video(scenes):
    from moviepy.editor import ImageClip, concatenate_videoclips, AudioFileClip
    clips = []
    for scene in scenes:
        clip = ImageClip(scene["image"]).set_duration(scene["duration"])
        if scene.get("audio"):
            clip = clip.set_audio(AudioFileClip(scene["audio"]))
        clips.append(clip)

    final = concatenate_videoclips(clips)
    output = "media/videos/output.mp4"
    os.makedirs(os.path.dirname(output), exist_ok=True)
    final.write_videofile(output, fps=24)
    return output
