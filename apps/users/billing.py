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
        "product_name": f"vmaker {tx.plan} Monthly Plan",
        "product_category": "SaaS",
        "product_profile": "non-physical-goods",
        "cus_name": customer_name or "vmaker Creator",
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
