import subprocess
from django.db.models import Q
from rest_framework.views import APIView
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from rest_framework.response import Response
from rest_framework import status

from apps.scenes.models import Scene
from apps.users.views import CsrfExemptSessionAuthentication
from .services import (
    create_scene_audio,
    generate_preview_audio,
    BENGALI_VOICES,
    CHARACTER_VOICE_PROFILES,
    DEFAULT_VOICE,
)
from .models import SceneAudio, AudioTrackAsset


ALLOWED_AUDIO_EXTENSIONS = {".mp3", ".wav", ".ogg", ".m4a", ".webm"}


class AudioLibraryListCreateView(APIView):
    """
    GET /api/audio/library/?kind=bgm|sfx -> lists real studio .mp3/.wav tracks
    POST /api/audio/library/ -> uploads a real .mp3/.wav BGM or SFX track
    """
    authentication_classes = [CsrfExemptSessionAuthentication]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get(self, request):
        kind = request.query_params.get("kind")
        if request.user.is_authenticated:
            qs = AudioTrackAsset.objects.filter(Q(owner=request.user) | Q(owner__isnull=True))
        else:
            qs = AudioTrackAsset.objects.filter(owner__isnull=True)
        if kind in {"bgm", "sfx"}:
            qs = qs.filter(kind=kind)
        data = [
            {
                "id": t.id,
                "name": t.name,
                "kind": t.kind,
                "audio_url": t.audio_file.url if t.audio_file else "",
                "duration": t.duration,
                "created_at": t.created_at.isoformat(),
            }
            for t in qs[:50]
        ]
        return Response(data, status=status.HTTP_200_OK)

    def post(self, request):
        name = (request.data.get("name") or "").strip()
        kind = (request.data.get("kind") or "bgm").lower()
        audio_file = request.FILES.get("audio_file")

        if not name or not audio_file:
            return Response(
                {"error": "Both 'name' and 'audio_file' are required."},
                status=status.HTTP_400_BAD_REQUEST
            )

        ext = "." + audio_file.name.rsplit(".", 1)[-1].lower() if "." in audio_file.name else ""
        if ext not in ALLOWED_AUDIO_EXTENSIONS:
            return Response(
                {"error": f"Unsupported audio format '{ext}'. Allowed: MP3, WAV, OGG, M4A."},
                status=status.HTTP_400_BAD_REQUEST
            )

        owner = request.user if request.user.is_authenticated else None
        track = AudioTrackAsset.objects.create(
            owner=owner,
            name=name,
            kind=kind if kind in {"bgm", "sfx"} else "bgm",
            audio_file=audio_file,
        )

        # Auto-probe duration via ffprobe
        try:
            probe = subprocess.run(
                ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", track.audio_file.path],
                capture_output=True, text=True, check=True
            )
            dur = round(float(probe.stdout.strip()), 2)
            if dur > 0:
                track.duration = dur
                track.save(update_fields=["duration"])
        except Exception:
            pass

        return Response(
            {
                "id": track.id,
                "name": track.name,
                "kind": track.kind,
                "audio_url": track.audio_file.url,
                "duration": track.duration,
            },
            status=status.HTTP_201_CREATED
        )


class AudioLibraryDetailView(APIView):
    """DELETE /api/audio/library/<track_id>/"""
    authentication_classes = [CsrfExemptSessionAuthentication]

    def delete(self, request, track_id):
        try:
            track = AudioTrackAsset.objects.get(id=track_id)
        except AudioTrackAsset.DoesNotExist:
            return Response({"error": "Audio track not found"}, status=status.HTTP_404_NOT_FOUND)
        if track.owner_id and (not request.user.is_authenticated or track.owner_id != request.user.id):
            return Response({"error": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)
        track.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class VoiceListAPIView(APIView):
    """List all supported neural Bengali voices and character voice profiles."""
    def get(self, request):
        return Response({
            "default": DEFAULT_VOICE,
            "voices": BENGALI_VOICES,
            "profiles": CHARACTER_VOICE_PROFILES,
        }, status=status.HTTP_200_OK)


class PreviewVoiceAPIView(APIView):
    """
    POST /api/audio/preview/
    Synthesizes instant Bengali Neural TTS + visemes for studio playback.
    """
    throttle_scope = "tts_preview"
    def post(self, request):
        text = (request.data.get("text") or "").strip()
        voice = request.data.get("voice") or DEFAULT_VOICE
        speaker = request.data.get("speaker") or None
        if not text:
            return Response({"error": "text is required"}, status=status.HTTP_400_BAD_REQUEST)
        result = generate_preview_audio(text, voice=voice, speaker_profile=speaker)
        return Response(result, status=status.HTTP_200_OK)


class GenerateSceneAudioAPIView(APIView):
    """
    POST /api/scenes/<scene_id>/generate-audio/
    Generates Bengali TTS audio and 3D lip-sync visemes for the scene.
    """
    def post(self, request, scene_id):
        try:
            scene = Scene.objects.get(id=scene_id)
        except Scene.DoesNotExist:
            return Response(
                {"error": "Scene not found"},
                status=status.HTTP_404_NOT_FOUND
            )

        voice = request.data.get("voice") or request.query_params.get("voice") or DEFAULT_VOICE
        result = create_scene_audio(scene, voice=voice)
        return Response(result, status=status.HTTP_201_CREATED)


class SceneAudioDetailAPIView(APIView):
    """
    GET /api/scenes/<scene_id>/audio/
    Retrieves the existing audio track and 3D lip-sync visemes for a scene.
    """
    def get(self, request, scene_id):
        try:
            audio_track = SceneAudio.objects.get(scene_id=scene_id)
            return Response({
                "id": audio_track.id,
                "scene_id": scene_id,
                "audio_url": audio_track.audio_file.url,
                "voice": audio_track.voice,
                "duration": audio_track.duration,
                "visemes": audio_track.visemes,
            }, status=status.HTTP_200_OK)
        except SceneAudio.DoesNotExist:
            return Response(
                {"error": "Audio track not generated for this scene yet."},
                status=status.HTTP_404_NOT_FOUND
            )
