import requests
from django.conf import settings


def initiate_sslcommerz_session(tx, customer_name: str, customer_email: str) -> dict:
    """
    Initiates a real SSLCommerz payment session (bKash / Nagad / Rocket / Cards).
    If SSLCOMMERZ_STORE_ID is not configured yet, returns a clear sandbox notice
    so local development can still test the checkout flow cleanly.
    """
    store_id = getattr(settings, "SSLCOMMERZ_STORE_ID", "")
    store_passwd = getattr(settings, "SSLCOMMERZ_STORE_PASSWD", "")
    is_sandbox = getattr(settings, "SSLCOMMERZ_IS_SANDBOX", True)
    base_url = getattr(settings, "PUBLIC_BASE_URL", "http://localhost").rstrip("/")

    if not store_id or not store_passwd:
        return {
            "mode": "unconfigured_sandbox",
            "gateway_url": "",
            "message": "SSLCOMMERZ_STORE_ID এবং SSLCOMMERZ_STORE_PASSWD .env ফাইলে সেট করলে লাইভ bKash/Nagad/Card পেমেন্ট চালু হবে।",
        }

    api_url = (
        "https://sandbox.sslcommerz.com/gwprocess/v4/api.php"
        if is_sandbox
        else "https://securepay.sslcommerz.com/gwprocess/v4/api.php"
    )

    payload = {
        "store_id": store_id,
        "store_passwd": store_passwd,
        "total_amount": tx.amount_bdt,
        "currency": tx.currency,
        "tran_id": tx.tran_id,
        "success_url": f"{base_url}/api/billing/sslcommerz/success/",
        "fail_url": f"{base_url}/api/billing/sslcommerz/fail/",
        "cancel_url": f"{base_url}/api/billing/sslcommerz/cancel/",
        "ipn_url": f"{base_url}/api/billing/sslcommerz/ipn/",
        "shipping_method": "NO",
        "product_name": f"StoryMotion {tx.plan} Monthly Plan",
        "product_category": "SaaS",
        "product_profile": "non-physical-goods",
        "cus_name": customer_name or "StoryMotion Creator",
        "cus_email": customer_email or "creator@vmaker.studio",
        "cus_add1": "Dhaka",
        "cus_city": "Dhaka",
        "cus_country": "Bangladesh",
        "cus_phone": "01700000000",
    }

    resp = requests.post(api_url, data=payload, timeout=15)
    data = resp.json()
    if data.get("status") == "SUCCESS" and data.get("GatewayPageURL"):
        return {
            "mode": "sandbox" if is_sandbox else "live",
            "gateway_url": data["GatewayPageURL"],
            "raw": data,
        }
    return {
        "mode": "error",
        "gateway_url": "",
        "message": data.get("failedreason") or "SSLCommerz session initiation failed.",
        "raw": data,
    }


def initiate_stripe_checkout(tx, customer_email: str = "") -> dict:
    """
    Initiates a Stripe Checkout Session for international USD/EUR card subscriptions.
    Requires STRIPE_SECRET_KEY in .env; returns clean unconfigured notice if omitted.
    """
    import os
    stripe_key = os.getenv("STRIPE_SECRET_KEY", "").strip()
    base_url = getattr(settings, "PUBLIC_BASE_URL", "http://localhost").rstrip("/")
    if not stripe_key:
        return {
            "mode": "unconfigured_sandbox",
            "gateway_url": "",
            "message": "আন্তর্জাতিক কার্ড পেমেন্টের জন্য .env ফাইলে STRIPE_SECRET_KEY সেট করুন।",
        }
    usd_cents = max(500, int(round((tx.amount_bdt / 120.0) * 100)))
    resp = requests.post(
        "https://api.stripe.com/v1/checkout/sessions",
        auth=(stripe_key, ""),
        data={
            "mode": "payment",
            "success_url": f"{base_url}/?payment=success&tran_id={tx.tran_id}",
            "cancel_url": f"{base_url}/?payment=cancel&tran_id={tx.tran_id}",
            "client_reference_id": tx.tran_id,
            "customer_email": customer_email or "creator@vmaker.studio",
            "line_items[0][price_data][currency]": "usd",
            "line_items[0][price_data][product_data][name]": f"StoryMotion {tx.plan} Plan",
            "line_items[0][price_data][unit_amount]": str(usd_cents),
            "line_items[0][quantity]": "1",
        },
        timeout=15,
    )
    data = resp.json()
    if resp.ok and data.get("url"):
        return {"mode": "stripe_live", "gateway_url": data["url"], "raw": data}
    return {"mode": "error", "gateway_url": "", "message": (data.get("error") or {}).get("message", "Stripe error"), "raw": data}


def validate_sslcommerz_payment(val_id: str) -> dict:
    """
    Server-to-server validation against SSLCommerz Validator API.
    Never trust client redirect alone — always verify val_id!
    """
    store_id = getattr(settings, "SSLCOMMERZ_STORE_ID", "")
    store_passwd = getattr(settings, "SSLCOMMERZ_STORE_PASSWD", "")
    is_sandbox = getattr(settings, "SSLCOMMERZ_IS_SANDBOX", True)

    if not store_id or not store_passwd or not val_id:
        return {"valid": False, "error": "Missing SSLCommerz credentials or val_id."}

    validator_url = (
        "https://sandbox.sslcommerz.com/validator/api/validationserverAPI.php"
        if is_sandbox
        else "https://securepay.sslcommerz.com/validator/api/validationserverAPI.php"
    )
    resp = requests.get(
        validator_url,
        params={
            "val_id": val_id,
            "store_id": store_id,
            "store_passwd": store_passwd,
            "format": "json",
        },
        timeout=15,
    )
    data = resp.json()
    is_valid = data.get("status") in ("VALID", "VALIDATED")
    return {"valid": is_valid, "data": data}
