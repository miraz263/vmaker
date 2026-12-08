from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ("users", "0001_initial"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="PaymentTransaction",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("tran_id", models.CharField(max_length=80, unique=True)),
                ("plan", models.CharField(choices=[("free", "Free"), ("creator", "Creator"), ("studio_pro", "Studio Pro"), ("agency", "Agency / Team")], max_length=20)),
                ("amount_bdt", models.PositiveIntegerField(default=0)),
                ("currency", models.CharField(default="BDT", max_length=10)),
                ("status", models.CharField(choices=[("PENDING", "Pending Payment"), ("PAID", "Verified & Paid"), ("FAILED", "Failed"), ("CANCELLED", "Cancelled")], default="PENDING", max_length=20)),
                ("gateway", models.CharField(default="sslcommerz", max_length=30)),
                ("gateway_val_id", models.CharField(blank=True, max_length=120)),
                ("raw_response", models.JSONField(blank=True, default=dict)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("paid_at", models.DateTimeField(blank=True, null=True)),
                ("user", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="payments", to=settings.AUTH_USER_MODEL)),
            ],
            options={
                "ordering": ["-created_at"],
            },
        ),
    ]
