from django.contrib import admin
from .models import Character, CharacterAsset, Asset3D, AnimationClip, CartoonAsset2D


@admin.register(Character)
class CharacterAdmin(admin.ModelAdmin):
    list_display = ("name",)


@admin.register(CharacterAsset)
class CharacterAssetAdmin(admin.ModelAdmin):
    list_display = ("character", "pose", "tags")


@admin.register(CartoonAsset2D)
class CartoonAsset2DAdmin(admin.ModelAdmin):
    list_display = ("name", "owner", "kind", "created_at")
    list_filter = ("kind",)
    search_fields = ("name", "owner__username")


@admin.register(Asset3D)
class Asset3DAdmin(admin.ModelAdmin):
    list_display = ("name", "category", "has_visemes", "created_at")
    list_filter = ("category",)


@admin.register(AnimationClip)
class AnimationClipAdmin(admin.ModelAdmin):
    list_display = ("name", "duration", "loop")
