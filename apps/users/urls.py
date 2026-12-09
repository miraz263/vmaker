from django.urls import path
from .views import (
    RegisterAPIView,
    LoginAPIView,
    LogoutAPIView,
    CurrentUserAPIView,
    UpgradePlanAPIView,
    StartCheckoutAPIView,
    SSLCommerzCallbackAPIView,
    BillingHistoryAPIView,
    WorkspaceListCreateAPIView,
    WorkspaceMemberManageAPIView,
    BrandKitAPIView,
    AdminOverviewAPIView,
)

urlpatterns = [
    path("api/auth/register/", RegisterAPIView.as_view(), name="auth-register"),
    path("api/auth/login/", LoginAPIView.as_view(), name="auth-login"),
    path("api/auth/logout/", LogoutAPIView.as_view(), name="auth-logout"),
    path("api/auth/me/", CurrentUserAPIView.as_view(), name="auth-me"),
    path("api/billing/upgrade/", UpgradePlanAPIView.as_view(), name="billing-upgrade"),
    path("api/billing/checkout/", StartCheckoutAPIView.as_view(), name="billing-checkout"),
    path("api/billing/history/", BillingHistoryAPIView.as_view(), name="billing-history"),
    path("api/billing/sslcommerz/ipn/", SSLCommerzCallbackAPIView.as_view(), {"event": "ipn"}, name="sslcommerz-ipn"),
    path("api/billing/sslcommerz/success/", SSLCommerzCallbackAPIView.as_view(), {"event": "success"}, name="sslcommerz-success"),
    path("api/billing/sslcommerz/fail/", SSLCommerzCallbackAPIView.as_view(), {"event": "fail"}, name="sslcommerz-fail"),
    path("api/billing/sslcommerz/cancel/", SSLCommerzCallbackAPIView.as_view(), {"event": "cancel"}, name="sslcommerz-cancel"),
    path("api/workspaces/", WorkspaceListCreateAPIView.as_view(), name="workspaces-list-create"),
    path("api/workspaces/<int:ws_id>/members/", WorkspaceMemberManageAPIView.as_view(), name="workspace-members"),
    path("api/brand-kit/", BrandKitAPIView.as_view(), name="brand-kit"),
    path("api/admin/overview/", AdminOverviewAPIView.as_view(), name="admin-overview"),
]
