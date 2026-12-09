from django.contrib import admin
from .models import UserSubscription, PaymentTransaction, Workspace, WorkspaceMember, BrandKit, AuditLog


@admin.register(UserSubscription)
class UserSubscriptionAdmin(admin.ModelAdmin):
    list_display = ("user", "plan", "renders_used_this_month", "is_active", "updated_at")
    list_filter = ("plan", "is_active")
    search_fields = ("user__username", "user__email")


@admin.register(PaymentTransaction)
class PaymentTransactionAdmin(admin.ModelAdmin):
    list_display = ("tran_id", "user", "plan", "amount_bdt", "status", "gateway", "created_at", "paid_at")
    list_filter = ("status", "plan", "gateway")
    search_fields = ("tran_id", "user__username")


@admin.register(Workspace)
class WorkspaceAdmin(admin.ModelAdmin):
    list_display = ("name", "owner", "created_at")
    search_fields = ("name", "owner__username")


@admin.register(WorkspaceMember)
class WorkspaceMemberAdmin(admin.ModelAdmin):
    list_display = ("workspace", "user", "role", "joined_at")
    list_filter = ("role",)
    search_fields = ("workspace__name", "user__username")


@admin.register(BrandKit)
class BrandKitAdmin(admin.ModelAdmin):
    list_display = ("owner", "brand_name", "primary_color", "watermark_text", "updated_at")


@admin.register(AuditLog)
class AuditLogAdmin(admin.ModelAdmin):
    list_display = ("created_at", "actor", "action", "target")
    list_filter = ("action",)
    readonly_fields = ("actor", "action", "target", "metadata", "created_at")
