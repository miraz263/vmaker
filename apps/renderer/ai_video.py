import os
import time
import uuid
import tempfile
import subprocess
from pathlib import Path
import requests


def build_pixar_3d_prompt(scene_dialogue: str, biome: str = "forest", action: str = "dance", aspect_ratio: str = "9:16") -> str:
    """Convert a Bangla cartoon scene into a rich Cocomelon / Pixar 3D video prompt."""
    biome_desc = {
        "forest": "lush sunny magical fairy-tale forest with colorful flowers and golden sunbeams",
        "village": "vibrant sunny rural Bangladeshi village with cute thatched huts, palm trees, and green fields",
        "river": "sparkling blue tropical river with a colorful wooden boat and lush green riverbank",
        "palace": "magical golden fairy-tale royal palace courtyard with glowing lanterns",
    }.get(biome, "vibrant sunny colorful 3D kids playground")

    action_desc = {
        "run_fast": "joyfully running and hopping energetically",
        "walk_slow": "walking happily along a sunny path",
        "sleep": "sleeping peacefully under a shady tree",
        "celebrate": "jumping up high and celebrating with colorful confetti",
        "talk": "smiling expressively and gesturing happily while talking",
        "dance": "dancing and jumping up high joyfully to kids music",
    }.get(action, "moving cheerfully and expressively")

    framing = "vertical 9:16 framing" if aspect_ratio == "9:16" else "cinematic 16:9 widescreen framing"
    return (
        f"Pixar and Cocomelon style 3D animated kids cartoon, glossy vibrant colors, "
        f"adorable expressive 3D cartoon characters {action_desc} in a {biome_desc}. "
        f"Smooth fluid 3D animation, soft studio global illumination, {framing}, ultra clean, no text, no watermark. "
        f"Story context: {scene_dialogue[:120]}"
    )


def generate_fal_ai_clip(prompt: str, aspect_ratio: str, output_mp4: str, duration_sec: int = 5) -> dict:
    """
    Generate a 3D Pixar-style video clip via fal.ai Queue API
    (supports Kling 1.6, MiniMax/Hailuo, Google Veo2, etc.).
    Requires FAL_KEY in .env.
    """
    fal_key = os.getenv("FAL_KEY", "").strip()
    if not fal_key:
        raise RuntimeError(
            "FAL_KEY সেট করা নেই। .env ফাইলে FAL_KEY=your_key বসালেই আসল AI 3D Pixar ভিডিও জেনারেট হবে।"
        )

    model = os.getenv("FAL_VIDEO_MODEL", "fal-ai/kling-video/v1.6/standard/text-to-video").strip()
    headers = {
        "Authorization": f"Key {fal_key}",
        "Content-Type": "application/json",
    }

    submit_url = f"https://queue.fal.run/{model}"
    payload = {
        "prompt": prompt,
        "duration": "5" if duration_sec <= 5 else "10",
        "aspect_ratio": "9:16" if aspect_ratio == "9:16" else "16:9",
    }

    r = requests.post(submit_url, headers=headers, json=payload, timeout=30)
    if r.status_code >= 400:
        raise RuntimeError(f"fal.ai submit error ({r.status_code}): {r.text[:300]}")

    req_data = r.json()
    status_url = req_data.get("status_url")
    response_url = req_data.get("response_url")
    if not status_url or not response_url:
        raise RuntimeError(f"Unexpected fal.ai response: {req_data}")

    # Poll until completed (up to 4 minutes)
    for _ in range(80):
        st = requests.get(status_url, headers=headers, timeout=15).json()
        state = st.get("status")
        if state == "COMPLETED":
            break
        if state in ("FAILED", "CANCELLED"):
            raise RuntimeError(f"fal.ai job {state}: {st}")
        time.sleep(3)

    final_res = requests.get(response_url, headers=headers, timeout=20).json()
    video_info = final_res.get("video") or {}
    video_url = video_info.get("url")
    if not video_url:
        raise RuntimeError(f"No video URL in fal.ai result: {final_res}")

    # Download clip
    dl = requests.get(video_url, stream=True, timeout=60)
    dl.raise_for_status()
    with open(output_mp4, "wb") as f:
        for chunk in dl.iter_content(chunk_size=8192):
            f.write(chunk)

    return {"provider": "fal.ai", "model": model, "clip_path": output_mp4}


def stitch_ai_clips_with_audio(
    clip_entries: list[dict],
    output_mp4_path: str,
    width: int = 1080,
    height: int = 1920,
    fps: int = 24,
) -> str:
    """
    Normalizes and concatenates AI-generated 3D video clips with their
    synchronized Bengali Neural TTS audio tracks into a single 1080p MP4.
    """
    os.makedirs(os.path.dirname(output_mp4_path), exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="vmaker_ai3d_") as tmpdir:
        norm_paths = []
        for idx, entry in enumerate(clip_entries):
            norm_path = os.path.join(tmpdir, f"scene_{idx}.mp4")
            dur = float(entry.get("duration", 5.0))
            cmd = [
                "ffmpeg", "-y",
                "-stream_loop", "-1", "-i", entry["video_path"],
            ]
            if entry.get("audio_path") and os.path.exists(entry["audio_path"]):
                cmd += ["-i", entry["audio_path"]]
                audio_map = ["-map", "0:v:0", "-map", "1:a:0", "-c:a", "aac", "-b:a", "192k"]
            else:
                cmd += ["-f", "lavfi", "-t", f"{dur:.2f}", "-i", "anullsrc=r=44100:cl=stereo"]
                audio_map = ["-map", "0:v:0", "-map", "1:a:0", "-c:a", "aac", "-b:a", "192k"]

            cmd += [
                "-t", f"{dur:.2f}",
                "-vf", f"scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height},fps={fps},format=yuv420p",
                "-c:v", "libx264", "-preset", "fast", "-crf", "20",
                *audio_map,
                "-shortest",
                norm_path,
            ]
            res = subprocess.run(cmd, capture_output=True, text=True)
            if res.returncode != 0:
                raise RuntimeError(f"FFmpeg AI clip normalize failed: {res.stderr[-400:]}")
            norm_paths.append(norm_path)

        concat_file = os.path.join(tmpdir, "concat.txt")
        with open(concat_file, "w", encoding="utf-8") as f:
            for p in norm_paths:
                f.write(f"file '{p}'\n")

        final_cmd = [
            "ffmpeg", "-y",
            "-f", "concat", "-safe", "0", "-i", concat_file,
            "-c:v", "copy", "-c:a", "copy",
            "-movflags", "+faststart",
            output_mp4_path,
        ]
        res2 = subprocess.run(final_cmd, capture_output=True, text=True)
        if res2.returncode != 0:
            raise RuntimeError(f"FFmpeg AI concat failed: {res2.stderr[-400:]}")

    return output_mp4_path
