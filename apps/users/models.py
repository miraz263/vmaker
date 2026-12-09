from django.db import models, transaction
from django.db.models import F
from django.contrib.auth.models import User
from django.utils import timezone


PLAN_CONFIG = {
    "free": {
        "label": "Free",
        "price_bdt": 0,
        "monthly_limit": 3,
        "watermark": True,
        "max_resolution": "720p",
    },
    "creator": {
        "label": "Creator",
        "price_bdt": 790,
        "monthly_limit": 30,
        "watermark": False,
        "max_resolution": "1080p",
    },
    "studio_pro": {
        "label": "Studio Pro",
        "price_bdt": 2490,
        "monthly_limit": 500,
        "watermark": False,
        "max_resolution": "1080p",
    },
    "agency": {
        "label": "Agency / Team",
        "price_bdt": 6500,
        "monthly_limit": 5000,
        "watermark": False,
        "max_resolution": "1080p",
    },
}


class UserSubscription(models.Model):
    PLAN_CHOICES = [(k, v["label"]) for k, v in PLAN_CONFIG.items()]

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="subscription")
    plan = models.CharField(max_length=20, choices=PLAN_CHOICES, default="free")
    renders_used_this_month = models.PositiveIntegerField(default=0)
    billing_cycle_start = models.DateTimeField(default=timezone.now)
    is_active = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)

    def _reset_if_new_month(self):
        now = timezone.now()
        if (now - self.billing_cycle_start).days >= 30:
            self.renders_used_this_month = 0
            self.billing_cycle_start = now
            self.save(update_fields=["renders_used_this_month", "billing_cycle_start"])

    @property
    def config(self) -> dict:
        return PLAN_CONFIG.get(self.plan, PLAN_CONFIG["free"])

    @property
    def monthly_limit(self) -> int:
        return int(self.config["monthly_limit"])

    @property
    def remaining_renders(self) -> int:
        self._reset_if_new_month()
        return max(0, self.monthly_limit - self.renders_used_this_month)

    @property
    def has_watermark(self) -> bool:
        return bool(self.config["watermark"])

    @property
    def max_resolution(self) -> str:
        return str(self.config["max_resolution"])

    def consume_render(self) -> bool:
        """Atomically consume 1 render credit under row-level lock to prevent race conditions."""
        with transaction.atomic():
            locked = UserSubscription.objects.select_for_update().get(pk=self.pk)
            locked._reset_if_new_month()
            if locked.renders_used_this_month >= locked.monthly_limit:
                return False
            UserSubscription.objects.filter(pk=self.pk).update(
                renders_used_this_month=F("renders_used_this_month") + 1,
                updated_at=timezone.now(),
            )
            self.refresh_from_db(fields=["renders_used_this_month", "updated_at"])
            return True

    def refund_render(self):
        """Atomically refund 1 render credit when a background render fails."""
        with transaction.atomic():
            locked = UserSubscription.objects.select_for_update().get(pk=self.pk)
            if locked.renders_used_this_month > 0:
                UserSubscription.objects.filter(pk=self.pk).update(
                    renders_used_this_month=F("renders_used_this_month") - 1,
                    updated_at=timezone.now(),
                )
                self.refresh_from_db(fields=["renders_used_this_month", "updated_at"])

    def to_dict(self) -> dict:
        return {
            "plan": self.plan,
            "plan_label": self.config["label"],
            "price_bdt": self.config["price_bdt"],
            "monthly_limit": self.monthly_limit,
            "renders_used": self.renders_used_this_month,
            "remaining_renders": self.remaining_renders,
            "has_watermark": self.has_watermark,
            "max_resolution": self.max_resolution,
        }

    def __str__(self):
        return f"{self.user.username} [{self.plan}] ({self.renders_used_this_month}/{self.monthly_limit})"


def get_or_create_subscription(user: User) -> UserSubscription:
    sub, _ = UserSubscription.objects.get_or_create(user=user)
    return sub


class PaymentTransaction(models.Model):
    """
    Audit trail for SSLCommerz (bKash / Nagad / Cards) & SaaS subscription payments.
    """
    STATUS_CHOICES = [
        ("PENDING", "Pending Payment"),
        ("PAID", "Verified & Paid"),
        ("FAILED", "Failed"),
        ("CANCELLED", "Cancelled"),
    ]

    tran_id = models.CharField(max_length=80, unique=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="payments")
    plan = models.CharField(max_length=20, choices=UserSubscription.PLAN_CHOICES)
    amount_bdt = models.PositiveIntegerField(default=0)
    currency = models.CharField(max_length=10, default="BDT")
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="PENDING")
    gateway = models.CharField(max_length=30, default="sslcommerz")
    gateway_val_id = models.CharField(max_length=120, blank=True)
    raw_response = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    paid_at = models.DateTimeField(blank=True, null=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.tran_id} [{self.status}] {self.user.username} -> {self.plan} (৳{self.amount_bdt})"
