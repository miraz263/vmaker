# Generated for M05 — Database and Storage Infrastructure

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("audio", "0002_audiotrackasset"),
    ]

    operations = [
        migrations.AlterField(
            model_name="sceneaudio",
            name="duration",
            field=models.FloatField(default=0.0, help_text="Duration in seconds"),
        ),
        migrations.AlterField(
            model_name="sceneaudio",
            name="visemes",
            field=models.JSONField(
                default=list,
                help_text="Timed visemes for 3D character mouth synchronization",
            ),
        ),
    ]
