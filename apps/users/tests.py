from pathlib import Path
from unittest.mock import patch
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.contrib.auth.models import User
from django.test import TestCase, Client

from apps.assets.models import CartoonAsset2D
from apps.projects.models import Project
from apps.renderer.cartoon_renderer import _inline_media_url
from apps.renderer.models import RenderJob
from apps.users.models import PaymentTransaction, UserSubscription


class ProductionSaaSSecurityTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client_a = Client()
        self.client_b = Client()
        self.anon = Client()

    def test_healthz_endpoint(self):
        resp = self.client_a.get("/healthz/")
        self.assertIn(resp.status_code, (200, 503))
        data = resp.json()
        self.assertEqual(data["checks"]["database"], "ok")

    def test_password_policy_and_auth_isolation(self):
        # 1. Weak password must be rejected
        weak = self.client_a.post(
            "/api/auth/register/",
            {"username": "weak_u", "email": "w@example.com", "password": "1234"},
            content_type="application/json",
        )
        self.assertEqual(weak.status_code, 400)

        # 2. Register User A & User B with strong passwords
        r_a = self.client_a.post(
            "/api/auth/register/",
            {"username": "alice_bn", "email": "a@example.com", "password": "Vmaker!Pass2026"},
            content_type="application/json",
        )
        self.assertEqual(r_a.status_code, 201)
        self.assertEqual(r_a.json()["subscription"]["remaining_renders"], 3)

        r_b = self.client_b.post(
            "/api/auth/register/",
            {"username": "bob_bn", "email": "b@example.com", "password": "Vmaker!Pass2027"},
            content_type="application/json",
        )
        self.assertEqual(r_b.status_code, 201)

        # 3. User A saves a private project
        save_resp = self.client_a.post(
            "/api/studio/projects/",
            {
                "title": "আলিছের প্রাইভেট গল্প",
                "scenes": [{"title": "দৃশ্য ১", "dialogue": "একদা এক বনে কচ্ছপ থাকত।", "duration": 4.0}],
            },
            content_type="application/json",
        )
        self.assertEqual(save_resp.status_code, 201)
        pid = save_resp.json()["id"]

        # 4. User B CANNOT see User A's project via studio API, DRF ViewSet, or render history
        self.assertEqual(len(self.client_b.get("/api/studio/projects/").json()), 0)
        self.assertEqual(self.client_b.get(f"/api/studio/projects/{pid}/").status_code, 403)
        self.assertEqual(self.client_b.delete(f"/api/studio/projects/{pid}/").status_code, 403)
        self.assertEqual(self.client_b.get(f"/api/projects/{pid}/renders/").status_code, 403)
        self.assertEqual(self.anon.get("/api/projects/").status_code, 403)
        self.assertEqual(self.anon.get("/api/stories/").status_code, 403)

        # 5. User B CANNOT poll User A's RenderJob
        proj = Project.objects.get(id=pid)
        job = RenderJob.objects.create(project=proj, status="QUEUED", progress=0)
        self.assertEqual(self.client_a.get(f"/api/render-jobs/{job.id}/").status_code, 200)
        self.assertEqual(self.client_b.get(f"/api/render-jobs/{job.id}/").status_code, 403)

        # 6. Exhaust User A's Free quota -> 402 QUOTA_EXCEEDED
        sub_a = UserSubscription.objects.get(user__username="alice_bn")
        sub_a.renders_used_this_month = 3
        sub_a.save()

        blocked = self.client_a.post(
            "/api/renderer/export-studio/",
            {"title": "Quota Test", "scenes": [{"dialogue": "টেস্ট", "duration": 2.0}]},
            content_type="application/json",
        )
        self.assertEqual(blocked.status_code, 402)
        self.assertEqual(blocked.json()["code"], "QUOTA_EXCEEDED")

        # 7. Regular user CANNOT self-upgrade for free (SEC-01)
        self_up = self.client_a.post(
            "/api/billing/upgrade/",
            {"plan": "agency"},
            content_type="application/json",
        )
        self.assertEqual(self_up.status_code, 403)

        # 8. Admin staff CAN manually upgrade target user
        User.objects.filter(username="alice_bn").update(is_staff=True)
        admin_up = self.client_a.post(
            "/api/billing/upgrade/",
            {"plan": "creator"},
            content_type="application/json",
        )
        self.assertEqual(admin_up.status_code, 200)
        self.assertEqual(admin_up.json()["subscription"]["remaining_renders"], 30)
        self.assertFalse(admin_up.json()["subscription"]["has_watermark"])

    def test_atomic_quota_consume_and_refund(self):
        user = User.objects.create_user(username="quota_u", password="Vmaker!Pass2026")
        sub = UserSubscription.objects.create(user=user, plan="free", renders_used_this_month=2)
        self.assertTrue(sub.consume_render())
        self.assertEqual(sub.renders_used_this_month, 3)
        self.assertFalse(sub.consume_render())
        sub.refund_render()
        self.assertEqual(sub.renders_used_this_month, 2)

    def test_anonymous_ai_video_blocked_and_path_traversal_prevented(self):
        # SEC-04: Anonymous users cannot burn FAL_KEY credits
        resp = self.anon.post(
            "/api/renderer/ai-video-export/",
            {"title": "Test", "scenes": [{"dialogue": "হ্যালো"}]},
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 401)

        # SEC-03: Path traversal and external SSRF URLs must be rejected
        self.assertEqual(_inline_media_url("/media/../../.env", Path("/app/media")), "")
        self.assertEqual(_inline_media_url("http://169.254.169.254/latest/meta-data/", Path("/app/media")), "")

    def test_svg_upload_sanitizes_script_tags(self):
        # SEC-07: Uploaded SVGs must have <script> and event handlers stripped
        evil_svg = b'<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script><circle r="10"/></svg>'
        f = SimpleUploadedFile("evil.svg", evil_svg, content_type="image/svg+xml")
        resp = self.client_a.post("/api/assets/2d/", {"name": "CleanTest", "kind": "prop", "image": f})
        self.assertEqual(resp.status_code, 201)
        asset = CartoonAsset2D.objects.get(id=resp.json()["id"])
        saved = asset.image.read().decode("utf-8")
        self.assertNotIn("<script", saved.lower())
        self.assertNotIn("onload=", saved.lower())
        self.assertIn("<circle", saved)

    def test_ai_bangla_story_to_scenes(self):
        resp = self.client_a.post(
            "/api/studio/story-to-scenes/",
            {"story_text": "একদা সকাল বেলা এক গ্রামে বাঘ ও শিয়াল বাস করত। শিয়াল জয়ী হলো।"},
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["scene_count"], 2)
        self.assertEqual(data["scenes"][0]["biome"], "village")
        self.assertEqual(data["scenes"][0]["lighting"], "morning")

    def test_sslcommerz_checkout_ipn_validation_and_paid_protection(self):
        self.client_a.post(
            "/api/auth/register/",
            {"username": "pay_user", "email": "pay@example.com", "password": "Vmaker!Pass2026"},
            content_type="application/json",
        )
        chk = self.client_a.post(
            "/api/billing/checkout/",
            {"plan": "creator"},
            content_type="application/json",
        )
        self.assertEqual(chk.status_code, 201)
        data = chk.json()
        self.assertEqual(data["amount_bdt"], 790)

        # Fake IPN rejected
        ipn = self.client_a.post(
            "/api/billing/sslcommerz/ipn/",
            {"tran_id": data["tran_id"], "val_id": "FAKE_VAL_123"},
            content_type="application/json",
        )
        self.assertEqual(ipn.status_code, 400)

        # SEC-05: Amount tampering rejected even if gateway says valid
        with patch("apps.users.views.validate_sslcommerz_payment") as mock_val:
            mock_val.return_value = {
                "valid": True,
                "data": {"tran_id": data["tran_id"], "amount": "10.00", "currency": "BDT"},
            }
            tampered = self.client_a.post(
                "/api/billing/sslcommerz/ipn/",
                {"tran_id": data["tran_id"], "val_id": "VALID_TAMPERED"},
                content_type="application/json",
            )
            self.assertEqual(tampered.status_code, 400)

        # Valid matching IPN marks PAID, and subsequent fail callback CANNOT downgrade PAID
        with patch("apps.users.views.validate_sslcommerz_payment") as mock_val:
            mock_val.return_value = {
                "valid": True,
                "data": {"tran_id": data["tran_id"], "amount": "790.00", "currency": "BDT"},
            }
            ok_ipn = self.client_a.post(
                "/api/billing/sslcommerz/ipn/",
                {"tran_id": data["tran_id"], "val_id": "VALID_OK"},
                content_type="application/json",
            )
            self.assertEqual(ok_ipn.status_code, 200)

        self.anon.post("/api/billing/sslcommerz/fail/", {"tran_id": data["tran_id"]}, content_type="application/json")
        tx = PaymentTransaction.objects.get(tran_id=data["tran_id"])
        self.assertEqual(tx.status, "PAID")

    def test_srt_subtitle_export_and_isolation(self):
        self.client_a.post(
            "/api/auth/register/",
            {"username": "srt_owner", "email": "s@example.com", "password": "Vmaker!Pass2026"},
            content_type="application/json",
        )
        self.client_b.post(
            "/api/auth/register/",
            {"username": "srt_other", "email": "o@example.com", "password": "Vmaker!Pass2027"},
            content_type="application/json",
        )
        save = self.client_a.post(
            "/api/studio/projects/",
            {
                "title": "SRT Test",
                "scenes": [
                    {"title": "দৃশ্য ১", "dialogue": "একটি ছোট্ট পাখি উড়ে গেল।", "duration": 4.0},
                    {"title": "দৃশ্য ২", "dialogue": "সে নদীর ধারে বসে পড়ল।", "duration": 5.0},
                ],
            },
            content_type="application/json",
        )
        proj = Project.objects.get(id=save.json()["id"])
        job = RenderJob.objects.create(project=proj, status="COMPLETED", progress=100)

        # Owner gets valid UTF-8 SRT
        srt_resp = self.client_a.get(f"/api/render-jobs/{job.id}/subtitles.srt")
        self.assertEqual(srt_resp.status_code, 200)
        body = srt_resp.content.decode("utf-8")
        self.assertIn("00:00:02,600 --> 00:00:06,500", body)
        self.assertIn("একটি ছোট্ট পাখি উড়ে গেল।", body)

        # Other user is forbidden
        self.assertEqual(self.client_b.get(f"/api/render-jobs/{job.id}/subtitles.srt").status_code, 403)

    def test_dashboard_and_modern_biomes_detection(self):
        dash = self.anon.get("/dashboard/")
        self.assertEqual(dash.status_code, 200)
        resp = self.client_a.post(
            "/api/studio/story-to-scenes/",
            {"story_text": "খোকা আজ স্কুলে গেল। বাবা অফিসে মিটিং করলেন। ডাক্তার হাসপাতালে রোগী দেখলেন।"},
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 200)
        biomes = [s["biome"] for s in resp.json()["scenes"]]
        self.assertEqual(biomes, ["school", "office", "hospital"])

    def test_ai_script_generator_and_multilingual_voices(self):
        from apps.audio.services import resolve_voice_settings
        v_en, _, _ = resolve_voice_settings(voice="en-US-AriaNeural")
        v_hi, _, _ = resolve_voice_settings(voice="hi-IN-SwaraNeural")
        self.assertEqual(v_en, "en-US-AriaNeural")
        self.assertEqual(v_hi, "hi-IN-SwaraNeural")

        res_bn = self.client_a.post(
            "/api/studio/ai-script/",
            {"idea": "সৎ কাঠুরের গল্প", "language": "bn"},
            content_type="application/json",
        )
        self.assertEqual(res_bn.status_code, 200)
        self.assertGreaterEqual(res_bn.json()["scene_count"], 4)

        res_en = self.client_a.post(
            "/api/studio/ai-script/",
            {"idea": "A brave little sparrow", "language": "en"},
            content_type="application/json",
        )
        self.assertEqual(res_en.status_code, 200)
        self.assertIn("sparrow", res_en.json()["story_text"].lower())

    def test_workspace_rbac_brand_kit_admin_panel_and_version_history(self):
        # Register Owner & Editor
        self.client_a.post(
            "/api/auth/register/",
            {"username": "ws_owner", "email": "ow@example.com", "password": "Vmaker!Pass2026"},
            content_type="application/json",
        )
        self.client_b.post(
            "/api/auth/register/",
            {"username": "ws_editor", "email": "ed@example.com", "password": "Vmaker!Pass2027"},
            content_type="application/json",
        )

        # 1. Create Workspace & assign RBAC role 'editor' to ws_editor
        ws = self.client_a.post("/api/workspaces/", {"name": "Dhaka Cartoon Team"}, content_type="application/json")
        self.assertEqual(ws.status_code, 201)
        ws_id = ws.json()["id"]

        add_ed = self.client_a.post(
            f"/api/workspaces/{ws_id}/members/",
            {"username": "ws_editor", "role": "editor"},
            content_type="application/json",
        )
        self.assertEqual(add_ed.status_code, 200)

        # RBAC: 'editor' CAN view members (200) but CANNOT promote/add members (403)
        self.assertEqual(self.client_b.get(f"/api/workspaces/{ws_id}/members/").status_code, 200)
        self.assertEqual(
            self.client_b.post(
                f"/api/workspaces/{ws_id}/members/",
                {"username": "ws_editor", "role": "admin"},
                content_type="application/json",
            ).status_code,
            403,
        )

        # 2. Brand Kit save & fetch
        bk = self.client_a.post(
            "/api/brand-kit/",
            {"brand_name": "Sonar Bangla Studio", "watermark_text": "SonarBangla"},
            content_type="application/json",
        )
        self.assertEqual(bk.status_code, 200)
        self.assertEqual(bk.json()["watermark_text"], "SonarBangla")

        # 3. Admin Panel Overview requires is_staff
        self.assertEqual(self.client_a.get("/api/admin/overview/").status_code, 403)
        User.objects.filter(username="ws_owner").update(is_staff=True)
        adm = self.client_a.get("/api/admin/overview/")
        self.assertEqual(adm.status_code, 200)
        self.assertGreaterEqual(adm.json()["kpis"]["total_workspaces"], 1)
        self.assertEqual(self.anon.get("/admin-panel/").status_code, 200)

        # 4. Project Version History snapshot & restore
        p = self.client_a.post(
            "/api/studio/projects/",
            {"title": "Versioned Story", "scenes": [{"title": "S1", "dialogue": "প্রথম লাইন।"}]},
            content_type="application/json",
        )
        pid = p.json()["id"]
        v1 = self.client_a.post(f"/api/studio/projects/{pid}/versions/", {"label": "Initial Cut"}, content_type="application/json")
        self.assertEqual(v1.status_code, 201)
        vid = v1.json()["id"]
        rest = self.client_a.post(f"/api/studio/projects/{pid}/versions/{vid}/restore/")
        self.assertEqual(rest.status_code, 200)
        self.assertEqual(rest.json()["restored_version"], 1)

    def test_free_png_to_svg_vectorizer(self):
        import io
        from PIL import Image, ImageDraw
        buf = io.BytesIO()
        im = Image.new("RGBA", (64, 64), (255, 255, 255, 0))
        d = ImageDraw.Draw(im)
        d.ellipse((8, 8, 56, 56), fill=(245, 158, 11, 255))
        im.save(buf, format="PNG")
        buf.seek(0)
        f = SimpleUploadedFile("sun.png", buf.read(), content_type="image/png")
        resp = self.client_a.post("/api/assets/vectorize/", {"name": "SunIcon", "kind": "prop", "image": f})
        self.assertEqual(resp.status_code, 201)
        data = resp.json()
        self.assertTrue(data["image_url"].endswith(".svg"))
        self.assertGreater(data["svg_size_bytes"], 50)
        asset = CartoonAsset2D.objects.get(id=data["id"])
        svg_text = asset.image.read().decode("utf-8")
        self.assertIn("<svg", svg_text.lower())

    def test_landing_page_create_route_and_12_biomes(self):
        self.assertEqual(self.anon.get("/").status_code, 200)
        self.assertIn("StoryMotion", self.anon.get("/").content.decode("utf-8"))
        self.assertEqual(self.anon.get("/create/").status_code, 200)

        resp = self.client_a.post(
            "/api/studio/story-to-scenes/",
            {"story_text": "খোকা বাজারে গেল। শহরের রাস্তায় গাড়ি চলছে। সমুদ্র সৈকতে রোদ উঠেছে।"},
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 200)
        biomes = [s["biome"] for s in resp.json()["scenes"]]
        self.assertEqual(biomes, ["market", "city", "beach"])

    def test_m02_application_shell_and_studio_registry(self):
        # 1. Unified App Shell page loads with global sidebar, new project dialog & delete modal
        page = self.anon.get("/app/")
        self.assertEqual(page.status_code, 200)
        html = page.content.decode("utf-8")
        self.assertIn("globalSidebar", html)
        self.assertIn("newProjectModal", html)
        self.assertIn("deleteModal", html)

        # 2. Shell API returns all 15 studios (active vs coming_soon), templates, storage, activity
        guest_res = self.anon.get("/api/platform/shell/")
        self.assertEqual(guest_res.status_code, 200)
        gdata = guest_res.json()
        self.assertEqual(len(gdata["studios"]), 15)
        active_studios = [s for s in gdata["studios"] if s["status"] == "active"]
        coming_soon = [s for s in gdata["studios"] if s["status"] == "coming_soon"]
        self.assertGreaterEqual(len(active_studios), 6)
        self.assertEqual(len(active_studios) + len(coming_soon), 15)
        self.assertTrue(all(s["url"] is None for s in coming_soon))
        self.assertGreaterEqual(len(gdata["templates"]), 4)
        self.assertIn("storage", gdata)

        # 3. Authenticated user: workspaces, project PATCH (rename/fav/folder) & duplicate + 403 isolation
        self.client_a.post(
            "/api/auth/register/",
            {"username": "shell_owner", "email": "so@example.com", "password": "Vmaker!Pass2026"},
            content_type="application/json",
        )
        self.client_b.post(
            "/api/auth/register/",
            {"username": "shell_other", "email": "sx@example.com", "password": "Vmaker!Pass2027"},
            content_type="application/json",
        )
        self.client_a.post("/api/workspaces/", {"name": "Core Studio Team"}, content_type="application/json")
        auth_res = self.client_a.get("/api/platform/shell/")
        self.assertEqual(len(auth_res.json()["workspaces"]), 1)

        p = self.client_a.post(
            "/api/studio/projects/",
            {"title": "Original M02 Project", "scenes": [{"title": "S1", "dialogue": "হ্যালো।"}]},
            content_type="application/json",
        )
        pid = p.json()["id"]

        # Rename, favorite, move folder
        patch_res = self.client_a.patch(
            f"/api/studio/projects/{pid}/",
            {"title": "Renamed M02 Project", "favorite": True, "folder": "Client Work"},
            content_type="application/json",
        )
        self.assertEqual(patch_res.status_code, 200)
        self.assertEqual(patch_res.json()["title"], "Renamed M02 Project")
        self.assertTrue(patch_res.json()["favorite"])
        self.assertEqual(patch_res.json()["folder"], "Client Work")

        # Duplicate deep-copies project & scenes
        dup_res = self.client_a.post(f"/api/studio/projects/{pid}/duplicate/")
        self.assertEqual(dup_res.status_code, 201)
        self.assertEqual(dup_res.json()["scene_count"], 1)

        # Cross-user PATCH & duplicate must be forbidden (403)
        self.assertEqual(self.client_b.patch(f"/api/studio/projects/{pid}/", {"title": "Hack"}, content_type="application/json").status_code, 403)
        self.assertEqual(self.client_b.post(f"/api/studio/projects/{pid}/duplicate/").status_code, 403)

    def test_m03_auth_page_csrf_profile_password_change_and_reset(self):
        from django.contrib.auth.tokens import default_token_generator
        from django.utils.encoding import force_bytes
        from django.utils.http import urlsafe_base64_encode

        # 1. Dedicated Auth UI page & CSRF bootstrap endpoint
        auth_page = self.anon.get("/auth/")
        self.assertEqual(auth_page.status_code, 200)
        html = auth_page.content.decode("utf-8")
        self.assertIn("formLogin", html)
        self.assertIn("formRegister", html)
        self.assertIn("formForgot", html)
        self.assertIn("formResetConfirm", html)

        csrf_resp = self.anon.get("/api/auth/csrf/")
        self.assertEqual(csrf_resp.status_code, 200)
        self.assertTrue(len(csrf_resp.json().get("csrfToken", "")) > 10)

        # 2. Register two users for profile & duplicate-email tests
        self.client_a.post(
            "/api/auth/register/",
            {"username": "m03_alice", "email": "m03_a@example.com", "password": "Vmaker!Pass2026"},
            content_type="application/json",
        )
        self.client_b.post(
            "/api/auth/register/",
            {"username": "m03_bob", "email": "m03_b@example.com", "password": "Vmaker!Pass2027"},
            content_type="application/json",
        )

        # 3. Profile update validation & persistence
        self.assertEqual(self.anon.patch("/api/auth/profile/", {"first_name": "Anon"}, content_type="application/json").status_code, 401)
        self.assertEqual(self.client_a.patch("/api/auth/profile/", {"email": "not-an-email"}, content_type="application/json").status_code, 400)
        self.assertEqual(self.client_a.patch("/api/auth/profile/", {"email": "m03_b@example.com"}, content_type="application/json").status_code, 400)

        ok_prof = self.client_a.patch(
            "/api/auth/profile/",
            {"first_name": "Alice", "last_name": "Rahman", "email": "alice.new@example.com"},
            content_type="application/json",
        )
        self.assertEqual(ok_prof.status_code, 200)
        self.assertEqual(ok_prof.json()["user"]["first_name"], "Alice")
        self.assertEqual(ok_prof.json()["user"]["last_name"], "Rahman")
        self.assertEqual(ok_prof.json()["user"]["email"], "alice.new@example.com")

        me_resp = self.client_a.get("/api/auth/me/").json()
        self.assertEqual(me_resp["first_name"], "Alice")
        self.assertEqual(me_resp["last_name"], "Rahman")

        # 4. Change password validation & session preservation
        self.assertEqual(self.anon.post("/api/auth/change-password/", {"current_password": "x", "new_password": "Vmaker!New2028"}, content_type="application/json").status_code, 401)
        self.assertEqual(
            self.client_a.post("/api/auth/change-password/", {"current_password": "WrongPassword!", "new_password": "Vmaker!New2028"}, content_type="application/json").status_code,
            400,
        )
        self.assertEqual(
            self.client_a.post("/api/auth/change-password/", {"current_password": "Vmaker!Pass2026", "new_password": "123"}, content_type="application/json").status_code,
            400,
        )
        ch_ok = self.client_a.post(
            "/api/auth/change-password/",
            {"current_password": "Vmaker!Pass2026", "new_password": "Vmaker!Strong2028"},
            content_type="application/json",
        )
        self.assertEqual(ch_ok.status_code, 200)
        # Session must remain authenticated after update_session_auth_hash
        self.assertTrue(self.client_a.get("/api/auth/me/").json()["authenticated"])

        # 5. Password reset request (anti-enumeration) & cryptographic token confirm (single-use)
        self.assertEqual(self.anon.post("/api/auth/password-reset/request/", {}, content_type="application/json").status_code, 400)
        self.assertEqual(self.anon.post("/api/auth/password-reset/request/", {"email": "nobody@example.com"}, content_type="application/json").status_code, 200)
        self.assertEqual(self.anon.post("/api/auth/password-reset/request/", {"email": "alice.new@example.com"}, content_type="application/json").status_code, 200)

        alice_user = User.objects.get(username="m03_alice")
        uid = urlsafe_base64_encode(force_bytes(alice_user.pk))
        token = default_token_generator.make_token(alice_user)

        # Bad token rejected
        self.assertEqual(
            self.anon.post("/api/auth/password-reset/confirm/", {"uid": uid, "token": "bad-token", "new_password": "Vmaker!Reset2029"}, content_type="application/json").status_code,
            400,
        )
        # Valid token succeeds
        res_ok = self.anon.post(
            "/api/auth/password-reset/confirm/",
            {"uid": uid, "token": token, "new_password": "Vmaker!Reset2029"},
            content_type="application/json",
        )
        self.assertEqual(res_ok.status_code, 200)

        # Token reuse MUST be rejected (single-use cryptographic token)
        res_reuse = self.anon.post(
            "/api/auth/password-reset/confirm/",
            {"uid": uid, "token": token, "new_password": "Vmaker!Reuse2030"},
            content_type="application/json",
        )
        self.assertEqual(res_reuse.status_code, 400)

        # Login succeeds with reset password and fails with old password
        self.assertEqual(self.anon.post("/api/auth/login/", {"username": "m03_alice", "password": "Vmaker!Strong2028"}, content_type="application/json").status_code, 401)
        self.assertEqual(self.anon.post("/api/auth/login/", {"username": "m03_alice", "password": "Vmaker!Reset2029"}, content_type="application/json").status_code, 200)

    def test_m04_workspace_project_scoping_rbac_and_lifecycle(self):
        client_viewer = Client()
        client_outsider = Client()

        # Register 4 users: owner (client_a), editor (client_b), viewer, outsider
        for cli, uname in [
            (self.client_a, "m04_owner"),
            (self.client_b, "m04_editor"),
            (client_viewer, "m04_viewer"),
            (client_outsider, "m04_outsider"),
        ]:
            r = cli.post(
                "/api/auth/register/",
                {"username": uname, "email": f"{uname}@example.com", "password": "Vmaker!Pass2026"},
                content_type="application/json",
            )
            self.assertEqual(r.status_code, 201)

        # 1. Owner creates a workspace and adds editor + viewer
        ws_res = self.client_a.post("/api/workspaces/", {"name": "M04 Studio Team"}, content_type="application/json")
        self.assertEqual(ws_res.status_code, 201)
        ws_id = ws_res.json()["id"]

        self.assertEqual(
            self.client_a.post(f"/api/workspaces/{ws_id}/members/", {"username": "m04_editor", "role": "editor"}, content_type="application/json").status_code,
            200,
        )
        self.assertEqual(
            self.client_a.post(f"/api/workspaces/{ws_id}/members/", {"username": "m04_viewer", "role": "viewer"}, content_type="application/json").status_code,
            200,
        )

        # 2. Only owner can rename workspace; editor gets 403
        self.assertEqual(self.client_b.patch(f"/api/workspaces/{ws_id}/", {"name": "Hack"}, content_type="application/json").status_code, 403)
        ren_ws = self.client_a.patch(f"/api/workspaces/{ws_id}/", {"name": "M04 Renamed Studio"}, content_type="application/json")
        self.assertEqual(ren_ws.status_code, 200)
        self.assertEqual(ren_ws.json()["name"], "M04 Renamed Studio")

        # 3. Owner creates a workspace-scoped project
        p_res = self.client_a.post(
            "/api/studio/projects/",
            {
                "title": "Shared Team Cartoon",
                "workspace_id": ws_id,
                "scenes": [{"title": "S1", "dialogue": "টিম প্রজেক্ট।"}],
            },
            content_type="application/json",
        )
        self.assertEqual(p_res.status_code, 201)
        pid = p_res.json()["id"]
        self.assertEqual(p_res.json()["workspace_id"], ws_id)

        # 4. Outsider cannot query workspace or access project
        self.assertEqual(client_outsider.get(f"/api/studio/projects/?workspace={ws_id}").status_code, 403)
        self.assertEqual(client_outsider.get(f"/api/studio/projects/{pid}/").status_code, 403)

        # 5. Viewer can read & see in ?workspace=shared & shell shared_project_count, but CANNOT edit/duplicate/version/delete
        shared_list = client_viewer.get("/api/studio/projects/?workspace=shared").json()
        self.assertEqual(len(shared_list), 1)
        self.assertEqual(shared_list[0]["id"], pid)
        self.assertFalse(shared_list[0]["can_edit"])
        self.assertFalse(shared_list[0]["can_delete"])
        self.assertEqual(client_viewer.get("/api/platform/shell/").json()["storage"]["shared_project_count"], 1)
        self.assertEqual(client_viewer.get(f"/api/studio/projects/{pid}/").status_code, 200)
        self.assertEqual(client_viewer.get(f"/api/studio/projects/{pid}/versions/").status_code, 200)
        self.assertEqual(client_viewer.patch(f"/api/studio/projects/{pid}/", {"title": "Viewer Edit"}, content_type="application/json").status_code, 403)
        self.assertEqual(client_viewer.post(f"/api/studio/projects/{pid}/duplicate/").status_code, 403)
        self.assertEqual(client_viewer.post(f"/api/studio/projects/{pid}/versions/", {"label": "Nope"}, content_type="application/json").status_code, 403)
        self.assertEqual(client_viewer.delete(f"/api/studio/projects/{pid}/").status_code, 403)

        # 6. Editor can rename, save snapshot, and duplicate, but CANNOT delete owner's workspace project
        self.assertEqual(self.client_b.patch(f"/api/studio/projects/{pid}/", {"title": "Editor Updated Title"}, content_type="application/json").status_code, 200)
        self.assertEqual(self.client_b.post(f"/api/studio/projects/{pid}/versions/", {"label": "Editor Cut"}, content_type="application/json").status_code, 201)
        self.assertEqual(self.client_b.post(f"/api/studio/projects/{pid}/duplicate/").status_code, 201)
        self.assertEqual(self.client_b.delete(f"/api/studio/projects/{pid}/").status_code, 403)

        # 7. Member removal & owner protection
        self.assertEqual(self.client_a.delete(f"/api/workspaces/{ws_id}/members/m04_owner/").status_code, 400)
        self.assertEqual(self.client_a.delete(f"/api/workspaces/{ws_id}/members/m04_viewer/").status_code, 204)
        self.assertEqual(client_viewer.get(f"/api/studio/projects/{pid}/").status_code, 403)

        # 8. Workspace delete preserves projects as personal (SET_NULL)
        self.assertEqual(self.client_a.delete(f"/api/workspaces/{ws_id}/").status_code, 204)
        proj_after = Project.objects.get(id=pid)
        self.assertIsNone(proj_after.workspace_id)

    def test_m05_storage_abstraction_db_health_and_diagnostics(self):
        from vmaker.storage import (
            save_bytes,
            read_bytes,
            delete_file,
            get_file_size,
            get_file_url,
            local_file_path,
        )

        # 1. Path traversal must raise ValueError
        with self.assertRaises(ValueError):
            save_bytes("../../etc/passwd", b"nope")

        # 2. Save, read, size, URL, local_file_path (direct + remote S3 temp fallback), and delete
        key = save_bytes("m05_tests/sample.txt", b"hello-vmaker-m05", overwrite=True)
        try:
            self.assertEqual(read_bytes(key), b"hello-vmaker-m05")
            self.assertEqual(get_file_size(key), 16)
            self.assertIn("sample", get_file_url(key))

            # Direct local path
            with local_file_path(key) as p_local:
                self.assertTrue(p_local.exists())
                self.assertEqual(p_local.read_bytes(), b"hello-vmaker-m05")

            # Simulate remote S3/R2 where default_storage.path() raises NotImplementedError
            import io as _io
            with patch("vmaker.storage.default_storage.path", side_effect=NotImplementedError), \
                 patch("vmaker.storage.default_storage.open", return_value=_io.BytesIO(b"hello-vmaker-m05")):
                with local_file_path(key) as p_tmp:
                    self.assertTrue(p_tmp.exists())
                    self.assertEqual(p_tmp.read_bytes(), b"hello-vmaker-m05")
                    saved_tmp = p_tmp
                # Temp file must be cleaned up on context exit
                self.assertFalse(saved_tmp.exists())
        finally:
            self.assertTrue(delete_file(key))
            self.assertEqual(get_file_size(key), 0)

        # 3. /api/system/storage/ requires staff; returns DB, Cache & Storage health
        self.assertEqual(self.anon.get("/api/system/storage/").status_code, 403)
        self.client_a.post(
            "/api/auth/register/",
            {"username": "m05_ops", "email": "m05@example.com", "password": "Vmaker!Pass2026"},
            content_type="application/json",
        )
        self.assertEqual(self.client_a.get("/api/system/storage/").status_code, 403)
        User.objects.filter(username="m05_ops").update(is_staff=True)
        diag = self.client_a.get("/api/system/storage/")
        self.assertEqual(diag.status_code, 200)
        d = diag.json()
        self.assertTrue(d["database"]["ok"])
        self.assertTrue(d["cache"]["ok"])
        self.assertEqual(d["storage"]["backend"], "local")

        # 4. /api/platform/shell/ includes real storage telemetry fields
        sh = self.client_a.get("/api/platform/shell/").json()
        self.assertIn("storage_used_bytes", sh["storage"])
        self.assertIn("storage_used_mb", sh["storage"])
        self.assertEqual(sh["storage"]["storage_backend"], "local")

    def test_m06_design_system_tokens_and_component_library(self):
        from django.conf import settings

        # 1. Live Design System Showcase route
        ds_resp = self.anon.get("/design-system/")
        self.assertEqual(ds_resp.status_code, 200)
        ds_html = ds_resp.content.decode("utf-8")
        self.assertIn("design_tokens.css", ds_html)
        self.assertIn("dsThemeToggle", ds_html)

        # 2. App Shell & Auth pages load unified design_tokens.css + theme toggle
        app_html = self.anon.get("/app/").content.decode("utf-8")
        self.assertIn("design_tokens.css", app_html)
        self.assertIn("btnThemeToggle", app_html)
        auth_html = self.anon.get("/auth/").content.decode("utf-8")
        self.assertIn("design_tokens.css", auth_html)

        # 3. Verify semantic CSS tokens & Dark/Light theme support
        tokens_css = (Path(settings.BASE_DIR) / "static" / "css" / "design_tokens.css").read_text(encoding="utf-8")
        for token in ("--vm-bg", "--vm-surface", "--vm-primary", '[data-theme="light"]', ".vm-btn--primary", ".vm-badge--live"):
            self.assertIn(token, tokens_css)

        # 4. Verify React+TS UI component library exports in frontend_studio/src/ui/
        ui_dir = Path(settings.BASE_DIR) / "frontend_studio" / "src" / "ui"
        for fname in ("tokens.ts", "Button.tsx", "Badge.tsx", "Input.tsx", "Card.tsx", "Modal.tsx", "EmptyState.tsx", "index.ts"):
            self.assertTrue((ui_dir / fname).exists(), f"Missing UI component file: {fname}")

    def test_m07_canvas_viewport_studio_and_registry(self):
        from django.conf import settings

        # 1. /canvas/ loads with high-DPI viewport canvas, rulers, and ViewportEngine script
        resp = self.anon.get("/canvas/")
        self.assertEqual(resp.status_code, 200)
        html = resp.content.decode("utf-8")
        for marker in ("viewportCanvas", "rulerTop", "rulerLeft", "canvas_viewport_engine.js", "design_tokens.css"):
            self.assertIn(marker, html)

        # 2. ViewportEngine JS exports core coordinate, zoom, grid & serialization methods
        engine_js = (Path(settings.BASE_DIR) / "static" / "js" / "canvas_viewport_engine.js").read_text(encoding="utf-8")
        for sym in ("class ViewportEngine", "screenToWorld", "worldToScreen", "snapPoint", "fitToArtboard", "serializeViewport"):
            self.assertIn(sym, engine_js)

        # 3. Graphic Design Studio is now active in /api/platform/shell/
        studios = self.anon.get("/api/platform/shell/").json()["studios"]
        gd = next(s for s in studios if s["id"] == "graphic_design")
        self.assertEqual(gd["status"], "active")
        self.assertEqual(gd["url"], "/canvas/")

    def test_m08_scene_graph_layer_group_engine_and_persistence(self):
        from django.conf import settings

        # 1. /canvas/ loads M08 SceneGraphEngine & Layers/Groups UI controls
        html = self.anon.get("/canvas/").content.decode("utf-8")
        for marker in ("scene_graph_engine.js", "layersList", "btnGroup", "btnUngroup", "objInspector", "btnSaveDoc"):
            self.assertIn(marker, html)

        # 2. SceneGraphEngine exports core layer, Z-order, lock/hide, group & serialization APIs
        sg_js = (Path(settings.BASE_DIR) / "static" / "js" / "scene_graph_engine.js").read_text(encoding="utf-8")
        for sym in (
            "class SceneGraphEngine",
            "addNode",
            "groupSelected",
            "ungroupSelected",
            "toggleVisibility",
            "toggleLock",
            "moveLayerUp",
            "moveLayerDown",
            "hitTest",
            "serialize",
        ):
            self.assertIn(sym, sg_js)

        # 3. Backend canvas_document persistence & validation via PATCH /api/studio/projects/<id>/
        self.client_a.post(
            "/api/auth/register/",
            {"username": "m08_designer", "email": "m08@example.com", "password": "Vmaker!Pass2026"},
            content_type="application/json",
        )
        p = self.client_a.post(
            "/api/studio/projects/",
            {"title": "M08 Layered Poster", "scenes": []},
            content_type="application/json",
        )
        pid = p.json()["id"]

        # Invalid non-dict canvas_document rejected (400)
        bad = self.client_a.patch(
            f"/api/studio/projects/{pid}/",
            {"canvas_document": "not-an-object"},
            content_type="application/json",
        )
        self.assertEqual(bad.status_code, 400)

        # Valid layered + grouped canvas_document persisted in PostgreSQL
        doc = {
            "version": 1,
            "nodes": [
                {"id": "g1", "type": "group", "name": "Header Group", "x": 100, "y": 80, "width": 400, "height": 120, "children": [
                    {"id": "r1", "type": "rect", "name": "BG", "x": 0, "y": 0, "width": 400, "height": 120, "visible": True, "locked": False}
                ]}
            ],
        }
        ok = self.client_a.patch(
            f"/api/studio/projects/{pid}/",
            {"canvas_document": doc},
            content_type="application/json",
        )
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(ok.json()["canvas_document"]["nodes"][0]["id"], "g1")

        # Reloading project returns persisted canvas_document inside settings
        reloaded = self.client_a.get(f"/api/studio/projects/{pid}/").json()
        self.assertEqual(reloaded["settings"]["canvas_document"]["nodes"][0]["name"], "Header Group")

    def test_m09_vector_graphics_engine_and_svg_pipeline(self):
        from django.conf import settings

        # 1. /canvas/ loads VectorGraphicsEngine & M09 vector controls
        html = self.anon.get("/canvas/").content.decode("utf-8")
        for marker in ("vector_graphics_engine.js", "btnAddPath", "btnExportSvg", "btnImportSvg", "btnVectorizePng", "objPathData"):
            self.assertIn(marker, html)

        # 2. VectorGraphicsEngine JS exports path parser, Bezier generator, Path2D renderer, SVG export & import
        vg_js = (Path(settings.BASE_DIR) / "static" / "js" / "vector_graphics_engine.js").read_text(encoding="utf-8")
        for sym in (
            "anchorsToPathData",
            "parsePathData",
            "renderPathNode",
            "exportDocumentToSVG",
            "importSVGString",
            "VectorGraphicsEngine",
        ):
            self.assertIn(sym, vg_js)

        # 3. Persisting M09 vector path node (pathData + Bezier anchors) via PATCH /api/studio/projects/<id>/
        self.client_a.post(
            "/api/auth/register/",
            {"username": "m09_vector", "email": "m09@example.com", "password": "Vmaker!Pass2026"},
            content_type="application/json",
        )
        p = self.client_a.post("/api/studio/projects/", {"title": "M09 Vector Art", "scenes": []}, content_type="application/json")
        pid = p.json()["id"]
        vdoc = {
            "version": 1,
            "nodes": [
                {
                    "id": "path_1",
                    "type": "path",
                    "name": "Wave Curve",
                    "x": 120,
                    "y": 140,
                    "width": 320,
                    "height": 180,
                    "pathData": "M 10 140 C 90 10, 110 20, 160 90 C 210 160, 250 170, 310 40",
                    "stroke": "#3b82f6",
                    "strokeWidth": 4,
                    "visible": True,
                }
            ],
        }
        res = self.client_a.patch(f"/api/studio/projects/{pid}/", {"canvas_document": vdoc}, content_type="application/json")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["canvas_document"]["nodes"][0]["type"], "path")
        self.assertIn("C 90 10", res.json()["canvas_document"]["nodes"][0]["pathData"])

    def test_m10_shape_and_drawing_tools(self):
        from django.conf import settings

        # 1. /canvas/ loads M10 ShapeDrawingTools, drawing tool rail & boolean ops controls
        html = self.anon.get("/canvas/").content.decode("utf-8")
        for marker in (
            "shape_drawing_tools.js",
            'data-tool="rect"',
            'data-tool="ellipse"',
            'data-tool="line"',
            'data-tool="polygon"',
            'data-tool="star"',
            'data-tool="pen"',
            'data-tool="pencil"',
            "btnBoolUnion",
            "btnBoolSubtract",
            "btnBoolIntersect",
            "btnBoolExclude",
            "drawPolySides",
            "drawStarPts",
            "drawPencilTol",
        ):
            self.assertIn(marker, html)

        # 2. ShapeDrawingTools exports primitives, RDP simplification, Bezier smoothing & boolean ops
        sd_js = (Path(settings.BASE_DIR) / "static" / "js" / "shape_drawing_tools.js").read_text(encoding="utf-8")
        for sym in (
            "class ShapeDrawingTools",
            "simplifyPoints",
            "smoothPathToBezier",
            "createPolygonPath",
            "createStarPath",
            "performBooleanOp",
            "applyBoolean",
            "finishPenPath",
        ):
            self.assertIn(sym, sd_js)

        # 3. VectorGraphicsEngine supports fillRule ("evenodd") for boolean Subtract/Exclude rendering & SVG export
        vg_js = (Path(settings.BASE_DIR) / "static" / "js" / "vector_graphics_engine.js").read_text(encoding="utf-8")
        self.assertIn('fillRule === "evenodd"', vg_js)
        self.assertIn('fill-rule="evenodd"', vg_js)

        # 4. Persisting M10 boolean & drawn shape nodes via PATCH /api/studio/projects/<id>/
        self.client_a.post(
            "/api/auth/register/",
            {"username": "m10_drawer", "email": "m10@example.com", "password": "Vmaker!Pass2026"},
            content_type="application/json",
        )
        p = self.client_a.post("/api/studio/projects/", {"title": "M10 Shapes", "scenes": []}, content_type="application/json")
        pid = p.json()["id"]
        doc = {
            "version": 1,
            "nodes": [
                {
                    "id": "bool_sub_1",
                    "type": "path",
                    "name": "Subtract (Rect)",
                    "x": 100,
                    "y": 100,
                    "width": 200,
                    "height": 200,
                    "pathData": "M 0 0 L 200 0 L 200 200 L 0 200 Z M 50 50 L 50 150 L 150 150 L 150 50 Z",
                    "fill": "#3b82f6",
                    "fillRule": "evenodd",
                    "closed": True,
                }
            ],
        }
        res = self.client_a.patch(f"/api/studio/projects/{pid}/", {"canvas_document": doc}, content_type="application/json")
        self.assertEqual(res.status_code, 200)
        saved_node = res.json()["canvas_document"]["nodes"][0]
        self.assertEqual(saved_node["fillRule"], "evenodd")
        self.assertEqual(saved_node["name"], "Subtract (Rect)")

    def test_free_internet_character_picture_generator_and_templates(self):
        from unittest.mock import patch

        # 1. Starter templates API returns graphic_design blueprints
        tpl_resp = self.anon.get("/api/platform/templates/yt_thumbnail/")
        self.assertEqual(tpl_resp.status_code, 200)
        tpl = tpl_resp.json()
        self.assertEqual(tpl["studio"], "graphic_design")
        self.assertGreaterEqual(len(tpl["canvas_document"]["nodes"]), 5)

        missing_tpl = self.anon.get("/api/platform/templates/nonexistent_tpl/")
        self.assertEqual(missing_tpl.status_code, 404)

        # 2. Free Character Generator (DiceBear SVG + XSS sanitization)
        fake_svg = b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><script>alert(1)</script><circle cx="50" cy="50" r="40" fill="#3b82f6"/></svg>'
        with patch("apps.assets.free_media._http_fetch", return_value=(fake_svg, "image/svg+xml")):
            c_res = self.anon.post(
                "/api/assets/generate-character/",
                {"style": "adventurer", "seed": "Meena"},
                content_type="application/json",
            )
        self.assertEqual(c_res.status_code, 201)
        c_data = c_res.json()
        self.assertEqual(c_data["kind"], "character")
        self.assertIn("<svg", c_data["svg_text"])
        self.assertNotIn("<script>", c_data["svg_text"])

        # 3. Free AI Picture Generator (Pollinations.ai)
        fake_png = b"\x89PNG\r\n\x1a\n" + (b"\x00" * 300)
        with patch("apps.assets.free_media._http_fetch", return_value=(fake_png, "image/png")):
            p_res = self.anon.post(
                "/api/assets/generate-picture/",
                {"prompt": "cute cartoon cat", "style": "cartoon_2d", "kind": "character"},
                content_type="application/json",
            )
        self.assertEqual(p_res.status_code, 201)
        self.assertIn("image_url", p_res.json())

        # 4. Free Stock Search (Wikimedia Commons)
        fake_wiki = b'{"query":{"pages":{"1":{"title":"File:Cartoon_Cat.png","imageinfo":[{"url":"https://upload.wikimedia.org/a.png","thumburl":"https://upload.wikimedia.org/t.png","mime":"image/png","width":640,"height":480,"extmetadata":{"LicenseShortName":{"value":"CC0"}}}]}}}}'
        with patch("apps.assets.free_media._http_fetch", return_value=(fake_wiki, "application/json")):
            s_res = self.anon.get("/api/assets/free-stock/?q=cat")
        self.assertEqual(s_res.status_code, 200)
        self.assertEqual(s_res.json()["count"], 1)
        self.assertEqual(s_res.json()["results"][0]["license"], "CC0")

        # 5. Import URL SSRF allowlist protection
        bad_url = self.anon.post(
            "/api/assets/import-url/",
            {"url": "http://169.254.169.254/latest/meta-data/", "name": "ssrf"},
            content_type="application/json",
        )
        self.assertEqual(bad_url.status_code, 400)

        with patch("apps.assets.free_media._http_fetch", return_value=(fake_png, "image/png")):
            ok_url = self.anon.post(
                "/api/assets/import-url/",
                {"url": "https://upload.wikimedia.org/wikipedia/commons/test.png", "name": "Wiki Tree"},
                content_type="application/json",
            )
        self.assertEqual(ok_url.status_code, 201)

        # 6. /canvas/ exposes Free Generator & Templates modal controls
        canvas_html = self.anon.get("/canvas/").content.decode("utf-8")
        for marker in ("btnOpenMediaModal", "btnOpenTemplatesModal", "btnGenCharGo", "btnGenAiGo", "btnStockSearchGo", "canvasTemplatesGrid"):
            self.assertIn(marker, canvas_html)

    def test_m11_text_and_typography_engine(self):
        from django.conf import settings

        # 1. /canvas/ loads TypographyEngine, Bangla/Latin Google Fonts, Text Tool & Typography Inspector controls
        html = self.anon.get("/canvas/").content.decode("utf-8")
        for marker in (
            "typography_engine.js",
            "Noto+Sans+Bengali",
            'data-tool="text"',
            "btnAddBanglaText",
            "objFontFamily",
            "objFontSize",
            "objFontWeight",
            "objLineHeight",
            "objLetterSpacing",
            "btnAlignCenter",
            "btnTextItalic",
            "btnTextUnderline",
            "btnTextShadow",
            "btnUploadFont",
            "objTextStroke",
        ):
            self.assertIn(marker, html)

        # 2. TypographyEngine JS exports Bangla/Latin catalog, word-wrap layout, Canvas renderer, SVG <tspan> export & font loader
        typo_js = (Path(settings.BASE_DIR) / "static" / "js" / "typography_engine.js").read_text(encoding="utf-8")
        for sym in (
            "FONT_CATALOG",
            "Noto Sans Bengali",
            "Hind Siliguri",
            "layoutTextLines",
            "renderTextNode",
            "textNodeToSvg",
            "<tspan",
            "loadGoogleFont",
            "loadCustomFontFile",
            "TypographyEngine",
        ):
            self.assertIn(sym, typo_js)

        # 3. Persisting rich Bangla + Latin typography node via PATCH /api/studio/projects/<id>/
        self.client_a.post(
            "/api/auth/register/",
            {"username": "m11_typo", "email": "m11@example.com", "password": "Vmaker!Pass2026"},
            content_type="application/json",
        )
        p = self.client_a.post("/api/studio/projects/", {"title": "M11 Bangla Poster", "scenes": []}, content_type="application/json")
        pid = p.json()["id"]
        doc = {
            "version": 1,
            "nodes": [
                {
                    "id": "txt_bn_1",
                    "type": "text",
                    "name": "বাংলা শিরোনাম",
                    "x": 120,
                    "y": 180,
                    "width": 640,
                    "height": 140,
                    "text": "নতুন কার্টুন গল্প\nBangla & Latin Typography",
                    "fontFamily": "Noto Sans Bengali",
                    "fontSize": 54,
                    "fontWeight": 700,
                    "fontStyle": "normal",
                    "textAlign": "center",
                    "lineHeight": 1.35,
                    "letterSpacing": 1,
                    "textStroke": "#0f172a",
                    "textStrokeWidth": 3,
                    "shadowBlur": 12,
                }
            ],
        }
        res = self.client_a.patch(f"/api/studio/projects/{pid}/", {"canvas_document": doc}, content_type="application/json")
        self.assertEqual(res.status_code, 200)
        saved = res.json()["canvas_document"]["nodes"][0]
        self.assertEqual(saved["fontFamily"], "Noto Sans Bengali")
        self.assertEqual(saved["textAlign"], "center")
        self.assertEqual(saved["textStrokeWidth"], 3)
        self.assertIn("নতুন কার্টুন গল্প", saved["text"])

    def test_m12_color_gradient_style_system_and_brandkit_sync(self):
        from django.conf import settings

        # 1. /canvas/ loads StyleSystemEngine and M12 gradient/swatch/BrandKit controls
        html = self.anon.get("/canvas/").content.decode("utf-8")
        for marker in (
            "style_system_engine.js",
            "objFillType",
            "objGradColor1",
            "objGradColor2",
            "objGradAngle",
            "objStrokeDash",
            "objBlendMode",
            "btnLayerShadow",
            "paletteSelect",
            "swatchesGrid",
            "btnSyncBrandKit",
        ):
            self.assertIn(marker, html)

        # 2. StyleSystemEngine exports swatches, gradient resolvers, SVG <linearGradient>/<radialGradient> & BrandKit sync
        st_js = (Path(settings.BASE_DIR) / "static" / "js" / "style_system_engine.js").read_text(encoding="utf-8")
        for sym in (
            "SWATCH_PALETTES",
            "GRADIENT_PRESETS",
            "resolveFillStyle",
            "applyStrokeStyle",
            "applyShadowStyle",
            "buildGradientDefSvg",
            "fetchBrandKit",
            "saveBrandKit",
            "StyleSystemEngine",
        ):
            self.assertIn(sym, st_js)

        # 3. VectorGraphicsEngine exports <defs> for SVG gradients
        vg_js = (Path(settings.BASE_DIR) / "static" / "js" / "vector_graphics_engine.js").read_text(encoding="utf-8")
        self.assertIn("<defs>", vg_js)
        self.assertIn("buildGradientDefSvg", vg_js)

        # 4. BrandKit live sync + persisting gradient/dashed/shadow node in PostgreSQL
        self.client_a.post(
            "/api/auth/register/",
            {"username": "m12_styler", "email": "m12@example.com", "password": "Vmaker!Pass2026"},
            content_type="application/json",
        )
        bk_save = self.client_a.post(
            "/api/brand-kit/",
            {"primary_color": "#0072B2", "secondary_color": "#E69F00"},
            content_type="application/json",
        )
        self.assertEqual(bk_save.status_code, 200)
        self.assertEqual(bk_save.json()["primary_color"], "#0072B2")
        self.assertEqual(self.client_a.get("/api/brand-kit/").json()["secondary_color"], "#E69F00")

        p = self.client_a.post("/api/studio/projects/", {"title": "M12 Gradient Card", "scenes": []}, content_type="application/json")
        pid = p.json()["id"]
        doc = {
            "version": 1,
            "nodes": [
                {
                    "id": "grad_rect_1",
                    "type": "rect",
                    "name": "Hero Gradient",
                    "x": 80,
                    "y": 80,
                    "width": 500,
                    "height": 300,
                    "fillType": "linear",
                    "gradient": {"type": "linear", "angle": 135, "stops": [{"offset": 0, "color": "#0072B2"}, {"offset": 1, "color": "#E69F00"}]},
                    "strokeDash": "dashed",
                    "blendMode": "multiply",
                    "shadowBlur": 18,
                }
            ],
        }
        res = self.client_a.patch(f"/api/studio/projects/{pid}/", {"canvas_document": doc}, content_type="application/json")
        self.assertEqual(res.status_code, 200)
        saved = res.json()["canvas_document"]["nodes"][0]
        self.assertEqual(saved["fillType"], "linear")
        self.assertEqual(saved["strokeDash"], "dashed")
        self.assertEqual(saved["blendMode"], "multiply")

    def test_m13_selection_transform_and_alignment_tools(self):
        from django.conf import settings

        # 1. /canvas/ loads TransformAlignmentEngine & all transform/align/guides controls
        html = self.anon.get("/canvas/").content.decode("utf-8")
        for marker in (
            "transform_alignment_engine.js",
            "objRotation",
            "btnFlipH",
            "btnFlipV",
            "btnAlignL",
            "btnAlignCH",
            "btnAlignR",
            "btnAlignT",
            "btnAlignCV",
            "btnAlignB",
            "btnDistH",
            "btnDistV",
            "btnToggleGuides",
        ):
            self.assertIn(marker, html)

        # 2. TransformAlignmentEngine exports handles, marquee, smart guides, align, distribute & flip
        ta_js = (Path(settings.BASE_DIR) / "static" / "js" / "transform_alignment_engine.js").read_text(encoding="utf-8")
        for sym in (
            "class TransformAlignmentEngine",
            "hitTestHandle",
            "computeSmartGuides",
            "alignNodes",
            "distributeNodes",
            "flipNodes",
            "TransformAlignmentEngine",
        ):
            self.assertIn(sym, ta_js)

        # 3. Persisting rotated & flipped node in PostgreSQL via PATCH /api/studio/projects/<id>/
        self.client_a.post(
            "/api/auth/register/",
            {"username": "m13_aligner", "email": "m13@example.com", "password": "Vmaker!Pass2026"},
            content_type="application/json",
        )
        p = self.client_a.post("/api/studio/projects/", {"title": "M13 Rotated Layout", "scenes": []}, content_type="application/json")
        pid = p.json()["id"]
        doc = {
            "version": 1,
            "nodes": [
                {"id": "rot_1", "type": "rect", "name": "Rotated Card", "x": 300, "y": 240, "width": 320, "height": 180, "rotation": 45, "flipX": True, "flipY": False}
            ],
        }
        res = self.client_a.patch(f"/api/studio/projects/{pid}/", {"canvas_document": doc}, content_type="application/json")
        self.assertEqual(res.status_code, 200)
        saved = res.json()["canvas_document"]["nodes"][0]
        self.assertEqual(saved["rotation"], 45)
        self.assertTrue(saved["flipX"])

    def test_m14_undo_redo_and_history_engine(self):
        from django.conf import settings

        # 1. /canvas/ loads HistoryEngine and Undo/Redo/History Timeline UI controls
        html = self.anon.get("/canvas/").content.decode("utf-8")
        for marker in ("history_engine.js", "btnUndo", "btnRedo", "historyList", "historyCountBadge"):
            self.assertIn(marker, html)

        # 2. HistoryEngine JS exports 100-step history stack, coalescing, undo/redo/jumpTo & shortcuts
        hist_js = (Path(settings.BASE_DIR) / "static" / "js" / "history_engine.js").read_text(encoding="utf-8")
        for sym in (
            "class HistoryEngine",
            "canUndo",
            "canRedo",
            "record",
            "undo",
            "redo",
            "jumpTo",
            "getEntries",
            "coalesceMs",
            "HistoryEngine",
        ):
            self.assertIn(sym, hist_js)

        # 3. Backend ProjectVersion snapshot + restore integrates with canvas_document history
        self.client_a.post(
            "/api/auth/register/",
            {"username": "m14_historian", "email": "m14@example.com", "password": "Vmaker!Pass2026"},
            content_type="application/json",
        )
        p = self.client_a.post("/api/studio/projects/", {"title": "M14 History Project", "scenes": []}, content_type="application/json")
        pid = p.json()["id"]
        v1 = self.client_a.post(f"/api/studio/projects/{pid}/versions/", {"label": "Checkpoint 1"}, content_type="application/json")
        self.assertEqual(v1.status_code, 201)
        vid = v1.json()["id"]
        restored = self.client_a.post(f"/api/studio/projects/{pid}/versions/{vid}/restore/")
        self.assertEqual(restored.status_code, 200)

    def test_m15_clipboard_and_object_duplication(self):
        from django.conf import settings

        # 1. /canvas/ loads ClipboardEngine and Copy/Cut/Paste/Duplicate controls
        html = self.anon.get("/canvas/").content.decode("utf-8")
        for marker in ("clipboard_engine.js", "btnCopy", "btnCut", "btnPaste", "btnDuplicate"):
            self.assertIn(marker, html)

        # 2. ClipboardEngine JS exports cross-studio clipboard key, recursive rekey, copy/cut/paste/pasteInPlace/duplicate
        cb_js = (Path(settings.BASE_DIR) / "static" / "js" / "clipboard_engine.js").read_text(encoding="utf-8")
        for sym in (
            "vmaker_platform_clipboard_v1",
            "_rekeyNode",
            "class ClipboardEngine",
            "copy(",
            "cut(",
            "paste(",
            "pasteInPlace(",
            "duplicate(",
            "hasData(",
            "ClipboardEngine",
        ):
            self.assertIn(sym, cb_js)

        # 3. Persisting duplicated nested group nodes via PATCH /api/studio/projects/<id>/
        self.client_a.post(
            "/api/auth/register/",
            {"username": "m15_copier", "email": "m15@example.com", "password": "Vmaker!Pass2026"},
            content_type="application/json",
        )
        p = self.client_a.post("/api/studio/projects/", {"title": "M15 Clipboard Doc", "scenes": []}, content_type="application/json")
        pid = p.json()["id"]
        doc = {
            "version": 1,
            "nodes": [
                {"id": "r1", "type": "rect", "name": "Card", "x": 100, "y": 100, "width": 200, "height": 120},
                {"id": "r1_cp", "type": "rect", "name": "Card Copy", "x": 124, "y": 124, "width": 200, "height": 120},
            ],
        }
        res = self.client_a.patch(f"/api/studio/projects/{pid}/", {"canvas_document": doc}, content_type="application/json")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.json()["canvas_document"]["nodes"]), 2)
        self.assertEqual(res.json()["canvas_document"]["nodes"][1]["name"], "Card Copy")

    def test_m16_import_and_export_engine(self):
        from django.conf import settings

        # 1. /canvas/ loads ImportExportEngine and all export/import modal controls
        html = self.anon.get("/canvas/").content.decode("utf-8")
        for marker in (
            "import_export_engine.js",
            "btnOpenExportModal",
            "exportImportModal",
            "expPngScale",
            "expPngTransparent",
            "btnDoExportPng",
            "btnDoExportJpg",
            "btnDoExportSvg",
            "btnDoExportPdf",
            "btnDoExportLottie",
            "btnDoExportJson",
            "btnDoImportJson",
            "btnDoImportImg",
        ):
            self.assertIn(marker, html)

        # 2. ImportExportEngine JS exports PNG, JPEG, SVG, PDF 1.4, Lottie 5.10, Document JSON & Image import
        ie_js = (Path(settings.BASE_DIR) / "static" / "js" / "import_export_engine.js").read_text(encoding="utf-8")
        for sym in (
            "renderOffscreenCanvas",
            "exportPNG",
            "exportJPEG",
            "exportSVG",
            "buildPdfFromJpegBytes",
            "%PDF-1.4",
            "exportPDF",
            "exportLottieJSON",
            "5.10.2",
            "exportDocumentJSON",
            "importDocumentJSON",
            "importImageFile",
            "ImportExportEngine",
        ):
            self.assertIn(sym, ie_js)

    def test_m17_scientific_illustration_workspace(self):
        from django.conf import settings

        # 1. /scientific/ route loads Scientific Illustration Studio in BioRender Mode
        resp = self.anon.get("/scientific/")
        self.assertEqual(resp.status_code, 200)
        html = resp.content.decode("utf-8")
        for marker in (
            "Scientific Illustration Studio",
            "scientific_workspace.js",
            "scientificPanel",
            "btnSciPanelLabel",
            "btnSciScaleBar",
            "btnSciFigureGrid",
            "sciStampsGrid",
            "Nature 1-Col",
            "Cell Full Page",
            "Graphical Abstract",
        ):
            self.assertIn(marker, html)

        # 2. ScientificWorkspace JS exports journal presets, bio stamps, panel labels, scale bar & figure grid
        sci_js = (Path(settings.BASE_DIR) / "static" / "js" / "scientific_workspace.js").read_text(encoding="utf-8")
        for sym in (
            "JOURNAL_PRESETS",
            "BIO_STAMPS",
            "eukaryotic_cell",
            "mitochondrion",
            "dna_helix",
            "antibody_igg",
            "addPanelLabel",
            "addScaleBar",
            "addFigureGrid",
            "insertBioStamp",
            "ScientificWorkspace",
        ):
            self.assertIn(sym, sci_js)

        # 3. /api/platform/shell/ activates scientific_illustration -> /scientific/
        studios = self.anon.get("/api/platform/shell/").json()["studios"]
        sci = next(s for s in studios if s["id"] == "scientific_illustration")
        self.assertEqual(sci["status"], "active")
        self.assertEqual(sci["url"], "/scientific/")

    def test_m18_biological_asset_library_and_bioalpha_integration(self):
        from django.conf import settings

        # 1. /scientific/ loads M18 BioAssetLibrary, searchable UI, and Machado 2009 SVG colorblind filters
        html = self.anon.get("/scientific/").content.decode("utf-8")
        for marker in (
            "bio_asset_library.js",
            "bioSearchInput",
            "bioCategorySelect",
            "bioIconsGrid",
            "colorblindSelect",
            "btnCheckColorConflicts",
            "cb-deuteranopia",
            "cb-protanopia",
            "cb-tritanopia",
            "feColorMatrix",
        ):
            self.assertIn(marker, html)

        # 2. BioAssetLibrary exports 20+ biological icons, favorites, colorblind ΔE conflict check, SVG recolor & outline
        bio_js = (Path(settings.BASE_DIR) / "static" / "js" / "bio_asset_library.js").read_text(encoding="utf-8")
        for sym in (
            "BIO_CATEGORIES",
            "BIO_ICONS",
            "bacteriophage",
            "coronavirus",
            "chloroplast",
            "petri_dish",
            "well_plate",
            "searchIcons",
            "toggleFavorite",
            "simulateColorBlindness",
            "detectColorConflicts",
            "svgPalette",
            "recolorSVG",
            "outlineSVG",
            "BioAssetLibrary",
        ):
            self.assertIn(sym, bio_js)

    def test_m19_cell_and_molecular_illustration(self):
        from django.conf import settings

        # 1. /scientific/ loads CellMolecularEngine and M19 builder controls
        html = self.anon.get("/scientific/").content.decode("utf-8")
        for marker in (
            "cell_molecular_engine.js",
            "btnBuildBilayer",
            "btnBuildCellCross",
            "inDnaSeq",
            "btnBuildDnaSeq",
            "selProteinPreset",
            "btnBuildProteinTopo",
        ):
            self.assertIn(marker, html)

        # 2. CellMolecularEngine exports bilayer, DNA helix, BioAlpha protein topology & cell cross-section builders
        cm_js = (Path(settings.BASE_DIR) / "static" / "js" / "cell_molecular_engine.js").read_text(encoding="utf-8")
        for sym in (
            "BASE_COLORS",
            "PROTEIN_PRESETS",
            "parseSecondaryStructure",
            "buildLipidBilayer",
            "buildNucleicAcidHelix",
            "buildProteinTopology",
            "buildCellCrossSection",
            "CellMolecularEngine",
        ):
            self.assertIn(sym, cm_js)

    def test_m20_organ_tissue_and_anatomy_illustration(self):
        from django.conf import settings

        # 1. /scientific/ loads OrganAnatomyEngine and M20 organ/tissue controls
        html = self.anon.get("/scientific/").content.decode("utf-8")
        for marker in ("organ_anatomy_engine.js", "selAnatomyItem", "btnInsertAnatomy", "M20 Organ"):
            self.assertIn(marker, html)

        # 2. OrganAnatomyEngine exports 8 layered organs & tissues
        oa_js = (Path(settings.BASE_DIR) / "static" / "js" / "organ_anatomy_engine.js").read_text(encoding="utf-8")
        for sym in (
            "ANATOMY_LIBRARY",
            "human_heart",
            "human_brain",
            "human_lungs",
            "human_kidney",
            "human_liver",
            "epithelial_tissue",
            "blood_vessel",
            "motor_neuron",
            "insertAnatomy",
            "OrganAnatomyEngine",
        ):
            self.assertIn(sym, oa_js)

    def test_m21_scientific_diagram_connector_engine(self):
        from django.conf import settings

        # 1. /diagram/ route loads Diagram Studio with Smart Pathway Connector UI
        resp = self.anon.get("/diagram/")
        self.assertEqual(resp.status_code, 200)
        html = resp.content.decode("utf-8")
        for marker in (
            "Diagram Studio",
            "diagram_connector_engine.js",
            "connectorPanel",
            "selConnKind",
            "selConnRoute",
            "btnConnectSelected",
        ):
            self.assertIn(marker, html)

        # 2. DiagramConnectorEngine exports BioAlpha-adapted routing, binding & pathway endpoints
        dc_js = (Path(settings.BASE_DIR) / "static" / "js" / "diagram_connector_engine.js").read_text(encoding="utf-8")
        for sym in (
            "CONNECTOR_KINDS",
            "activation",
            "inhibition",
            "binding",
            "bidirectional",
            "catalysis",
            "sideToward",
            "sidePoint",
            "attachPoint",
            "routeElbow",
            "connectNodes",
            "rerouteAll",
            "DiagramConnectorEngine",
        ):
            self.assertIn(sym, dc_js)

        # 3. /api/platform/shell/ activates diagram_studio -> /diagram/
        studios = self.anon.get("/api/platform/shell/").json()["studios"]
        diag = next(s for s in studios if s["id"] == "diagram_studio")
        self.assertEqual(diag["status"], "active")
        self.assertEqual(diag["url"], "/diagram/")

    def test_m22_scientific_labels_and_annotations(self):
        from django.conf import settings

        # 1. /scientific/ loads ScientificAnnotationsEngine & M22 annotation controls
        html = self.anon.get("/scientific/").content.decode("utf-8")
        for marker in (
            "scientific_annotations.js",
            "inSciFormula",
            "btnAddCallout",
            "btnAddFormula",
            "btnAddStatBracket",
            "sciSymbolsBar",
        ):
            self.assertIn(marker, html)

        # 2. ScientificAnnotationsEngine exports BioAlpha-adapted toScript, LaTeX formatter, callouts & stat brackets
        sa_js = (Path(settings.BASE_DIR) / "static" / "js" / "scientific_annotations.js").read_text(encoding="utf-8")
        for sym in (
            "SCIENTIFIC_SYMBOLS",
            "toScript",
            "formatScientificFormula",
            "addCalloutAnnotation",
            "addFormulaLabel",
            "addSignificanceBracket",
            "addCustomScaleBar",
            "ScientificAnnotationsEngine",
        ):
            self.assertIn(sym, sa_js)

    def test_m23_scientific_templates_and_figure_layouts(self):
        from django.conf import settings

        # 1. All 5 scientific templates are served via /api/platform/templates/<id>/
        for tid in (
            "sci_signaling_pathway",
            "sci_crispr_editing",
            "sci_elisa_protocol",
            "sci_prisma_flow",
            "sci_nature_multipanel",
        ):
            r = self.anon.get(f"/api/platform/templates/{tid}/")
            self.assertEqual(r.status_code, 200)
            data = r.json()
            self.assertEqual(data["studio"], "scientific_illustration")
            self.assertGreaterEqual(len(data["canvas_document"]["nodes"]), 5)

        # 2. /scientific/ loads ScientificTemplatesEngine & layout/template selectors
        html = self.anon.get("/scientific/").content.decode("utf-8")
        for marker in ("scientific_templates.js", "selSciLayout", "btnApplySciLayout", "selSciTemplate", "btnLoadSciTemplate"):
            self.assertIn(marker, html)

        # 3. ScientificTemplatesEngine exports Nature/Cell/Elsevier multi-panel layouts & legend builder
        st_js = (Path(settings.BASE_DIR) / "static" / "js" / "scientific_templates.js").read_text(encoding="utf-8")
        for sym in (
            "JOURNAL_LAYOUTS",
            "nature_2panel_h",
            "nature_3panel_asym",
            "cell_4panel_grid",
            "elsevier_6panel",
            "applyJournalLayout",
            "addFigureLegend",
            "ScientificTemplatesEngine",
        ):
            self.assertIn(sym, st_js)

    def test_m24_scientific_figure_export_and_publication_tools(self):
        from django.conf import settings

        # 1. /scientific/ loads PublicationExportEngine & M24 300/600 DPI PNG, TIFF & Pre-Flight controls
        html = self.anon.get("/scientific/").content.decode("utf-8")
        for marker in (
            "publication_export_engine.js",
            "pubDpiSelect",
            "pubAuthor",
            "btnPubPng",
            "btnPubTiff",
            "btnPubPreflight",
            "pubPreflightReport",
        ):
            self.assertIn(marker, html)

        # 2. PublicationExportEngine exports CRC32 PNG pHYs/tEXt metadata, TIFF encoder & Pre-Flight audit
        pub_js = (Path(settings.BASE_DIR) / "static" / "js" / "publication_export_engine.js").read_text(encoding="utf-8")
        for sym in (
            "crc32",
            "buildPhysChunk",
            "buildTextChunk",
            "injectPngPublicationMetadata",
            "encodeRgbaToTiff",
            "exportPublicationPNG",
            "exportPublicationTIFF",
            "runPreflightCheck",
            "PublicationExportEngine",
        ):
            self.assertIn(sym, pub_js)

    def test_m25_character_creation_engine(self):
        from django.conf import settings

        # 1. /characters/ route loads Character Creation Studio with Modular Puppet Builder UI
        resp = self.anon.get("/characters/")
        self.assertEqual(resp.status_code, 200)
        html = resp.content.decode("utf-8")
        for marker in (
            "Character Creation Studio",
            "M25 Puppet Builder",
            "character_puppet_engine.js",
            "characterPanel",
            "selPuppetPreset",
            "pupSkin",
            "pupHair",
            "pupOutfit",
            "pupExpr",
            "pupAcc",
            "btnBuildPuppet",
            "btnSavePuppetLib",
        ):
            self.assertIn(marker, html)

        # 2. CharacterPuppetEngine exports modular puppet builder, rig pivots, presets & Asset Library save
        cp_js = (Path(settings.BASE_DIR) / "static" / "js" / "character_puppet_engine.js").read_text(encoding="utf-8")
        for sym in (
            "SKIN_TONES",
            "HAIR_STYLES",
            "OUTFIT_STYLES",
            "EXPRESSIONS",
            "ACCESSORIES",
            "PUPPET_PRESETS",
            "vmaker-puppet-v1",
            "buildVectorPuppet",
            "savePuppetToAssetLibrary",
            "CharacterPuppetEngine",
        ):
            self.assertIn(sym, cp_js)

        # 3. /api/platform/shell/ links character_animation -> /characters/
        studios = self.anon.get("/api/platform/shell/").json()["studios"]
        ch = next(s for s in studios if s["id"] == "character_animation")
        self.assertEqual(ch["status"], "active")
        self.assertEqual(ch["url"], "/characters/")

    def test_m26_character_customization(self):
        from django.conf import settings

        # 1. /characters/ exposes M26 live customization controls (hair/pants colors, randomizer, custom cast presets)
        html = self.anon.get("/characters/").content.decode("utf-8")
        for marker in ("pupHairColor", "pupPantsColor", "btnRandomPuppet", "btnSaveCustomPreset", "customPresetsList"):
            self.assertIn(marker, html)

        # 2. CharacterPuppetEngine exports updatePuppetInPlace, randomizeSpec, saveCustomPreset & loadCustomPresets
        cp_js = (Path(settings.BASE_DIR) / "static" / "js" / "character_puppet_engine.js").read_text(encoding="utf-8")
        for sym in (
            "updatePuppetInPlace",
            "randomizeSpec",
            "loadCustomPresets",
            "saveCustomPreset",
            "vmaker_custom_puppets_v1",
        ):
            self.assertIn(sym, cp_js)
