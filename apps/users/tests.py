from django.test import TestCase, Client
from apps.projects.models import Project
from apps.renderer.models import RenderJob
from apps.users.models import UserSubscription


class ProductionSaaSSecurityTests(TestCase):
    def setUp(self):
        self.client_a = Client()
        self.client_b = Client()

    def test_healthz_endpoint(self):
        resp = self.client_a.get("/healthz/")
        self.assertIn(resp.status_code, (200, 503))
        data = resp.json()
        self.assertEqual(data["checks"]["database"], "ok")

    def test_auth_quota_and_cross_user_isolation(self):
        # 1. Register User A & User B
        r_a = self.client_a.post(
            "/api/auth/register/",
            {"username": "alice_bn", "email": "a@example.com", "password": "password123"},
            content_type="application/json",
        )
        self.assertEqual(r_a.status_code, 201)
        self.assertEqual(r_a.json()["subscription"]["remaining_renders"], 3)

        r_b = self.client_b.post(
            "/api/auth/register/",
            {"username": "bob_bn", "email": "b@example.com", "password": "password123"},
            content_type="application/json",
        )
        self.assertEqual(r_b.status_code, 201)

        # 2. User A saves a private project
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

        # 3. User B CANNOT see User A's project in list, detail, overwrite, or delete
        list_b = self.client_b.get("/api/studio/projects/").json()
        self.assertEqual(len(list_b), 0)

        self.assertEqual(self.client_b.get(f"/api/studio/projects/{pid}/").status_code, 403)
        self.assertEqual(self.client_b.delete(f"/api/studio/projects/{pid}/").status_code, 403)

        # 4. User B CANNOT poll User A's RenderJob
        proj = Project.objects.get(id=pid)
        job = RenderJob.objects.create(project=proj, status="QUEUED", progress=0)
        self.assertEqual(self.client_a.get(f"/api/render-jobs/{job.id}/").status_code, 200)
        self.assertEqual(self.client_b.get(f"/api/render-jobs/{job.id}/").status_code, 403)

        # 5. Exhaust User A's Free quota -> 402 QUOTA_EXCEEDED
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

        # 6. Upgrade User A to Creator -> 30 renders, no watermark
        up = self.client_a.post(
            "/api/billing/upgrade/",
            {"plan": "creator"},
            content_type="application/json",
        )
        self.assertEqual(up.status_code, 200)
        self.assertEqual(up.json()["subscription"]["remaining_renders"], 30)
        self.assertFalse(up.json()["subscription"]["has_watermark"])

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

    def test_sslcommerz_checkout_and_billing_history(self):
        self.client_a.post(
            "/api/auth/register/",
            {"username": "pay_user", "email": "pay@example.com", "password": "password123"},
            content_type="application/json",
        )
        # 1. Start checkout for Creator plan (৳790)
        chk = self.client_a.post(
            "/api/billing/checkout/",
            {"plan": "creator"},
            content_type="application/json",
        )
        self.assertEqual(chk.status_code, 201)
        data = chk.json()
        self.assertEqual(data["amount_bdt"], 790)
        self.assertTrue(data["tran_id"].startswith("VMK-"))

        # 2. Fake IPN callback without valid SSLCommerz val_id MUST be rejected (400)
        ipn = self.client_a.post(
            "/api/billing/sslcommerz/ipn/",
            {"tran_id": data["tran_id"], "val_id": "FAKE_VAL_123"},
            content_type="application/json",
        )
        self.assertEqual(ipn.status_code, 400)

        # 3. Billing history lists the pending invoice
        hist = self.client_a.get("/api/billing/history/")
        self.assertEqual(hist.status_code, 200)
        self.assertEqual(len(hist.json()), 1)
        self.assertEqual(hist.json()[0]["tran_id"], data["tran_id"])
