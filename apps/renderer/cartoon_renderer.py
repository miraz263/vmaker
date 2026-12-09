import os
import json
import base64
import mimetypes
import tempfile
import subprocess
from pathlib import Path
from typing import Callable, Optional


RESOLUTION_MAP = {
    "4k": (3840, 2160),
    "1080p": (1920, 1080),
    "720p": (1280, 720),
    "480p": (854, 480),
    "4k_shorts": (2160, 3840),
    "1080p_shorts": (1080, 1920),
    "720p_shorts": (720, 1280),
}


def _inline_media_url(url: str, media_root: Optional[Path], media_url: str = "/media/") -> str:
    """Convert local /media/... image URL to base64 data URI for offline Playwright rendering.
    Strictly enforces path-containment inside media_root to prevent path traversal."""
    if not url or url.startswith("data:") or not media_root:
        return url
    if url.startswith(media_url):
        rel = url[len(media_url):].lstrip("/")
        root_resolved = Path(media_root).resolve()
        abs_path = (root_resolved / rel).resolve()
        if not abs_path.is_relative_to(root_resolved):
            return ""
        if abs_path.exists() and abs_path.is_file():
            mime, _ = mimetypes.guess_type(str(abs_path))
            if not mime:
                mime = "image/svg+xml" if abs_path.suffix.lower() == ".svg" else "image/png"
            b64 = base64.b64encode(abs_path.read_bytes()).decode("ascii")
            return f"data:{mime};base64,{b64}"
        return ""
    return ""


BGM_EXPRESSIONS = {
    "storybook_flute": (
        "0.020*(sin(2*PI*261.63*t)*0.55"
        "+sin(2*PI*329.63*t)*0.40"
        "+sin(2*PI*392.00*t)*0.35"
        "+sin(2*PI*523.25*t)*(0.2+0.15*sin(2*PI*0.25*t)))"
    ),
    "happy_playful": (
        "0.020*(sin(2*PI*293.66*t)*(0.45+0.25*sin(2*PI*2.0*t))"
        "+sin(2*PI*369.99*t)*0.35"
        "+sin(2*PI*440.00*t)*(0.35+0.2*sin(2*PI*1.0*t))"
        "+sin(2*PI*587.33*t)*0.25)"
    ),
    "suspense_forest": (
        "0.022*(sin(2*PI*196.00*t)*0.60"
        "+sin(2*PI*233.08*t)*0.40"
        "+sin(2*PI*293.66*t)*(0.25+0.15*sin(2*PI*0.18*t)))"
    ),
}

SFX_EXPRESSIONS = {
    "birds": (
        "0.07*sin(2*PI*(1800+500*sin(2*PI*14*t))*t)*max(0,sin(2*PI*1.5*t))",
        2.2,
    ),
    "boing": (
        "0.14*sin(2*PI*(180+260*exp(-3*t))*t)*exp(-2.5*t)",
        1.1,
    ),
    "snore": (
        "0.08*sin(2*PI*95*t)*(0.5+0.5*sin(2*PI*1.2*t))*exp(-0.3*t)",
        2.5,
    ),
    "victory": (
        "0.12*(between(t,0,0.22)*sin(2*PI*523.25*t)"
        "+between(t,0.22,0.44)*sin(2*PI*659.25*t)"
        "+between(t,0.44,0.66)*sin(2*PI*783.99*t)"
        "+between(t,0.66,1.6)*sin(2*PI*1046.50*t)*exp(-2*(t-0.66)))",
        1.7,
    ),
    "rain_ambience": (
        "0.035*sin(2*PI*420*t)*sin(2*PI*17*t)+0.025*sin(2*PI*890*t)*sin(2*PI*23*t)",
        3.5,
    ),
}


def _build_master_audio(
    scene_audio_tracks: list[dict],
    total_duration: float,
    output_audio_path: str,
    bgm_enabled: bool = True,
    bgm_style: str = "storybook_flute",
    bgm_file_path: str = "",
    sfx_events: list[dict] | None = None,
) -> bool:
    """
    Build a synchronized master audio track (AAC/M4A) containing:
    - All scene Bengali TTS narration tracks placed at exact timeline offsets
    - Real studio .mp3/.wav BGM (looped) OR built-in BGM mood preset, with FFmpeg sidechain audio ducking
    - Real studio .mp3/.wav SFX OR built-in cartoon SFX cues at exact scene timestamps
    """
    valid_tracks = [
        t for t in scene_audio_tracks
        if t.get("path") and os.path.exists(t["path"]) and os.path.getsize(t["path"]) > 256
    ]
    valid_sfx = [
        ev for ev in (sfx_events or [])
        if (ev.get("file_path") and os.path.exists(ev["file_path"])) or (ev.get("sfx") in SFX_EXPRESSIONS)
    ]

    has_real_bgm = bool(bgm_file_path and os.path.exists(bgm_file_path) and os.path.getsize(bgm_file_path) > 256)
    use_bgm = bgm_enabled and (has_real_bgm or bgm_style != "none")
    bgm_expr = BGM_EXPRESSIONS.get(bgm_style, BGM_EXPRESSIONS["storybook_flute"])

    cmd = ["ffmpeg", "-y"]
    filter_parts = []
    input_idx = 0

    # Input 0: Real studio .mp3 BGM (looped) OR built-in mood bed OR silence
    if use_bgm and has_real_bgm:
        cmd += ["-stream_loop", "-1", "-t", f"{total_duration:.3f}", "-i", bgm_file_path]
    elif use_bgm:
        cmd += ["-f", "lavfi", "-t", f"{total_duration:.3f}", "-i", f"aevalsrc='{bgm_expr}':s=44100:c=stereo"]
    else:
        cmd += ["-f", "lavfi", "-t", f"{total_duration:.3f}", "-i", "anullsrc=r=44100:cl=stereo"]

    bgm_input = input_idx
    input_idx += 1

    # Add narration inputs
    narration_labels = []
    for idx, track in enumerate(valid_tracks):
        cmd += ["-i", track["path"]]
        delay_ms = max(0, int(round(track["start"] * 1000)))
        lbl = f"n{idx}"
        filter_parts.append(
            f"[{input_idx}:a]aformat=sample_rates=44100:channel_layouts=stereo,"
            f"highpass=f=80,volume=1.6,adelay={delay_ms}|{delay_ms}[{lbl}]"
        )
        narration_labels.append(f"[{lbl}]")
        input_idx += 1

    # Add per-scene SFX inputs (real .mp3 file OR built-in synth SFX)
    sfx_labels = []
    for idx, ev in enumerate(valid_sfx):
        if ev.get("file_path") and os.path.exists(ev["file_path"]):
            cmd += ["-i", ev["file_path"]]
        elif ev.get("sfx") == "rain_ambience":
            cmd += ["-f", "lavfi", "-t", "4.50", "-i", "anoisesrc=c=pink:r=44100:a=0.11"]
        else:
            sfx_expr, sfx_dur = SFX_EXPRESSIONS[ev["sfx"]]
            cmd += ["-f", "lavfi", "-t", f"{sfx_dur:.2f}", "-i", f"aevalsrc='{sfx_expr}':s=44100:c=stereo"]
        delay_ms = max(0, int(round(ev["start"] * 1000)))
        lbl = f"sfx{idx}"
        filter_parts.append(
            f"[{input_idx}:a]aformat=sample_rates=44100:channel_layouts=stereo,"
            f"volume=0.85,adelay={delay_ms}|{delay_ms}[{lbl}]"
        )
        sfx_labels.append(f"[{lbl}]")
        input_idx += 1

    fade_out_start = max(0.0, total_duration - 1.2)
    mix_inputs = []
    bgm_prep = (
        f"[{bgm_input}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=0.22,"
        if has_real_bgm
        else f"[{bgm_input}:a]lowpass=f=900,"
    )

    if narration_labels:
        if len(narration_labels) == 1:
            filter_parts.append(f"{narration_labels[0]}apad=whole_dur={total_duration:.3f}[voice]")
        else:
            joined = "".join(narration_labels)
            filter_parts.append(
                f"{joined}amix=inputs={len(narration_labels)}:duration=longest:normalize=0,"
                f"apad=whole_dur={total_duration:.3f}[voice]"
            )

        if use_bgm:
            filter_parts.append(
                f"{bgm_prep}afade=t=in:st=0:d=1.0,afade=t=out:st={fade_out_start:.2f}:d=1.2[bgm_raw]"
            )
            filter_parts.append("[voice]asplit=2[voice_main][voice_sc]")
            filter_parts.append(
                "[bgm_raw][voice_sc]sidechaincompress=threshold=0.015:ratio=8:attack=60:release=500[bgm_ducked]"
            )
            mix_inputs.extend(["[bgm_ducked]", "[voice_main]"])
        else:
            mix_inputs.append("[voice]")
    else:
        if use_bgm:
            filter_parts.append(
                f"{bgm_prep}afade=t=in:st=0:d=1.0,afade=t=out:st={fade_out_start:.2f}:d=1.2[bgm_only]"
            )
            mix_inputs.append("[bgm_only]")
        else:
            mix_inputs.append(f"[{bgm_input}:a]")

    mix_inputs.extend(sfx_labels)

    if len(mix_inputs) == 1:
        filter_parts.append(f"{mix_inputs[0]}atrim=0:{total_duration:.3f}[aout]")
    else:
        joined_final = "".join(mix_inputs)
        filter_parts.append(
            f"{joined_final}amix=inputs={len(mix_inputs)}:duration=first:normalize=0,"
            f"atrim=0:{total_duration:.3f}[aout]"
        )

    cmd += [
        "-filter_complex", ";".join(filter_parts),
        "-map", "[aout]",
        "-c:a", "aac",
        "-b:a", "192k",
        output_audio_path,
    ]

    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        raise RuntimeError(f"FFmpeg audio mix failed: {result.stderr[-500:]}")
    return True


def render_cartoon_mp4(
    story_config: dict,
    scene_audio_tracks: list[dict],
    output_mp4_path: str,
    base_dir: Path,
    progress_callback: Optional[Callable[[int], None]] = None,
) -> dict:
    """
    Renders a full 2D animated Bangla cartoon MP4 using Headless Chromium (Playwright)
    + FFmpeg streaming pipe + synchronized Bengali TTS & ducked BGM.
    """
    from playwright.sync_api import sync_playwright

    resolution_key = story_config.get("resolution", "1080p")
    aspect_ratio = story_config.get("aspect_ratio", "16:9")
    if aspect_ratio == "9:16" and not resolution_key.endswith("_shorts"):
        resolution_key = "720p_shorts" if resolution_key == "720p" else "1080p_shorts"
    width, height = RESOLUTION_MAP.get(resolution_key, (1920, 1080))
    fps = int(story_config.get("fps", 24))
    bgm_enabled = bool(story_config.get("bgm_enabled", True))
    media_root = Path(story_config["media_root"]) if story_config.get("media_root") else (base_dir / "media")
    media_url = story_config.get("media_url", "/media/")

    stage_html_path = base_dir / "templates" / "render_stage.html"
    engine_js_path = base_dir / "static" / "js" / "cartoon_engine.js"
    lottie_js_path = base_dir / "static" / "js" / "lottie.min.js"

    stage_html = stage_html_path.read_text(encoding="utf-8")
    engine_js = engine_js_path.read_text(encoding="utf-8")
    lottie_js = lottie_js_path.read_text(encoding="utf-8") if lottie_js_path.exists() else ""
    full_html = stage_html.replace("/* LOTTIE_ENGINE_INJECT */", lottie_js).replace(
        "/* CARTOON_ENGINE_INJECT */", engine_js
    )

    # Inline any custom uploaded character/background media URLs & Lottie .json rigs
    inlined_scenes = []
    for sc in story_config.get("scenes", []):
        sc_copy = dict(sc)
        if sc_copy.get("bgImageUrl"):
            sc_copy["bgImageUrl"] = _inline_media_url(sc_copy["bgImageUrl"], media_root, media_url)
        new_chars = []
        for ch in sc_copy.get("chars", []):
            ch_copy = dict(ch)
            img_url = ch_copy.get("imageUrl", "")
            if img_url and img_url.lower().endswith(".json") and img_url.startswith(media_url):
                rel = img_url[len(media_url):].lstrip("/")
                abs_p = media_root / rel
                if abs_p.exists():
                    try:
                        ch_copy["type"] = "lottie"
                        ch_copy["lottieData"] = json.loads(abs_p.read_text(encoding="utf-8"))
                    except Exception:
                        pass
            elif img_url:
                ch_copy["imageUrl"] = _inline_media_url(img_url, media_root, media_url)
            new_chars.append(ch_copy)
        sc_copy["chars"] = new_chars
        inlined_scenes.append(sc_copy)

    # Inline 2D storybook backgrounds (supports .png or .svg) as base64 data URIs
    biome_bgs = {}
    bgs_dir = base_dir / "static" / "backgrounds"
    for biome_key in ("forest", "village", "river", "palace", "home", "school", "office", "hospital", "city", "market", "night_sky", "beach"):
        for ext, mime in ((".png", "image/png"), (".svg", "image/svg+xml")):
            bg_file = bgs_dir / f"{biome_key}_storybook{ext}"
            if bg_file.exists():
                b64 = base64.b64encode(bg_file.read_bytes()).decode("ascii")
                biome_bgs[biome_key] = f"data:{mime};base64,{b64}"
                break

    render_payload = {
        "width": width,
        "height": height,
        "fps": fps,
        "title": story_config.get("title", "কচ্ছপের জয়"),
        "subtitle": story_config.get("subtitle", "ছোটদের মজার ও শিক্ষণীয় কার্টুন গল্প"),
        "moral": story_config.get("moral", "ধৈর্য, অধ্যবসায় ও পরিশ্রমই প্রকৃত সাফল্যের চাবিকাঠি।"),
        "weather": story_config.get("weather", "sun"),
        "biome": story_config.get("biome", "forest"),
        "bgImageUrl": _inline_media_url(story_config.get("bgImageUrl", ""), media_root, media_url),
        "biome_bgs": biome_bgs,
        "intro_duration": float(story_config.get("intro_duration", 3.0)),
        "outro_duration": float(story_config.get("outro_duration", 4.0)),
        "watermark_enabled": bool(story_config.get("watermark_enabled", False)),
        "watermark_text": story_config.get("watermark_text", "vmaker.studio • FREE"),
        "scenes": inlined_scenes,
    }

    os.makedirs(os.path.dirname(output_mp4_path), exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="vmaker_render_") as tmpdir:
        video_only_path = os.path.join(tmpdir, "video_only.mp4")
        master_audio_path = os.path.join(tmpdir, "master_audio.m4a")

        # 1. Stream animated canvas frames from Playwright directly into FFmpeg
        ffmpeg_video_cmd = [
            "ffmpeg", "-y",
            "-f", "image2pipe",
            "-vcodec", "mjpeg",
            "-r", str(fps),
            "-i", "-",
            "-c:v", "libx264",
            "-preset", "fast",
            "-crf", "20",
            "-pix_fmt", "yuv420p",
            "-r", str(fps),
            video_only_path,
        ]

        ffmpeg_proc = subprocess.Popen(
            ffmpeg_video_cmd,
            stdin=subprocess.PIPE,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
        )

        total_frames = 1
        total_duration = 1.0

        try:
            with sync_playwright() as p:
                launch_kwargs = {
                    "headless": True,
                    "args": ["--no-sandbox", "--disable-dev-shm-usage"],
                }
                if os.path.exists("/usr/bin/chromium"):
                    launch_kwargs["executable_path"] = "/usr/bin/chromium"
                browser = p.chromium.launch(**launch_kwargs)
                page = browser.new_page(viewport={"width": width, "height": height})
                page.set_content(full_html, wait_until="load")

                meta = page.evaluate("(cfg) => window.initStory(cfg)", render_payload)
                total_frames = int(meta["totalFrames"])
                total_duration = float(meta["totalDuration"])

                last_pct = 45
                for frame_idx in range(total_frames):
                    page.evaluate("(i) => window.renderVideoFrame(i)", frame_idx)
                    jpeg_bytes = page.screenshot(type="jpeg", quality=92)
                    ffmpeg_proc.stdin.write(jpeg_bytes)

                    if progress_callback and (frame_idx % max(1, fps) == 0 or frame_idx == total_frames - 1):
                        pct = int(45 + 40 * ((frame_idx + 1) / total_frames))
                        if pct > last_pct:
                            last_pct = pct
                            progress_callback(pct)

                browser.close()
        finally:
            if ffmpeg_proc.stdin:
                try:
                    ffmpeg_proc.stdin.close()
                except Exception:
                    pass
                ffmpeg_proc.stdin = None

        _, stderr_bytes = ffmpeg_proc.communicate()
        if ffmpeg_proc.returncode != 0:
            raise RuntimeError(f"FFmpeg video encode failed: {stderr_bytes.decode(errors='ignore')[-500:]}")

        if progress_callback:
            progress_callback(88)

        # 2. Mix synchronized Bengali narration + real .mp3/mood ducked BGM + per-scene SFX
        _build_master_audio(
            scene_audio_tracks=scene_audio_tracks,
            total_duration=total_duration,
            output_audio_path=master_audio_path,
            bgm_enabled=bgm_enabled,
            bgm_style=story_config.get("bgm_style", "storybook_flute"),
            bgm_file_path=story_config.get("bgm_file_path", ""),
            sfx_events=story_config.get("sfx_events", []),
        )

        if progress_callback:
            progress_callback(94)

        # 3. Mux video + master audio with faststart for web/YouTube playback
        mux_cmd = [
            "ffmpeg", "-y",
            "-i", video_only_path,
            "-i", master_audio_path,
            "-c:v", "copy",
            "-c:a", "copy",
            "-shortest",
            "-movflags", "+faststart",
            output_mp4_path,
        ]
        mux_res = subprocess.run(mux_cmd, capture_output=True, text=True)
        if mux_res.returncode != 0:
            raise RuntimeError(f"FFmpeg final mux failed: {mux_res.stderr[-500:]}")

    return {
        "total_frames": total_frames,
        "total_duration": round(total_duration, 2),
        "width": width,
        "height": height,
        "fps": fps,
    }
