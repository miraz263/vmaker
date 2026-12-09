# Generated for M04 — Workspace and Project Management

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('projects', '0005_projectversion'),
        ('users', '0003_brandkit_workspace_auditlog_workspacemember'),
    ]

    operations = [
        migrations.AddField(
            model_name='project',
            name='workspace',
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name='projects',
                to='users.workspace',
            ),
        ),
        migrations.AddIndex(
            model_name='project',
            index=models.Index(fields=['workspace', '-updated_at'], name='idx_proj_ws_updated'),
        ),
    ]
