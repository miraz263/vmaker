from django.db import models
from django.contrib.auth.models import User


class Project(models.Model):
    owner = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name="projects")
    title = models.CharField(max_length=255)
    style = models.CharField(max_length=50, default='2d_cute')
    language = models.CharField(max_length=10, default='bn')
    status = models.CharField(max_length=50, default='draft')
    settings_json = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at", "-created_at"]
        indexes = [
            models.Index(fields=["owner", "-updated_at"], name="idx_proj_owner_updated"),
        ]

    def __str__(self):
        return self.title
