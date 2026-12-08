/* ============================================================
   BANGLA KIDS CARTOON PRO v2 - LAYERED 2D PUPPET & BIOME ENGINE
   Supports:
   - 16:9 Landscape (1280x720 -> 1920x1080) & 9:16 YouTube Shorts (720x1280 -> 1080x1920)
   - 4 Multi-Biome Parallax Backgrounds (forest, village, river, palace) + Custom Image BG
   - 8 Illustrated 2D Characters (tortoise, hare, crow, fox, pitcher, tiger, boy, girl)
     + Custom Uploaded SVG/PNG Cutout Character Rigs with automatic squash & stretch
   - 5-State Bengali Viseme Lip-Sync, Intro Title Card, Outro Moral Card, Burn-in Subtitles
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
      // Friendly closed smile
      ctx.strokeStyle = "#881337";
      ctx.lineWidth = 2.6;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(0, -1, 6, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    } else if (shape === "viseme_oh") {
      // Rounded O mouth
      ctx.fillStyle = "#881337";
      ctx.beginPath();
      ctx.ellipse(0, 2, 4.5 + jaw * 2, 5 + jaw * 3.5, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (shape === "viseme_ee") {
      // Wide talking smile with teeth hint
      ctx.fillStyle = "#881337";
      ctx.beginPath();
      ctx.ellipse(0, 1, 8 + jaw * 2, 3.5 + jaw * 3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(-5, -1.5, 10, 2.2);
    } else {
      // Open AA / talk mouth with tongue
      ctx.fillStyle = "#881337";
      ctx.beginPath();
      ctx.arc(0, 0, 5 + jaw * 4.5, 0, Math.PI);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#fb7185";
      ctx.beginPath();
      ctx.arc(0, 4 + jaw * 2, 3.5, Math.PI, 0);
      ctx.fill();
    }
    ctx.restore();
  }

  class CartoonStage {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this._imageCache = new Map();
    }

    _getLogicalDims() {
      const isVertical = this.canvas.height > this.canvas.width;
      return isVertical
        ? { W: 720, H: 1280, isVertical: true, groundY: 940 }
        : { W: 1280, H: 720, isVertical: false, groundY: 525 };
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
       3. MULTI-BIOME ENVIRONMENTS + CUSTOM UPLOADED BG
    -------------------------------------------------------- */
    drawSkyAndClouds(dims, timeOfDay, panX, timeSec) {
      const ctx = this.ctx;
      const { W, H } = dims;
      const horizonY = Math.round(H * 0.62);

      let skyTop = "#38bdf8",
        skyBottom = "#bae6fd",
        sunColor = "#fef08a";

      if (timeOfDay === "sunset") {
        skyTop = "#c2410c";
        skyBottom = "#fbbf24";
        sunColor = "#ff7849";
      } else if (timeOfDay === "night") {
        skyTop = "#0f172a";
        skyBottom = "#1e293b";
        sunColor = "#f8fafc";
      } else if (timeOfDay === "morning") {
        skyTop = "#0284c7";
        skyBottom = "#fed7aa";
        sunColor = "#fef08a";
      }

      const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
      skyGrad.addColorStop(0, skyTop);
      skyGrad.addColorStop(1, skyBottom);
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, W, H);

      // Sun / Moon + Halo
      const sunX = W * 0.82 - panX * 0.08;
      const sunY = H * 0.14;
      const halo = ctx.createRadialGradient(sunX, sunY, 15, sunX, sunY, 115);
      halo.addColorStop(0, timeOfDay === "night" ? "rgba(248,250,252,0.35)" : "rgba(254,240,138,0.45)");
      halo.addColorStop(1, "rgba(254,240,138,0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(sunX, sunY, 115, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = sunColor;
      ctx.beginPath();
      ctx.arc(sunX, sunY, timeOfDay === "night" ? 34 : 46, 0, Math.PI * 2);
      ctx.fill();

      // Fluffy Drifting Clouds
      ctx.fillStyle = timeOfDay === "night" ? "rgba(148,163,184,0.18)" : "rgba(255,255,255,0.8)";
      for (let i = 0; i < 4; i++) {
        const cx = ((i * 340 + timeSec * 14 - panX * 0.12) % (W + 240)) - 120;
        const cy = H * 0.13 + (i % 2) * 52;
        ctx.beginPath();
        ctx.arc(cx, cy, 30, 0, Math.PI * 2);
        ctx.arc(cx + 28, cy - 10, 36, 0, Math.PI * 2);
        ctx.arc(cx + 60, cy, 28, 0, Math.PI * 2);
        ctx.fill();
      }
      return horizonY;
    }

    drawEnvironment(dims, biome, timeOfDay, panX, timeSec, bgImageUrl) {
      const ctx = this.ctx;
      const { W, H } = dims;

      // Custom Uploaded Background Image
      if (bgImageUrl) {
        const img = this.getImage(bgImageUrl);
        if (img) {
          const scale = Math.max((W + 160) / img.width, H / img.height);
          const dw = img.width * scale;
          const dh = img.height * scale;
          const offsetX = -clamp(panX * 0.35, 0, Math.max(0, dw - W));
          ctx.drawImage(img, offsetX, (H - dh) / 2, dw, dh);
          if (timeOfDay === "night") {
            ctx.fillStyle = "rgba(15, 23, 42, 0.45)";
            ctx.fillRect(0, 0, W, H);
          } else if (timeOfDay === "sunset") {
            ctx.fillStyle = "rgba(234, 88, 12, 0.18)";
            ctx.fillRect(0, 0, W, H);
          }
          return;
        }
      }

      const horizonY = this.drawSkyAndClouds(dims, timeOfDay, panX, timeSec);

      if (biome === "village") {
        // Distant green fields
        ctx.fillStyle = timeOfDay === "night" ? "#14532d" : "#4ade80";
        ctx.fillRect(0, horizonY - 40, W, H - horizonY + 40);

        // Traditional Bangla Village Huts (কুড়েঘর)
        for (let i = -1; i < 6; i++) {
          const hx = i * 320 - ((panX * 0.45) % 320);
          const hy = horizonY - 12;
          // Mud walls
          ctx.fillStyle = timeOfDay === "night" ? "#451a03" : "#fde68a";
          ctx.strokeStyle = "#78350f";
          ctx.lineWidth = 3;
          ctx.fillRect(hx + 30, hy - 85, 130, 85);
          ctx.strokeRect(hx + 30, hy - 85, 130, 85);
          // Door
          ctx.fillStyle = "#78350f";
          ctx.fillRect(hx + 78, hy - 55, 34, 55);
          // Thatched curved roof
          ctx.fillStyle = timeOfDay === "night" ? "#713f12" : "#d97706";
          ctx.beginPath();
          ctx.moveTo(hx + 10, hy - 80);
          ctx.quadraticCurveTo(hx + 95, hy - 155, hx + 180, hy - 80);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }

        // Golden paddy field strip & village dirt path
        const gGrad = ctx.createLinearGradient(0, horizonY, 0, H);
        gGrad.addColorStop(0, timeOfDay === "night" ? "#166534" : "#eab308");
        gGrad.addColorStop(0.32, timeOfDay === "night" ? "#451a03" : "#b45309");
        gGrad.addColorStop(1, "#361602");
        ctx.fillStyle = gGrad;
        ctx.fillRect(0, horizonY, W, H - horizonY);
        return;
      }

      if (biome === "river") {
        // Distant hills
        ctx.fillStyle = timeOfDay === "night" ? "#1e293b" : "#4ade80";
        ctx.beginPath();
        ctx.moveTo(0, horizonY);
        for (let x = 0; x <= W; x += 80) {
          ctx.lineTo(x, horizonY - 70 + Math.sin((x + panX * 0.2) * 0.008) * 30);
        }
        ctx.lineTo(W, horizonY);
        ctx.fill();

        // Shimmering river water
        const riverH = Math.round(H * 0.16);
        const rGrad = ctx.createLinearGradient(0, horizonY - 20, 0, horizonY + riverH);
        rGrad.addColorStop(0, timeOfDay === "night" ? "#0f172a" : "#0284c7");
        rGrad.addColorStop(1, timeOfDay === "night" ? "#1e3a5f" : "#38bdf8");
        ctx.fillStyle = rGrad;
        ctx.fillRect(0, horizonY - 20, W, riverH + 20);

        // Animated ripples
        ctx.strokeStyle = "rgba(255,255,255,0.45)";
        ctx.lineWidth = 2;
        for (let i = 0; i < 14; i++) {
          const rx = ((i * 110 + timeSec * 25 - panX * 0.4) % (W + 80)) - 40;
          const ry = horizonY + 12 + (i % 4) * 24;
          ctx.beginPath();
          ctx.moveTo(rx, ry);
          ctx.lineTo(rx + 42, ry);
          ctx.stroke();
        }

        // Traditional wooden boat (নৌকা) gently bobbing
        const bx = ((W * 0.65 - panX * 0.3 + Math.sin(timeSec * 0.6) * 20) + W) % W;
        const by = horizonY + 34 + Math.sin(timeSec * 2.2) * 4;
        ctx.fillStyle = "#78350f";
        ctx.beginPath();
        ctx.moveTo(bx - 55, by);
        ctx.quadraticCurveTo(bx, by + 28, bx + 55, by);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#f59e0b";
        ctx.beginPath();
        ctx.arc(bx, by - 4, 24, Math.PI, 0);
        ctx.fill();

        // Green Riverbank foreground
        const bankY = horizonY + riverH - 10;
        const bGrad = ctx.createLinearGradient(0, bankY, 0, H);
        bGrad.addColorStop(0, timeOfDay === "night" ? "#14532d" : "#65a30d");
        bGrad.addColorStop(1, "#3f6212");
        ctx.fillStyle = bGrad;
        ctx.fillRect(0, bankY, W, H - bankY);
        return;
      }

      if (biome === "palace") {
        // Royal palace interior wall
        const pGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
        pGrad.addColorStop(0, "#451a03");
        pGrad.addColorStop(1, "#92400e");
        ctx.fillStyle = pGrad;
        ctx.fillRect(0, 0, W, horizonY);

        // Golden arches & pillars
        for (let i = -1; i < 8; i++) {
          const px = i * 220 - ((panX * 0.4) % 220);
          ctx.fillStyle = "#f59e0b";
          ctx.fillRect(px, 110, 36, horizonY - 110);
          ctx.strokeStyle = "#fde68a";
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(px + 110, 180, 92, Math.PI, 0);
          ctx.stroke();
          // Glowing lantern
          ctx.fillStyle = "#fef08a";
          ctx.beginPath();
          ctx.arc(px + 110, 150, 14, 0, Math.PI * 2);
          ctx.fill();
        }

        // Royal floor + red carpet
        ctx.fillStyle = "#fef3c7";
        ctx.fillRect(0, horizonY, W, H - horizonY);
        ctx.fillStyle = "#b91c1c";
        ctx.fillRect(0, horizonY + 35, W, H - horizonY - 70);
        ctx.fillStyle = "#f59e0b";
        ctx.fillRect(0, horizonY + 35, W, 8);
        ctx.fillRect(0, H - 43, W, 8);
        return;
      }

      // Default: "forest" (গভীর বন)
      ctx.fillStyle = timeOfDay === "night" ? "#1e293b" : timeOfDay === "sunset" ? "#b45309" : "#86efac";
      ctx.beginPath();
      ctx.moveTo(0, horizonY + 10);
      for (let x = 0; x <= W; x += 80) {
        const hillY = horizonY - 120 + Math.sin((x + panX * 0.2) * 0.005) * 48;
        ctx.lineTo(x, hillY);
      }
      ctx.lineTo(W, H);
      ctx.lineTo(0, H);
      ctx.fill();

      // Midground Jungle Trees
      for (let i = -2; i < 15; i++) {
        const treeX = i * 160 - ((panX * 0.5) % 160);
        const trunkTop = horizonY - 130;
        ctx.fillStyle = timeOfDay === "night" ? "#291e13" : "#78350f";
        ctx.fillRect(treeX + 30, trunkTop, 20, 140);

        ctx.fillStyle = timeOfDay === "night" ? "#064e3b" : timeOfDay === "sunset" ? "#9a3412" : "#15803d";
        ctx.beginPath();
        ctx.arc(treeX + 40, trunkTop - 40, 60, 0, Math.PI * 2);
        ctx.arc(treeX + 15, trunkTop - 15, 45, 0, Math.PI * 2);
        ctx.arc(treeX + 65, trunkTop - 15, 45, 0, Math.PI * 2);
        ctx.fill();
      }

      // Forest Ground & Dirt Path
      const groundGrad = ctx.createLinearGradient(0, horizonY, 0, H);
      groundGrad.addColorStop(0, timeOfDay === "night" ? "#14532d" : "#84cc16");
      groundGrad.addColorStop(0.22, timeOfDay === "night" ? "#451a03" : "#a16207");
      groundGrad.addColorStop(1, "#361602");
      ctx.fillStyle = groundGrad;
      ctx.fillRect(0, horizonY, W, H - horizonY);

      ctx.fillStyle = timeOfDay === "night" ? "#271204" : "#b45309";
      for (let x = -20; x < W + 40; x += 80) {
        const rx = x - ((panX * 1.0) % 80);
        ctx.fillRect(rx, horizonY + 95, 45, 12);
      }
    }

    /* --------------------------------------------------------
       4. DETERMINISTIC WEATHER PARTICLES
    -------------------------------------------------------- */
    drawWeatherOverlay(dims, weather, timeSec) {
      const ctx = this.ctx;
      const { W, H } = dims;
      const ms = timeSec * 1000;

      if (weather === "leaves") {
        for (let i = 0; i < 20; i++) {
          const lx = (i * 70 + ms / 10) % W;
          const ly = (i * 45 + Math.sin(ms / 200 + i) * 30 + ms / 25) % H;
          ctx.fillStyle = i % 2 === 0 ? "#f97316" : "#eab308";
          ctx.beginPath();
          ctx.ellipse(lx, ly, 8, 4, 0.5, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (weather === "rain") {
        ctx.strokeStyle = "rgba(186, 230, 253, 0.45)";
        ctx.lineWidth = 1.5;
        for (let i = 0; i < 60; i++) {
          const rx = (i * 35 + ms / 4) % W;
          const ry = (i * 20 + ms * 1.5) % H;
          ctx.beginPath();
          ctx.moveTo(rx, ry);
          ctx.lineTo(rx - 8, ry + 22);
          ctx.stroke();
        }
      } else if (weather === "night") {
        for (let i = 0; i < 25; i++) {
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

    /* --------------------------------------------------------
       5. PRO ILLUSTRATED 2D PUPPETS + CUSTOM CUTOUT RIG
    -------------------------------------------------------- */
    drawTortoise(x, y, scale, walkCycle, viseme, action, timeSec) {
      const ctx = this.ctx;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, Math.abs(scale));

      const isWin = action === "celebrate";
      const bob = isWin ? -Math.abs(Math.sin(walkCycle * 4)) * 32 : -Math.abs(Math.sin(walkCycle * 2)) * 6;
      ctx.translate(0, bob);

      ctx.fillStyle = "rgba(0, 0, 0, 0.22)";
      ctx.beginPath();
      ctx.ellipse(0, 34 - bob * 0.6, 56, 10, 0, 0, Math.PI * 2);
      ctx.fill();

      const legAngle1 = Math.sin(walkCycle) * 0.35;
      ctx.fillStyle = "#4ade80";
      ctx.strokeStyle = "#14532d";
      ctx.lineWidth = 2.5;

      ctx.save();
      ctx.translate(-40, 15);
      ctx.rotate(-legAngle1);
      ctx.beginPath();
      ctx.ellipse(0, 15, 12, 18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.translate(35, 15);
      ctx.rotate(legAngle1);
      ctx.beginPath();
      ctx.ellipse(0, 15, 12, 18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = "#15803d";
      ctx.strokeStyle = "#14532d";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(0, -5, 60, 42, 0, Math.PI, 0, false);
      ctx.lineTo(60, 5);
      ctx.quadraticCurveTo(0, 15, -60, 5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = "#22c55e";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, -15, 18, 0, Math.PI * 2);
      ctx.arc(-28, -8, 14, 0, Math.PI * 2);
      ctx.arc(28, -8, 14, 0, Math.PI * 2);
      ctx.stroke();

      ctx.save();
      ctx.translate(55, -15);
      ctx.fillStyle = "#4ade80";
      ctx.strokeStyle = "#14532d";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(12, 0, 22, 16, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Rosy cheek
      ctx.fillStyle = "rgba(244, 114, 182, 0.35)";
      ctx.beginPath();
      ctx.arc(16, 5, 5, 0, Math.PI * 2);
      ctx.fill();

      const isBlink = timeSec % 2.8 < 0.14;
      if (isBlink) {
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(12, -4);
        ctx.lineTo(24, -4);
        ctx.stroke();
      } else {
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(18, -4, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#0f172a";
        ctx.beginPath();
        ctx.arc(20, -4, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(21, -6, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }

      drawVisemeMouth(ctx, 23, 6, viseme, 0.9);
      ctx.restore();

      if (isWin) {
        ctx.font = "34px 'Noto Color Emoji', Arial, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("🏆", 0, -62);
      }

      ctx.restore();
    }

    drawHare(x, y, scale, walkCycle, viseme, action, timeSec) {
      const ctx = this.ctx;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, Math.abs(scale));

      if (action === "sleep") {
        ctx.fillStyle = "rgba(0, 0, 0, 0.2)";
        ctx.beginPath();
        ctx.ellipse(0, 38, 48, 9, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#f8fafc";
        ctx.strokeStyle = "#94a3b8";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(0, 15, 45, 25, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(-20, 20, 30, 8, -0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = "#475569";
        ctx.beginPath();
        ctx.moveTo(15, 10);
        ctx.lineTo(28, 10);
        ctx.stroke();

        const zOffset = (timeSec * 1.6) % 3;
        ctx.font = "bold 22px Arial, sans-serif";
        ctx.fillStyle = "#38bdf8";
        ctx.fillText("Z", 35 + zOffset * 8, -zOffset * 15);
        ctx.font = "bold 15px Arial, sans-serif";
        ctx.fillText("z", 48 + zOffset * 8, -12 - zOffset * 15);
        ctx.restore();
        return;
      }

      const isRun = action === "run_fast";
      const hop = isRun ? Math.abs(Math.sin(walkCycle * 4)) * 36 : Math.sin(walkCycle) * 4;
      ctx.translate(0, -hop);

      ctx.fillStyle = "rgba(0, 0, 0, 0.2)";
      ctx.beginPath();
      ctx.ellipse(0, 56 + hop * 0.7, 36, 9, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#f8fafc";
      ctx.strokeStyle = "#94a3b8";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, 35, 45, isRun ? 0.35 : 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-35, 15, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(15, -45, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.save();
      ctx.translate(10, -65);
      ctx.rotate(Math.sin(walkCycle * (isRun ? 5 : 2)) * 0.15);
      ctx.fillStyle = "#f8fafc";
      ctx.beginPath();
      ctx.ellipse(-6, -25, 10, 32, -0.15, 0, Math.PI * 2);
      ctx.ellipse(10, -25, 10, 32, 0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#f472b6";
      ctx.beginPath();
      ctx.ellipse(-6, -25, 5, 24, -0.15, 0, Math.PI * 2);
      ctx.ellipse(10, -25, 5, 24, 0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      const isBlink = (timeSec + 1.1) % 3.2 < 0.14;
      if (isBlink) {
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(19, -48);
        ctx.lineTo(29, -48);
        ctx.stroke();
      } else {
        ctx.fillStyle = "#0f172a";
        ctx.beginPath();
        ctx.arc(24, -48, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(25, -50, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = "#f472b6";
      ctx.beginPath();
      ctx.arc(36, -42, 3.5, 0, Math.PI * 2);
      ctx.fill();
      drawVisemeMouth(ctx, 30, -35, viseme, 0.85);

      const legSwing = Math.sin(walkCycle * (isRun ? 5 : 1.5)) * 0.5;
      ctx.fillStyle = "#e2e8f0";
      ctx.save();
      ctx.translate(-10, 35);
      ctx.rotate(legSwing);
      ctx.beginPath();
      ctx.ellipse(0, 12, 10, 20, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      ctx.save();
      ctx.translate(20, 35);
      ctx.rotate(-legSwing);
      ctx.beginPath();
      ctx.ellipse(0, 12, 10, 20, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.restore();
    }

    drawCrow(x, y, scale, walkCycle, viseme) {
      const ctx = this.ctx;
      const mouthOpen = viseme.jawOpen || 0;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, Math.abs(scale));

      ctx.fillStyle = "#1e293b";
      ctx.beginPath();
      ctx.ellipse(0, 0, 32, 22, -0.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.translate(-5, -5);
      ctx.rotate(Math.sin(walkCycle * 3) * 0.25);
      ctx.fillStyle = "#0f172a";
      ctx.beginPath();
      ctx.ellipse(-5, -2, 25, 14, -0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = "#1e293b";
      ctx.beginPath();
      ctx.arc(28, -15, 14, 0, Math.PI * 2);
      ctx.fill();

      const beakGap = mouthOpen * 5.5;
      ctx.fillStyle = "#f59e0b";
      ctx.beginPath();
      ctx.moveTo(38, -18);
      ctx.lineTo(58, -14 - beakGap * 0.5);
      ctx.lineTo(38, -11);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(38, -11);
      ctx.lineTo(56, -10 + beakGap);
      ctx.lineTo(38, -6);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(32, -18, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#000";
      ctx.beginPath();
      ctx.arc(33, -18, 2, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }

    drawPitcher(x, y, scale) {
      const ctx = this.ctx;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);

      ctx.fillStyle = "rgba(0,0,0,0.22)";
      ctx.beginPath();
      ctx.ellipse(0, 48, 36, 9, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#c2410c";
      ctx.strokeStyle = "#7c2d12";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 15, 35, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillRect(-15, -28, 30, 25);
      ctx.fillStyle = "#9a3412";
      ctx.beginPath();
      ctx.ellipse(0, -28, 18, 7, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#38bdf8";
      ctx.beginPath();
      ctx.ellipse(0, 10, 18, 6, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }

    drawFox(x, y, scale, walkCycle, viseme) {
      const ctx = this.ctx;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, Math.abs(scale));

      ctx.fillStyle = "#ea580c";
      ctx.strokeStyle = "#7c2d12";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, 42, 24, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.save();
      ctx.translate(-42, 0);
      ctx.rotate(Math.sin(walkCycle * 2) * 0.2);
      ctx.fillStyle = "#ea580c";
      ctx.beginPath();
      ctx.ellipse(-20, -10, 30, 16, 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(-42, -18, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = "#ea580c";
      ctx.beginPath();
      ctx.arc(35, -20, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(35, -12);
      ctx.lineTo(60, -16);
      ctx.lineTo(35, -24);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(38, -14, 8, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#c2410c";
      ctx.beginPath();
      ctx.moveTo(25, -34);
      ctx.lineTo(32, -50);
      ctx.lineTo(38, -34);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.moveTo(28, -34);
      ctx.lineTo(32, -45);
      ctx.lineTo(36, -34);
      ctx.fill();

      ctx.fillStyle = "#000";
      ctx.beginPath();
      ctx.arc(60, -16, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(38, -23, 3.5, 0, Math.PI * 2);
      ctx.fill();

      drawVisemeMouth(ctx, 48, -11, viseme, 0.75);
      ctx.restore();
    }

    // NEW: বাঘ মামা (Royal Bengal Tiger Cartoon Rig)
    drawTiger(x, y, scale, walkCycle, viseme, timeSec) {
      const ctx = this.ctx;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, Math.abs(scale));

      const bob = -Math.abs(Math.sin(walkCycle * 2)) * 8;
      ctx.translate(0, bob);

      // Shadow
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      ctx.beginPath();
      ctx.ellipse(0, 44 - bob * 0.6, 54, 10, 0, 0, Math.PI * 2);
      ctx.fill();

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

      // Legs
      const legSwing = Math.sin(walkCycle) * 0.35;
      ctx.fillStyle = "#fb923c";
      ctx.strokeStyle = "#7c2d12";
      ctx.lineWidth = 2.5;
      [-28, 24].forEach((lx, i) => {
        ctx.save();
        ctx.translate(lx, 18);
        ctx.rotate(i === 0 ? legSwing : -legSwing);
        ctx.beginPath();
        ctx.ellipse(0, 14, 11, 18, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      });

      // Body
      ctx.fillStyle = "#f97316";
      ctx.beginPath();
      ctx.ellipse(0, 2, 48, 28, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Tiger stripes
      ctx.fillStyle = "#1e293b";
      [-20, -4, 12].forEach((sx) => {
        ctx.beginPath();
        ctx.moveTo(sx, -25);
        ctx.lineTo(sx + 6, -4);
        ctx.lineTo(sx + 12, -25);
        ctx.fill();
      });

      // Head
      ctx.save();
      ctx.translate(44, -18);
      ctx.fillStyle = "#f97316";
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Round ears
      ctx.beginPath();
      ctx.arc(-16, -22, 9, 0, Math.PI * 2);
      ctx.arc(14, -22, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // White muzzle
      ctx.fillStyle = "#fff7ed";
      ctx.beginPath();
      ctx.ellipse(10, 7, 13, 10, 0, 0, Math.PI * 2);
      ctx.fill();

      // Eye with blink
      const isBlink = timeSec % 3.0 < 0.14;
      if (isBlink) {
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(4, -7);
        ctx.lineTo(14, -7);
        ctx.stroke();
      } else {
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(9, -7, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#0f172a";
        ctx.beginPath();
        ctx.arc(11, -7, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Nose & Viseme mouth
      ctx.fillStyle = "#be123c";
      ctx.beginPath();
      ctx.arc(18, 2, 4, 0, Math.PI * 2);
      ctx.fill();
      drawVisemeMouth(ctx, 13, 11, viseme, 0.85);
      ctx.restore();

      ctx.restore();
    }

    // NEW: ছোট খোকা / ছোট খুকি (Village Kid Character Rig)
    drawKid(x, y, scale, walkCycle, viseme, timeSec, isGirl = false) {
      const ctx = this.ctx;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, Math.abs(scale));

      const bob = -Math.abs(Math.sin(walkCycle * 2)) * 6;
      ctx.translate(0, bob);

      // Shadow
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      ctx.beginPath();
      ctx.ellipse(0, 56 - bob * 0.6, 30, 8, 0, 0, Math.PI * 2);
      ctx.fill();

      // Legs
      const legSwing = Math.sin(walkCycle) * 0.35;
      ctx.strokeStyle = "#1e293b";
      ctx.lineWidth = 2.5;
      [-10, 10].forEach((lx, i) => {
        ctx.save();
        ctx.translate(lx, 26);
        ctx.rotate(i === 0 ? legSwing : -legSwing);
        ctx.fillStyle = isGirl ? "#fbbf24" : "#1d4ed8";
        ctx.fillRect(-6, 0, 12, 26);
        ctx.strokeRect(-6, 0, 12, 26);
        ctx.restore();
      });

      // Outfit (Frock for girl / Panjabi for boy)
      ctx.fillStyle = isGirl ? "#ec4899" : "#10b981";
      ctx.beginPath();
      if (isGirl) {
        ctx.moveTo(-18, -18);
        ctx.lineTo(18, -18);
        ctx.lineTo(28, 32);
        ctx.lineTo(-28, 32);
      } else {
        ctx.roundRect(-20, -18, 40, 48, 8);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Gesturing arm
      ctx.save();
      ctx.translate(18, -10);
      ctx.rotate(-0.4 + Math.sin(walkCycle * 2) * 0.35);
      ctx.fillStyle = "#fdba74";
      ctx.beginPath();
      ctx.ellipse(12, 0, 16, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Head
      ctx.fillStyle = "#fdba74";
      ctx.beginPath();
      ctx.arc(0, -44, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Hair (+ braids for girl)
      ctx.fillStyle = "#1e293b";
      ctx.beginPath();
      ctx.arc(0, -50, 24, Math.PI, 0);
      ctx.fill();
      if (isGirl) {
        ctx.beginPath();
        ctx.arc(-22, -40, 9, 0, Math.PI * 2);
        ctx.arc(22, -40, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#f43f5e";
        ctx.beginPath();
        ctx.arc(-20, -48, 4, 0, Math.PI * 2);
        ctx.arc(20, -48, 4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Eyes with blink
      const isBlink = timeSec % 2.9 < 0.14;
      if (isBlink) {
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(2, -45);
        ctx.lineTo(11, -45);
        ctx.stroke();
      } else {
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(7, -45, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#0f172a";
        ctx.beginPath();
        ctx.arc(9, -45, 3, 0, Math.PI * 2);
        ctx.fill();
      }

      // Rosy cheek + Viseme mouth
      ctx.fillStyle = "rgba(244, 114, 182, 0.35)";
      ctx.beginPath();
      ctx.arc(10, -37, 4.5, 0, Math.PI * 2);
      ctx.fill();
      drawVisemeMouth(ctx, 8, -32, viseme, 0.85);

      ctx.restore();
    }

    // NEW: Custom Uploaded PNG/SVG Cutout Character Rig (Auto Squash & Stretch)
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

      // Ground shadow
      ctx.fillStyle = "rgba(0,0,0,0.22)";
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
        // Placeholder badge while loading
        ctx.fillStyle = "#38bdf8";
        ctx.beginPath();
        ctx.arc(0, -20, 38, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }

    /* --------------------------------------------------------
       6. CRISP BANGLA SUBTITLE BAR (16:9 & 9:16 Adaptive)
    -------------------------------------------------------- */
    drawSubtitleBar(dims, dialogueText) {
      if (!dialogueText) return;
      const ctx = this.ctx;
      const { W, H, isVertical } = dims;
      ctx.save();
      const fontSize = isVertical ? 26 : 28;
      ctx.font = `bold ${fontSize}px "Noto Sans Bengali", "Hind Siliguri", sans-serif`;
      const maxTextW = W - (isVertical ? 90 : 300);
      const lines = wrapTextLines(ctx, dialogueText, maxTextW);
      if (lines.length === 0) {
        ctx.restore();
        return;
      }

      const lineH = fontSize + 10;
      const boxH = lines.length * lineH + 28;
      const boxW = W - (isVertical ? 50 : 220);
      const boxX = (W - boxW) / 2;
      const boxY = H - boxH - (isVertical ? 85 : 26);

      drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 16);
      ctx.fillStyle = "rgba(6, 9, 17, 0.86)";
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "rgba(245, 158, 11, 0.72)";
      ctx.stroke();

      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.shadowColor = "rgba(0,0,0,0.8)";
      ctx.shadowBlur = 4;

      lines.forEach((line, idx) => {
        ctx.fillText(line, W / 2, boxY + 26 + idx * lineH + 5);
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
      const progress = isPlaying ? clamp(elapsedSec / dur, 0, 1) : 0;

      const dims = this._beginLogical();
      const { W, H, groundY, isVertical } = dims;

      const panOffset = scene.camera === "pan_track" ? elapsedSec * 65 : 0;
      let camZoom = 1.0;
      let focusX = W * 0.5;
      let focusY = groundY - 40;

      if (scene.camera === "dialogue_zoom") {
        camZoom = 1.0 + 0.18 * easeInOut(clamp(progress * 2.5, 0, 1));
        if (scene.chars && scene.chars.length > 0) {
          let sumX = 0;
          scene.chars.forEach((c) => {
            sumX += Number(c.x || 0.5) * W;
          });
          focusX = sumX / scene.chars.length;
        }
      }

      ctx.save();
      if (camZoom !== 1.0) {
        ctx.translate(focusX, focusY);
        ctx.scale(camZoom, camZoom);
        ctx.translate(-focusX, -focusY);
      }

      // 1. Multi-Biome / Custom Environment
      this.drawEnvironment(dims, biome, lighting, panOffset, elapsedSec, bgImageUrl);

      // 2. Weather Overlay
      this.drawWeatherOverlay(dims, weather, elapsedSec);

      // 3. Characters
      const walkCycle = (elapsedSec * 6.5) % (Math.PI * 2);
      const viseme = sampleViseme(scene.visemes, elapsedSec, isPlaying);
      const baseScale = isVertical ? 1.15 : 1.25;

      (scene.chars || []).forEach((c) => {
        let charX = Number(c.x || 0.5) * W;
        const moveScale = isVertical ? 0.55 : 1.0;
        if (c.action === "walk_slow" && isPlaying) charX += progress * 170 * moveScale;
        if (c.action === "run_fast" && isPlaying) charX += progress * 420 * moveScale;

        const facing = c.facing || 1;
        const sc = baseScale * (Number(c.scale) || 1) * facing;

        if (c.type === "custom" && c.imageUrl) {
          this.drawCustomCharacter(charX, groundY, sc, walkCycle, viseme, c.action, c.imageUrl);
        } else if (c.type === "tortoise") {
          this.drawTortoise(charX, groundY + 5, sc, walkCycle, viseme, c.action, elapsedSec);
        } else if (c.type === "hare") {
          this.drawHare(charX, groundY - 15, sc, walkCycle, viseme, c.action, elapsedSec);
        } else if (c.type === "crow") {
          this.drawCrow(charX, groundY - 35, sc * 1.1, walkCycle, viseme);
        } else if (c.type === "pitcher") {
          this.drawPitcher(charX, groundY - 5, Math.abs(sc));
        } else if (c.type === "fox") {
          this.drawFox(charX, groundY - 10, sc * 1.05, walkCycle, viseme);
        } else if (c.type === "tiger") {
          this.drawTiger(charX, groundY - 8, sc, walkCycle, viseme, elapsedSec);
        } else if (c.type === "boy") {
          this.drawKid(charX, groundY - 18, sc, walkCycle, viseme, elapsedSec, false);
        } else if (c.type === "girl") {
          this.drawKid(charX, groundY - 18, sc, walkCycle, viseme, elapsedSec, true);
        }
      });

      ctx.restore();

      if (showSubtitles) {
        this.drawSubtitleBar(dims, scene.dialogue);
      }

      if (opts && opts.watermarkText) {
        this.drawWatermark(dims, opts.watermarkText);
      }

      if (fadeEdges) {
        let fadeAlpha = 0;
        if (elapsedSec < 0.35) fadeAlpha = 1 - elapsedSec / 0.35;
        else if (dur - elapsedSec < 0.35) fadeAlpha = 1 - (dur - elapsedSec) / 0.35;
        if (fadeAlpha > 0) {
          ctx.fillStyle = `rgba(6, 9, 17, ${clamp(fadeAlpha, 0, 1).toFixed(3)})`;
          ctx.fillRect(0, 0, W, H);
        }
      }

      this._endLogical();
      return viseme;
    }
  }

  global.CartoonStage = CartoonStage;
})(window);
