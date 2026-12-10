import uuid
from django.core.validators import validate_email
from django.core.mail import send_mail
from django.conf import settings
from django.utils import timezone
from django.utils.http import urlsafe_base64_encode, urlsafe_base64_decode
from django.utils.encoding import force_bytes, force_str
from django.shortcuts import redirect
from django.contrib.auth import authenticate, login, logout, update_session_auth_hash
from django.contrib.auth.models import User
from django.contrib.auth.tokens import default_token_generator
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.middleware.csrf import get_token
from rest_framework.authentication import SessionAuthentication
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status

from .models import (
    PLAN_CONFIG,
    PaymentTransaction,
    Workspace,
    WorkspaceMember,
    BrandKit,
    AuditLog,
    get_or_create_subscription,
)
from .billing import initiate_sslcommerz_session, validate_sslcommerz_payment


class CsrfExemptSessionAuthentication(SessionAuthentication):
    def enforce_csrf(self, request):
        return


class RegisterAPIView(APIView):
    authentication_classes = [CsrfExemptSessionAuthentication]
    throttle_scope = "auth"

    def post(self, request):
        username = (request.data.get("username") or "").strip()
        email = (request.data.get("email") or "").strip()
        password = request.data.get("password") or ""

        if not username or len(password) < 8:
            return Response(
                {"error": "ইউজারনেম এবং কমপক্ষে ৮ অক্ষরের শক্তিশালী পাসওয়ার্ড প্রয়োজন।"},
                status=status.HTTP_400_BAD_REQUEST
            )
        try:
            validate_password(password)
        except DjangoValidationError as exc:
            return Response(
                {"error": " ".join(exc.messages)},
                status=status.HTTP_400_BAD_REQUEST
            )

        if User.objects.filter(username=username).exists():
            return Response(
                {"error": "এই ইউজারনেমটি ইতিমধ্যেই নেওয়া হয়েছে।"},
                status=status.HTTP_400_BAD_REQUEST
            )

        user = User.objects.create_user(username=username, email=email, password=password)
        sub = get_or_create_subscription(user)
        login(request, user)

        return Response(
            {
                "id": user.id,
                "username": user.username,
                "email": user.email,
                "subscription": sub.to_dict(),
            },
            status=status.HTTP_201_CREATED
        )


class LoginAPIView(APIView):
    authentication_classes = [CsrfExemptSessionAuthentication]
    throttle_scope = "auth"

    def post(self, request):
        username = (request.data.get("username") or "").strip()
        password = request.data.get("password") or ""

        user = authenticate(request, username=username, password=password)
        if not user:
            return Response(
                {"error": "ভুল ইউজারনেম বা পাসওয়ার্ড।"},
                status=status.HTTP_401_UNAUTHORIZED
            )

        login(request, user)
        sub = get_or_create_subscription(user)
        return Response(
            {
                "id": user.id,
                "username": user.username,
                "email": user.email,
                "subscription": sub.to_dict(),
            },
            status=status.HTTP_200_OK
        )


class LogoutAPIView(APIView):
    authentication_classes = [CsrfExemptSessionAuthentication]

    def post(self, request):
        logout(request)
        return Response({"ok": True}, status=status.HTTP_200_OK)


class CurrentUserAPIView(APIView):
    authentication_classes = [CsrfExemptSessionAuthentication]

    def get(self, request):
        if not request.user.is_authenticated:
            return Response({"authenticated": False, "plans": PLAN_CONFIG}, status=status.HTTP_200_OK)
        sub = get_or_create_subscription(request.user)
        return Response(
            {
                "authenticated": True,
                "id": request.user.id,
                "username": request.user.username,
                "email": request.user.email,
                "first_name": request.user.first_name,
                "last_name": request.user.last_name,
                "is_staff": bool(request.user.is_staff or request.user.is_superuser),
                "subscription": sub.to_dict(),
                "plans": PLAN_CONFIG,
            },
            status=status.HTTP_200_OK
        )


class CSRFTokenAPIView(APIView):
    """GET /api/auth/csrf/ -> ensures csrftoken cookie is set and returns token."""
    authentication_classes = []

    def get(self, request):
        token = get_token(request)
        return Response({"csrfToken": token}, status=status.HTTP_200_OK)


class ProfileUpdateAPIView(APIView):
    """PATCH /api/auth/profile/ -> update authenticated user's name and email."""
    authentication_classes = [CsrfExemptSessionAuthentication]

    def patch(self, request):
        if not request.user.is_authenticated:
            return Response({"error": "Authentication required."}, status=status.HTTP_401_UNAUTHORIZED)

        user = request.user
        changed = []
        if "first_name" in request.data:
            user.first_name = str(request.data.get("first_name") or "").strip()[:150]
            changed.append("first_name")
        if "last_name" in request.data:
            user.last_name = str(request.data.get("last_name") or "").strip()[:150]
            changed.append("last_name")
        if "email" in request.data:
            new_email = str(request.data.get("email") or "").strip().lower()
            if new_email:
                try:
                    validate_email(new_email)
                except DjangoValidationError:
                    return Response({"error": "Please enter a valid email address."}, status=status.HTTP_400_BAD_REQUEST)
                if User.objects.filter(email__iexact=new_email).exclude(pk=user.pk).exists():
                    return Response({"error": "This email is already in use by another account."}, status=status.HTTP_400_BAD_REQUEST)
            user.email = new_email
            changed.append("email")

        if changed:
            user.save(update_fields=changed)
            AuditLog.objects.create(actor=user, action="profile_updated", target=user.username, metadata={"fields": changed})

        return Response(
            {
                "ok": True,
                "user": {
                    "id": user.id,
                    "username": user.username,
                    "email": user.email,
                    "first_name": user.first_name,
                    "last_name": user.last_name,
                },
            },
            status=status.HTTP_200_OK,
        )


class ChangePasswordAPIView(APIView):
    """POST /api/auth/change-password/ -> verify current password & set validated new password."""
    authentication_classes = [CsrfExemptSessionAuthentication]
    throttle_scope = "auth"

    def post(self, request):
        if not request.user.is_authenticated:
            return Response({"error": "Authentication required."}, status=status.HTTP_401_UNAUTHORIZED)

        current_pw = request.data.get("current_password") or ""
        new_pw = request.data.get("new_password") or ""

        if not request.user.check_password(current_pw):
            return Response({"error": "Current password is incorrect."}, status=status.HTTP_400_BAD_REQUEST)
        if len(new_pw) < 8:
            return Response({"error": "New password must be at least 8 characters."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            validate_password(new_pw, user=request.user)
        except DjangoValidationError as exc:
            return Response({"error": " ".join(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)

        request.user.set_password(new_pw)
        request.user.save(update_fields=["password"])
        update_session_auth_hash(request, request.user)
        AuditLog.objects.create(actor=request.user, action="password_changed", target=request.user.username)
        return Response({"ok": True, "message": "Password updated successfully."}, status=status.HTTP_200_OK)


class PasswordResetRequestAPIView(APIView):
    """
    POST /api/auth/password-reset/request/
    Generates a cryptographic Django reset token and dispatches via configured email backend.
    Always returns 200 to prevent account enumeration.
    """
    authentication_classes = []
    throttle_scope = "auth"

    def post(self, request):
        email = (request.data.get("email") or "").strip().lower()
        if not email:
            return Response({"error": "Email is required."}, status=status.HTTP_400_BAD_REQUEST)

        user = User.objects.filter(email__iexact=email).first()
        if user:
            uid = urlsafe_base64_encode(force_bytes(user.pk))
            token = default_token_generator.make_token(user)
            base_url = getattr(settings, "PUBLIC_BASE_URL", "http://localhost").rstrip("/")
            reset_link = f"{base_url}/auth/?mode=reset&uid={uid}&token={token}"
            try:
                send_mail(
                    subject="StoryMotion Password Reset",
                    message=f"Reset your StoryMotion password using this link: {reset_link}",
                    from_email=getattr(settings, "DEFAULT_FROM_EMAIL", "noreply@vmaker.studio"),
                    recipient_list=[user.email],
                    fail_silently=True,
                )
            except Exception:
                pass
            AuditLog.objects.create(actor=user, action="password_reset_requested", target=user.username)

        return Response(
            {"ok": True, "message": "If an account exists for that email, a password reset link has been sent."},
            status=status.HTTP_200_OK,
        )


class PasswordResetConfirmAPIView(APIView):
    """POST /api/auth/password-reset/confirm/ -> validates uid + token and sets new password."""
    authentication_classes = []
    throttle_scope = "auth"

    def post(self, request):
        uid = (request.data.get("uid") or "").strip()
        token = (request.data.get("token") or "").strip()
        new_pw = request.data.get("new_password") or ""

        if not uid or not token or len(new_pw) < 8:
            return Response({"error": "Valid uid, token, and 8+ character new_password are required."}, status=status.HTTP_400_BAD_REQUEST)

        try:
            pk = force_str(urlsafe_base64_decode(uid))
            user = User.objects.get(pk=pk)
        except Exception:
            return Response({"error": "Invalid reset link."}, status=status.HTTP_400_BAD_REQUEST)

        if not default_token_generator.check_token(user, token):
            return Response({"error": "Reset token is invalid or expired."}, status=status.HTTP_400_BAD_REQUEST)

        try:
            validate_password(new_pw, user=user)
        except DjangoValidationError as exc:
            return Response({"error": " ".join(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)

        user.set_password(new_pw)
        user.save(update_fields=["password"])
        AuditLog.objects.create(actor=user, action="password_reset_completed", target=user.username)
        return Response({"ok": True, "message": "Password has been reset. You can now sign in."}, status=status.HTTP_200_OK)


class UpgradePlanAPIView(APIView):
    """
    POST /api/billing/upgrade/
    Admin-only manual subscription override. Regular users must upgrade via
    verified SSLCommerz payment checkout (/api/billing/checkout/).
    """
    authentication_classes = [CsrfExemptSessionAuthentication]

    def post(self, request):
        if not request.user.is_authenticated:
            return Response(
                {"error": "প্ল্যান আপগ্রেড করতে আগে লগইন করুন।"},
                status=status.HTTP_401_UNAUTHORIZED
            )
        if not (request.user.is_staff or request.user.is_superuser):
            return Response(
                {"error": "সরাসরি প্ল্যান পরিবর্তন শুধুমাত্র অ্যাডমিনের জন্য। পেমেন্টের মাধ্যমে আপগ্রেড করতে /api/billing/checkout/ ব্যবহার করুন।"},
                status=status.HTTP_403_FORBIDDEN
            )

        plan = (request.data.get("plan") or "").strip().lower()
        if plan not in PLAN_CONFIG:
            return Response(
                {"error": f"Invalid plan '{plan}'."},
                status=status.HTTP_400_BAD_REQUEST
            )

        target_username = (request.data.get("username") or "").strip()
        target_user = User.objects.filter(username=target_username).first() if target_username else request.user
        if not target_user:
            return Response({"error": "Target user not found."}, status=status.HTTP_404_NOT_FOUND)

        sub = get_or_create_subscription(target_user)
        sub.plan = plan
        sub.renders_used_this_month = 0
        sub.save(update_fields=["plan", "renders_used_this_month", "updated_at"])
        AuditLog.objects.create(
            actor=request.user,
            action="admin_plan_override",
            target=f"{target_user.username}:{plan}",
            metadata={"plan": plan},
        )

        return Response(
            {
                "ok": True,
                "subscription": sub.to_dict(),
            },
            status=status.HTTP_200_OK
        )


class StartCheckoutAPIView(APIView):
    """
    POST /api/billing/checkout/
    Creates a PENDING PaymentTransaction and initiates SSLCommerz (bKash/Nagad/Cards).
    """
    authentication_classes = [CsrfExemptSessionAuthentication]

    def post(self, request):
        if not request.user.is_authenticated:
            return Response({"error": "পেমেন্ট করতে আগে লগইন করুন।"}, status=status.HTTP_401_UNAUTHORIZED)

        plan = (request.data.get("plan") or "").strip().lower()
        if plan not in PLAN_CONFIG or PLAN_CONFIG[plan]["price_bdt"] <= 0:
            return Response({"error": "দয়া করে একটি বৈধ পেইড প্ল্যান নির্বাচন করুন।"}, status=status.HTTP_400_BAD_REQUEST)

        amount = int(PLAN_CONFIG[plan]["price_bdt"])
        tran_id = f"VMK-{request.user.id}-{uuid.uuid4().hex[:10].upper()}"
        tx = PaymentTransaction.objects.create(
            tran_id=tran_id,
            user=request.user,
            plan=plan,
            amount_bdt=amount,
            currency="BDT",
            status="PENDING",
        )

        session_res = initiate_sslcommerz_session(tx, request.user.username, request.user.email)
        if session_res.get("raw"):
            tx.raw_response = session_res["raw"]
            tx.save(update_fields=["raw_response"])

        return Response(
            {
                "tran_id": tx.tran_id,
                "plan": tx.plan,
                "amount_bdt": tx.amount_bdt,
                "mode": session_res.get("mode"),
                "gateway_url": session_res.get("gateway_url", ""),
                "message": session_res.get("message", ""),
            },
            status=status.HTTP_201_CREATED
        )


class SSLCommerzCallbackAPIView(APIView):
    """
    Handles SSLCommerz IPN, Success, Fail, and Cancel callbacks.
    Upgrades UserSubscription ONLY after server-to-server val_id verification.
    """
    authentication_classes = []

    def post(self, request, event="ipn"):
        tran_id = (request.data.get("tran_id") or "").strip()
        val_id = (request.data.get("val_id") or "").strip()

        if not tran_id:
            return Response({"error": "Missing tran_id"}, status=status.HTTP_400_BAD_REQUEST)

        try:
            tx = PaymentTransaction.objects.get(tran_id=tran_id)
        except PaymentTransaction.DoesNotExist:
            return Response({"error": "Transaction not found"}, status=status.HTTP_404_NOT_FOUND)

        if event in ("fail", "cancel"):
            if tx.status == "PENDING":
                tx.status = "FAILED" if event == "fail" else "CANCELLED"
                tx.save(update_fields=["status"])
            return redirect("/?payment=" + event)

        # Verify server-to-server with SSLCommerz
        check = validate_sslcommerz_payment(val_id)
        if not check.get("valid"):
            return Response({"error": "Payment validation failed", "details": check}, status=status.HTTP_400_BAD_REQUEST)

        val_data = check.get("data") or {}
        validated_tran_id = str(val_data.get("tran_id") or "").strip()
        validated_currency = str(val_data.get("currency") or "BDT").strip().upper()
        try:
            validated_amount = float(val_data.get("amount") or 0)
        except (TypeError, ValueError):
            validated_amount = 0.0

        if validated_tran_id != tx.tran_id or validated_currency != tx.currency.upper() or validated_amount < float(tx.amount_bdt):
            return Response(
                {"error": "Payment verification mismatch (tran_id/amount/currency)."},
                status=status.HTTP_400_BAD_REQUEST
            )

        if tx.status != "PAID":
            tx.status = "PAID"
            tx.gateway_val_id = val_id
            tx.paid_at = timezone.now()
            tx.raw_response = check.get("data", {})
            tx.save(update_fields=["status", "gateway_val_id", "paid_at", "raw_response"])

            sub = get_or_create_subscription(tx.user)
            sub.plan = tx.plan
            sub.renders_used_this_month = 0
            sub.billing_cycle_start = timezone.now()
            sub.save(update_fields=["plan", "renders_used_this_month", "billing_cycle_start", "updated_at"])

        if event == "success":
            return redirect("/?payment=success")
        return Response({"ok": True, "tran_id": tx.tran_id, "status": tx.status}, status=status.HTTP_200_OK)


class BillingHistoryAPIView(APIView):
    """GET /api/billing/history/ -> returns authenticated user's payment transactions."""
    authentication_classes = [CsrfExemptSessionAuthentication]

    def get(self, request):
        if not request.user.is_authenticated:
            return Response({"error": "Unauthorized"}, status=status.HTTP_401_UNAUTHORIZED)
        txs = PaymentTransaction.objects.filter(user=request.user)[:20]
        return Response(
            [
                {
                    "tran_id": t.tran_id,
                    "plan": t.plan,
                    "amount_bdt": t.amount_bdt,
                    "currency": t.currency,
                    "status": t.status,
                    "created_at": t.created_at.isoformat(),
                    "paid_at": t.paid_at.isoformat() if t.paid_at else None,
                }
                for t in txs
            ],
            status=status.HTTP_200_OK
        )


class WorkspaceListCreateAPIView(APIView):
    """
    GET /api/workspaces/ -> lists workspaces the user belongs to (with their RBAC role)
    POST /api/workspaces/ -> creates a new team workspace and assigns creator as 'owner'
    """
    authentication_classes = [CsrfExemptSessionAuthentication]

    def get(self, request):
        if not request.user.is_authenticated:
            return Response({"error": "Authentication required"}, status=status.HTTP_401_UNAUTHORIZED)
        memberships = WorkspaceMember.objects.select_related("workspace").filter(user=request.user)
        return Response(
            [
                {
                    "id": m.workspace.id,
                    "name": m.workspace.name,
                    "role": m.role,
                    "member_count": m.workspace.members.count(),
                    "project_count": m.workspace.projects.count(),
                    "created_at": m.workspace.created_at.isoformat(),
                }
                for m in memberships
            ],
            status=status.HTTP_200_OK,
        )

    def post(self, request):
        if not request.user.is_authenticated:
            return Response({"error": "Authentication required"}, status=status.HTTP_401_UNAUTHORIZED)
        name = (request.data.get("name") or "").strip()[:120]
        if not name:
            return Response({"error": "Workspace name is required"}, status=status.HTTP_400_BAD_REQUEST)
        ws = Workspace.objects.create(name=name, owner=request.user)
        WorkspaceMember.objects.create(workspace=ws, user=request.user, role="owner")
        AuditLog.objects.create(actor=request.user, action="workspace_created", target=ws.name)
        return Response(
            {"id": ws.id, "name": ws.name, "role": "owner", "member_count": 1, "project_count": 0},
            status=status.HTTP_201_CREATED,
        )


class WorkspaceDetailAPIView(APIView):
    """
    PATCH /api/workspaces/<ws_id>/ -> rename workspace (Owner only)
    DELETE /api/workspaces/<ws_id>/ -> delete workspace (Owner only; projects become personal via SET_NULL)
    """
    authentication_classes = [CsrfExemptSessionAuthentication]

    def _get_owned_workspace(self, request, ws_id):
        if not request.user.is_authenticated:
            return None, Response({"error": "Authentication required"}, status=status.HTTP_401_UNAUTHORIZED)
        ws = Workspace.objects.filter(id=ws_id).first()
        if not ws:
            return None, Response({"error": "Workspace not found"}, status=status.HTTP_404_NOT_FOUND)
        me = WorkspaceMember.objects.filter(workspace=ws, user=request.user).first()
        if not me or me.role != "owner":
            return None, Response({"error": "RBAC Forbidden: Workspace Owner required."}, status=status.HTTP_403_FORBIDDEN)
        return ws, None

    def patch(self, request, ws_id):
        ws, err = self._get_owned_workspace(request, ws_id)
        if err:
            return err
        new_name = (request.data.get("name") or "").strip()[:120]
        if not new_name:
            return Response({"error": "Workspace name cannot be empty."}, status=status.HTTP_400_BAD_REQUEST)
        old_name = ws.name
        ws.name = new_name
        ws.save(update_fields=["name"])
        AuditLog.objects.create(
            actor=request.user,
            action="workspace_renamed",
            target=f"ws:{ws.id}:{new_name}",
            metadata={"old_name": old_name},
        )
        return Response({"id": ws.id, "name": ws.name}, status=status.HTTP_200_OK)

    def delete(self, request, ws_id):
        ws, err = self._get_owned_workspace(request, ws_id)
        if err:
            return err
        ws_name = ws.name
        ws.delete()
        AuditLog.objects.create(actor=request.user, action="workspace_deleted", target=ws_name)
        return Response(status=status.HTTP_204_NO_CONTENT)


class WorkspaceMemberManageAPIView(APIView):
    """
    GET /api/workspaces/<ws_id>/members/ -> list members (requires viewer+)
    POST /api/workspaces/<ws_id>/members/ -> add/update member role (requires admin/owner RBAC!)
    DELETE /api/workspaces/<ws_id>/members/<username>/ -> remove member (requires admin/owner; cannot remove owner)
    """
    authentication_classes = [CsrfExemptSessionAuthentication]

    def _get_membership(self, user, ws_id):
        if not user.is_authenticated:
            return None
        return WorkspaceMember.objects.select_related("workspace").filter(workspace_id=ws_id, user=user).first()

    def get(self, request, ws_id):
        me = self._get_membership(request.user, ws_id)
        if not me:
            return Response({"error": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)
        members = WorkspaceMember.objects.select_related("user").filter(workspace_id=ws_id)
        return Response(
            [{"username": m.user.username, "role": m.role, "joined_at": m.joined_at.isoformat()} for m in members],
            status=status.HTTP_200_OK,
        )

    def post(self, request, ws_id):
        me = self._get_membership(request.user, ws_id)
        if not me or not me.has_at_least("admin"):
            return Response({"error": "RBAC Forbidden: Admin or Owner role required."}, status=status.HTTP_403_FORBIDDEN)
        username = (request.data.get("username") or "").strip()
        role = (request.data.get("role") or "editor").strip().lower()
        if role not in {"admin", "editor", "viewer"}:
            return Response({"error": "Invalid role (allowed: admin, editor, viewer)."}, status=status.HTTP_400_BAD_REQUEST)
        target_user = User.objects.filter(username=username).first()
        if not target_user:
            return Response({"error": "User not found."}, status=status.HTTP_404_NOT_FOUND)
        existing = WorkspaceMember.objects.filter(workspace_id=ws_id, user=target_user).first()
        if existing and existing.role == "owner":
            return Response({"error": "Cannot modify workspace owner's role."}, status=status.HTTP_400_BAD_REQUEST)
        member, _ = WorkspaceMember.objects.update_or_create(
            workspace_id=ws_id, user=target_user, defaults={"role": role}
        )
        AuditLog.objects.create(
            actor=request.user,
            action="rbac_member_updated",
            target=f"ws:{ws_id}:{target_user.username}:{role}",
        )
        return Response({"username": target_user.username, "role": member.role}, status=status.HTTP_200_OK)

    def delete(self, request, ws_id, username=None):
        me = self._get_membership(request.user, ws_id)
        if not me or not me.has_at_least("admin"):
            return Response({"error": "RBAC Forbidden: Admin or Owner role required."}, status=status.HTTP_403_FORBIDDEN)
        target_name = (username or "").strip()
        target_member = WorkspaceMember.objects.select_related("user").filter(
            workspace_id=ws_id, user__username=target_name
        ).first()
        if not target_member:
            return Response({"error": "Member not found in workspace."}, status=status.HTTP_404_NOT_FOUND)
        if target_member.role == "owner":
            return Response({"error": "Cannot remove workspace owner."}, status=status.HTTP_400_BAD_REQUEST)
        target_member.delete()
        AuditLog.objects.create(
            actor=request.user,
            action="rbac_member_removed",
            target=f"ws:{ws_id}:{target_name}",
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class BrandKitAPIView(APIView):
    """GET/POST /api/brand-kit/ -> manage user's Brand Kit (colors, logo, watermark)."""
    authentication_classes = [CsrfExemptSessionAuthentication]

    def get(self, request):
        if not request.user.is_authenticated:
            return Response({"error": "Authentication required"}, status=status.HTTP_401_UNAUTHORIZED)
        kit, _ = BrandKit.objects.get_or_create(owner=request.user)
        return Response(kit.to_dict(), status=status.HTTP_200_OK)

    def post(self, request):
        if not request.user.is_authenticated:
            return Response({"error": "Authentication required"}, status=status.HTTP_401_UNAUTHORIZED)
        kit, _ = BrandKit.objects.get_or_create(owner=request.user)
        for field in ("brand_name", "primary_color", "secondary_color", "watermark_text", "logo_url"):
            if field in request.data:
                setattr(kit, field, str(request.data.get(field) or "")[:200])
        kit.save()
        return Response(kit.to_dict(), status=status.HTTP_200_OK)


class AdminOverviewAPIView(APIView):
    """GET /api/admin/overview/ -> Staff/Superuser SaaS Ops KPIs, Users & Audit Logs."""
    authentication_classes = [CsrfExemptSessionAuthentication]

    def get(self, request):
        if not (request.user.is_authenticated and (request.user.is_staff or request.user.is_superuser)):
            return Response({"error": "Admin access required"}, status=status.HTTP_403_FORBIDDEN)

        from django.db.models import Sum
        from apps.projects.models import Project
        from apps.renderer.models import RenderJob

        total_rev = PaymentTransaction.objects.filter(status="PAID").aggregate(s=Sum("amount_bdt"))["s"] or 0
        users_list = []
        for u in User.objects.all().order_by("-date_joined")[:50]:
            sub = get_or_create_subscription(u)
            users_list.append({
                "id": u.id,
                "username": u.username,
                "email": u.email,
                "is_staff": u.is_staff,
                "is_superuser": u.is_superuser,
                "plan": sub.plan,
                "renders_used": sub.renders_used_this_month,
                "monthly_limit": sub.monthly_limit,
            })

        logs = [
            {
                "actor": l.actor.username if l.actor else "system",
                "action": l.action,
                "target": l.target,
                "created_at": l.created_at.isoformat(),
            }
            for l in AuditLog.objects.select_related("actor")[:25]
        ]

        return Response(
            {
                "kpis": {
                    "total_users": User.objects.count(),
                    "total_revenue_bdt": total_rev,
                    "total_projects": Project.objects.count(),
                    "completed_renders": RenderJob.objects.filter(status="COMPLETED").count(),
                    "failed_renders": RenderJob.objects.filter(status="FAILED").count(),
                    "total_workspaces": Workspace.objects.count(),
                },
                "users": users_list,
                "audit_logs": logs,
            },
            status=status.HTTP_200_OK,
        )


class SystemStorageDiagnosticsAPIView(APIView):
    """GET /api/system/storage/ -> Staff-only DB, Cache & Storage Backend diagnostics (M05)."""
    authentication_classes = [CsrfExemptSessionAuthentication]

    def get(self, request):
        if not (request.user.is_authenticated and (request.user.is_staff or request.user.is_superuser)):
            return Response({"error": "Admin access required"}, status=status.HTTP_403_FORBIDDEN)
        from vmaker.storage import get_storage_diagnostics
        return Response(get_storage_diagnostics(), status=status.HTTP_200_OK)
