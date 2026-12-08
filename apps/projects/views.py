import re
from django.db import transaction
from rest_framework.viewsets import ModelViewSet
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status

from apps.scenes.models import Scene
from apps.renderer.models import RenderJob
from apps.users.views import CsrfExemptSessionAuthentication
from .models import Project
from .serializers import ProjectSerializer


class ProjectViewSet(ModelViewSet):
    queryset = Project.objects.all()
    serializer_class = ProjectSerializer


def _compose_bangla_story_scenes(story_text: str) -> list[dict]:
    """
    Smart Bangla Story-to-Scenes Composer:
    Splits any Bengali story paragraph into animated cartoon scenes with
    automatic character detection, speaker voices, biome, lighting, camera & SFX.
    """
    raw_sentences = [
        s.strip()
        for s in re.split(r"[।?!\n]+", story_text or "")
        if s.strip()
    ]
    if not raw_sentences:
        return []

    char_rules = [
        ("bird", ["পাখি", "চড়ুই", "চড়ুই", "টিয়া", "টিয়া", "দোয়েল", "দোয়েল", "টুনটুনি", "কবুতর", "বুলবুলি", "ময়না", "ময়না", "হাঁস", "bird", "sparrow", "parrot"]),
        ("crow", ["কাক", "crow"]),
        ("tortoise", ["কচ্ছপ", "tortoise"]),
        ("hare", ["খরগোশ", "hare", "rabbit"]),
        ("pitcher", ["কলসি", "pitcher"]),
        ("fox", ["শিয়াল", "শিয়াল", "খেঁকশিয়াল", "fox"]),
        ("tiger", ["বাঘ", "সিংহ", "tiger", "lion"]),
        ("king", ["রাজা", "মহারাজ", "সম্রাট", "রানি", "রানী", "king", "queen"]),
        ("elder", ["দাদু", "বৃদ্ধ", "বাবা", "পিতা", "কৃষক", "সাধু", "শিক্ষক", "মাস্টার", "দাদা", "grandpa", "farmer", "father"]),
        ("boy", ["খোকা", "ছেলে", "বালক", "রাজপুত্র", "রাখাল", "লোক", "মানুষ", "ছাত্র", "boy"]),
        ("girl", ["খুকি", "মেয়ে", "মেয়ে", "বালিকা", "রাজকন্যা", "মা", "দাদি", "ছাত্রী", "girl"]),
    ]

    def _match_kw(text: str, kw: str) -> bool:
        # Word-start boundary match prevents false positives like 'কাক' inside 'খোকাকে' or 'মা' inside 'আমার'
        return bool(re.search(r'(?:^|[\s,।?!;:"\'“‘(\-])' + re.escape(kw), text))

    # Detect story-wide protagonist(s) so pronoun sentences ("সে", "তার") keep the right character!
    full_lower = (story_text or "").lower()
    story_protagonists = []
    for ctype, keywords in char_rules:
        if ctype == "pitcher":
            continue
        if any(_match_kw(full_lower, k) or _match_kw(story_text, k) for k in keywords):
            story_protagonists.append(ctype)

    camera_cycle = ["wide", "dialogue_zoom", "pan_track", "wide"]
    scenes = []
    last_detected = story_protagonists[:2] if story_protagonists else []

    for idx, sentence in enumerate(raw_sentences):
        lower = sentence.lower()

        # 1. Detect biome
        if any(w in sentence for w in ["ঘরে", "ঘরের", "ভেতরে", "বিছানা", "পড়ার", "পড়ার", "স্কুল", "কক্ষ", "রান্নাঘর"]):
            biome = "home"
        elif any(w in sentence for w in ["রাজা", "রানি", "রানী", "রাজবাড়ি", "রাজবাড়ি", "প্রাসাদ", "দরবার"]):
            biome = "palace"
        elif any(w in sentence for w in ["নদী", "নৌকা", "পুকুর", "জল", "পানি", "সাগর"]):
            biome = "river"
        elif any(w in sentence for w in ["গ্রাম", "কুড়েঘর", "কুঁড়েঘর", "বাড়ি", "বাড়ি", "মাঠ", "বাসা", "আশ্রয়", "আশ্রয়"]):
            biome = "village"
        else:
            biome = "forest"

        # 2. Detect lighting, weather & facial emotion
        if any(w in sentence for w in ["সকাল", "ভোর", "সূর্যোদয়", "সূর্যোদয়"]):
            lighting = "morning"
        elif any(w in sentence for w in ["সন্ধ্যা", "গোধূলি", "বিকেল"]):
            lighting = "sunset"
        elif any(w in sentence for w in ["রাত", "অন্ধকার", "চাঁদ", "তারা"]):
            lighting = "night"
        else:
            lighting = "day"

        weather = "sun"
        if any(w in sentence for w in ["বৃষ্টি", "ঝড়", "ঝড়", "তুফান", "মেঘ", "বিপদ"]):
            weather = "rain"
        elif lighting == "night":
            weather = "night"

        emotion = "neutral"
        if any(w in sentence for w in ["কান্না", "কাঁদ", "দুঃখ", "কষ্ট", "হারিয়ে", "হারিয়ে", "মন খারাপ", "একলা"]):
            emotion = "sad"
        elif any(w in sentence for w in ["ভয়", "ভয়", "বিপদ", "ঝড়", "ঝড়", "আতঙ্ক", "বাঘ"]):
            emotion = "scared"
        elif any(w in sentence for w in ["অবাক", "আশ্চর্য", "বিস্মিত", "চমকে"]):
            emotion = "surprised"
        elif any(w in sentence for w in ["খুশি", "আনন্দ", "হাস", "জয়", "জয়", "ধন্যবাদ", "ভালোবাস", "উপহার", "মিষ্টি"]):
            emotion = "happy"

        # 3. Detect action & SFX
        action = "walk_slow"
        sfx = "none"
        if any(w in sentence for w in ["বিজয়", "বিজয়", "জয়", "জয়", "জিত", "আনন্দ", "উপহার", "খুশি"]):
            action = "celebrate"
            sfx = "victory"
        elif any(w in sentence for w in ["ঘুম", "স্বপ্ন", "নাক ডাক"]):
            action = "sleep"
            sfx = "snore"
        elif any(w in sentence for w in ["দৌড়", "দৌড়", "লাফ", "ছুট", "উড়", "উড়"]):
            action = "run_fast"
            sfx = "birds" if "bird" in story_protagonists else "boing"
        elif any(w in sentence for w in ["বলল", "কথা", "উপহাস", "ডাকল", "জিজ্ঞেস", "বুঝল", "ভাবল", '"', "“", "‘"]):
            action = "talk"
        elif weather == "rain":
            sfx = "rain_ambience"
        elif idx == 0:
            sfx = "birds"

        # 4. Detect characters (with word-start matching + protagonist memory!)
        detected = []
        for ctype, keywords in char_rules:
            if any(_match_kw(lower, k) or _match_kw(sentence, k) for k in keywords):
                detected.append(ctype)

        if detected:
            last_detected = [c for c in detected if c != "pitcher"] or last_detected
        elif last_detected:
            detected = list(last_detected)
        elif story_protagonists:
            detected = [story_protagonists[0]]
        else:
            detected = ["boy"] if biome in ("village", "home", "river") else ["bird"]

        chars = []
        for c_idx, ctype in enumerate(detected[:3]):
            x_pos = 0.38 if len(detected) == 1 else (0.28 + c_idx * 0.34)
            chars.append({
                "type": ctype,
                "x": round(min(0.82, x_pos), 2),
                "action": "idle" if ctype == "pitcher" else action,
                "facing": 1 if c_idx == 0 else -1,
                "emotion": emotion,
            })

        # 5. Smart multi-voice speaker selection
        first_actor = next((c for c in detected if c != "pitcher"), None)
        if action == "talk" and first_actor:
            if first_actor in ("elder", "king"):
                speaker = "narrator_male"
            elif first_actor == "bird":
                speaker = "girl"
            else:
                speaker = first_actor
        else:
            speaker = "narrator_female"

        words = len(sentence.split())
        duration = round(max(4.5, min(10.0, words * 0.52 + 1.8)), 1)

        scenes.append({
            "title": f"দৃশ্য {idx + 1}",
            "dialogue": sentence + "।",
            "duration": duration,
            "camera": camera_cycle[idx % len(camera_cycle)],
            "lighting": lighting,
            "weather": weather,
            "biome": biome,
            "emotion": emotion,
            "speaker": speaker,
            "sfx": sfx,
            "chars": chars,
        })

    return scenes


class StudioStoryToScenesAPIView(APIView):
    """
    POST /api/studio/story-to-scenes/
    Converts raw Bengali story text into structured animated cartoon scenes.
    """
    def post(self, request):
        story_text = (request.data.get("story_text") or "").strip()
        if not story_text:
            return Response(
                {"error": "story_text is required."},
                status=status.HTTP_400_BAD_REQUEST
            )

        scenes = _compose_bangla_story_scenes(story_text)
        return Response(
            {
                "scene_count": len(scenes),
                "scenes": scenes,
            },
            status=status.HTTP_200_OK
        )


class StudioProjectListSaveAPIView(APIView):
    """
    GET /api/studio/projects/ -> list saved studio projects scoped strictly to owner
    POST /api/studio/projects/ -> create or update a studio project & all its scenes
    """
    authentication_classes = [CsrfExemptSessionAuthentication]

    def get(self, request):
        if request.user.is_authenticated:
            projects = Project.objects.filter(owner=request.user)[:30]
        else:
            projects = Project.objects.filter(owner__isnull=True)[:30]
        items = []
        for p in projects:
            latest_job = RenderJob.objects.filter(project=p, status="COMPLETED").first()
            items.append({
                "id": p.id,
                "title": p.title,
                "scene_count": p.scenes.count(),
                "settings": p.settings_json or {},
                "latest_video_url": latest_job.video_url if latest_job else "",
                "updated_at": p.updated_at.isoformat() if p.updated_at else p.created_at.isoformat(),
            })
        return Response(items, status=status.HTTP_200_OK)

    @transaction.atomic
    def post(self, request):
        project_id = request.data.get("id")
        title = (request.data.get("title") or "নতুন বাংলা কার্টুন").strip()
        scenes_payload = request.data.get("scenes") or []
        owner = request.user if request.user.is_authenticated else None
        settings_payload = {
            "subtitle": request.data.get("subtitle") or "ছোটদের মজার ও শিক্ষণীয় কার্টুন গল্প",
            "moral": request.data.get("moral") or "ধৈর্য, অধ্যবসায় ও পরিশ্রমই প্রকৃত সাফল্যের চাবিকাঠি।",
            "voice": request.data.get("voice") or "bn-BD-NabanitaNeural",
            "weather": request.data.get("weather") or "sun",
            "biome": request.data.get("biome") or "forest",
            "bgm_style": request.data.get("bgm_style") or "storybook_flute",
            "aspect_ratio": request.data.get("aspect_ratio") or "16:9",
            "plan_tier": request.data.get("plan_tier") or "free",
        }

        if project_id:
            try:
                project = Project.objects.get(id=project_id)
                if project.owner_id and (not request.user.is_authenticated or project.owner_id != request.user.id):
                    return Response({"error": "Forbidden: You do not own this project."}, status=status.HTTP_403_FORBIDDEN)
                project.title = title
                project.settings_json = settings_payload
                if owner and not project.owner_id:
                    project.owner = owner
                project.save(update_fields=["title", "settings_json", "owner", "updated_at"])
            except Project.DoesNotExist:
                project = Project.objects.create(title=title, owner=owner, settings_json=settings_payload)
        else:
            project = Project.objects.create(title=title, owner=owner, settings_json=settings_payload)

        # Replace scenes with latest ordered list
        project.scenes.all().delete()
        for idx, sc in enumerate(scenes_payload, start=1):
            dialogue = (sc.get("dialogue") or "").strip()
            Scene.objects.create(
                project=project,
                order=idx,
                data={
                    "title": sc.get("title") or f"দৃশ্য {idx}",
                    "dialogue": dialogue,
                    "narration": {"text": dialogue},
                    "duration": float(sc.get("duration", 6.5)),
                    "camera": sc.get("camera", "wide"),
                    "lighting": sc.get("lighting", "morning"),
                    "weather": sc.get("weather", settings_payload["weather"]),
                    "biome": sc.get("biome", settings_payload["biome"]),
                    "bgImageUrl": sc.get("bgImageUrl", ""),
                    "speaker": sc.get("speaker") or "narrator_female",
                    "sfx": sc.get("sfx") or "none",
                    "chars": sc.get("chars", []),
                }
            )

        return Response(
            {
                "id": project.id,
                "title": project.title,
                "scene_count": len(scenes_payload),
                "settings": project.settings_json,
            },
            status=status.HTTP_201_CREATED
        )


class StudioProjectDetailAPIView(APIView):
    """
    GET /api/studio/projects/<project_id>/ -> load project, scenes & render history
    DELETE /api/studio/projects/<project_id>/ -> delete project
    """
    authentication_classes = [CsrfExemptSessionAuthentication]

    def _get_authorized_project(self, request, project_id):
        try:
            project = Project.objects.get(id=project_id)
        except Project.DoesNotExist:
            return None, Response({"error": "Project not found"}, status=status.HTTP_404_NOT_FOUND)
        if project.owner_id and (not request.user.is_authenticated or project.owner_id != request.user.id):
            return None, Response({"error": "Forbidden: You do not own this project."}, status=status.HTTP_403_FORBIDDEN)
        return project, None

    def get(self, request, project_id):
        project, err = self._get_authorized_project(request, project_id)
        if err:
            return err

        scenes = []
        for sc in project.scenes.order_by("order"):
            d = sc.data or {}
            scenes.append({
                "title": d.get("title") or f"দৃশ্য {sc.order}",
                "dialogue": d.get("dialogue") or d.get("narration", {}).get("text", ""),
                "duration": float(d.get("duration", 6.5)),
                "camera": d.get("camera", "wide"),
                "lighting": d.get("lighting", "morning"),
                "weather": d.get("weather", "sun"),
                "biome": d.get("biome", "forest"),
                "bgImageUrl": d.get("bgImageUrl", ""),
                "speaker": d.get("speaker", "narrator_female"),
                "sfx": d.get("sfx", "none"),
                "chars": d.get("chars", []),
            })

        renders = [
            {
                "id": str(j.id),
                "status": j.status,
                "resolution": j.resolution,
                "video_url": j.video_url,
                "created_at": j.created_at.isoformat(),
            }
            for j in RenderJob.objects.filter(project=project)[:10]
        ]

        return Response(
            {
                "id": project.id,
                "title": project.title,
                "settings": project.settings_json or {},
                "scenes": scenes,
                "renders": renders,
            },
            status=status.HTTP_200_OK
        )

    def delete(self, request, project_id):
        project, err = self._get_authorized_project(request, project_id)
        if err:
            return err
        project.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
