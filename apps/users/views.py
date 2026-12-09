import uuid
from django.utils import timezone
from django.shortcuts import redirect
from django.contrib.auth import authenticate, login, logout
from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework.authentication import SessionAuthentication
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status

from .models import PLAN_CONFIG, PaymentTransaction, get_or_create_subscription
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
                "subscription": sub.to_dict(),
                "plans": PLAN_CONFIG,
            },
            status=status.HTTP_200_OK
        )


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
