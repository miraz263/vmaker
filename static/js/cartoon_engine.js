/* ============================================================
   BANGLA KIDS CARTOON PRO v3 - ARTICULATED SKELETAL + STORYBOOK ENGINE
   - High-resolution hand-painted 2D storybook backgrounds with parallax & sunbeams
   - True multi-part articulated 2D character rigs (real stepping legs, bouncing ears,
     blinking eyes, expressive eyebrows, breathing torso, 5-state Bengali viseme mouth)
   - Foreground swaying grass parallax, running dust puffs, finish-line banner & confetti
   - Supports both 16:9 YouTube (1920x1080) & 9:16 Shorts (1080x1920)
============================================================ */
(function (global) {
  "use strict";

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function easeInOut(t) {
    t = clamp(t, 0, 1);
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }

  function wrapTextLines(ctx, text, maxWidth) {
    if (!text) return [];
    const words = String(text).trim().split(/\s+/);
    const lines = [];
    let current = "";
    for (let i = 0; i < words.length; i++) {
      const test = current ? current + " " + words[i] : words[i];
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = words[i];
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function sampleViseme(visemes, elapsedSec, isSpeaking) {
    if (!isSpeaking) return { jawOpen: 0, shape: "viseme_sil" };
    if (Array.isArray(visemes) && visemes.length > 0) {
      for (let i = 0; i < visemes.length; i++) {
        const v = visemes[i];
        const start = Number(v.time || 0);
        const dur = Number(v.duration || 0.12);
        if (elapsedSec >= start && elapsedSec <= start + dur) {
          const bs = v.blendshapes || {};
          return {
            jawOpen: clamp(Number(bs.jawOpen || 0), 0, 1),
            shape: v.viseme || "viseme_aa",
          };
        }
      }
      return { jawOpen: 0, shape: "viseme_sil" };
    }
    const wave = Math.abs(Math.sin(elapsedSec * 11.5));
    const shape = wave > 0.6 ? "viseme_aa" : wave > 0.35 ? "viseme_oh" : wave > 0.15 ? "viseme_ee" : "viseme_mbp";
    return { jawOpen: wave * 0.8, shape };
  }

  function drawVisemeMouth(ctx, x, y, viseme, baseScale = 1) {
    const jaw = viseme.jawOpen || 0;
    const shape = viseme.shape || "viseme_sil";
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(baseScale, baseScale);

    if (jaw < 0.08 || shape === "viseme_sil" || shape === "viseme_mbp") {
      ctx.strokeStyle = "#881337";
      ctx.lineWidth = 2.8;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(0, -1, 6.5, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    } else if (shape === "viseme_oh") {
      ctx.fillStyle = "#881337";
      ctx.beginPath();
      ctx.ellipse(0, 2, 4.8 + jaw * 2.2, 5.2 + jaw * 3.8, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (shape === "viseme_ee") {
      ctx.fillStyle = "#881337";
      ctx.beginPath();
      ctx.ellipse(0, 1, 8.5 + jaw * 2.2, 3.8 + jaw * 3.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(-5.5, -1.6, 11, 2.4);
    } else {
      ctx.fillStyle = "#881337";
      ctx.beginPath();
      ctx.arc(0, 0, 5.2 + jaw * 4.8, 0, Math.PI);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#fb7185";
      ctx.beginPath();
      ctx.arc(0, 4.2 + jaw * 2.2, 3.8, Math.PI, 0);
      ctx.fill();
    }
    ctx.restore();
  }

  class CartoonStage {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this._imageCache = new Map();
      this._lottieCache = new Map();
      this.biomeBgUrls = {
        forest: "/static/backgrounds/forest_storybook.svg",
        village: "/static/backgrounds/village_storybook.svg",
        river: "/static/backgrounds/river_storybook.svg",
        palace: "/static/backgrounds/palace_storybook.svg",
        home: "/static/backgrounds/home_storybook.svg",
        school: "/static/backgrounds/school_storybook.svg",
        office: "/static/backgrounds/office_storybook.svg",
        hospital: "/static/backgrounds/hospital_storybook.svg",
        city: "/static/backgrounds/city_storybook.svg",
        market: "/static/backgrounds/market_storybook.svg",
        night_sky: "/static/backgrounds/night_sky_storybook.svg",
        beach: "/static/backgrounds/beach_storybook.svg",
      };
    }

    /* --------------------------------------------------------
       LOTTIE (.JSON) SKELETAL VECTOR RIG RUNTIME
    -------------------------------------------------------- */
    _getOrInitLottie(key, lottieDataOrUrl) {
      if (!global.lottie) return null;
      if (this._lottieCache.has(key)) {
        return this._lottieCache.get(key);
      }
      const offCanvas = document.createElement("canvas");
      offCanvas.width = 420;
      offCanvas.height = 420;
      const offCtx = offCanvas.getContext("2d");

      const entry = { canvas: offCanvas, anim: null, ready: false };
      this._lottieCache.set(key, entry);

      const loadCfg = {
        renderer: "canvas",
        loop: true,
        autoplay: false,
        rendererSettings: {
          context: offCtx,
          clearCanvas: true,
          preserveAspectRatio: "xMidYMid meet",
        },
      };

      if (typeof lottieDataOrUrl === "object" && lottieDataOrUrl !== null) {
        loadCfg.animationData = JSON.parse(JSON.stringify(lottieDataOrUrl));
      } else {
        loadCfg.path = lottieDataOrUrl;
      }

      const anim = global.lottie.loadAnimation(loadCfg);
      anim.addEventListener("DOMLoaded", () => {
        entry.ready = true;
      });
      entry.anim = anim;
      return entry;
    }

    drawLottieCharacter(x, y, scale, elapsedSec, action, lottieKey, lottieDataOrUrl) {
      const entry = this._getOrInitLottie(lottieKey, lottieDataOrUrl);
      const ctx = this.ctx;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, Math.abs(scale));

      // Ground shadow
      ctx.fillStyle = "rgba(0,0,0,0.24)";
      ctx.beginPath();
      ctx.ellipse(0, 48, 52, 10, 0, 0, Math.PI * 2);
      ctx.fill();

      if (entry && entry.anim && entry.ready) {
        const totalFrames = Math.max(1, entry.anim.totalFrames || 60);
        const speedMult = action === "run_fast" ? 1.8 : action === "sleep" ? 0.35 : 1.0;
        const fps = entry.anim.frameRate || 30;
        const targetFrame = (elapsedSec * fps * speedMult) % totalFrames;
        entry.anim.goToAndStop(targetFrame, true);
        const size = 210;
        ctx.drawImage(entry.canvas, -size / 2, -size + 52, size, size);
      } else {
        ctx.fillStyle = "rgba(56, 189, 248, 0.35)";
        ctx.beginPath();
        ctx.arc(0, -30, 40, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    drawSpeechBubble(x, y, text) {
      if (!text) return;
      const ctx = this.ctx;
      ctx.save();
      ctx.font = 'bold 17px "Noto Sans Bengali", "Hind Siliguri", sans-serif';
      const shortText = text.length > 52 ? text.slice(0, 50) + "…" : text;
      const lines = wrapTextLines(ctx, shortText, 230);
      const padX = 16;
      const padY = 10;
      const lineH = 22;
      let maxW = 90;
      lines.forEach((l) => {
        maxW = Math.max(maxW, ctx.measureText(l).width);
      });
      const bw = maxW + padX * 2;
      const bh = lines.length * lineH + padY * 2;
      const bx = clamp(x - bw / 2, 24, this._getLogicalDims().W - bw - 24);
      const by = Math.max(24, y - bh - 125);

      ctx.shadowColor = "rgba(0,0,0,0.28)";
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 4;
      drawRoundedRect(ctx, bx, by, bw, bh, 14);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "#f59e0b";
      ctx.stroke();

      // Bubble pointer tail
      ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.moveTo(x - 8, by + bh - 1);
      ctx.lineTo(x + 6, by + bh - 1);
      ctx.lineTo(x - 2, by + bh + 14);
      ctx.closePath();
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#0f172a";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      lines.forEach((l, idx) => {
        ctx.fillText(l, bx + bw / 2, by + padY + idx * lineH + lineH / 2);
      });
      ctx.restore();
    }

    setBiomeBgUrls(map) {
      if (map && typeof map === "object") {
        this.biomeBgUrls = Object.assign({}, this.biomeBgUrls, map);
      }
    }

    setSvgRigUrls() {
      // Kept for backward compatibility; v3 uses live articulated multi-part skeletal rigs
    }

    _getLogicalDims() {
      const isVertical = this.canvas.height > this.canvas.width;
      return isVertical
        ? { W: 720, H: 1280, isVertical: true, groundY: 960 }
        : { W: 1280, H: 720, isVertical: false, groundY: 560 };
    }

    _beginLogical() {
      const dims = this._getLogicalDims();
      this.ctx.save();
      this.ctx.scale(this.canvas.width / dims.W, this.canvas.height / dims.H);
      return dims;
    }

    _endLogical() {
      this.ctx.restore();
    }

    getImage(url) {
      if (!url) return null;
      if (this._imageCache.has(url)) {
        const entry = this._imageCache.get(url);
        return entry.loaded ? entry.img : null;
      }
      const img = new Image();
      img.crossOrigin = "anonymous";
      const entry = { img, loaded: false };
      img.onload = () => {
        entry.loaded = true;
      };
      img.src = url;
      this._imageCache.set(url, entry);
      return null;
    }

    preloadImages(urls) {
      const unique = Array.from(new Set((urls || []).filter(Boolean)));
      return Promise.all(
        unique.map(
          (url) =>
            new Promise((resolve) => {
              if (this._imageCache.has(url) && this._imageCache.get(url).loaded) {
                resolve(true);
                return;
              }
              const img = new Image();
              img.crossOrigin = "anonymous";
              const entry = { img, loaded: false };
              img.onload = () => {
                entry.loaded = true;
                resolve(true);
              };
              img.onerror = () => resolve(false);
              img.src = url;
              this._imageCache.set(url, entry);
            })
        )
      );
    }

    /* --------------------------------------------------------
       1. INTRO TITLE CARD (16:9 & 9:16 Adaptive)
    -------------------------------------------------------- */
    renderIntroCard(title, subtitle, elapsedSec, durationSec = 3.0) {
      const ctx = this.ctx;
      const { W, H, isVertical } = this._beginLogical();

      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, "#0f172a");
      grad.addColorStop(0.55, "#1e3a5f");
      grad.addColorStop(1, "#f59e0b");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      const sunGrad = ctx.createRadialGradient(W / 2, H / 2, 20, W / 2, H / 2, Math.max(W, H) * 0.45);
      sunGrad.addColorStop(0, "rgba(254, 240, 138, 0.45)");
      sunGrad.addColorStop(1, "rgba(254, 240, 138, 0)");
      ctx.fillStyle = sunGrad;
      ctx.fillRect(0, 0, W, H);

      for (let i = 0; i < 28; i++) {
        const sx = (i * 97 + elapsedSec * (18 + (i % 5) * 6)) % W;
        const sy = (i * 63 + Math.sin(elapsedSec * 2 + i) * 28 + H) % H;
        const alpha = 0.25 + 0.6 * Math.abs(Math.sin(elapsedSec * 2.5 + i));
        ctx.fillStyle = `rgba(254, 240, 138, ${alpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, 2.5 + (i % 3), 0, Math.PI * 2);
        ctx.fill();
      }

      const pop = 0.92 + 0.08 * easeInOut(clamp(elapsedSec / 0.7, 0, 1));
      ctx.save();
      ctx.translate(W / 2, H / 2);
      ctx.scale(pop, pop);

      const pillW = isVertical ? 460 : 440;
      drawRoundedRect(ctx, -pillW / 2, -165, pillW, 46, 23);
      ctx.fillStyle = "rgba(245, 158, 11, 0.94)";
      ctx.fill();
      ctx.fillStyle = "#0f172a";
      ctx.font = 'bold 20px "Noto Sans Bengali", "Hind Siliguri", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("বাংলা নীতিগল্প • BANGLA CARTOON", 0, -142);

      ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 6;
      ctx.fillStyle = "#ffffff";
      ctx.font = `bold ${isVertical ? 52 : 64}px "Noto Sans Bengali", "Hind Siliguri", sans-serif`;
      const titleLines = wrapTextLines(ctx, title || "কচ্ছপের জয়", W - 110);
      titleLines.forEach((line, idx) => {
        ctx.fillText(line, 0, -25 + idx * (isVertical ? 66 : 78));
      });

      ctx.shadowBlur = 8;
      ctx.fillStyle = "#fde68a";
      ctx.font = `600 ${isVertical ? 26 : 28}px "Noto Sans Bengali", "Hind Siliguri", sans-serif`;
      const subLines = wrapTextLines(ctx, subtitle || "ছোটদের মজার ও শিক্ষণীয় কার্টুন গল্প", W - 120);
      subLines.forEach((line, idx) => {
        ctx.fillText(line, 0, 110 + idx * 36);
      });

      ctx.restore();

      let fadeAlpha = 0;
      if (elapsedSec < 0.4) fadeAlpha = 1 - elapsedSec / 0.4;
      else if (durationSec - elapsedSec < 0.45) fadeAlpha = 1 - (durationSec - elapsedSec) / 0.45;
      if (fadeAlpha > 0) {
        ctx.fillStyle = `rgba(6, 9, 17, ${clamp(fadeAlpha, 0, 1).toFixed(3)})`;
        ctx.fillRect(0, 0, W, H);
      }

      this._endLogical();
    }

    /* --------------------------------------------------------
       2. OUTRO MORAL CARD (16:9 & 9:16 Adaptive)
    -------------------------------------------------------- */
    renderOutroCard(moralText, storyTitle, elapsedSec, durationSec = 4.0) {
      const ctx = this.ctx;
      const { W, H, isVertical } = this._beginLogical();

      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, "#064e3b");
      grad.addColorStop(0.6, "#0f172a");
      grad.addColorStop(1, "#1e1b4b");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      for (let i = 0; i < 32; i++) {
        const sx = (i * 113 + 40) % W;
        const sy = (i * 67 + 30) % H;
        const alpha = 0.2 + 0.7 * Math.abs(Math.sin(elapsedSec * 2.2 + i));
        ctx.fillStyle = `rgba(253, 224, 71, ${alpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, 2 + (i % 3), 0, Math.PI * 2);
        ctx.fill();
      }

      const cardW = isVertical ? W - 80 : 1000;
      const cardH = isVertical ? 540 : 460;
      const cardX = (W - cardW) / 2;
      const cardY = (H - cardH) / 2;

      drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 28);
      ctx.fillStyle = "rgba(15, 23, 42, 0.86)";
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#f59e0b";
      ctx.stroke();

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#fbbf24";
      ctx.font = `bold ${isVertical ? 32 : 38}px "Noto Sans Bengali", "Hind Siliguri", sans-serif`;
      ctx.fillText("✨ নীতিশিক্ষা (Moral of the Story) ✨", W / 2, cardY + 90);

      ctx.fillStyle = "#ffffff";
      ctx.font = `bold ${isVertical ? 30 : 34}px "Noto Sans Bengali", "Hind Siliguri", sans-serif`;
      const lines = wrapTextLines(
        ctx,
        moralText || "ধৈর্য, অধ্যবসায় ও পরিশ্রমই প্রকৃত সাফল্যের চাবিকাঠি।",
        cardW - 100
      );
      const startY = cardY + cardH * 0.5 - ((lines.length - 1) * 48) / 2;
      lines.forEach((line, idx) => {
        ctx.fillText(line, W / 2, startY + idx * 50);
      });

      ctx.fillStyle = "#94a3b8";
      ctx.font = '600 22px "Noto Sans Bengali", "Hind Siliguri", sans-serif';
      ctx.fillText(`${storyTitle || "বাংলা কার্টুন স্টুডিও"} • ধন্যবাদ!`, W / 2, cardY + cardH - 65);

      let fadeAlpha = 0;
      if (elapsedSec < 0.45) fadeAlpha = 1 - elapsedSec / 0.45;
      else if (durationSec - elapsedSec < 0.5) fadeAlpha = 1 - (durationSec - elapsedSec) / 0.5;
      if (fadeAlpha > 0) {
        ctx.fillStyle = `rgba(6, 9, 17, ${clamp(fadeAlpha, 0, 1).toFixed(3)})`;
        ctx.fillRect(0, 0, W, H);
      }

      this._endLogical();
    }

    /* --------------------------------------------------------
       3. PAINTED 2D STORYBOOK BACKGROUNDS + SUNBEAMS + LIGHTING
    -------------------------------------------------------- */
    drawSunbeams(dims, timeOfDay, timeSec) {
      if (timeOfDay === "night") return;
      const ctx = this.ctx;
      const { W, H } = dims;
      ctx.save();
      const beamColor =
        timeOfDay === "sunset" ? "rgba(251, 146, 60, 0.14)" : "rgba(254, 240, 138, 0.13)";
      for (let i = 0; i < 4; i++) {
        const bx = W * (0.2 + i * 0.22) + Math.sin(timeSec * 0.4 + i) * 28;
        const grad = ctx.createLinearGradient(bx, 0, bx - 140, H * 0.85);
        grad.addColorStop(0, beamColor);
        grad.addColorStop(1, "rgba(254, 240, 138, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(bx - 35, 0);
        ctx.lineTo(bx + 55, 0);
        ctx.lineTo(bx - 90, H * 0.88);
        ctx.lineTo(bx - 210, H * 0.88);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    drawEnvironment(dims, biome, timeOfDay, panX, timeSec, bgImageUrl) {
      const ctx = this.ctx;
      const { W, H } = dims;

      const resolvedUrl = bgImageUrl || (this.biomeBgUrls && this.biomeBgUrls[biome]) || this.biomeBgUrls.forest;
      const img = this.getImage(resolvedUrl);

      if (img) {
        // Smooth parallax cover crop with room to pan
        const padW = W * 1.16;
        const scale = Math.max(padW / img.width, H / img.height);
        const dw = img.width * scale;
        const dh = img.height * scale;
        const maxPan = Math.max(0, dw - W);
        const offsetX = -clamp(panX * 0.28, 0, maxPan);
        ctx.drawImage(img, offsetX, (H - dh) / 2, dw, dh);

        // Time-of-day atmospheric color grading
        if (timeOfDay === "morning") {
          const mGrad = ctx.createLinearGradient(0, 0, 0, H);
          mGrad.addColorStop(0, "rgba(254, 240, 138, 0.14)");
          mGrad.addColorStop(1, "rgba(251, 146, 60, 0.04)");
          ctx.fillStyle = mGrad;
          ctx.fillRect(0, 0, W, H);
        } else if (timeOfDay === "sunset") {
          const sGrad = ctx.createLinearGradient(0, 0, 0, H);
          sGrad.addColorStop(0, "rgba(234, 88, 12, 0.28)");
          sGrad.addColorStop(0.6, "rgba(245, 158, 11, 0.16)");
          sGrad.addColorStop(1, "rgba(124, 45, 18, 0.18)");
          ctx.fillStyle = sGrad;
          ctx.fillRect(0, 0, W, H);
        } else if (timeOfDay === "night") {
          ctx.fillStyle = "rgba(15, 23, 42, 0.56)";
          ctx.fillRect(0, 0, W, H);
          // Twinkling night stars
          for (let i = 0; i < 22; i++) {
            const sx = (i * 89 + 30) % W;
            const sy = (i * 37 + 18) % (H * 0.35);
            const a = 0.3 + 0.65 * Math.abs(Math.sin(timeSec * 2 + i));
            ctx.fillStyle = `rgba(255,255,255,${a.toFixed(2)})`;
            ctx.beginPath();
            ctx.arc(sx, sy, 2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        this.drawSunbeams(dims, timeOfDay, timeSec);
        return;
      }

      // Soft storybook gradient fallback while image loads
      const skyGrad = ctx.createLinearGradient(0, 0, 0, H);
      skyGrad.addColorStop(0, "#38bdf8");
      skyGrad.addColorStop(0.6, "#bae6fd");
      skyGrad.addColorStop(0.65, "#4ade80");
      skyGrad.addColorStop(1, "#854d0e");
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, W, H);
    }

    /* --------------------------------------------------------
       4. FOREGROUND DEPTH LAYER (SWAYING GRASS + PROPS + CONFETTI)
    -------------------------------------------------------- */
    drawForegroundParallax(dims, biome, panX, timeSec) {
      if (["palace", "home", "school", "office", "hospital", "city", "market", "beach"].includes(biome)) return;
      const ctx = this.ctx;
      const { W, H } = dims;
      ctx.save();
      for (let i = -1; i < 20; i++) {
        const gx = i * 95 - ((panX * 1.35) % 95);
        const sway = Math.sin(timeSec * 2.4 + i) * 7;
        ctx.strokeStyle = i % 2 === 0 ? "#15803d" : "#166534";
        ctx.lineWidth = 4;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(gx, H + 4);
        ctx.quadraticCurveTo(gx + sway * 0.5, H - 22, gx + sway - 8, H - 36 - (i % 3) * 8);
        ctx.moveTo(gx + 8, H + 4);
        ctx.quadraticCurveTo(gx + 10 + sway * 0.5, H - 18, gx + 16 + sway, H - 30 - (i % 2) * 10);
        ctx.stroke();

        // Occasional tiny storybook flower
        if (i % 4 === 0) {
          ctx.fillStyle = i % 8 === 0 ? "#fde047" : "#fb7185";
          ctx.beginPath();
          ctx.arc(gx + 16 + sway, H - 32 - (i % 2) * 10, 4.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    drawFinishLineAndConfetti(dims, timeSec, showRaceFlag = false) {
      const ctx = this.ctx;
      const { W, H, groundY } = dims;
      ctx.save();

      // Checkered Finish Line Pole & Ribbon (only on race/competition stories!)
      if (showRaceFlag) {
        const fx = W * 0.84;
        ctx.fillStyle = "#78350f";
        ctx.fillRect(fx, groundY - 175, 10, 195);
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 4; c++) {
            ctx.fillStyle = (r + c) % 2 === 0 ? "#ffffff" : "#0f172a";
            ctx.fillRect(fx + 10 + c * 14, groundY - 172 + r * 14, 14, 14);
          }
        }
      }

      // Celebratory falling confetti
      const colors = ["#f59e0b", "#10b981", "#38bdf8", "#f43f5e", "#a855f7", "#fde047"];
      for (let i = 0; i < 36; i++) {
        const cx = (i * 59 + Math.sin(timeSec * 3 + i) * 24 + W) % W;
        const cy = (i * 37 + timeSec * (95 + (i % 4) * 20)) % H;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(timeSec * 4 + i);
        ctx.fillStyle = colors[i % colors.length];
        ctx.fillRect(-5, -3, 10, 6);
        ctx.restore();
      }
      ctx.restore();
    }

    drawDustPuffs(x, y, facing, timeSec) {
      const ctx = this.ctx;
      ctx.save();
      for (let i = 0; i < 3; i++) {
        const phase = (timeSec * 2.5 + i * 0.33) % 1;
        const px = x - facing * (28 + phase * 65);
        const py = y + 32 - phase * 22;
        const r = 8 + phase * 14;
        const alpha = (1 - phase) * 0.45;
        ctx.fillStyle = `rgba(254, 243, 199, ${alpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    drawWeatherOverlay(dims, weather, timeSec) {
      const ctx = this.ctx;
      const { W, H, groundY } = dims;
      const ms = timeSec * 1000;

      if (weather === "leaves") {
        for (let i = 0; i < 18; i++) {
          const lx = (i * 78 + ms / 11) % W;
          const ly = (i * 48 + Math.sin(ms / 220 + i) * 30 + ms / 28) % H;
          ctx.fillStyle = i % 2 === 0 ? "#f97316" : "#eab308";
          ctx.beginPath();
          ctx.ellipse(lx, ly, 8, 4, 0.5 + Math.sin(timeSec * 2 + i) * 0.4, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (weather === "rain") {
        // Dramatic storm mood tint + dark rolling storm clouds
        ctx.fillStyle = "rgba(15, 23, 42, 0.34)";
        ctx.fillRect(0, 0, W, H);

        ctx.fillStyle = "rgba(30, 41, 59, 0.82)";
        for (let c = 0; c < 6; c++) {
          const cx = ((c * 280 + timeSec * 18) % (W + 260)) - 130;
          ctx.beginPath();
          ctx.arc(cx, 55, 78, 0, Math.PI * 2);
          ctx.arc(cx + 68, 42, 92, 0, Math.PI * 2);
          ctx.arc(cx + 140, 58, 74, 0, Math.PI * 2);
          ctx.fill();
        }

        // Subtle periodic lightning flash
        if (timeSec % 4.2 > 3.95 && timeSec % 4.2 < 4.12) {
          ctx.fillStyle = "rgba(224, 242, 254, 0.28)";
          ctx.fillRect(0, 0, W, H);
        }

        // Slanted rain streaks + ground splash rings
        ctx.strokeStyle = "rgba(186, 230, 253, 0.58)";
        ctx.lineWidth = 1.8;
        for (let i = 0; i < 85; i++) {
          const rx = (i * 29 + ms / 3.5) % W;
          const ry = (i * 19 + ms * 1.65) % H;
          ctx.beginPath();
          ctx.moveTo(rx, ry);
          ctx.lineTo(rx - 10, ry + 26);
          ctx.stroke();
        }
        ctx.strokeStyle = "rgba(186, 230, 253, 0.4)";
        for (let s = 0; s < 10; s++) {
          const phase = (timeSec * 3.2 + s * 0.27) % 1;
          const sx = (s * 145 + 60) % W;
          const sy = groundY + 25 + (s % 3) * 18;
          ctx.beginPath();
          ctx.ellipse(sx, sy, 4 + phase * 16, 2 + phase * 5, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else if (weather === "night") {
        for (let i = 0; i < 24; i++) {
          const fx = (i * 65 + Math.sin(ms / 600 + i) * 40 + W) % W;
          const fy = H * 0.4 + ((i * 25 + Math.cos(ms / 500 + i) * 30 + 300) % (H * 0.45));
          const glow = Math.abs(Math.sin(ms / 400 + i));
          ctx.fillStyle = `rgba(234, 179, 8, ${(glow * 0.85).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(fx, fy, 3.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    drawCinematicVignette(dims) {
      const ctx = this.ctx;
      const { W, H } = dims;
      ctx.save();
      const vGrad = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.36, W / 2, H / 2, Math.max(W, H) * 0.72);
      vGrad.addColorStop(0, "rgba(0,0,0,0)");
      vGrad.addColorStop(1, "rgba(2,6,23,0.42)");
      ctx.fillStyle = vGrad;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    /* --------------------------------------------------------
       5. ARTICULATED MULTI-PART SKELETAL 2D CHARACTER RIGS
    -------------------------------------------------------- */
    drawTortoise(x, y, scale, walkCycle, viseme, action, timeSec) {
      const ctx = this.ctx;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, Math.abs(scale));

      const isMoving = action === "walk_slow" || action === "run_fast";
      const isWin = action === "celebrate";
      const breathe = 1 + Math.sin(timeSec * 3.2) * 0.02;
      const bob = isWin
        ? -Math.abs(Math.sin(walkCycle * 3.2)) * 34
        : isMoving
        ? -Math.abs(Math.sin(walkCycle * 2)) * 6
        : Math.sin(timeSec * 2.5) * 2;

      // Ground contact shadow
      ctx.fillStyle = "rgba(0, 0, 0, 0.28)";
      ctx.beginPath();
      ctx.ellipse(0, 38, 66 + bob * 0.25, 11, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.translate(0, bob);

      const skinGrad = ctx.createLinearGradient(0, -35, 0, 35);
      skinGrad.addColorStop(0, "#86efac");
      skinGrad.addColorStop(1, "#16a34a");

      const legSwing = isMoving ? Math.sin(walkCycle * 1.4) * 0.45 : 0;
      const legLiftA = isMoving ? Math.max(0, -Math.cos(walkCycle * 1.4)) * 7 : 0;
      const legLiftB = isMoving ? Math.max(0, Math.cos(walkCycle * 1.4)) * 7 : 0;

      // Far legs (darker shade for depth)
      ctx.fillStyle = "#15803d";
      ctx.strokeStyle = "#052e16";
      ctx.lineWidth = 3;
      ctx.save();
      ctx.translate(-32, 16 - legLiftB);
      ctx.rotate(legSwing);
      ctx.beginPath();
      ctx.ellipse(0, 12, 12, 18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.translate(28, 16 - legLiftA);
      ctx.rotate(-legSwing);
      ctx.beginPath();
      ctx.ellipse(0, 12, 12, 18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Cute wagging tail
      ctx.save();
      ctx.translate(-56, 8);
      ctx.rotate(Math.sin(timeSec * 6) * 0.2);
      ctx.fillStyle = skinGrad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(-18, -4, -14, 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Underbelly
      ctx.fillStyle = "#fde047";
      ctx.strokeStyle = "#854d0e";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(0, 10, 58, 14, 0, 0, Math.PI);
      ctx.fill();
      ctx.stroke();

      // Glossy Breathing Domed Shell
      ctx.save();
      ctx.scale(1, breathe);
      const shellGrad = ctx.createRadialGradient(-12, -26, 8, 0, -6, 68);
      shellGrad.addColorStop(0, "#4ade80");
      shellGrad.addColorStop(0.55, "#15803d");
      shellGrad.addColorStop(1, "#052e16");
      ctx.fillStyle = shellGrad;
      ctx.strokeStyle = "#052e16";
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.ellipse(0, 2, 62, 46, 0, Math.PI, 0, false);
      ctx.quadraticCurveTo(0, 16, -62, 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Shell Hexagonal Pattern + Specular Highlight
      ctx.strokeStyle = "rgba(134, 239, 172, 0.8)";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, -18, 18, 0, Math.PI * 2);
      ctx.arc(-30, -8, 13, 0, Math.PI * 2);
      ctx.arc(30, -8, 13, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = "rgba(255,255,255,0.22)";
      ctx.beginPath();
      ctx.ellipse(-18, -28, 18, 7, -0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Near legs (brighter shade)
      ctx.fillStyle = skinGrad;
      ctx.strokeStyle = "#14532d";
      ctx.lineWidth = 3.2;
      ctx.save();
      ctx.translate(-42, 16 - legLiftA);
      ctx.rotate(-legSwing);
      ctx.beginPath();
      ctx.ellipse(0, 13, 13, 19, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.translate(38, 16 - legLiftB);
      ctx.rotate(legSwing);
      ctx.beginPath();
      ctx.ellipse(0, 13, 13, 19, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Cute Red Bandana at Neck
      ctx.fillStyle = "#ef4444";
      ctx.strokeStyle = "#7f1d1d";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(46, -8);
      ctx.lineTo(66, 2);
      ctx.lineTo(50, 14);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Articulated Head (nods gently when speaking or walking)
      const headNod = Math.sin(timeSec * 4.5) * 0.06 + (viseme.jawOpen || 0) * 0.08;
      ctx.save();
      ctx.translate(58, -16);
      ctx.rotate(isWin ? -0.18 : headNod);

      ctx.fillStyle = skinGrad;
      ctx.strokeStyle = "#14532d";
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.ellipse(16, 0, 26, 20, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Rosy Cheek
      ctx.fillStyle = "rgba(251, 113, 133, 0.45)";
      ctx.beginPath();
      ctx.ellipse(18, 8, 6.5, 4, 0, 0, Math.PI * 2);
      ctx.fill();

      // Expressive Cartoon Eye + Eyebrow
      const isBlink = timeSec % 2.8 < 0.14;
      if (isBlink) {
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(14, -5);
        ctx.lineTo(28, -5);
        ctx.stroke();
      } else {
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(21, -5, 8.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#0f172a";
        ctx.beginPath();
        ctx.arc(24, -5, 4.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(25.5, -7.5, 2, 0, Math.PI * 2);
        ctx.fill();
      }
      // Expressive Eyebrow
      ctx.strokeStyle = "#14532d";
      ctx.lineWidth = 2.8;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(13, -16);
      ctx.quadraticCurveTo(21, isWin ? -22 : -19, 29, -15);
      ctx.stroke();

      // Real 5-State Bengali Viseme Mouth
      drawVisemeMouth(ctx, 27, 8, viseme, 1.0);
      ctx.restore();

      if (isWin) {
        ctx.font = "36px 'Noto Color Emoji', Arial, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("🏆", 0, -68);
      }

      ctx.restore();
    }

    drawHare(x, y, scale, walkCycle, viseme, action, timeSec) {
      const ctx = this.ctx;
      const facing = scale >= 0 ? 1 : -1;

      // Kick up cartoon dust puffs when running fast!
      if (action === "run_fast") {
        this.drawDustPuffs(x, y + 18, facing, timeSec);
      }

      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, Math.abs(scale));

      if (action === "sleep") {
        const sleepBreathe = 1 + Math.sin(timeSec * 2.2) * 0.04;
        ctx.fillStyle = "rgba(0, 0, 0, 0.24)";
        ctx.beginPath();
        ctx.ellipse(0, 42, 54, 10, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.save();
        ctx.scale(1, sleepBreathe);
        ctx.fillStyle = "#f8fafc";
        ctx.strokeStyle = "#475569";
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.ellipse(0, 18, 48, 26, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Blue vest while curled
        ctx.fillStyle = "#0ea5e9";
        ctx.beginPath();
        ctx.ellipse(-6, 18, 26, 22, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Draped floppy ears
        ctx.fillStyle = "#f8fafc";
        ctx.beginPath();
        ctx.ellipse(-18, 26, 30, 9, -0.18, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Peaceful closed eye
        ctx.strokeStyle = "#1e293b";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(24, 14, 7, 0.1 * Math.PI, 0.9 * Math.PI);
        ctx.stroke();
        ctx.restore();

        // Floating Zzz
        for (let i = 0; i < 2; i++) {
          const zPhase = (timeSec * 1.1 + i * 0.5) % 1;
          ctx.font = `bold ${22 - i * 5}px Arial, sans-serif`;
          ctx.fillStyle = `rgba(56, 189, 248, ${(1 - zPhase).toFixed(2)})`;
          ctx.fillText(i === 0 ? "Z" : "z", 38 + zPhase * 22 + i * 10, -zPhase * 42 - i * 10);
        }
        ctx.restore();
        return;
      }

      const isRun = action === "run_fast";
      const isTalk = action === "talk";
      const hopPhase = isRun ? walkCycle * 2.8 : walkCycle * 1.2;
      const hop = isRun ? Math.abs(Math.sin(hopPhase)) * 38 : Math.abs(Math.sin(hopPhase)) * 5;
      const stretch = isRun ? 1 + Math.sin(hopPhase * 2) * 0.08 : 1;

      // Ground shadow
      ctx.fillStyle = "rgba(0, 0, 0, 0.26)";
      ctx.beginPath();
      ctx.ellipse(0, 56, 40 - hop * 0.25, 10, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.translate(0, -hop);
      ctx.scale(1 / stretch, stretch);

      const furGrad = ctx.createRadialGradient(-8, -10, 8, 0, 0, 55);
      furGrad.addColorStop(0, "#ffffff");
      furGrad.addColorStop(0.8, "#f1f5f9");
      furGrad.addColorStop(1, "#cbd5e1");

      const legSwing = Math.sin(hopPhase) * (isRun ? 0.72 : 0.25);

      // Far leg
      ctx.fillStyle = "#cbd5e1";
      ctx.strokeStyle = "#475569";
      ctx.lineWidth = 3.2;
      ctx.save();
      ctx.translate(-8, 34);
      ctx.rotate(-legSwing);
      ctx.beginPath();
      ctx.ellipse(6, 14, 11, 22, 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Fluffy Tail
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(-36, 16, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Torso + Shaded Blue Cartoon Vest
      ctx.save();
      ctx.rotate(isRun ? 0.28 : 0.04);
      ctx.fillStyle = furGrad;
      ctx.beginPath();
      ctx.ellipse(0, 0, 34, 44, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      const vestGrad = ctx.createLinearGradient(0, -28, 0, 28);
      vestGrad.addColorStop(0, "#38bdf8");
      vestGrad.addColorStop(1, "#0284c7");
      ctx.fillStyle = vestGrad;
      ctx.strokeStyle = "#0369a1";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(2, 4, 30, 32, 0, -0.3, Math.PI + 0.3);
      ctx.fill();
      ctx.stroke();

      // Golden vest buttons
      ctx.fillStyle = "#fde047";
      ctx.beginPath();
      ctx.arc(16, -2, 3.5, 0, Math.PI * 2);
      ctx.arc(16, 12, 3.5, 0, Math.PI * 2);
      ctx.fill();

      // Articulated gesturing arm
      ctx.save();
      ctx.translate(12, -10);
      ctx.rotate(isTalk ? -0.5 + Math.sin(timeSec * 8) * 0.4 : -legSwing * 0.8);
      ctx.fillStyle = furGrad;
      ctx.strokeStyle = "#475569";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(16, 4, 18, 8, 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      ctx.restore();

      // Near leg
      ctx.fillStyle = furGrad;
      ctx.strokeStyle = "#475569";
      ctx.lineWidth = 3.2;
      ctx.save();
      ctx.translate(14, 34);
      ctx.rotate(legSwing);
      ctx.beginPath();
      ctx.ellipse(6, 14, 11, 22, 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Articulated Head + Physics-lagged Floppy Ears
      ctx.save();
      ctx.translate(14, -46);
      ctx.rotate(Math.sin(timeSec * 5) * 0.05 + (viseme.jawOpen || 0) * 0.06);

      // Back Ear (physics lag)
      const earLag = Math.sin(hopPhase - 0.6) * (isRun ? 0.35 : 0.14);
      ctx.save();
      ctx.translate(-8, -20);
      ctx.rotate(-0.2 + earLag);
      ctx.fillStyle = furGrad;
      ctx.beginPath();
      ctx.ellipse(0, -24, 11, 32, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#f9a8d4";
      ctx.beginPath();
      ctx.ellipse(0, -24, 5.5, 22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Front Ear
      ctx.save();
      ctx.translate(8, -20);
      ctx.rotate(0.18 + earLag * 0.85);
      ctx.fillStyle = furGrad;
      ctx.beginPath();
      ctx.ellipse(0, -24, 11, 32, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#f9a8d4";
      ctx.beginPath();
      ctx.ellipse(0, -24, 5.5, 22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Head Sphere
      ctx.fillStyle = furGrad;
      ctx.strokeStyle = "#475569";
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, 0, 27, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Rosy Cheek
      ctx.fillStyle = "rgba(244, 114, 182, 0.4)";
      ctx.beginPath();
      ctx.ellipse(8, 8, 6.5, 4, 0, 0, Math.PI * 2);
      ctx.fill();

      // Eye + Expressive Eyebrow
      const isBlink = (timeSec + 1.1) % 3.2 < 0.14;
      if (isBlink) {
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(4, -5);
        ctx.lineTo(16, -5);
        ctx.stroke();
      } else {
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(10, -5, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#0f172a";
        ctx.beginPath();
        ctx.arc(12.5, -5, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(14, -7.2, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = "#334155";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(3, isTalk ? -16 : -14);
      ctx.lineTo(17, isTalk ? -12 : -15);
      ctx.stroke();

      // Pink Nose + Whiskers
      ctx.fillStyle = "#ec4899";
      ctx.beginPath();
      ctx.ellipse(25, 2, 5, 3.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#64748b";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(22, 6);
      ctx.lineTo(36, 4);
      ctx.moveTo(22, 10);
      ctx.lineTo(34, 12);
      ctx.stroke();

      // Real 5-State Viseme Mouth
      drawVisemeMouth(ctx, 16, 12, viseme, 0.95);
      ctx.restore();

      ctx.restore();
    }

    // Colorful Cute Animated 2D Songbird (পাখি / চড়ুই / টিয়া)
    drawBird(x, y, scale, walkCycle, viseme, action, timeSec) {
      const ctx = this.ctx;
      const mouthOpen = viseme.jawOpen || 0;
      const flyHover = Math.sin(timeSec * 5.2) * 18;
      ctx.save();
      ctx.translate(x, y - 95 + flyHover);
      ctx.scale(scale, Math.abs(scale));

      // Tail feathers
      ctx.fillStyle = "#0284c7";
      ctx.strokeStyle = "#0c4a6e";
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(-28, 6);
      ctx.lineTo(-56, -8);
      ctx.lineTo(-50, 14);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Plump colorful bird body
      const bodyGrad = ctx.createRadialGradient(5, -8, 6, 0, 0, 38);
      bodyGrad.addColorStop(0, "#38bdf8");
      bodyGrad.addColorStop(1, "#0284c7");
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.ellipse(0, 0, 34, 24, -0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Warm golden chest
      ctx.fillStyle = "#fde047";
      ctx.beginPath();
      ctx.ellipse(12, 8, 18, 13, 0.2, 0, Math.PI * 2);
      ctx.fill();

      // Flapping articulated wing
      ctx.save();
      ctx.translate(-4, -4);
      ctx.rotate(Math.sin(timeSec * 14) * 0.55 - 0.15);
      ctx.fillStyle = "#0369a1";
      ctx.beginPath();
      ctx.ellipse(-6, -6, 26, 13, -0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Head
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.arc(24, -18, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Cute head crest feathers
      ctx.fillStyle = "#f59e0b";
      ctx.beginPath();
      ctx.ellipse(20, -36, 5, 9, -0.3, 0, Math.PI * 2);
      ctx.ellipse(27, -35, 4, 8, 0.2, 0, Math.PI * 2);
      ctx.fill();

      // Animated Beak
      const gap = mouthOpen * 6;
      ctx.fillStyle = "#f59e0b";
      ctx.strokeStyle = "#92400e";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(38, -22);
      ctx.lineTo(58, -17 - gap * 0.4);
      ctx.lineTo(38, -14);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(38, -14);
      ctx.lineTo(55, -12 + gap);
      ctx.lineTo(38, -8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Blinking Eye + Rosy Cheek
      const isBlink = timeSec % 2.7 < 0.14;
      if (isBlink) {
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(24, -20);
        ctx.lineTo(34, -20);
        ctx.stroke();
      } else {
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(29, -20, 6.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#0f172a";
        ctx.beginPath();
        ctx.arc(31, -20, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(32, -22, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = "rgba(251, 113, 133, 0.45)";
      ctx.beginPath();
      ctx.arc(28, -11, 4.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }

    drawCrow(x, y, scale, walkCycle, viseme) {
      const ctx = this.ctx;
      const mouthOpen = viseme.jawOpen || 0;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, Math.abs(scale));

      ctx.fillStyle = "rgba(0,0,0,0.2)";
      ctx.beginPath();
      ctx.ellipse(0, 42, 34, 8, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#1e293b";
      ctx.strokeStyle = "#020617";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(0, 0, 34, 24, -0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.save();
      ctx.translate(-5, -5);
      ctx.rotate(Math.sin(walkCycle * 3.5) * 0.35);
      ctx.fillStyle = "#0f172a";
      ctx.beginPath();
      ctx.ellipse(-6, -2, 27, 15, -0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = "#1e293b";
      ctx.beginPath();
      ctx.arc(28, -16, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      const beakGap = mouthOpen * 6;
      ctx.fillStyle = "#f59e0b";
      ctx.beginPath();
      ctx.moveTo(39, -19);
      ctx.lineTo(60, -15 - beakGap * 0.5);
      ctx.lineTo(39, -12);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(39, -12);
      ctx.lineTo(58, -10 + beakGap);
      ctx.lineTo(39, -6);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(32, -19, 4.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#000";
      ctx.beginPath();
      ctx.arc(33.5, -19, 2.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }

    drawPitcher(x, y, scale) {
      const ctx = this.ctx;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);

      ctx.fillStyle = "rgba(0,0,0,0.25)";
      ctx.beginPath();
      ctx.ellipse(0, 48, 38, 10, 0, 0, Math.PI * 2);
      ctx.fill();

      const clayGrad = ctx.createRadialGradient(-10, 5, 6, 0, 15, 40);
      clayGrad.addColorStop(0, "#ea580c");
      clayGrad.addColorStop(1, "#9a3412");
      ctx.fillStyle = clayGrad;
      ctx.strokeStyle = "#7c2d12";
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, 15, 36, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillRect(-15, -28, 30, 25);
      ctx.fillStyle = "#7c2d12";
      ctx.beginPath();
      ctx.ellipse(0, -28, 18, 7, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#38bdf8";
      ctx.beginPath();
      ctx.ellipse(0, 10, 18, 6, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }

    drawFox(x, y, scale, walkCycle, viseme, timeSec) {
      const ctx = this.ctx;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, Math.abs(scale));

      const bob = -Math.abs(Math.sin(walkCycle * 2)) * 6;
      ctx.fillStyle = "rgba(0,0,0,0.24)";
      ctx.beginPath();
      ctx.ellipse(0, 40, 48, 9, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.translate(0, bob);

      const foxGrad = ctx.createLinearGradient(0, -30, 0, 30);
      foxGrad.addColorStop(0, "#fb923c");
      foxGrad.addColorStop(1, "#c2410c");

      // Articulated legs
      const legSwing = Math.sin(walkCycle * 1.6) * 0.4;
      ctx.fillStyle = "#1e293b";
      [-24, 20].forEach((lx, i) => {
        ctx.save();
        ctx.translate(lx, 18);
        ctx.rotate(i === 0 ? legSwing : -legSwing);
        ctx.fillRect(-5, 0, 10, 22);
        ctx.restore();
      });

      // Bushy wagging tail
      ctx.save();
      ctx.translate(-42, 0);
      ctx.rotate(Math.sin(walkCycle * 2.2) * 0.25);
      ctx.fillStyle = foxGrad;
      ctx.strokeStyle = "#7c2d12";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(-20, -10, 32, 16, 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(-44, -18, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Body
      ctx.fillStyle = foxGrad;
      ctx.strokeStyle = "#7c2d12";
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.ellipse(0, 0, 44, 24, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Head + Snout
      ctx.save();
      ctx.translate(36, -22);
      ctx.rotate(Math.sin(timeSec * 4) * 0.05);
      ctx.fillStyle = foxGrad;
      ctx.beginPath();
      ctx.arc(0, 0, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(8, -8);
      ctx.lineTo(32, 0);
      ctx.lineTo(8, 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.ellipse(6, 7, 11, 7, 0, 0, Math.PI * 2);
      ctx.fill();

      // Pointed ears
      ctx.fillStyle = "#c2410c";
      ctx.beginPath();
      ctx.moveTo(-10, -16);
      ctx.lineTo(-4, -36);
      ctx.lineTo(6, -16);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Eye + Nose + Mouth
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(5, -4, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#0f172a";
      ctx.beginPath();
      ctx.arc(7, -4, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(32, 0, 3.8, 0, Math.PI * 2);
      ctx.fill();

      drawVisemeMouth(ctx, 14, 9, viseme, 0.8);
      ctx.restore();

      ctx.restore();
    }

    drawTiger(x, y, scale, walkCycle, viseme, timeSec) {
      const ctx = this.ctx;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, Math.abs(scale));

      const bob = -Math.abs(Math.sin(walkCycle * 2)) * 8;
      ctx.fillStyle = "rgba(0,0,0,0.24)";
      ctx.beginPath();
      ctx.ellipse(0, 44, 56, 10, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.translate(0, bob);

      // Wagging striped tail
      ctx.save();
      ctx.translate(-44, 0);
      ctx.rotate(Math.sin(walkCycle * 2.5) * 0.25);
      ctx.strokeStyle = "#f97316";
      ctx.lineWidth = 10;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(-28, -24, -42, -5);
      ctx.stroke();
      ctx.restore();

      // Articulated legs
      const legSwing = Math.sin(walkCycle * 1.5) * 0.4;
      ctx.fillStyle = "#fb923c";
      ctx.strokeStyle = "#7c2d12";
      ctx.lineWidth = 3;
      [-28, 24].forEach((lx, i) => {
        ctx.save();
        ctx.translate(lx, 18);
        ctx.rotate(i === 0 ? legSwing : -legSwing);
        ctx.beginPath();
        ctx.ellipse(0, 14, 12, 18, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      });

      // Shaded Body
      const tigerGrad = ctx.createLinearGradient(0, -28, 0, 32);
      tigerGrad.addColorStop(0, "#fb923c");
      tigerGrad.addColorStop(1, "#c2410c");
      ctx.fillStyle = tigerGrad;
      ctx.beginPath();
      ctx.ellipse(0, 2, 50, 29, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#1e293b";
      [-20, -4, 12].forEach((sx) => {
        ctx.beginPath();
        ctx.moveTo(sx, -25);
        ctx.lineTo(sx + 6, -4);
        ctx.lineTo(sx + 12, -25);
        ctx.fill();
      });

      // Articulated Head
      ctx.save();
      ctx.translate(46, -18);
      ctx.rotate(Math.sin(timeSec * 4) * 0.05);
      ctx.fillStyle = tigerGrad;
      ctx.beginPath();
      ctx.arc(0, 0, 27, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(-16, -22, 9, 0, Math.PI * 2);
      ctx.arc(14, -22, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#fff7ed";
      ctx.beginPath();
      ctx.ellipse(10, 7, 14, 11, 0, 0, Math.PI * 2);
      ctx.fill();

      const isBlink = timeSec % 3.0 < 0.14;
      if (isBlink) {
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(4, -7);
        ctx.lineTo(15, -7);
        ctx.stroke();
      } else {
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(9, -7, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#0f172a";
        ctx.beginPath();
        ctx.arc(11, -7, 3.8, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = "#be123c";
      ctx.beginPath();
      ctx.arc(19, 2, 4.2, 0, Math.PI * 2);
      ctx.fill();
      drawVisemeMouth(ctx, 13, 12, viseme, 0.9);
      ctx.restore();

      ctx.restore();
    }

    drawStoryProps(dims, dialogueText, timeSec) {
      if (!dialogueText) return;
      const ctx = this.ctx;
      const { W, groundY } = dims;
      const hasTree = /গাছ|চারা|বৃক্ষ|ফল|আম|বাগান|tree|plant/i.test(dialogueText);
      const hasWater = /পানি|জল|সেচ|water/i.test(dialogueText);

      if (hasTree) {
        const tx = W * 0.67;
        const ty = groundY + 14;
        const sway = Math.sin(timeSec * 1.9) * 5;
        ctx.save();
        ctx.translate(tx, ty);

        // Soft ground shadow under tree
        ctx.fillStyle = "rgba(15, 23, 42, 0.22)";
        ctx.beginPath();
        ctx.ellipse(0, 6, 72, 16, 0, 0, Math.PI * 2);
        ctx.fill();

        // Rich shaded tree trunk + roots + branches
        const trunkGrad = ctx.createLinearGradient(-22, 0, 22, 0);
        trunkGrad.addColorStop(0, "#5c2d0c");
        trunkGrad.addColorStop(0.45, "#92400e");
        trunkGrad.addColorStop(1, "#451a03");
        ctx.fillStyle = trunkGrad;
        ctx.strokeStyle = "#3b1704";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-26, 6);
        ctx.quadraticCurveTo(-15, -55, -14, -145);
        ctx.lineTo(14, -145);
        ctx.quadraticCurveTo(16, -55, 28, 6);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Branches
        ctx.strokeStyle = "#6b310a";
        ctx.lineWidth = 10;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(-6, -108);
        ctx.quadraticCurveTo(-36, -130, -52, -148);
        ctx.moveTo(6, -118);
        ctx.quadraticCurveTo(38, -138, 54, -152);
        ctx.stroke();

        // Layered sunlit storybook leafy canopy (gently swaying)
        ctx.save();
        ctx.translate(sway, 0);
        const drawPuff = (px, py, r, c1, c2) => {
          const g = ctx.createRadialGradient(px - r * 0.3, py - r * 0.35, r * 0.1, px, py, r);
          g.addColorStop(0, c1);
          g.addColorStop(1, c2);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.fill();
        };
        drawPuff(-56, -162, 54, "#22c55e", "#14532d");
        drawPuff(58, -160, 56, "#22c55e", "#14532d");
        drawPuff(-28, -206, 58, "#4ade80", "#15803d");
        drawPuff(34, -204, 54, "#4ade80", "#15803d");
        drawPuff(0, -172, 64, "#86efac", "#16a34a");
        drawPuff(0, -222, 48, "#86efac", "#16a34a");

        // Cute ripe mangoes / blossoms in canopy
        const fruits = [
          { x: -34, y: -158, c: "#fbbf24" },
          { x: 26, y: -180, c: "#fb923c" },
          { x: 46, y: -146, c: "#fbbf24" },
          { x: -12, y: -195, c: "#f472b6" },
        ];
        fruits.forEach((f) => {
          ctx.fillStyle = f.c;
          ctx.beginPath();
          ctx.arc(f.x, f.y, 7.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "rgba(255,255,255,0.65)";
          ctx.beginPath();
          ctx.arc(f.x - 2, f.y - 2, 2.2, 0, Math.PI * 2);
          ctx.fill();
        });
        ctx.restore();

        // Sparkling water puddle + ripples at roots when being watered
        if (hasWater) {
          ctx.fillStyle = "rgba(56, 189, 248, 0.45)";
          ctx.beginPath();
          ctx.ellipse(-28, 6, 38, 9, 0, 0, Math.PI * 2);
          ctx.fill();
          const rip = (timeSec * 1.8) % 1;
          ctx.strokeStyle = `rgba(224, 242, 254, ${(1 - rip) * 0.8})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.ellipse(-28, 6, 10 + rip * 26, 3 + rip * 6, 0, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Small grass tufts at base
        ctx.strokeStyle = "#15803d";
        ctx.lineWidth = 3.5;
        ctx.lineCap = "round";
        [-34, -22, 24, 36].forEach((gx) => {
          ctx.beginPath();
          ctx.moveTo(gx, 8);
          ctx.quadraticCurveTo(gx + 3, -6, gx + 7, -14);
          ctx.stroke();
        });

        ctx.restore();
      }

      // Contextual Books / Study Prop
      if (/বই|স্কুল|পড়|পড়|লেখ|শিক্ষা|book|school/i.test(dialogueText)) {
        const bx = W * 0.69;
        const by = groundY + 12;
        ctx.save();
        ctx.translate(bx, by);
        ctx.fillStyle = "rgba(15,23,42,0.22)";
        ctx.beginPath();
        ctx.ellipse(0, 6, 46, 10, 0, 0, Math.PI * 2);
        ctx.fill();
        // Stacked colorful books
        const books = [
          { y: -12, w: 66, c: "#ef4444" },
          { y: -26, w: 58, c: "#3b82f6" },
          { y: -40, w: 50, c: "#f59e0b" },
        ];
        books.forEach((b) => {
          ctx.fillStyle = b.c;
          ctx.strokeStyle = "#1e293b";
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.roundRect(-b.w / 2, b.y, b.w, 14, 3);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = "#fef9c3";
          ctx.fillRect(-b.w / 2 + 5, b.y + 3, b.w - 10, 8);
        });
        ctx.restore();
      }

      // Contextual Gift / Treasure Chest Prop
      if (/উপহার|পুরস্কার|সোনা|ধন|gift|treasure/i.test(dialogueText)) {
        const gx = W * 0.68;
        const gy = groundY + 12;
        const glow = 0.5 + 0.35 * Math.sin(timeSec * 4);
        ctx.save();
        ctx.translate(gx, gy);
        const rad = ctx.createRadialGradient(0, -24, 6, 0, -24, 58);
        rad.addColorStop(0, `rgba(253, 224, 71, ${glow.toFixed(2)})`);
        rad.addColorStop(1, "rgba(253, 224, 71, 0)");
        ctx.fillStyle = rad;
        ctx.beginPath();
        ctx.arc(0, -24, 58, 0, Math.PI * 2);
        ctx.fill();
        // Gift Box
        ctx.fillStyle = "#e11d48";
        ctx.strokeStyle = "#881337";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.roundRect(-28, -42, 56, 44, 6);
        ctx.fill();
        ctx.stroke();
        // Golden Ribbon
        ctx.fillStyle = "#fbbf24";
        ctx.fillRect(-6, -42, 12, 44);
        ctx.fillRect(-28, -26, 56, 10);
        // Bow on top
        ctx.beginPath();
        ctx.ellipse(-10, -48, 11, 6, -0.3, 0, Math.PI * 2);
        ctx.ellipse(10, -48, 11, 6, 0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Contextual Fruit / Food Basket Prop
      if (/খাবার|রুটি|ভাত|মিষ্টি|ফল|ঝুড়ি|ঝুড়ি|food|fruit/i.test(dialogueText) && !hasTree) {
        const fx = W * 0.68;
        const fy = groundY + 12;
        ctx.save();
        ctx.translate(fx, fy);
        ctx.fillStyle = "#b45309";
        ctx.strokeStyle = "#451a03";
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(-30, -22);
        ctx.lineTo(30, -22);
        ctx.lineTo(22, 4);
        ctx.lineTo(-22, 4);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Colorful fruits inside
        [
          { x: -12, y: -26, c: "#ef4444" },
          { x: 2, y: -30, c: "#fbbf24" },
          { x: 14, y: -25, c: "#22c55e" },
        ].forEach((fr) => {
          ctx.fillStyle = fr.c;
          ctx.beginPath();
          ctx.arc(fr.x, fr.y, 10, 0, Math.PI * 2);
          ctx.fill();
        });
        ctx.restore();
      }
    }

    drawKid(x, y, scale, walkCycle, viseme, timeSec, isGirl = false, isWatering = false, emotion = "neutral", charStyle = null) {
      const ctx = this.ctx;
      const st = charStyle || {};
      const shirtMain = st.shirtColor || (isGirl ? "#ec4899" : "#0ea5e9");
      const hairCol = st.hairColor || "#1e1b4b";
      const skinPalettes = {
        fair: ["#fff0e0", "#fbd1ad", "#e3a67b"],
        warm: ["#ffe1c4", "#f6b98b", "#df9662"],
        tan: ["#f1c29b", "#d69464", "#b56e3f"],
        deep: ["#c68658", "#9a5d36", "#6e3c1e"],
      };
      const [skinLight, skinMid, skinDark] = skinPalettes[st.skinTone] || skinPalettes.warm;
      const accessory = st.accessory || "none";
      ctx.save();
      ctx.translate(x, y - 16);
      // Larger, charming storybook proportions
      const s = 1.38;
      ctx.scale(scale * s, Math.abs(scale) * s);

      const bob = -Math.abs(Math.sin(walkCycle * 1.8)) * 4.5;
      const breathe = Math.sin(timeSec * 2.8) * 1.2;

      // Ground contact shadow
      ctx.fillStyle = "rgba(15, 23, 42, 0.28)";
      ctx.beginPath();
      ctx.ellipse(0, 62, 34, 9, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.translate(0, bob);

      const legSwing = isWatering ? 0.06 : Math.sin(walkCycle * 1.5) * 0.34;
      const armSwing = Math.sin(walkCycle * 1.5) * 0.32;

      // --- 1. BACK ARM ---
      ctx.save();
      ctx.translate(-14, -10);
      ctx.rotate(isWatering ? -0.35 : -armSwing - 0.15);
      // Sleeve
      ctx.fillStyle = shirtMain;
      ctx.strokeStyle = "#1e293b";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(-7, -2, 14, 18, 6);
      ctx.fill();
      ctx.stroke();
      // Forearm & hand
      ctx.fillStyle = skinMid;
      ctx.beginPath();
      ctx.roundRect(-5, 13, 10, 18, 5);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 33, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // --- 2. ARTICULATED LEGS & SHOES ---
      [-9, 10].forEach((lx, i) => {
        ctx.save();
        ctx.translate(lx, 24);
        ctx.rotate(i === 0 ? legSwing : -legSwing);

        // Pants / Leggings
        const pantGrad = ctx.createLinearGradient(-7, 0, 7, 28);
        if (isGirl) {
          pantGrad.addColorStop(0, "#fde68a");
          pantGrad.addColorStop(1, "#f59e0b");
        } else {
          pantGrad.addColorStop(0, "#334155");
          pantGrad.addColorStop(1, "#1e293b");
        }
        ctx.fillStyle = pantGrad;
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.roundRect(-7, 0, 14, 27, 5);
        ctx.fill();
        ctx.stroke();

        // Cute Sneakers / Shoes
        ctx.fillStyle = isGirl ? "#e11d48" : "#dc2626";
        ctx.beginPath();
        ctx.roundRect(-7, 24, 19, 10, 5);
        ctx.fill();
        ctx.stroke();
        // White shoe sole
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(-6, 31, 17, 3);
        ctx.restore();
      });

      // --- 3. TORSO (BENGALI KURTA / STORYBOOK TUNIC) ---
      ctx.save();
      ctx.translate(0, breathe * 0.5);
      const shirtGrad = ctx.createLinearGradient(-22, -22, 22, 30);
      shirtGrad.addColorStop(0, shirtMain);
      shirtGrad.addColorStop(1, shirtMain);
      ctx.fillStyle = shirtGrad;
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      if (isGirl) {
        ctx.moveTo(-16, -20);
        ctx.lineTo(16, -20);
        ctx.quadraticCurveTo(24, 6, 30, 32);
        ctx.quadraticCurveTo(0, 38, -30, 32);
        ctx.quadraticCurveTo(-24, 6, -16, -20);
      } else {
        ctx.moveTo(-17, -20);
        ctx.lineTo(17, -20);
        ctx.quadraticCurveTo(22, 4, 20, 29);
        ctx.quadraticCurveTo(0, 33, -20, 29);
        ctx.quadraticCurveTo(-22, 4, -17, -20);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Collar & Kurta placket detail
      ctx.fillStyle = "#fef3c7";
      ctx.beginPath();
      ctx.moveTo(-9, -20);
      ctx.lineTo(0, -10);
      ctx.lineTo(9, -20);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(0, -4, 2.2, 0, Math.PI * 2);
      ctx.arc(0, 4, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // --- 4. NECK & EXPRESSIVE STORYBOOK HEAD (3/4 VIEW) ---
      ctx.save();
      ctx.translate(0, -24 + breathe);
      ctx.rotate(Math.sin(timeSec * 2.2) * 0.03);

      // Neck
      ctx.fillStyle = skinDark;
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-6, -4, 12, 12, 4);
      ctx.fill();
      ctx.stroke();

      // Back hair for girl (twin braids/ponytails)
      if (isGirl) {
        ctx.fillStyle = hairCol;
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.ellipse(-24, -18, 10, 16, 0.35, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(22, -16, 9, 14, -0.35, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Cute ribbons
        ctx.fillStyle = "#fbbf24";
        ctx.beginPath();
        ctx.arc(-22, -29, 5, 0, Math.PI * 2);
        ctx.arc(20, -27, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Head with soft radial skin shading
      const skinGrad = ctx.createRadialGradient(4, -30, 4, 0, -24, 30);
      skinGrad.addColorStop(0, skinLight);
      skinGrad.addColorStop(0.7, skinMid);
      skinGrad.addColorStop(1, skinDark);
      ctx.fillStyle = skinGrad;
      ctx.strokeStyle = "#1e293b";
      ctx.lineWidth = 2.3;
      ctx.beginPath();
      ctx.ellipse(0, -25, 25, 26, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Left Ear
      ctx.fillStyle = skinMid;
      ctx.beginPath();
      ctx.arc(-23, -23, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Styled Hair Cap + Front Bangs + Gloss Highlight
      ctx.fillStyle = hairCol;
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, -28, 26, Math.PI * 0.96, Math.PI * 2.04);
      ctx.quadraticCurveTo(22, -38, 12, -35);
      ctx.quadraticCurveTo(4, -42, -4, -34);
      ctx.quadraticCurveTo(-14, -40, -24, -27);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Hair shine arc
      ctx.strokeStyle = "rgba(255,255,255,0.28)";
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(-2, -33, 17, Math.PI * 1.18, Math.PI * 1.65);
      ctx.stroke();

      // Expressive Eyebrows (emotion-aware)
      ctx.strokeStyle = "#1e1b4b";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      if (emotion === "sad") {
        ctx.moveTo(-4, -33);
        ctx.quadraticCurveTo(1, -37, 6, -38);
        ctx.moveTo(11, -38);
        ctx.quadraticCurveTo(15, -37, 20, -33);
      } else if (emotion === "scared" || emotion === "surprised") {
        ctx.moveTo(-4, -38);
        ctx.quadraticCurveTo(1, -43, 6, -38);
        ctx.moveTo(11, -38);
        ctx.quadraticCurveTo(15, -43, 20, -38);
      } else {
        ctx.moveTo(-4, -35);
        ctx.quadraticCurveTo(1, -38, 6, -35);
        ctx.moveTo(11, -35);
        ctx.quadraticCurveTo(15, -38, 20, -35);
      }
      ctx.stroke();

      // TWO Expressive Glossy Storybook Eyes (3/4 view + emotion overlays)
      const isBlink = timeSec % 3.1 < 0.14;
      const drawEye = (ex, ey, rx, ry) => {
        if (emotion === "happy" && !isBlink) {
          ctx.strokeStyle = "#0f172a";
          ctx.lineWidth = 2.8;
          ctx.beginPath();
          ctx.arc(ex, ey + 2, rx, Math.PI * 1.12, Math.PI * 1.88);
          ctx.stroke();
        } else if (isBlink) {
          ctx.strokeStyle = "#0f172a";
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(ex - rx, ey);
          ctx.quadraticCurveTo(ex, ey + 3, ex + rx, ey);
          ctx.stroke();
        } else {
          // Sclera
          ctx.fillStyle = "#ffffff";
          ctx.strokeStyle = "#0f172a";
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.ellipse(ex, ey, rx, ry, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          // Warm dark brown iris
          const pupilScale = emotion === "scared" ? 0.48 : 0.62;
          ctx.fillStyle = "#3b1d0a";
          ctx.beginPath();
          ctx.ellipse(ex + 1.2, ey + 0.5, rx * pupilScale, ry * (pupilScale + 0.05), 0, 0, Math.PI * 2);
          ctx.fill();
          // Pupil
          ctx.fillStyle = "#0f172a";
          ctx.beginPath();
          ctx.arc(ex + 1.5, ey + 0.5, rx * (pupilScale * 0.55), 0, Math.PI * 2);
          ctx.fill();
          // Glossy white catchlights
          ctx.fillStyle = "#ffffff";
          ctx.beginPath();
          ctx.arc(ex - 0.5, ey - 1.8, 1.9, 0, Math.PI * 2);
          ctx.arc(ex + 2.4, ey + 2.0, 0.9, 0, Math.PI * 2);
          ctx.fill();
        }
      };
      drawEye(1, -25, 5.4, 6.2);
      drawEye(15, -25, 4.6, 5.8);

      // Animated teardrops for sad / sweatdrop for scared
      if (emotion === "sad") {
        const dropY = -18 + ((timeSec * 14) % 10);
        ctx.fillStyle = "rgba(56, 189, 248, 0.85)";
        ctx.beginPath();
        ctx.ellipse(-1, dropY, 2.2, 3.6, 0, 0, Math.PI * 2);
        ctx.ellipse(15, dropY + 2, 2.0, 3.2, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (emotion === "scared") {
        ctx.fillStyle = "rgba(125, 211, 252, 0.9)";
        ctx.beginPath();
        ctx.ellipse(-14, -32 + Math.sin(timeSec * 6) * 2, 2.6, 4.5, 0.2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Cute Nose
      ctx.strokeStyle = "#b46c3e";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(9, -22);
      ctx.quadraticCurveTo(12, -19, 9, -17);
      ctx.stroke();

      // Soft Rosy Cheeks
      ctx.fillStyle = "rgba(244, 114, 182, 0.32)";
      ctx.beginPath();
      ctx.ellipse(-6, -17, 5, 3, 0, 0, Math.PI * 2);
      ctx.ellipse(19, -17, 4.2, 2.8, 0, 0, Math.PI * 2);
      ctx.fill();

      // Expressive Mouth / Lip-Sync
      drawVisemeMouth(ctx, 8, -11, viseme, 0.85);

      // Optional Modular Accessories (glasses / crown / cap)
      if (accessory === "glasses") {
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(1, -25, 7.2, 0, Math.PI * 2);
        ctx.arc(15, -25, 6.4, 0, Math.PI * 2);
        ctx.moveTo(8.2, -25);
        ctx.lineTo(8.8, -25);
        ctx.stroke();
      } else if (accessory === "crown") {
        ctx.fillStyle = "#fbbf24";
        ctx.strokeStyle = "#92400e";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-16, -45);
        ctx.lineTo(-18, -62);
        ctx.lineTo(-7, -53);
        ctx.lineTo(0, -66);
        ctx.lineTo(7, -53);
        ctx.lineTo(18, -62);
        ctx.lineTo(16, -45);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (accessory === "cap") {
        ctx.fillStyle = "#dc2626";
        ctx.strokeStyle = "#7f1d1d";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, -34, 25, Math.PI, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(16, -34, 18, 5, 0.08, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();

      // --- 5. FRONT ARM (+ CONTEXTUAL WATERING CAN WHEN WATERING) ---
      ctx.save();
      ctx.translate(15, -10);
      const frontArmAngle = isWatering
        ? -0.25 + Math.sin(timeSec * 3.2) * 0.08
        : armSwing + 0.15;
      ctx.rotate(frontArmAngle);
      // Sleeve
      ctx.fillStyle = shirtMain;
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(-7, -2, 14, 18, 6);
      ctx.fill();
      ctx.stroke();
      // Forearm & Hand
      ctx.fillStyle = skinMid;
      ctx.beginPath();
      ctx.roundRect(-5, 13, 10, 18, 5);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 33, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Cute Watering Can + Pouring Water Stream!
      if (isWatering) {
        ctx.save();
        ctx.translate(8, 34);
        ctx.rotate(0.28);
        // Can body
        ctx.fillStyle = "#2563eb";
        ctx.strokeStyle = "#1e3a8a";
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.roundRect(-10, -10, 26, 22, 5);
        ctx.fill();
        ctx.stroke();
        // Spout
        ctx.beginPath();
        ctx.moveTo(15, 2);
        ctx.lineTo(34, -10);
        ctx.lineTo(36, -4);
        ctx.lineTo(15, 10);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Animated sparkling water droplets
        for (let d = 0; d < 6; d++) {
          const phase = (timeSec * 3.5 + d * 0.17) % 1;
          const dx = 37 + phase * 30;
          const dy = -6 + phase * phase * 42;
          ctx.fillStyle = `rgba(125, 211, 252, ${(1 - phase * 0.6).toFixed(2)})`;
          ctx.beginPath();
          ctx.ellipse(dx, dy, 3.2, 5, 0.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
      ctx.restore();

      ctx.restore();
    }

    drawElder(x, y, scale, walkCycle, viseme, timeSec, isKing = false) {
      const ctx = this.ctx;
      ctx.save();
      ctx.translate(x, y - 20);
      const s = 1.48;
      ctx.scale(scale * s, Math.abs(scale) * s);

      const bob = -Math.abs(Math.sin(walkCycle * 1.4)) * 3;
      ctx.fillStyle = "rgba(15, 23, 42, 0.28)";
      ctx.beginPath();
      ctx.ellipse(0, 66, 36, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.translate(0, bob);

      // Legs / Pajama
      const legSwing = Math.sin(walkCycle * 1.2) * 0.25;
      [-9, 10].forEach((lx, i) => {
        ctx.save();
        ctx.translate(lx, 28);
        ctx.rotate(i === 0 ? legSwing : -legSwing);
        ctx.fillStyle = isKing ? "#fef3c7" : "#f8fafc";
        ctx.strokeStyle = "#1e293b";
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.roundRect(-7, 0, 14, 28, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = isKing ? "#b45309" : "#78350f";
        ctx.beginPath();
        ctx.roundRect(-7, 25, 19, 9, 4);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      });

      // Bengali Panjabi / Royal Cloak
      const robeGrad = ctx.createLinearGradient(-24, -22, 24, 34);
      if (isKing) {
        robeGrad.addColorStop(0, "#dc2626");
        robeGrad.addColorStop(1, "#7f1d1d");
      } else {
        robeGrad.addColorStop(0, "#fef3c7");
        robeGrad.addColorStop(1, "#d97706");
      }
      ctx.fillStyle = robeGrad;
      ctx.strokeStyle = "#1e293b";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-19, -22);
      ctx.lineTo(19, -22);
      ctx.quadraticCurveTo(26, 8, 24, 36);
      ctx.quadraticCurveTo(0, 42, -24, 36);
      ctx.quadraticCurveTo(-26, 8, -19, -22);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Golden Royal Sash / Scarf
      ctx.fillStyle = isKing ? "#fbbf24" : "#15803d";
      ctx.beginPath();
      ctx.moveTo(-16, -20);
      ctx.lineTo(18, 22);
      ctx.lineTo(10, 28);
      ctx.lineTo(-20, -12);
      ctx.closePath();
      ctx.fill();

      // Head
      ctx.save();
      ctx.translate(0, -26);
      const skinGrad = ctx.createRadialGradient(4, -28, 4, 0, -24, 28);
      skinGrad.addColorStop(0, "#fbd3b0");
      skinGrad.addColorStop(1, "#d48d5d");
      ctx.fillStyle = skinGrad;
      ctx.strokeStyle = "#1e293b";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(0, -24, 24, 25, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Hair / White Beard / Golden Crown
      if (isKing) {
        // Golden Jeweled Crown
        ctx.fillStyle = "#fbbf24";
        ctx.strokeStyle = "#92400e";
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(-22, -40);
        ctx.lineTo(-25, -62);
        ctx.lineTo(-10, -50);
        ctx.lineTo(0, -68);
        ctx.lineTo(10, -50);
        ctx.lineTo(25, -62);
        ctx.lineTo(22, -40);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Crown Jewels
        ctx.fillStyle = "#e11d48";
        ctx.beginPath();
        ctx.arc(0, -49, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#38bdf8";
        ctx.beginPath();
        ctx.arc(-13, -47, 3, 0, Math.PI * 2);
        ctx.arc(13, -47, 3, 0, Math.PI * 2);
        ctx.fill();
        // Royal Mustache
        ctx.fillStyle = "#1e293b";
        ctx.beginPath();
        ctx.ellipse(2, -13, 8, 3.5, -0.2, 0, Math.PI * 2);
        ctx.ellipse(15, -13, 8, 3.5, 0.2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Elder white hair & kind beard + round glasses
        ctx.fillStyle = "#e2e8f0";
        ctx.beginPath();
        ctx.arc(0, -28, 24, Math.PI * 0.98, Math.PI * 2.02);
        ctx.fill();
        // Flowing white beard
        ctx.beginPath();
        ctx.moveTo(-16, -16);
        ctx.quadraticCurveTo(4, 10, 20, -14);
        ctx.quadraticCurveTo(4, -6, -16, -16);
        ctx.fill();
        ctx.strokeStyle = "#94a3b8";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      // Eyes
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(1, -26, 4.6, 5.2, 0, 0, Math.PI * 2);
      ctx.ellipse(14, -26, 4.2, 4.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#0f172a";
      ctx.beginPath();
      ctx.arc(2.5, -26, 2.2, 0, Math.PI * 2);
      ctx.arc(15.2, -26, 2.0, 0, Math.PI * 2);
      ctx.fill();

      if (!isKing) {
        // Round gold glasses for Elder
        ctx.strokeStyle = "#b45309";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(1, -26, 6.2, 0, Math.PI * 2);
        ctx.arc(14, -26, 5.6, 0, Math.PI * 2);
        ctx.stroke();
      }

      drawVisemeMouth(ctx, 8, -10, viseme, 0.78);
      ctx.restore();

      // Front arm + Wooden Walking Stick (for elder) or Royal Scepter (for king)
      ctx.save();
      ctx.translate(16, -10);
      ctx.rotate(0.15 + Math.sin(walkCycle * 1.2) * 0.12);
      ctx.fillStyle = isKing ? "#dc2626" : "#fde68a";
      ctx.strokeStyle = "#1e293b";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(-7, -2, 14, 24, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#f2ae7e";
      ctx.beginPath();
      ctx.arc(0, 26, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Stick / Scepter
      ctx.strokeStyle = isKing ? "#fbbf24" : "#78350f";
      ctx.lineWidth = 4.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(4, 18);
      ctx.lineTo(12, 74);
      ctx.stroke();
      if (isKing) {
        ctx.fillStyle = "#e11d48";
        ctx.beginPath();
        ctx.arc(3, 14, 6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      ctx.restore();
    }

    drawCustomCharacter(x, y, scale, walkCycle, viseme, action, imageUrl) {
      const ctx = this.ctx;
      const img = this.getImage(imageUrl);
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, Math.abs(scale));

      const isRun = action === "run_fast";
      const isWin = action === "celebrate";
      const bounce = isWin
        ? Math.abs(Math.sin(walkCycle * 4)) * 34
        : isRun
        ? Math.abs(Math.sin(walkCycle * 4)) * 24
        : Math.abs(Math.sin(walkCycle * 2)) * 8;
      const talkSquash = 1 + (viseme.jawOpen || 0) * 0.04;

      ctx.fillStyle = "rgba(0,0,0,0.24)";
      ctx.beginPath();
      ctx.ellipse(0, 48, 46, 10, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.translate(0, -bounce);
      ctx.scale(1 / talkSquash, talkSquash);

      if (img) {
        const targetH = 155;
        const targetW = (img.width / Math.max(1, img.height)) * targetH;
        ctx.drawImage(img, -targetW / 2, -targetH + 46, targetW, targetH);
      } else {
        ctx.fillStyle = "#38bdf8";
        ctx.beginPath();
        ctx.arc(0, -20, 38, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    /* --------------------------------------------------------
       6. SUBTITLE BAR & WATERMARK
    -------------------------------------------------------- */
    drawSubtitleBar(dims, dialogueText, progress = 0) {
      if (!dialogueText) return;
      const ctx = this.ctx;
      const { W, H, isVertical } = dims;
      ctx.save();
      const fontSize = isVertical ? 28 : 30;
      ctx.font = `800 ${fontSize}px "Noto Sans Bengali", "Hind Siliguri", sans-serif`;
      const maxTextW = W - (isVertical ? 80 : 260);
      const lines = wrapTextLines(ctx, dialogueText, maxTextW);
      if (lines.length === 0) {
        ctx.restore();
        return;
      }

      const lineH = fontSize + 12;
      const boxH = lines.length * lineH + 30;
      const boxW = W - (isVertical ? 44 : 200);
      const boxX = (W - boxW) / 2;
      const boxY = H - boxH - (isVertical ? 80 : 24);

      drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 18);
      ctx.fillStyle = "rgba(6, 9, 17, 0.84)";
      ctx.fill();
      ctx.lineWidth = 2.8;
      ctx.strokeStyle = "rgba(251, 191, 36, 0.85)";
      ctx.stroke();

      // Word-by-word karaoke highlight in golden yellow
      const allWords = String(dialogueText).trim().split(/\s+/);
      const activeWordIdx = Math.min(allWords.length - 1, Math.floor(clamp(progress, 0, 0.999) * allWords.length));
      let globalWordCounter = 0;

      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.shadowColor = "rgba(0,0,0,0.9)";
      ctx.shadowBlur = 5;

      lines.forEach((line, idx) => {
        const lineWords = line.split(/\s+/);
        const totalLineW = ctx.measureText(line).width;
        let curX = (W - totalLineW) / 2;
        const curY = boxY + 26 + idx * lineH + 7;

        lineWords.forEach((word) => {
          const isCurrent = globalWordCounter === activeWordIdx;
          const isSpoken = globalWordCounter < activeWordIdx;
          ctx.fillStyle = isCurrent ? "#fde047" : isSpoken ? "#ffffff" : "#cbd5e1";
          ctx.fillText(word, curX, curY);
          curX += ctx.measureText(word + " ").width;
          globalWordCounter++;
        });
      });

      ctx.restore();
    }

    drawWatermark(dims, watermarkText) {
      if (!watermarkText) return;
      const ctx = this.ctx;
      const { W } = dims;
      ctx.save();
      ctx.font = 'bold 18px "Noto Sans Bengali", "Segoe UI", sans-serif';
      const padX = 16;
      const textW = ctx.measureText(watermarkText).width;
      const boxW = textW + padX * 2;
      const boxH = 34;
      const boxX = W - boxW - 22;
      const boxY = 20;

      drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 17);
      ctx.fillStyle = "rgba(15, 23, 42, 0.58)";
      ctx.fill();
      ctx.strokeStyle = "rgba(245, 158, 11, 0.55)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(watermarkText, boxX + boxW / 2, boxY + boxH / 2 + 1);
      ctx.restore();
    }

    /* --------------------------------------------------------
       7. MAIN SCENE RENDERER (Deterministic)
    -------------------------------------------------------- */
    renderScene(scene, opts) {
      const ctx = this.ctx;
      const elapsedSec = Number((opts && opts.elapsedSec) || 0);
      const isPlaying = Boolean(opts && opts.isPlaying);
      const weather = (opts && opts.weather) || scene.weather || "sun";
      const lighting = (opts && opts.lighting) || scene.lighting || "morning";
      const biome = (opts && opts.biome) || scene.biome || "forest";
      const bgImageUrl = (opts && opts.bgImageUrl) || scene.bgImageUrl || "";
      const showSubtitles = Boolean(opts && opts.showSubtitles);
      const fadeEdges = Boolean(opts && opts.fadeEdges);

      const dur = Math.max(0.5, Number(scene.duration || 6.0));
      const progress = clamp(elapsedSec / dur, 0, 1);

      const dims = this._beginLogical();
      const { W, H, groundY, isVertical } = dims;

      const transition = scene.transition || "fade";
      const transDur = 0.45;
      const inT = clamp(elapsedSec / transDur, 0, 1);

      const panOffset = scene.camera === "pan_track" ? elapsedSec * 65 : elapsedSec * 12;
      let camZoom = 1.0;
      if (transition === "zoom_in" && inT < 1) {
        camZoom = 1.18 - 0.18 * easeInOut(inT);
      }
      let focusX = W * 0.5;
      let focusY = groundY - 40;

      if (scene.camera === "dialogue_zoom") {
        camZoom = 1.0 + 0.16 * easeInOut(clamp(progress * 2.5, 0, 1));
        if (scene.chars && scene.chars.length > 0) {
          let sumX = 0;
          scene.chars.forEach((c) => {
            sumX += Number(c.x || 0.5) * W;
          });
          focusX = sumX / scene.chars.length;
        }
      }

      ctx.save();
      if (transition === "slide_left" && inT < 1) {
        ctx.translate((1 - easeInOut(inT)) * W, 0);
      }
      if (camZoom !== 1.0) {
        ctx.translate(focusX, focusY);
        ctx.scale(camZoom, camZoom);
        ctx.translate(-focusX, -focusY);
      }

      // 1. High-Res Painted 2D Storybook Environment
      this.drawEnvironment(dims, biome, lighting, panOffset, elapsedSec, bgImageUrl);

      // 2. Weather Overlay
      this.drawWeatherOverlay(dims, weather, elapsedSec);

      // 2.5 Contextual Storybook Props (e.g., swaying tree/sapling when story mentions গাছ/ফল)
      this.drawStoryProps(dims, scene.dialogue, elapsedSec);
      const isWateringScene = /পানি|জল|সেচ|water/i.test(scene.dialogue || "");

      // 2.6 User-Placed Props (Searchable Props Library)
      (scene.props || []).forEach((pr) => {
        const px = Number(pr.x || 0.72) * W;
        const py = Number(pr.y || 0.55) * H;
        const sz = Math.round(58 * (Number(pr.scale) || 1));
        ctx.save();
        ctx.translate(px, py);
        if (pr.rotation) ctx.rotate((Number(pr.rotation) * Math.PI) / 180);
        ctx.font = `${sz}px "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.shadowColor = "rgba(0,0,0,0.35)";
        ctx.shadowBlur = 10;
        ctx.fillText(pr.emoji || "⭐", 0, 0);
        ctx.restore();
      });

      // 2.7 User-Placed Text Overlays (Bangla / English Floating Titles & Callouts)
      (scene.texts || []).forEach((tx) => {
        if (!tx || !tx.text) return;
        const txX = Number(tx.x || 0.5) * W;
        const txY = Number(tx.y || 0.18) * H;
        const fs = Number(tx.fontSize || 38);
        ctx.save();
        ctx.font = `800 ${fs}px "Noto Sans Bengali", "Hind Siliguri", sans-serif`;
        const textW = ctx.measureText(tx.text).width;
        const padX = 22;
        const padY = 12;
        drawRoundedRect(ctx, txX - textW / 2 - padX, txY - fs / 2 - padY, textW + padX * 2, fs + padY * 2, 14);
        ctx.fillStyle = tx.bgColor || "rgba(15, 23, 42, 0.78)";
        ctx.fill();
        ctx.strokeStyle = tx.color || "#fde047";
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.fillStyle = tx.color || "#ffffff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(tx.text, txX, txY + 2);
        ctx.restore();
      });

      // 3. Articulated Multi-Part Skeletal Characters
      const walkCycle = (elapsedSec * 5.8) % (Math.PI * 2);
      const viseme = sampleViseme(scene.visemes, elapsedSec, isPlaying);
      const baseScale = isVertical ? 1.15 : 1.25;
      let hasCelebrate = false;

      (scene.chars || []).forEach((c, cIdx) => {
        if (c.action === "celebrate") hasCelebrate = true;
        const startX = Number(c.x || 0.5) * W;
        const startY = c.y !== undefined ? Number(c.y) * H : groundY;
        let charX = startX;
        let charY = startY;

        // Custom Motion Path (A -> B with easing)
        if (c.pathEndX !== undefined && c.pathEndX !== null && c.pathEndX !== "") {
          const endX = Number(c.pathEndX) * W;
          const endY = c.pathEndY !== undefined && c.pathEndY !== null && c.pathEndY !== "" ? Number(c.pathEndY) * H : startY;
          const easing = c.easing || "ease_in_out";
          let t = progress;
          if (easing === "ease_in_out") t = easeInOut(progress);
          else if (easing === "bounce") t = progress + Math.sin(progress * Math.PI * 3) * 0.04 * (1 - progress);
          charX = startX + (endX - startX) * t;
          charY = startY + (endY - startY) * t;

          // Visual dashed motion path guide in interactive editor mode
          if (!showSubtitles) {
            ctx.save();
            ctx.strokeStyle = "rgba(56, 189, 248, 0.85)";
            ctx.lineWidth = 3;
            ctx.setLineDash([10, 6]);
            ctx.beginPath();
            ctx.moveTo(startX, startY);
            ctx.lineTo(endX, endY);
            ctx.stroke();
            ctx.fillStyle = "#38bdf8";
            ctx.beginPath();
            ctx.arc(endX, endY, 7, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        } else {
          const moveScale = isVertical ? 0.55 : 1.0;
          if (c.action === "walk_slow" && (isPlaying || elapsedSec > 0)) charX += progress * 170 * moveScale;
          if (c.action === "run_fast" && (isPlaying || elapsedSec > 0)) charX += progress * 420 * moveScale;
        }

        const facing = c.facing || 1;
        const sc = baseScale * (Number(c.scale) || 1) * facing;

        const charEmotion = c.emotion || scene.emotion || "neutral";
        if (c.type === "lottie" && (c.lottieData || c.imageUrl)) {
          this.drawLottieCharacter(charX, charY, sc, elapsedSec, c.action, c.imageUrl || `lottie_${cIdx}`, c.lottieData || c.imageUrl);
        } else if (c.type === "custom" && c.imageUrl) {
          this.drawCustomCharacter(charX, charY, sc, walkCycle, viseme, c.action, c.imageUrl);
        } else if (c.type === "tortoise") {
          this.drawTortoise(charX, charY + 6, sc, walkCycle, viseme, c.action, elapsedSec);
        } else if (c.type === "hare") {
          this.drawHare(charX, charY - 12, sc, walkCycle, viseme, c.action, elapsedSec);
        } else if (c.type === "bird") {
          this.drawBird(charX, charY, sc, walkCycle, viseme, c.action, elapsedSec);
        } else if (c.type === "crow") {
          this.drawCrow(charX, charY - 35, sc * 1.1, walkCycle, viseme);
        } else if (c.type === "pitcher") {
          this.drawPitcher(charX, charY - 5, Math.abs(sc));
        } else if (c.type === "fox") {
          this.drawFox(charX, charY - 6, sc * 1.05, walkCycle, viseme, elapsedSec);
        } else if (c.type === "tiger") {
          this.drawTiger(charX, charY - 8, sc, walkCycle, viseme, elapsedSec);
        } else if (c.type === "elder") {
          this.drawElder(charX, charY - 14, sc, walkCycle, viseme, elapsedSec, false);
        } else if (c.type === "king") {
          this.drawElder(charX, charY - 14, sc, walkCycle, viseme, elapsedSec, true);
        } else if (c.type === "boy") {
          this.drawKid(charX, charY - 18, sc, walkCycle, viseme, elapsedSec, false, isWateringScene, charEmotion, c.style);
        } else if (c.type === "girl") {
          this.drawKid(charX, charY - 18, sc, walkCycle, viseme, elapsedSec, true, isWateringScene, charEmotion, c.style);
        }

        // Selection ring in interactive editor mode
        if (opts && opts.selectedCharIdx === cIdx && !showSubtitles) {
          ctx.save();
          ctx.strokeStyle = "#f59e0b";
          ctx.lineWidth = 3;
          ctx.setLineDash([8, 5]);
          ctx.beginPath();
          ctx.arc(charX, charY - 10, 74, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // Cartoon Speech Bubble above talking character
        if (c.action === "talk" && isPlaying && scene.dialogue && cIdx === 0) {
          this.drawSpeechBubble(charX, charY, scene.dialogue);
        }
      });

      // 4. Finish-line Banner + Confetti on victory scenes
      if (hasCelebrate) {
        const showRaceFlag = /দৌড়|দৌড়|রেস|প্রতিযোগিতা|শেষ রেখা|race|finish/i.test(scene.dialogue || "");
        this.drawFinishLineAndConfetti(dims, elapsedSec, showRaceFlag);
      }

      // 5. Foreground Swaying Grass & Wildflowers Parallax Layer
      this.drawForegroundParallax(dims, biome, panOffset, elapsedSec);

      ctx.restore();

      // 6. Cinematic Vignette Frame Polish
      this.drawCinematicVignette(dims);

      if (showSubtitles) {
        this.drawSubtitleBar(dims, scene.dialogue, progress);
      }

      if (opts && opts.watermarkText) {
        this.drawWatermark(dims, opts.watermarkText);
      }

      if (fadeEdges || transition !== "none") {
        if (transition === "wipe_right" && inT < 1) {
          const wipeX = easeInOut(inT) * W;
          ctx.fillStyle = "#060911";
          ctx.fillRect(wipeX, 0, W - wipeX, H);
        } else if (transition === "fade" || fadeEdges) {
          let fadeAlpha = 0;
          if (elapsedSec < 0.35) fadeAlpha = 1 - elapsedSec / 0.35;
          else if (fadeEdges && dur - elapsedSec < 0.35) fadeAlpha = 1 - (dur - elapsedSec) / 0.35;
          if (fadeAlpha > 0) {
            ctx.fillStyle = `rgba(6, 9, 17, ${clamp(fadeAlpha, 0, 1).toFixed(3)})`;
            ctx.fillRect(0, 0, W, H);
          }
        }
      }

      this._endLogical();
      return viseme;
    }

    /* --------------------------------------------------------
       8. CLICKABLE 1280x720 YOUTUBE THUMBNAIL GENERATOR
    -------------------------------------------------------- */
    renderThumbnail(title, scene) {
      this.renderScene(scene || { biome: "forest", chars: [{ type: "boy", x: 0.35 }] }, {
        elapsedSec: 1.8,
        isPlaying: false,
        showSubtitles: false,
        fadeEdges: false,
      });

      const ctx = this.ctx;
      const dims = this._beginLogical();
      const { W, H } = dims;

      // Dramatic top/bottom cinema gradient for bold YouTube title pop
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, "rgba(15, 23, 42, 0.72)");
      g.addColorStop(0.32, "rgba(15, 23, 42, 0.0)");
      g.addColorStop(0.75, "rgba(15, 23, 42, 0.0)");
      g.addColorStop(1, "rgba(15, 23, 42, 0.65)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);

      // Top-left "বাংলা কার্টুন গল্প • 1080p HD" pill badge
      drawRoundedRect(ctx, 42, 34, 340, 48, 24);
      ctx.fillStyle = "#e11d48";
      ctx.fill();
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.font = 'bold 23px "Noto Sans Bengali", "Hind Siliguri", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("🎬 বাংলা কার্টুন গল্প • HD", 212, 59);

      // Big Clickable Golden-Stroked Bangla Title
      const displayTitle = (title || "বাংলা কার্টুন গল্প").trim();
      ctx.font = '900 74px "Noto Sans Bengali", "Hind Siliguri", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 14;
      ctx.strokeStyle = "#0f172a";
      ctx.shadowColor = "rgba(0,0,0,0.75)";
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 6;
      const titleLines = wrapTextLines(ctx, displayTitle, W - 120).slice(0, 2);
      titleLines.forEach((line, i) => {
        const ty = 152 + i * 86;
        ctx.strokeText(line, W / 2, ty);
        const tGrad = ctx.createLinearGradient(0, ty - 38, 0, ty + 38);
        tGrad.addColorStop(0, "#fef08a");
        tGrad.addColorStop(0.55, "#f59e0b");
        tGrad.addColorStop(1, "#ea580c");
        ctx.fillStyle = tGrad;
        ctx.fillText(line, W / 2, ty);
      });

      this._endLogical();
    }
  }

  global.CartoonStage = CartoonStage;
})(window);
