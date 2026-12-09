import os
import re
import asyncio
from pathlib import Path
try:
    from django.conf import settings
except ImportError:
    settings = None

BENGALI_VOICES = {
    "bn-BD-NabanitaNeural": {"name": "Nabanita", "gender": "female", "region": "Bangladesh", "lang": "bn"},
    "bn-BD-PradeepNeural": {"name": "Pradeep", "gender": "male", "region": "Bangladesh", "lang": "bn"},
    "bn-IN-TanishaaNeural": {"name": "Tanishaa", "gender": "female", "region": "India", "lang": "bn"},
    "bn-IN-BashkarNeural": {"name": "Bashkar", "gender": "male", "region": "India", "lang": "bn"},
    "en-US-AriaNeural": {"name": "Aria", "gender": "female", "region": "United States", "lang": "en"},
    "en-US-GuyNeural": {"name": "Guy", "gender": "male", "region": "United States", "lang": "en"},
    "en-GB-SoniaNeural": {"name": "Sonia", "gender": "female", "region": "United Kingdom", "lang": "en"},
    "hi-IN-SwaraNeural": {"name": "Swara", "gender": "female", "region": "India", "lang": "hi"},
    "hi-IN-MadhurNeural": {"name": "Madhur", "gender": "male", "region": "India", "lang": "hi"},
}

CHARACTER_VOICE_PROFILES = {
    "narrator_female": {"label": "গল্পকার (নবনিতা - স্পষ্ট ও মিষ্টি)", "voice": "bn-BD-NabanitaNeural", "rate": "-4%", "pitch": "+0Hz"},
    "narrator_male":   {"label": "গল্পকার (প্রদীপ - স্পষ্ট ও বিজ্ঞ)",  "voice": "bn-BD-PradeepNeural",  "rate": "-5%", "pitch": "+0Hz"},
    "tortoise":        {"label": "কচ্ছপ (ধীর ও শান্ত কণ্ঠ)",            "voice": "bn-BD-PradeepNeural",  "rate": "-8%", "pitch": "-4Hz"},
    "hare":            {"label": "খরগোশ (চটপটে কণ্ঠ)",                  "voice": "bn-BD-NabanitaNeural", "rate": "+5%", "pitch": "+4Hz"},
    "crow":            {"label": "বুদ্ধিমান কাক (স্পষ্ট কণ্ঠ)",        "voice": "bn-IN-BashkarNeural",  "rate": "+2%", "pitch": "+3Hz"},
    "fox":             {"label": "চতুর শিয়াল (স্পষ্ট কণ্ঠ)",           "voice": "bn-IN-BashkarNeural",  "rate": "+0%", "pitch": "+0Hz"},
    "tiger":           {"label": "বাঘ মামা (গম্ভীর কণ্ঠ)",              "voice": "bn-BD-PradeepNeural",  "rate": "-6%", "pitch": "-6Hz"},
    "boy":             {"label": "ছোট খোকা (শিশু কণ্ঠ)",                "voice": "bn-IN-TanishaaNeural", "rate": "+2%", "pitch": "+5Hz"},
    "girl":            {"label": "ছোট খুকি (মিষ্টি শিশু কণ্ঠ)",         "voice": "bn-BD-NabanitaNeural", "rate": "+2%", "pitch": "+6Hz"},
    "en_female":       {"label": "English Narrator (Aria - US)",         "voice": "en-US-AriaNeural",     "rate": "-2%", "pitch": "+0Hz"},
    "en_male":         {"label": "English Narrator (Guy - US)",          "voice": "en-US-GuyNeural",      "rate": "-2%", "pitch": "+0Hz"},
    "hi_female":       {"label": "Hindi Narrator (Swara - IN)",          "voice": "hi-IN-SwaraNeural",    "rate": "-2%", "pitch": "+0Hz"},
    "hi_male":         {"label": "Hindi Narrator (Madhur - IN)",         "voice": "hi-IN-MadhurNeural",   "rate": "-2%", "pitch": "+0Hz"},
}

DEFAULT_VOICE = "bn-BD-NabanitaNeural"
DEFAULT_SPEAKER = "narrator_female"


def resolve_voice_settings(voice: str = None, speaker_profile: str = None) -> tuple[str, str, str]:
    """Return (voice_id, rate, pitch) for a given speaker profile or raw voice."""
    if speaker_profile and speaker_profile in CHARACTER_VOICE_PROFILES:
        prof = CHARACTER_VOICE_PROFILES[speaker_profile]
        return prof["voice"], prof["rate"], prof["pitch"]
    voice_id = voice if voice in BENGALI_VOICES else DEFAULT_VOICE
    return voice_id, "+0%", "+0Hz"

# Standard blendshape presets for 3D character lip-sync
VISEME_BLENDSHAPES = {
    "viseme_sil": {"jawOpen": 0.0, "mouthClose": 1.0, "mouthSmile": 0.0, "mouthPucker": 0.0},
    "viseme_aa":  {"jawOpen": 0.75, "mouthClose": 0.0, "mouthSmile": 0.1, "mouthPucker": 0.0},
    "viseme_ee":  {"jawOpen": 0.35, "mouthClose": 0.0, "mouthSmile": 0.7, "mouthPucker": 0.0},
    "viseme_oh":  {"jawOpen": 0.55, "mouthClose": 0.0, "mouthSmile": 0.0, "mouthPucker": 0.8},
    "viseme_mbp": {"jawOpen": 0.05, "mouthClose": 0.95, "mouthSmile": 0.0, "mouthPucker": 0.0},
    "viseme_td":  {"jawOpen": 0.25, "mouthClose": 0.0, "mouthSmile": 0.2, "mouthPucker": 0.0},
    "viseme_kg":  {"jawOpen": 0.35, "mouthClose": 0.0, "mouthSmile": 0.1, "mouthPucker": 0.0},
}


def classify_bengali_char(char: str) -> str:
    """Map Bengali character / diacritic to 3D facial viseme."""
    if char in "আঅা":
        return "viseme_aa"
    elif char in "ইঈএঐিীেৈ":
        return "viseme_ee"
    elif char in "উঊওঔুূোৌ":
        return "viseme_oh"
    elif char in "পফবভম":
        return "viseme_mbp"
    elif char in "তথদধনটঠডঢণলসশরঢ়ড়":
        return "viseme_td"
    elif char in "কখগঘঙহ":
        return "viseme_kg"
    return "viseme_sil"


def generate_bengali_visemes(text: str, total_duration: float) -> list[dict]:
    """
    Generate timed 3D viseme keyframes from Bengali text and duration.
    Produces a continuous timeline of mouth shapes and blendshape weights.
    """
    words = [w.strip() for w in text.split() if w.strip()]
    if not words or total_duration <= 0:
        return [{"time": 0.0, "duration": max(1.0, total_duration), "viseme": "viseme_sil", "blendshapes": VISEME_BLENDSHAPES["viseme_sil"]}]

    lead_in = 0.2
    lead_out = 0.2
    speech_duration = max(0.5, total_duration - lead_in - lead_out)

    visemes = []
    # Start with silence
    visemes.append({
        "time": 0.0,
        "duration": lead_in,
        "viseme": "viseme_sil",
        "blendshapes": VISEME_BLENDSHAPES["viseme_sil"]
    })

    # Tokenize characters
    chars = [c for c in text if not c.isspace() and c not in "।,!?\r\n"]
    if not chars:
        chars = ["আ"]

    time_per_char = speech_duration / len(chars)
    current_time = lead_in

    prev_viseme = None
    for c in chars:
        v = classify_bengali_char(c)
        # Smooth duplicate consecutive visemes slightly
        dur = round(time_per_char, 3)
        visemes.append({
            "time": round(current_time, 3),
            "duration": dur,
            "viseme": v,
            "blendshapes": VISEME_BLENDSHAPES.get(v, VISEME_BLENDSHAPES["viseme_sil"])
        })
        current_time += dur
        prev_viseme = v

    # End with rest/silence
    visemes.append({
        "time": round(current_time, 3),
        "duration": lead_out,
        "viseme": "viseme_sil",
        "blendshapes": VISEME_BLENDSHAPES["viseme_sil"]
    })

    return visemes


def refine_visemes_with_audio_envelope(audio_path: str, visemes: list[dict], window_sec: float = 0.06) -> list[dict]:
    """
    Audio-amplitude lip-sync refinement:
    Decodes the actual MP3 narration into 8kHz mono s16le PCM via FFmpeg, computes RMS loudness
    per 60ms window, and forces mouth closed (viseme_sil) on real pauses while scaling jawOpen
    dynamically to speech energy.
    """
    import struct
    import math
    import subprocess
    if not audio_path or not os.path.exists(audio_path) or not visemes:
        return visemes
    try:
        proc = subprocess.run(
            ["ffmpeg", "-v", "error", "-i", audio_path, "-f", "s16le", "-acodec", "pcm_s16le", "-ac", "1", "-ar", "8000", "pipe:1"],
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            timeout=10,
        )
        pcm = proc.stdout
        if len(pcm) < 640:
            return visemes
        samples_per_win = max(1, int(8000 * window_sec))
        total_samples = len(pcm) // 2
        rms_bins = []
        for start in range(0, total_samples, samples_per_win):
            end = min(total_samples, start + samples_per_win)
            chunk = struct.unpack(f"<{end - start}h", pcm[start * 2:end * 2])
            rms = math.sqrt(sum(s * s for s in chunk) / max(1, len(chunk))) / 32768.0
            rms_bins.append(rms)
        peak = max(rms_bins) if rms_bins else 0.0
        if peak < 0.005:
            return visemes

        refined = []
        for v in visemes:
            bin_idx = min(len(rms_bins) - 1, max(0, int(float(v.get("time", 0.0)) / window_sec)))
            norm_energy = rms_bins[bin_idx] / peak
            if norm_energy < 0.08:
                refined.append({
                    "time": v["time"],
                    "duration": v["duration"],
                    "viseme": "viseme_sil",
                    "blendshapes": VISEME_BLENDSHAPES["viseme_sil"],
                })
            else:
                bs = dict(v.get("blendshapes") or VISEME_BLENDSHAPES["viseme_aa"])
                bs["jawOpen"] = round(min(0.95, bs.get("jawOpen", 0.4) * (0.55 + 0.65 * norm_energy)), 3)
                refined.append({
                    "time": v["time"],
                    "duration": v["duration"],
                    "viseme": v["viseme"],
                    "blendshapes": bs,
                })
        return refined
    except Exception:
        return visemes


def _generate_silent_mp3(output_path: str, duration: float) -> float:
    """Create a valid silent MP3 via FFmpeg so rendering never breaks offline."""
    import subprocess
    dur = max(2.0, round(duration, 2))
    try:
        subprocess.run(
            [
                "ffmpeg", "-y",
                "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo",
                "-t", str(dur),
                "-q:a", "9", "-acodec", "libmp3lame",
                output_path
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    except Exception:
        with open(output_path, "wb") as f:
            f.write(b"")
    return dur


def generate_bengali_tts(
    text: str,
    voice: str,
    output_path: str,
    rate: str = "+0%",
    pitch: str = "+0Hz",
) -> float:
    """
    Generate audio narration using edge-tts with optional speaker rate & pitch.
    Returns the duration of the audio in seconds.
    """
    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    estimated_dur = max(3.5, round(len(text.split()) * 0.45, 2))

    try:
        import edge_tts

        async def _synthesize():
            communicate = edge_tts.Communicate(text, voice, rate=rate, pitch=pitch)
            await communicate.save(output_path)

        asyncio.run(_synthesize())

        # Determine exact audio duration via ffprobe, with MoviePy / word-count fallback
        try:
            import subprocess
            probe = subprocess.run(
                [
                    "ffprobe", "-v", "error",
                    "-show_entries", "format=duration",
                    "-of", "default=noprint_wrappers=1:nokey=1",
                    output_path
                ],
                capture_output=True,
                text=True,
                check=True,
            )
            dur = float(probe.stdout.strip())
            if dur > 0.2:
                return round(dur, 2)
        except Exception:
            pass

        try:
            from moviepy.editor import AudioFileClip
            with AudioFileClip(output_path) as audio:
                return round(audio.duration, 2)
        except Exception:
            return estimated_dur

    except Exception as e:
        print(f"Warning: edge-tts failed ({e}); generating silent fallback audio.")
        return _generate_silent_mp3(output_path, estimated_dur)


def create_scene_audio(scene, voice: str = DEFAULT_VOICE, speaker_profile: str = None) -> dict:
    """
    Generate speech audio and lip-sync visemes for a Scene instance.
    Supports per-character speaker profiles (pitch & rate tuning).
    """
    from .models import SceneAudio

    data = scene.data or {}
    narration = data.get("narration", {})
    text = (narration.get("text") or data.get("dialogue") or "").strip()

    if not text:
        text = f"Scene {scene.order}"

    active_speaker = speaker_profile or data.get("speaker")
    voice_id, rate, pitch = resolve_voice_settings(voice=voice, speaker_profile=active_speaker)
    tag = active_speaker or voice_id

    # Output file path
    rel_path = f"audio/narration/scene_{scene.id}_{tag}.mp3"
    abs_path = os.path.join(settings.MEDIA_ROOT, rel_path)

    # 1. Generate Audio TTS
    duration = generate_bengali_tts(text, voice_id, abs_path, rate=rate, pitch=pitch)

    # 2. Generate Lip-Sync Visemes
    visemes = generate_bengali_visemes(text, duration)

    # 3. Save or update SceneAudio model
    audio_obj, _ = SceneAudio.objects.update_or_create(
        scene=scene,
        defaults={
            "audio_file": rel_path,
            "voice": voice_id,
            "duration": duration,
            "visemes": visemes
        }
    )

    # 4. Synchronize into scene.data
    media_url = settings.MEDIA_URL.rstrip('/') + '/' + rel_path.lstrip('/')
    data["audio"] = {
        "url": media_url,
        "voice": voice_id,
        "speaker": active_speaker or "",
        "rate": rate,
        "pitch": pitch,
        "duration": duration,
        "visemes": visemes
    }
    if duration > data.get("duration", 0):
        data["duration"] = round(duration + 1.0, 1)

    scene.data = data
    scene.save(update_fields=["data"])

    return {
        "id": audio_obj.id,
        "scene_id": scene.id,
        "audio_url": media_url,
        "voice": voice_id,
        "speaker": active_speaker or "",
        "duration": duration,
        "viseme_count": len(visemes),
        "visemes": visemes
    }


def generate_preview_audio(text: str, voice: str = DEFAULT_VOICE, speaker_profile: str = None) -> dict:
    """
    Generate an instant preview Bengali TTS MP3 + visemes for the live studio
    without requiring a saved Scene record.
    """
    import hashlib
    clean_text = (text or "").strip() or "নমস্কার! বাংলা কার্টুন স্টুডিওতে স্বাগতম।"
    voice_id, rate, pitch = resolve_voice_settings(voice=voice, speaker_profile=speaker_profile)
    key = hashlib.md5(f"{clean_text}|{voice_id}|{rate}|{pitch}".encode("utf-8")).hexdigest()[:12]

    rel_path = f"audio/previews/preview_{key}.mp3"
    abs_path = os.path.join(settings.MEDIA_ROOT, rel_path)

    if os.path.exists(abs_path) and os.path.getsize(abs_path) > 256:
        try:
            import subprocess
            probe = subprocess.run(
                ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", abs_path],
                capture_output=True, text=True, check=True
            )
            duration = round(float(probe.stdout.strip()), 2)
        except Exception:
            duration = generate_bengali_tts(clean_text, voice_id, abs_path, rate=rate, pitch=pitch)
    else:
        duration = generate_bengali_tts(clean_text, voice_id, abs_path, rate=rate, pitch=pitch)

    visemes = generate_bengali_visemes(clean_text, duration)
    media_url = settings.MEDIA_URL.rstrip("/") + "/" + rel_path.lstrip("/")
    return {
        "audio_url": media_url,
        "voice": voice_id,
        "speaker": speaker_profile or "",
        "rate": rate,
        "pitch": pitch,
        "duration": duration,
        "visemes": visemes,
    }
