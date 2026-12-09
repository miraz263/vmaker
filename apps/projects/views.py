import re
from django.db import transaction
from django.db.models import Count, Q
from rest_framework.viewsets import ModelViewSet
from rest_framework.views import APIView
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import status

from apps.scenes.models import Scene
from apps.renderer.models import RenderJob
from apps.users.models import Workspace, WorkspaceMember
from apps.users.views import CsrfExemptSessionAuthentication
from .models import Project, ProjectVersion
from .serializers import ProjectSerializer


def _can_access_project(user, project: Project, min_role: str = "viewer") -> bool:
    """
    M04 Unified Project + Workspace RBAC check:
    - Guest projects (owner is None and workspace is None) are publicly accessible.
    - Project owner always has full access.
    - If project belongs to a Workspace, check WorkspaceMember.has_at_least(min_role).
    """
    if project.owner_id is None and project.workspace_id is None:
        return True
    if not user or not user.is_authenticated:
        return False
    if project.owner_id == user.id:
        return True
    if project.workspace_id:
        mem = WorkspaceMember.objects.filter(workspace_id=project.workspace_id, user=user).first()
        if mem and mem.has_at_least(min_role):
            return True
    return False


def _resolve_target_workspace(user, raw_ws_id, min_role: str = "editor"):
    """
    Validate optional workspace_id from request payload.
    Returns (Workspace | None, error_response | None).
    """
    if raw_ws_id in (None, "", "personal"):
        return None, None
    if not user or not user.is_authenticated:
        return None, Response({"error": "Authentication required for team workspaces."}, status=status.HTTP_401_UNAUTHORIZED)
    try:
        ws_id = int(raw_ws_id)
    except (TypeError, ValueError):
        return None, Response({"error": "Invalid workspace_id."}, status=status.HTTP_400_BAD_REQUEST)
    mem = WorkspaceMember.objects.select_related("workspace").filter(workspace_id=ws_id, user=user).first()
    if not mem or not mem.has_at_least(min_role):
        return None, Response({"error": f"RBAC Forbidden: Workspace {min_role}+ role required."}, status=status.HTTP_403_FORBIDDEN)
    return mem.workspace, None


class ProjectViewSet(ModelViewSet):
    serializer_class = ProjectSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return Project.objects.filter(owner=self.request.user)

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)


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
        if any(w in sentence for w in ["স্কুল", "বিদ্যালয়", "বিদ্যালয়", "ক্লাস", "পাঠশালা", "শিক্ষক", "school", "classroom"]):
            biome = "school"
        elif any(w in sentence for w in ["অফিস", "মিটিং", "ব্যবসা", "কোম্পানি", "চাকরি", "office", "business"]):
            biome = "office"
        elif any(w in sentence for w in ["হাসপাতাল", "ডাক্তার", "ক্লিনিক", "রোগী", "চিকিৎসা", "hospital", "clinic"]):
            biome = "hospital"
        elif any(w in sentence for w in ["বাজার", "হাট", "দোকান", "কেনাকাটা", "market", "shop"]):
            biome = "market"
        elif any(w in sentence for w in ["শহর", "ঢাকা", "রাস্তা", "গাড়ি", "গাড়ি", "city", "street"]):
            biome = "city"
        elif any(w in sentence for w in ["সমুদ্র", "সৈকত", "সাগর", "beach", "ocean"]):
            biome = "beach"
        elif any(w in sentence for w in ["ঘরে", "ঘরের", "ভেতরে", "বিছানা", "পড়ার", "পড়ার", "কক্ষ", "রান্নাঘর"]):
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
    Converts raw Bengali/English/Hindi story text into structured animated cartoon scenes.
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


class StudioAIScriptAPIView(APIView):
    """
    POST /api/studio/ai-script/
    Generates a polished moral cartoon script & scenes from a short idea/topic
    using Gemini / Groq / OpenAI when configured, with a clean offline fallback.
    """
    authentication_classes = [CsrfExemptSessionAuthentication]
    throttle_scope = "tts_preview"

    def post(self, request):
        import os
        import urllib.request
        import json as _json

        idea = (request.data.get("idea") or "").strip()
        lang = (request.data.get("language") or "bn").strip().lower()
        if not idea:
            return Response({"error": "একটি গল্পের বিষয় বা আইডিয়া লিখুন।"}, status=status.HTTP_400_BAD_REQUEST)

        lang_name = {"bn": "Bengali", "en": "English", "hi": "Hindi"}.get(lang, "Bengali")
        prompt = (
            f"Write a short, engaging 5-sentence kids moral cartoon story in {lang_name} "
            f"about: '{idea}'. Keep each sentence clear, visual, and suitable for animation. "
            f"Return plain story text only without bullet points or markdown."
        )

        story_text = ""
        provider = "builtin_template"

        gemini_key = os.getenv("GEMINI_API_KEY", "").strip()
        groq_key = os.getenv("GROQ_API_KEY", "").strip()
        openai_key = os.getenv("OPENAI_API_KEY", "").strip()

        if gemini_key:
            try:
                url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key={gemini_key}"
                payload = _json.dumps({"contents": [{"parts": [{"text": prompt}]}]}).encode()
                req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"})
                with urllib.request.urlopen(req, timeout=15) as resp:
                    res_data = _json.loads(resp.read().decode())
                    story_text = res_data["candidates"][0]["content"]["parts"][0]["text"].strip()
                    provider = "gemini"
            except Exception:
                story_text = ""

        if not story_text and groq_key:
            try:
                payload = _json.dumps({
                    "model": "llama-3.3-70b-versatile",
                    "messages": [{"role": "user", "content": prompt}],
                    "temperature": 0.7,
                }).encode()
                req = urllib.request.Request(
                    "https://api.groq.com/openai/v1/chat/completions",
                    data=payload,
                    headers={"Content-Type": "application/json", "Authorization": f"Bearer {groq_key}"},
                )
                with urllib.request.urlopen(req, timeout=15) as resp:
                    res_data = _json.loads(resp.read().decode())
                    story_text = res_data["choices"][0]["message"]["content"].strip()
                    provider = "groq"
            except Exception:
                story_text = ""

        if not story_text and openai_key:
            try:
                payload = _json.dumps({
                    "model": "gpt-4o-mini",
                    "messages": [{"role": "user", "content": prompt}],
                }).encode()
                req = urllib.request.Request(
                    "https://api.openai.com/v1/chat/completions",
                    data=payload,
                    headers={"Content-Type": "application/json", "Authorization": f"Bearer {openai_key}"},
                )
                with urllib.request.urlopen(req, timeout=15) as resp:
                    res_data = _json.loads(resp.read().decode())
                    story_text = res_data["choices"][0]["message"]["content"].strip()
                    provider = "openai"
            except Exception:
                story_text = ""

        if not story_text:
            if lang == "en":
                story_text = (
                    f"One bright morning in a peaceful village, a young boy began a wonderful journey about {idea}. "
                    f"Along the sparkling river, he met a wise elder who shared a valuable secret. "
                    f"When dark rain clouds arrived, the boy stayed brave and helped a little bird find shelter. "
                    f"Soon the sun shone again and everyone celebrated his kindness with a bright gift. "
                    f"That day he learned that honesty and kindness always bring true happiness."
                )
            elif lang == "hi":
                story_text = (
                    f"एक सुंदर सुबह गाँव में एक छोटे लड़के ने {idea} की नई कहानी शुरू की। "
                    f"नदी के किनारे उसे एक बुद्धिमान दादा मिले जिन्होंने उसे अच्छी सीख दी। "
                    f"तेज़ बारिश आने पर उसने हिम्मत दिखाई और एक छोटी चिड़िया की मदद की। "
                    f"जल्द ही धूप निकली और सबने खुश होकर उसे एक सुंदर उपहार दिया। "
                    f"उस दिन उसने सीखा कि सच्चाई और दयालुता से हमेशा जीत होती है।"
                )
            else:
                story_text = (
                    f"এক সুন্দর সকাল বেলা সবুজ গ্রামে {idea} নিয়ে শুরু হলো এক অসাধারণ গল্প। "
                    f"নদীর ধারে হাঁটতে হাঁটতে ছোট্ট খোকা একজন বিজ্ঞ দাদুর সাথে দেখা করল। "
                    f"হঠাৎ আকাশে কালো মেঘ করে ঝড়-বৃষ্টি শুরু হলে খোকা সাহস করে একটি ছোট্ট পাখিকে আশ্রয় দিল। "
                    f"বৃষ্টি থামার পর রোদ উঠল এবং দাদু খুশি হয়ে খোকাকে একটি সুন্দর উপহার দিলেন। "
                    f"সেদিন সবাই বুঝল, সততা, সাহস ও দয়া মানুষকে সবসময় বড় করে তোলে।"
                )

        scenes = _compose_bangla_story_scenes(story_text)
        return Response(
            {
                "idea": idea,
                "language": lang,
                "provider": provider,
                "story_text": story_text,
                "scene_count": len(scenes),
                "scenes": scenes,
            },
            status=status.HTTP_200_OK
        )


class StudioProjectListSaveAPIView(APIView):
    """
    GET /api/studio/projects/?workspace=<all|personal|shared|id> -> list projects scoped to user/workspace RBAC
    POST /api/studio/projects/ -> create or update a studio project & all its scenes
    """
    authentication_classes = [CsrfExemptSessionAuthentication]

    def get(self, request):
        ws_filter = (request.query_params.get("workspace") or "all").strip().lower()
        user_roles = {}

        if request.user.is_authenticated:
            memberships = list(WorkspaceMember.objects.filter(user=request.user).values("workspace_id", "role"))
            user_roles = {m["workspace_id"]: m["role"] for m in memberships}
            ws_ids = list(user_roles.keys())

            if ws_filter == "personal":
                qs = Project.objects.filter(owner=request.user, workspace__isnull=True)
            elif ws_filter == "shared":
                qs = Project.objects.filter(workspace_id__in=ws_ids).exclude(owner=request.user)
            elif ws_filter not in ("", "all"):
                try:
                    ws_id = int(ws_filter)
                except ValueError:
                    return Response({"error": "Invalid workspace filter."}, status=status.HTTP_400_BAD_REQUEST)
                if ws_id not in user_roles:
                    return Response({"error": "Forbidden: You are not a member of this workspace."}, status=status.HTTP_403_FORBIDDEN)
                qs = Project.objects.filter(workspace_id=ws_id)
            else:
                qs = Project.objects.filter(Q(owner=request.user) | Q(workspace_id__in=ws_ids))
        else:
            if ws_filter not in ("", "all", "personal"):
                return Response([], status=status.HTTP_200_OK)
            qs = Project.objects.filter(owner__isnull=True, workspace__isnull=True)

        projects = list(
            qs.select_related("owner", "workspace")
            .annotate(scene_count_val=Count("scenes"))
            .distinct()[:50]
        )
        project_ids = [p.id for p in projects]
        latest_urls = {}
        for job in RenderJob.objects.filter(project_id__in=project_ids, status="COMPLETED").order_by("project_id", "-created_at"):
            if job.project_id not in latest_urls:
                latest_urls[job.project_id] = job.video_url

        role_rank = WorkspaceMember.ROLE_RANK
        items = []
        for p in projects:
            is_owner = bool(request.user.is_authenticated and p.owner_id == request.user.id)
            ws_role = user_roles.get(p.workspace_id) if p.workspace_id else None
            can_edit = is_owner or (p.owner_id is None and p.workspace_id is None) or (role_rank.get(ws_role, 0) >= role_rank["editor"])
            can_delete = is_owner or (p.owner_id is None and p.workspace_id is None) or (role_rank.get(ws_role, 0) >= role_rank["admin"])
            items.append({
                "id": p.id,
                "title": p.title,
                "style": p.style,
                "scene_count": p.scene_count_val,
                "settings": p.settings_json or {},
                "favorite": bool((p.settings_json or {}).get("favorite", False)),
                "folder": (p.settings_json or {}).get("folder") or "General",
                "workspace_id": p.workspace_id,
                "workspace_name": p.workspace.name if p.workspace_id else "Personal",
                "owner_username": p.owner.username if p.owner_id else "Guest",
                "is_shared": bool(p.workspace_id and request.user.is_authenticated and p.owner_id != request.user.id),
                "can_edit": can_edit,
                "can_delete": can_delete,
                "latest_video_url": latest_urls.get(p.id, ""),
                "updated_at": p.updated_at.isoformat() if p.updated_at else p.created_at.isoformat(),
            })
        return Response(items, status=status.HTTP_200_OK)

    @transaction.atomic
    def post(self, request):
        project_id = request.data.get("id")
        title = (request.data.get("title") or "নতুন বাংলা কার্টুন").strip()
        scenes_payload = request.data.get("scenes") or []
        owner = request.user if request.user.is_authenticated else None

        target_ws = None
        if "workspace_id" in request.data:
            target_ws, ws_err = _resolve_target_workspace(request.user, request.data.get("workspace_id"), min_role="editor")
            if ws_err:
                return ws_err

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
                if not _can_access_project(request.user, project, min_role="editor"):
                    return Response({"error": "Forbidden: Editor access required."}, status=status.HTTP_403_FORBIDDEN)
                project.title = title
                project.settings_json = settings_payload
                if owner and not project.owner_id:
                    project.owner = owner
                if "workspace_id" in request.data:
                    project.workspace = target_ws
                project.save(update_fields=["title", "settings_json", "owner", "workspace", "updated_at"])
            except Project.DoesNotExist:
                project = Project.objects.create(title=title, owner=owner, workspace=target_ws, settings_json=settings_payload)
        else:
            project = Project.objects.create(title=title, owner=owner, workspace=target_ws, settings_json=settings_payload)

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
                "workspace_id": project.workspace_id,
                "scene_count": len(scenes_payload),
                "settings": project.settings_json,
            },
            status=status.HTTP_201_CREATED
        )


class StudioProjectDetailAPIView(APIView):
    """
    GET /api/studio/projects/<project_id>/ -> load project, scenes & render history (viewer+)
    PATCH /api/studio/projects/<project_id>/ -> rename, favorite, folder, move workspace (editor+)
    DELETE /api/studio/projects/<project_id>/ -> delete project (owner or workspace admin+)
    """
    authentication_classes = [CsrfExemptSessionAuthentication]

    def _get_authorized_project(self, request, project_id, min_role="viewer"):
        try:
            project = Project.objects.select_related("workspace", "owner").get(id=project_id)
        except Project.DoesNotExist:
            return None, Response({"error": "Project not found"}, status=status.HTTP_404_NOT_FOUND)
        if not _can_access_project(request.user, project, min_role=min_role):
            return None, Response({"error": f"Forbidden: {min_role} access required."}, status=status.HTTP_403_FORBIDDEN)
        return project, None

    def get(self, request, project_id):
        project, err = self._get_authorized_project(request, project_id, min_role="viewer")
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
                "workspace_id": project.workspace_id,
                "workspace_name": project.workspace.name if project.workspace_id else "Personal",
                "settings": project.settings_json or {},
                "scenes": scenes,
                "renders": renders,
            },
            status=status.HTTP_200_OK
        )

    def patch(self, request, project_id):
        """PATCH /api/studio/projects/<project_id>/ -> rename, toggle favorite, move folder or workspace."""
        project, err = self._get_authorized_project(request, project_id, min_role="editor")
        if err:
            return err

        changed_fields = ["updated_at"]
        if "title" in request.data:
            new_title = str(request.data.get("title") or "").strip()
            if not new_title:
                return Response({"error": "Project title cannot be empty."}, status=status.HTTP_400_BAD_REQUEST)
            project.title = new_title[:255]
            changed_fields.append("title")

        if "workspace_id" in request.data:
            target_ws, ws_err = _resolve_target_workspace(request.user, request.data.get("workspace_id"), min_role="editor")
            if ws_err:
                return ws_err
            project.workspace = target_ws
            changed_fields.append("workspace")

        settings_json = dict(project.settings_json or {})
        settings_changed = False
        if "favorite" in request.data:
            settings_json["favorite"] = bool(request.data.get("favorite"))
            settings_changed = True
        if "folder" in request.data:
            settings_json["folder"] = str(request.data.get("folder") or "General").strip()[:60] or "General"
            settings_changed = True
        if "canvas_document" in request.data:
            cdoc = request.data.get("canvas_document")
            if not isinstance(cdoc, dict):
                return Response({"error": "canvas_document must be a JSON object."}, status=status.HTTP_400_BAD_REQUEST)
            settings_json["canvas_document"] = cdoc
            settings_changed = True
        if settings_changed:
            project.settings_json = settings_json
            changed_fields.append("settings_json")

        project.save(update_fields=changed_fields)
        return Response(
            {
                "id": project.id,
                "title": project.title,
                "workspace_id": project.workspace_id,
                "workspace_name": project.workspace.name if project.workspace_id else "Personal",
                "favorite": bool(settings_json.get("favorite", False)),
                "folder": settings_json.get("folder") or "General",
                "canvas_document": settings_json.get("canvas_document"),
                "updated_at": project.updated_at.isoformat(),
            },
            status=status.HTTP_200_OK,
        )

    def delete(self, request, project_id):
        project, err = self._get_authorized_project(request, project_id, min_role="admin")
        if err:
            return err
        project.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class StudioProjectDuplicateAPIView(APIView):
    """POST /api/studio/projects/<project_id>/duplicate/ -> deep-copies Project & all Scenes."""
    authentication_classes = [CsrfExemptSessionAuthentication]

    @transaction.atomic
    def post(self, request, project_id):
        try:
            src = Project.objects.get(id=project_id)
        except Project.DoesNotExist:
            return Response({"error": "Project not found"}, status=status.HTTP_404_NOT_FOUND)
        if not _can_access_project(request.user, src, min_role="editor"):
            return Response({"error": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)

        dup = Project.objects.create(
            owner=request.user if request.user.is_authenticated else src.owner,
            workspace=src.workspace,
            title=f"{src.title} (Copy)"[:255],
            style=src.style,
            language=src.language,
            status="draft",
            settings_json=dict(src.settings_json or {}),
        )
        for sc in src.scenes.all().order_by("order", "created_at"):
            Scene.objects.create(project=dup, order=sc.order, data=dict(sc.data or {}))

        return Response(
            {"id": dup.id, "title": dup.title, "workspace_id": dup.workspace_id, "scene_count": dup.scenes.count()},
            status=status.HTTP_201_CREATED,
        )


class ProjectVersionListCreateAPIView(APIView):
    """GET/POST /api/studio/projects/<project_id>/versions/ -> list (viewer+) or save snapshot versions (editor+)."""
    authentication_classes = [CsrfExemptSessionAuthentication]

    def _get_project(self, request, project_id, min_role="viewer"):
        try:
            project = Project.objects.get(id=project_id)
        except Project.DoesNotExist:
            return None, Response({"error": "Project not found"}, status=status.HTTP_404_NOT_FOUND)
        if not _can_access_project(request.user, project, min_role=min_role):
            return None, Response({"error": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)
        return project, None

    def get(self, request, project_id):
        project, err = self._get_project(request, project_id, min_role="viewer")
        if err:
            return err
        return Response(
            [
                {
                    "id": v.id,
                    "version_number": v.version_number,
                    "label": v.label,
                    "created_by": v.created_by.username if v.created_by_id else "Guest",
                    "created_at": v.created_at.isoformat(),
                }
                for v in project.versions.select_related("created_by").all()[:20]
            ],
            status=status.HTTP_200_OK,
        )

    def post(self, request, project_id):
        project, err = self._get_project(request, project_id, min_role="editor")
        if err:
            return err
        last = project.versions.first()
        next_num = (last.version_number + 1) if last else 1
        label = (request.data.get("label") or f"Snapshot v{next_num}").strip()
        snapshot = {
            "title": project.title,
            "settings": project.settings_json or {},
            "scenes": [sc.data for sc in project.scenes.all().order_by("order", "created_at")],
        }
        ver = ProjectVersion.objects.create(
            project=project,
            version_number=next_num,
            label=label,
            snapshot_json=snapshot,
            created_by=request.user if request.user.is_authenticated else None,
        )
        return Response(
            {"id": ver.id, "version_number": ver.version_number, "label": ver.label},
            status=status.HTTP_201_CREATED,
        )


class ProjectVersionRestoreAPIView(APIView):
    """POST /api/studio/projects/<project_id>/versions/<version_id>/restore/ (editor+)"""
    authentication_classes = [CsrfExemptSessionAuthentication]

    @transaction.atomic
    def post(self, request, project_id, version_id):
        try:
            project = Project.objects.get(id=project_id)
            ver = ProjectVersion.objects.get(id=version_id, project=project)
        except (Project.DoesNotExist, ProjectVersion.DoesNotExist):
            return Response({"error": "Project or version not found"}, status=status.HTTP_404_NOT_FOUND)
        if not _can_access_project(request.user, project, min_role="editor"):
            return Response({"error": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)

        snap = ver.snapshot_json or {}
        project.title = snap.get("title") or project.title
        project.settings_json = snap.get("settings") or {}
        project.save(update_fields=["title", "settings_json", "updated_at"])

        project.scenes.all().delete()
        for idx, sc_data in enumerate(snap.get("scenes") or [], start=1):
            Scene.objects.create(project=project, order=idx, data=sc_data)

        return Response(
            {"ok": True, "restored_version": ver.version_number, "scene_count": project.scenes.count()},
            status=status.HTTP_200_OK,
        )
