from django.db import models
from django.contrib.auth.models import User
from apps.scenes.models import Scene


class SceneAudio(models.Model):
    """
    Stores generated speech audio, voice settings,
    and timed viseme blendshape animations for 3D character lip-sync.
    """
    scene = models.OneToOneField(
        Scene,
        on_delete=models.CASCADE,
        related_name="audio_track"
    )

    audio_file = models.FileField(upload_to="audio/narration/")
    voice = models.CharField(max_length=60, default="bn-BD-NabanitaNeural")
    duration = models.FloatField(default=0.0, help_text="Duration in seconds")
    visemes = models.JSONField(
        default=list,
        help_text="Timed visemes for 3D character mouth synchronization"
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Audio Track for Scene {self.scene.order} ({self.voice})"


class AudioTrackAsset(models.Model):
    """
    Real studio .mp3/.wav/.ogg BGM & SFX library tracks uploaded by users or admins.
    """
    KIND_CHOICES = [
        ("bgm", "Background Music (BGM)"),
        ("sfx", "Sound Effect (SFX)"),
    ]

    owner = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name="audio_tracks")
    name = models.CharField(max_length=120)
    kind = models.CharField(max_length=10, choices=KIND_CHOICES, default="bgm")
    audio_file = models.FileField(upload_to="audio/library/")
    duration = models.FloatField(default=0.0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"[{self.kind.upper()}] {self.name} ({self.duration}s)"
