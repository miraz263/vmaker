/**
 * M11 — Text and Typography Engine
 * Rich Bangla & Latin typography engine with multi-line word wrapping,
 * alignment, line-height, letter-spacing, italic/underline/strikethrough,
 * text stroke & drop shadow, dynamic Google Fonts + custom font loading,
 * and multi-line <tspan> SVG export.
 */
(function (global) {
  "use strict";

  const FONT_CATALOG = [
    { family: "Inter", label: "Inter (Latin Sans)", script: "latin", weights: "400;600;700;800" },
    { family: "Noto Sans Bengali", label: "Noto Sans Bengali (বাংলা)", script: "bangla", weights: "400;600;700;800" },
    { family: "Hind Siliguri", label: "Hind Siliguri (বাংলা UI)", script: "bangla", weights: "400;600;700" },
    { family: "Noto Serif Bengali", label: "Noto Serif Bengali (বাংলা Serif)", script: "bangla", weights: "400;600;700" },
    { family: "Tiro Bangla", label: "Tiro Bangla (বাংলা Editorial)", script: "bangla", weights: "400" },
    { family: "Galada", label: "Galada (বাংলা Display)", script: "bangla", weights: "400" },
    { family: "Poppins", label: "Poppins (Geometric)", script: "latin", weights: "400;600;700;800" },
    { family: "Montserrat", label: "Montserrat (Display)", script: "latin", weights: "400;600;700;800" },
    { family: "Playfair Display", label: "Playfair Display (Serif)", script: "latin", weights: "400;600;700" },
    { family: "JetBrains Mono", label: "JetBrains Mono (Code)", script: "latin", weights: "400;600;700" },
  ];

  const TEXT_PRESETS = {
    heading: { name: "Heading", text: "Headline Text", fontFamily: "Inter", fontSize: 64, fontWeight: 800, lineHeight: 1.15, fill: "#0f172a" },
    bangla_title: { name: "বাংলা শিরোনাম", text: "নতুন কার্টুন গল্প শুরু করুন", fontFamily: "Noto Sans Bengali", fontSize: 54, fontWeight: 700, lineHeight: 1.3, fill: "#0f172a" },
    impact: { name: "Thumbnail Impact", text: "BIG TITLE", fontFamily: "Montserrat", fontSize: 84, fontWeight: 800, fill: "#facc15", textStroke: "#0f172a", textStrokeWidth: 6, shadowColor: "rgba(0,0,0,0.55)", shadowBlur: 14, shadowOffsetX: 4, shadowOffsetY: 6 },
    body: { name: "Body Copy", text: "Double-click or edit in the right inspector to write multi-line Bangla or English paragraphs.", fontFamily: "Inter", fontSize: 24, fontWeight: 400, lineHeight: 1.5, fill: "#334155" },
  };

  const _loadedGoogleFonts = new Set();
  const _customFonts = [];

  function escapeXml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  function buildFontString(node) {
    const style = node.fontStyle === "italic" ? "italic" : "normal";
    const weight = node.fontWeight || 600;
    const size = Math.max(8, Number(node.fontSize) || 28);
    const family = node.fontFamily || "Inter";
    return `${style} ${weight} ${size}px "${family}", "Noto Sans Bengali", sans-serif`;
  }

  function applyTextTransform(text, transform) {
    const raw = String(text || "");
    if (transform === "uppercase") return raw.toUpperCase();
    if (transform === "lowercase") return raw.toLowerCase();
    if (transform === "capitalize") return raw.replace(/\b\w/g, (c) => c.toUpperCase());
    return raw;
  }

  function measureWithSpacing(ctx, text, letterSpacing) {
    const base = ctx.measureText(text).width;
    if (!letterSpacing || text.length <= 1) return base;
    return base + letterSpacing * (text.length - 1);
  }

  /**
   * Word-wrap multi-line text into lines fitting within maxWidth.
   */
  function layoutTextLines(ctx, text, maxWidth, style = {}) {
    const transformed = applyTextTransform(text, style.textTransform || "none");
    const letterSpacing = Number(style.letterSpacing) || 0;
    const paragraphs = transformed.split(/\r?\n/);
    const lines = [];
    const safeWidth = Math.max(24, Number(maxWidth) || 320);

    paragraphs.forEach((para) => {
      if (!para) {
        lines.push("");
        return;
      }
      const words = para.split(/(\s+)/);
      let current = "";
      for (const token of words) {
        const candidate = current + token;
        if (current && measureWithSpacing(ctx, candidate.trimEnd(), letterSpacing) > safeWidth) {
          lines.push(current.trimEnd());
          current = token.trimStart();
        } else {
          current = candidate;
        }
      }
      if (current) lines.push(current.trimEnd());
    });
    return lines.length ? lines : [""];
  }

  function _drawLine(ctx, line, x, y, letterSpacing, doStroke, doFill) {
    if (!letterSpacing || Math.abs(letterSpacing) < 0.1) {
      if (doStroke) ctx.strokeText(line, x, y);
      if (doFill) ctx.fillText(line, x, y);
      return;
    }
    // Custom letter-spacing character placement (grapheme-friendly for Latin; native for complex Bangla scripts)
    const hasBangla = /[\u0980-\u09FF]/.test(line);
    if (hasBangla) {
      if (doStroke) ctx.strokeText(line, x, y);
      if (doFill) ctx.fillText(line, x, y);
      return;
    }
    let cursorX = x;
    for (const ch of Array.from(line)) {
      if (doStroke) ctx.strokeText(ch, cursorX, y);
      if (doFill) ctx.fillText(ch, cursorX, y);
      cursorX += ctx.measureText(ch).width + letterSpacing;
    }
  }

  /**
   * High-DPI Canvas text renderer with wrapping, alignment, stroke, shadow, and decoration.
   */
  function renderTextNode(ctx, node) {
    const fontSize = Math.max(8, Number(node.fontSize) || 28);
    const lineHeight = Math.max(0.8, Math.min(3.0, Number(node.lineHeight) || 1.25));
    const letterSpacing = Number(node.letterSpacing) || 0;
    const align = node.textAlign || "left";
    const padX = 6;
    const padY = 6;
    const innerWidth = Math.max(16, (node.width || 320) - padX * 2);

    ctx.save();
    ctx.font = buildFontString(node);
    ctx.textBaseline = "top";
    ctx.textAlign = "left";

    // Optional Drop Shadow
    if (node.shadowBlur > 0 || node.shadowOffsetX || node.shadowOffsetY) {
      ctx.shadowColor = node.shadowColor || "rgba(0,0,0,0.45)";
      ctx.shadowBlur = Number(node.shadowBlur) || 0;
      ctx.shadowOffsetX = Number(node.shadowOffsetX) || 0;
      ctx.shadowOffsetY = Number(node.shadowOffsetY) || 0;
    }

    const lines = layoutTextLines(ctx, node.text || "", innerWidth, node);
    const stepY = fontSize * lineHeight;
    const doStroke = Boolean(node.textStroke && node.textStroke !== "transparent" && (Number(node.textStrokeWidth) || 0) > 0);
    const doFill = Boolean(node.fill !== "transparent" && node.fill !== "none");

    if (doStroke) {
      ctx.strokeStyle = node.textStroke;
      ctx.lineWidth = Number(node.textStrokeWidth) || 2;
      ctx.lineJoin = "round";
    }
    ctx.fillStyle = node.fill || "#0f172a";

    lines.forEach((line, idx) => {
      const lw = measureWithSpacing(ctx, line, letterSpacing);
      let drawX = padX;
      if (align === "center") drawX = padX + Math.max(0, (innerWidth - lw) / 2);
      else if (align === "right") drawX = padX + Math.max(0, innerWidth - lw);
      const drawY = padY + idx * stepY;

      _drawLine(ctx, line, drawX, drawY, letterSpacing, doStroke, doFill);

      // Text decoration (underline / line-through)
      if (line && (node.textDecoration === "underline" || node.textDecoration === "line-through")) {
        ctx.save();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = node.fill || "#0f172a";
        ctx.lineWidth = Math.max(1.5, fontSize / 16);
        const decoY = node.textDecoration === "underline" ? drawY + fontSize * 0.96 : drawY + fontSize * 0.52;
        ctx.beginPath();
        ctx.moveTo(drawX, decoY);
        ctx.lineTo(drawX + lw, decoY);
        ctx.stroke();
        ctx.restore();
      }
    });

    ctx.restore();
  }

  /**
   * Export rich multi-line text node to standards-compliant SVG <text><tspan>.
   */
  function textNodeToSvg(node) {
    const fontSize = Math.max(8, Number(node.fontSize) || 28);
    const lineHeight = Math.max(0.8, Math.min(3.0, Number(node.lineHeight) || 1.25));
    const align = node.textAlign || "left";
    const anchor = align === "center" ? "middle" : (align === "right" ? "end" : "start");
    const padX = 6;
    const baseX = align === "center"
      ? node.x + (node.width || 320) / 2
      : (align === "right" ? node.x + (node.width || 320) - padX : node.x + padX);
    const baseY = node.y + 6 + fontSize * 0.85;
    const op = node.opacity !== undefined && node.opacity < 1 ? ` opacity="${Number(node.opacity).toFixed(2)}"` : "";
    const fill = escapeXml(node.fill && node.fill !== "transparent" ? node.fill : "#0f172a");
    const strokeAttr = node.textStroke && node.textStroke !== "transparent" && (Number(node.textStrokeWidth) || 0) > 0
      ? ` stroke="${escapeXml(node.textStroke)}" stroke-width="${Number(node.textStrokeWidth)}" paint-order="stroke"`
      : "";
    const family = escapeXml(`${node.fontFamily || "Inter"}, Noto Sans Bengali, sans-serif`);
    const weight = Number(node.fontWeight) || 600;
    const fStyle = node.fontStyle === "italic" ? ` font-style="italic"` : "";
    const ls = Number(node.letterSpacing) ? ` letter-spacing="${Number(node.letterSpacing)}px"` : "";
    const deco = node.textDecoration && node.textDecoration !== "none" ? ` text-decoration="${escapeXml(node.textDecoration)}"` : "";

    const transformed = applyTextTransform(node.text || "", node.textTransform || "none");
    const lines = transformed.split(/\r?\n/);
    const stepY = Math.round(fontSize * lineHeight * 10) / 10;
    const tspans = lines
      .map((line, i) => `<tspan x="${baseX}" dy="${i === 0 ? 0 : stepY}">${escapeXml(line || " ")}</tspan>`)
      .join("");

    return `  <text id="${escapeXml(node.id)}" x="${baseX}" y="${baseY}" font-family="${family}" font-size="${fontSize}" font-weight="${weight}"${fStyle}${ls}${deco} text-anchor="${anchor}" fill="${fill}"${strokeAttr}${op}>${tspans}</text>`;
  }

  /**
   * Dynamically load a Google Font family if not already loaded.
   */
  function loadGoogleFont(family) {
    if (!family || _loadedGoogleFonts.has(family) || typeof document === "undefined") return;
    const entry = FONT_CATALOG.find((f) => f.family === family);
    const weights = entry ? entry.weights : "400;600;700";
    const href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, "+")}:wght@${weights}&display=swap`;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    document.head.appendChild(link);
    _loadedGoogleFonts.add(family);
  }

  /**
   * Load a user-uploaded custom font (.ttf, .otf, .woff, .woff2) via FontFace API.
   */
  async function loadCustomFontFile(file) {
    if (!file || typeof FontFace === "undefined") {
      throw new Error("FontFace API not supported in this browser.");
    }
    const cleanName = file.name.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9\s_-]/g, "").trim() || "CustomFont";
    const buf = await file.arrayBuffer();
    const face = new FontFace(cleanName, buf);
    const loaded = await face.load();
    document.fonts.add(loaded);
    if (!_customFonts.includes(cleanName)) _customFonts.push(cleanName);
    return cleanName;
  }

  function getAvailableFonts() {
    const base = FONT_CATALOG.map((f) => ({ family: f.family, label: f.label, script: f.script }));
    _customFonts.forEach((name) => {
      base.push({ family: name, label: `${name} (Custom)`, script: "custom" });
    });
    return base;
  }

  global.TypographyEngine = {
    FONT_CATALOG,
    TEXT_PRESETS,
    buildFontString,
    layoutTextLines,
    renderTextNode,
    textNodeToSvg,
    loadGoogleFont,
    loadCustomFontFile,
    getAvailableFonts,
  };
})(window);
