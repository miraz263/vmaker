import json
import re
import urllib.parse
import urllib.request
from urllib.error import HTTPError, URLError

from django.core.files.base import ContentFile
from rest_framework import status
from rest_framework.parsers import JSONParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.users.views import CsrfExemptSessionAuthentication
from .models import CartoonAsset2D
from .serializers import CartoonAsset2DSerializer
from .views import _sanitize_svg_bytes, _vectorize_raster_to_svg


DICEBEAR_STYLES = {
    "adventurer": "Adventurer Cartoon",
    "avataaars": "Modern Avatar",
    "big-smile": "Kids Big Smile",
    "bottts": "Cute Robot",
    "lorelei": "Illustrated Portrait",
    "open-peeps": "Hand-Drawn Character",
    "micah": "Minimalist Character",
    "personas": "Friendly Persona",
}

AI_STYLE_PROMPTS = {
    "cartoon_2d": "vibrant 2d cartoon illustration, clean bold outlines, flat shading, studio quality",
    "pixar_3d": "3d pixar disney style character render, soft studio lighting, expressive, high detail",
    "flat_vector": "clean flat vector graphic illustration, modern minimal design, crisp shapes",
    "anime": "vibrant anime illustration, cel shaded, crisp linework, colorful",
    "watercolor": "soft storybook watercolor illustration, warm pastel palette, children book art",
    "photorealistic": "high resolution photography, natural lighting, crisp focus",
}

ALLOWED_IMPORT_HOSTS = {
    "api.dicebear.com",
    "image.pollinations.ai",
    "upload.wikimedia.org",
}

MAX_DOWNLOAD_BYTES = 10 * 1024 * 1024  # 10 MB safety cap
USER_AGENT = "vmaker-studio/2.0 (+https://github.com/miraz263/vmaker)"


def _http_fetch(url: str, timeout: int = 25):
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme not in ("https", "http"):
        raise ValueError("Unsupported URL scheme.")
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        ctype = (resp.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        data = resp.read(MAX_DOWNLOAD_BYTES + 1)
        if len(data) > MAX_DOWNLOAD_BYTES:
            raise ValueError("Remote file exceeds 10 MB limit.")
        return data, ctype


class GenerateFreeCharacterAPIView(APIView):
    """
    POST /api/assets/generate-character/
    Generates a 100% free, editable SVG vector character via DiceBear API
    (https://api.dicebear.com/9.x/{style}/svg), sanitizes SVG, and saves it
    to the user's 2D Asset Library.
    """
    authentication_classes = [CsrfExemptSessionAuthentication]
    parser_classes = [JSONParser]
    throttle_scope = "tts_preview"

    def post(self, request):
        style = (request.data.get("style") or "adventurer").strip().lower()
        if style not in DICEBEAR_STYLES:
            return Response(
                {"error": f"Invalid style '{style}'. Allowed: {', '.join(sorted(DICEBEAR_STYLES.keys()))}"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        seed = (request.data.get("seed") or "hero").strip()[:80] or "hero"
        name = (request.data.get("name") or f"{DICEBEAR_STYLES[style]} — {seed}").strip()[:120]
        bg = (request.data.get("background_color") or "").strip().lstrip("#")
        flip = bool(request.data.get("flip", False))

        params = {"seed": seed}
        if bg and re.fullmatch(r"[0-9a-fA-F]{6}", bg):
            params["backgroundColor"] = bg
        if flip:
            params["flip"] = "true"

        url = f"https://api.dicebear.com/9.x/{style}/svg?{urllib.parse.urlencode(params)}"
        try:
            raw_bytes, _ = _http_fetch(url, timeout=15)
        except (HTTPError, URLError, TimeoutError, ValueError) as exc:
            return Response(
                {"error": f"Could not fetch free character from DiceBear: {exc}"},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        clean_svg = _sanitize_svg_bytes(raw_bytes)
        if b"<svg" not in clean_svg.lower():
            return Response({"error": "Upstream returned invalid SVG."}, status=status.HTTP_502_BAD_GATEWAY)

        safe_slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", seed)[:40] or "character"
        owner = request.user if request.user.is_authenticated else None
        asset = CartoonAsset2D.objects.create(
            owner=owner,
            name=name,
            kind="character",
            image=ContentFile(clean_svg, name=f"char_{style}_{safe_slug}.svg"),
            metadata={"source": "dicebear", "style": style, "seed": seed, "license": "CC0 / Free SVG"},
        )
        data = CartoonAsset2DSerializer(asset).data
        data["svg_text"] = clean_svg.decode("utf-8", errors="ignore")
        data["source"] = "DiceBear Free SVG"
        return Response(data, status=status.HTTP_201_CREATED)


class GenerateFreePictureAPIView(APIView):
    """
    POST /api/assets/generate-picture/
    Generates a 100% free AI character, background, or illustration via Pollinations.ai
    (no API key required), optionally vectorizes to SVG via vtracer, and saves to CartoonAsset2D.
    """
    authentication_classes = [CsrfExemptSessionAuthentication]
    parser_classes = [JSONParser]
    throttle_scope = "tts_preview"

    def post(self, request):
        prompt = (request.data.get("prompt") or "").strip()
        if not prompt:
            return Response({"error": "prompt is required."}, status=status.HTTP_400_BAD_REQUEST)
        if len(prompt) > 400:
            prompt = prompt[:400]

        kind = (request.data.get("kind") or "prop").strip().lower()
        if kind not in {"character", "background", "prop"}:
            kind = "prop"
        style_key = (request.data.get("style") or "cartoon_2d").strip().lower()
        style_suffix = AI_STYLE_PROMPTS.get(style_key, AI_STYLE_PROMPTS["cartoon_2d"])
        try:
            width = max(512, min(1280, int(request.data.get("width") or 768)))
            height = max(512, min(1280, int(request.data.get("height") or 768)))
        except (TypeError, ValueError):
            width, height = 768, 768
        seed = str(request.data.get("seed") or "").strip()
        vectorize = bool(request.data.get("vectorize", False))

        full_prompt = f"{prompt}, {style_suffix}"
        encoded_prompt = urllib.parse.quote(full_prompt, safe="")
        query = {"width": width, "height": height, "nologo": "true"}
        if seed.isdigit():
            query["seed"] = seed
        url = f"https://image.pollinations.ai/prompt/{encoded_prompt}?{urllib.parse.urlencode(query)}"

        try:
            raw_bytes, ctype = _http_fetch(url, timeout=45)
        except (HTTPError, URLError, TimeoutError, ValueError) as exc:
            return Response(
                {"error": f"Free AI image service error: {exc}"},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        if not raw_bytes or len(raw_bytes) < 200:
            return Response({"error": "Upstream returned an empty image."}, status=status.HTTP_502_BAD_GATEWAY)

        base_name = (request.data.get("name") or prompt[:50]).strip()
        slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", base_name)[:36] or "ai_picture"
        owner = request.user if request.user.is_authenticated else None

        if vectorize:
            img_fmt = "jpg" if "jpeg" in ctype or "jpg" in ctype else "png"
            try:
                svg_bytes = _vectorize_raster_to_svg(raw_bytes, img_format=img_fmt)
                asset = CartoonAsset2D.objects.create(
                    owner=owner,
                    name=f"{base_name} (AI Vector)",
                    kind=kind,
                    image=ContentFile(svg_bytes, name=f"ai_{slug}.svg"),
                    metadata={"source": "pollinations", "prompt": prompt, "style": style_key, "vectorized": True},
                )
                data = CartoonAsset2DSerializer(asset).data
                data["svg_text"] = svg_bytes.decode("utf-8", errors="ignore")
                data["vectorized"] = True
                return Response(data, status=status.HTTP_201_CREATED)
            except Exception:
                pass  # Fallback to saving raster image

        ext = ".jpg" if ("jpeg" in ctype or "jpg" in ctype) else ".png"
        asset = CartoonAsset2D.objects.create(
            owner=owner,
            name=f"{base_name} (AI)",
            kind=kind,
            image=ContentFile(raw_bytes, name=f"ai_{slug}{ext}"),
            metadata={"source": "pollinations", "prompt": prompt, "style": style_key, "vectorized": False},
        )
        data = CartoonAsset2DSerializer(asset).data
        data["vectorized"] = False
        data["source"] = "Pollinations Free AI"
        return Response(data, status=status.HTTP_201_CREATED)


class FreeStockSearchAPIView(APIView):
    """
    GET /api/assets/free-stock/?q=<query>&limit=12
    Searches 100% free Creative Commons / Public Domain images & SVG illustrations
    from Wikimedia Commons (no API key required).
    """
    authentication_classes = [CsrfExemptSessionAuthentication]

    def get(self, request):
        q = (request.query_params.get("q") or "").strip()
        if not q:
            return Response({"results": [], "source": "Wikimedia Commons"}, status=status.HTTP_200_OK)
        try:
            limit = max(1, min(24, int(request.query_params.get("limit") or 12)))
        except (TypeError, ValueError):
            limit = 12

        params = {
            "action": "query",
            "format": "json",
            "generator": "search",
            "gsrnamespace": "6",  # File: namespace
            "gsrsearch": f"{q} filetype:bitmap|drawing",
            "gsrlimit": str(limit),
            "prop": "imageinfo",
            "iiprop": "url|mime|size|extmetadata",
            "iiurlwidth": "480",
        }
        url = f"https://commons.wikimedia.org/w/api.php?{urllib.parse.urlencode(params)}"
        try:
            raw_bytes, _ = _http_fetch(url, timeout=15)
            payload = json.loads(raw_bytes.decode("utf-8", errors="ignore"))
        except (HTTPError, URLError, TimeoutError, ValueError, json.JSONDecodeError) as exc:
            return Response(
                {"error": f"Free stock search failed: {exc}", "results": []},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        pages = (payload.get("query") or {}).get("pages") or {}
        results = []
        for page in pages.values():
            infos = page.get("imageinfo") or []
            if not infos:
                continue
            info = infos[0]
            mime = (info.get("mime") or "").lower()
            if not (mime.startswith("image/") and any(t in mime for t in ("png", "jpeg", "jpg", "webp", "svg"))):
                continue
            extmeta = info.get("extmetadata") or {}
            lic = (extmeta.get("LicenseShortName") or {}).get("value") or "CC / Public Domain"
            title = (page.get("title") or "").replace("File:", "")
            results.append({
                "title": title,
                "url": info.get("thumburl") or info.get("url"),
                "full_url": info.get("url"),
                "mime": mime,
                "width": info.get("width") or 512,
                "height": info.get("height") or 512,
                "license": lic,
                "source": "Wikimedia Commons",
            })

        return Response({"query": q, "count": len(results), "results": results}, status=status.HTTP_200_OK)


class ImportFreeMediaURLAPIView(APIView):
    """
    POST /api/assets/import-url/
    Safely downloads an image/SVG from an allowlisted free media host
    (upload.wikimedia.org, api.dicebear.com, image.pollinations.ai) and saves it
    into the user's CartoonAsset2D library.
    """
    authentication_classes = [CsrfExemptSessionAuthentication]
    parser_classes = [JSONParser]

    def post(self, request):
        url = (request.data.get("url") or "").strip()
        name = (request.data.get("name") or "Imported Media").strip()[:120]
        kind = (request.data.get("kind") or "prop").strip().lower()
        if kind not in {"character", "background", "prop"}:
            kind = "prop"

        parsed = urllib.parse.urlparse(url)
        host = (parsed.hostname or "").lower()
        if parsed.scheme != "https" or host not in ALLOWED_IMPORT_HOSTS:
            return Response(
                {"error": f"URL host '{host}' is not in the free media allowlist."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            raw_bytes, ctype = _http_fetch(url, timeout=20)
        except (HTTPError, URLError, TimeoutError, ValueError) as exc:
            return Response({"error": f"Download failed: {exc}"}, status=status.HTTP_502_BAD_GATEWAY)

        slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", name)[:40] or "stock_media"
        is_svg = "svg" in ctype or parsed.path.lower().endswith(".svg")
        if is_svg:
            clean = _sanitize_svg_bytes(raw_bytes)
            filename = f"{slug}.svg"
            content = ContentFile(clean, name=filename)
        else:
            ext = ".jpg" if ("jpeg" in ctype or "jpg" in ctype) else (".webp" if "webp" in ctype else ".png")
            filename = f"{slug}{ext}"
            content = ContentFile(raw_bytes, name=filename)

        owner = request.user if request.user.is_authenticated else None
        asset = CartoonAsset2D.objects.create(
            owner=owner,
            name=name,
            kind=kind,
            image=content,
            metadata={"source_host": host, "imported_url": url},
        )
        data = CartoonAsset2DSerializer(asset).data
        if is_svg:
            data["svg_text"] = clean.decode("utf-8", errors="ignore")
        return Response(data, status=status.HTTP_201_CREATED)
