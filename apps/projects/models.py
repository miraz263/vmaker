from django.db import models
from django.contrib.auth.models import User


class Project(models.Model):
    owner = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name="projects")
    workspace = models.ForeignKey(
        "users.Workspace",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="projects",
    )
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
            models.Index(fields=["workspace", "-updated_at"], name="idx_proj_ws_updated"),
        ]

    def __str__(self):
        return self.title


class ProjectVersion(models.Model):
    """Snapshot version history for a Project (Restore / Branch like Vyond Version History)."""
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="versions")
    version_number = models.PositiveIntegerField(default=1)
    label = models.CharField(max_length=120, blank=True, default="Auto Snapshot")
    snapshot_json = models.JSONField(default=dict)
    created_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-version_number", "-created_at"]
        indexes = [models.Index(fields=["project", "-version_number"], name="idx_projver_proj_num")]

    def __str__(self):
        return f"{self.project.title} v{self.version_number}"
