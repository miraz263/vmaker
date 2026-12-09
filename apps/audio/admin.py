from django.contrib import admin
from .models import SceneAudio, AudioTrackAsset


@admin.register(SceneAudio)
class SceneAudioAdmin(admin.ModelAdmin):
    list_display = ("scene", "voice", "duration", "updated_at")


@admin.register(AudioTrackAsset)
class AudioTrackAssetAdmin(admin.ModelAdmin):
    list_display = ("name", "owner", "kind", "duration", "created_at")
    list_filter = ("kind",)
    search_fields = ("name", "owner__username")
