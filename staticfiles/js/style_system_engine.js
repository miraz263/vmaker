/**
 * M12 — Color, Gradient and Style System
 * Provides curated swatch palettes (including colorblind-safe Okabe-Ito scientific palette),
 * linear & radial Canvas/SVG gradient builders, stroke dash patterns, universal drop shadows,
 * blend modes, and live BrandKit API synchronization (/api/brand-kit/).
 */
(function (global) {
  "use strict";

  const SWATCH_PALETTES = {
    modern: {
      label: "Modern UI",
      colors: ["#3b82f6", "#2563eb", "#8b5cf6", "#ec4899", "#10b981", "#f59e0b", "#ef4444", "#0f172a", "#f8fafc"],
    },
    scientific: {
      label: "Scientific (Colorblind-Safe)",
      colors: ["#0072B2", "#E69F00", "#009E73", "#D55E00", "#CC79A7", "#56B4E9", "#F0E442", "#1e293b", "#ffffff"],
    },
    cartoon: {
      label: "Cartoon & Story",
      colors: ["#ff6b6b", "#ffd93d", "#6bcb77", "#4d96ff", "#ff8fab", "#a66cff", "#ff922b", "#2b2d42", "#fff8e7"],
    },
  };

  const GRADIENT_PRESETS = [
    { name: "Ocean Blue", type: "linear", angle: 135, stops: [{ offset: 0, color: "#3b82f6" }, { offset: 1, color: "#06b6d4" }] },
    { name: "Sunset Glow", type: "linear", angle: 135, stops: [{ offset: 0, color: "#f97316" }, { offset: 1, color: "#ec4899" }] },
    { name: "Royal Violet", type: "linear", angle: 135, stops: [{ offset: 0, color: "#6366f1" }, { offset: 1, color: "#a855f7" }] },
    { name: "Emerald Mint", type: "linear", angle: 135, stops: [{ offset: 0, color: "#10b981" }, { offset: 1, color: "#34d399" }] },
    { name: "Radial Spotlight", type: "radial", angle: 0, stops: [{ offset: 0, color: "#38bdf8" }, { offset: 1, color: "#1e3a8a" }] },
  ];

  const STROKE_DASH_MAP = {
    solid: [],
    dashed: [10, 6],
    dotted: [3, 5],
  };

  function escapeXml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /**
   * Resolve a node's fill into either a CSS color string or a CanvasGradient.
   */
  function resolveFillStyle(ctx, node) {
    const fillType = node.fillType || "solid";
    if (fillType === "solid" || !node.gradient || !Array.isArray(node.gradient.stops) || node.gradient.stops.length < 2) {
      return node.fill || "transparent";
    }
    const w = Math.max(1, Number(node.width) || 100);
    const h = Math.max(1, Number(node.height) || 100);
    const g = node.gradient;
    let canvasGrad;

    if (fillType === "radial" || g.type === "radial") {
      const cx = w / 2;
      const cy = h / 2;
      const r = Math.max(w, h) / 2;
      canvasGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    } else {
      const rad = ((Number(g.angle) || 0) * Math.PI) / 180;
      const cx = w / 2;
      const cy = h / 2;
      const half = Math.hypot(w, h) / 2;
      const dx = Math.cos(rad) * half;
      const dy = Math.sin(rad) * half;
      canvasGrad = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
    }

    g.stops.forEach((s) => {
      const off = Math.max(0, Math.min(1, Number(s.offset) || 0));
      canvasGrad.addColorStop(off, s.color || "#3b82f6");
    });
    return canvasGrad;
  }

  /**
   * Apply stroke color, width, cap, join, and dash pattern to Canvas2D context.
   */
  function applyStrokeStyle(ctx, node) {
    ctx.strokeStyle = node.stroke || "#1d4ed8";
    ctx.lineWidth = Number(node.strokeWidth) || 0;
    ctx.lineCap = node.lineCap || "round";
    ctx.lineJoin = node.lineJoin || "round";
    const dash = STROKE_DASH_MAP[node.strokeDash || "solid"] || [];
    ctx.setLineDash(dash);
  }

  /**
   * Apply universal drop shadow properties to Canvas2D context.
   */
  function applyShadowStyle(ctx, node) {
    if ((Number(node.shadowBlur) || 0) > 0 || node.shadowOffsetX || node.shadowOffsetY) {
      ctx.shadowColor = node.shadowColor || "rgba(0,0,0,0.45)";
      ctx.shadowBlur = Number(node.shadowBlur) || 0;
      ctx.shadowOffsetX = Number(node.shadowOffsetX) || 0;
      ctx.shadowOffsetY = Number(node.shadowOffsetY) || 0;
    } else {
      ctx.shadowColor = "transparent";
      ctx.shadowBlur = 0;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
    }
  }

  /**
   * Generate SVG <linearGradient> or <radialGradient> definition for a node.
   * Returns { id, defMarkup } or null if solid fill.
   */
  function buildGradientDefSvg(node) {
    const fillType = node.fillType || "solid";
    if (fillType === "solid" || !node.gradient || !Array.isArray(node.gradient.stops) || node.gradient.stops.length < 2) {
      return null;
    }
    const gid = `grad_${String(node.id || "n").replace(/[^a-zA-Z0-9_-]/g, "_")}`;
    const stopsXml = node.gradient.stops
      .map((s) => `<stop offset="${Math.round((Number(s.offset) || 0) * 100)}%" stop-color="${escapeXml(s.color || "#3b82f6")}" />`)
      .join("");

    if (fillType === "radial" || node.gradient.type === "radial") {
      return {
        id: gid,
        defMarkup: `    <radialGradient id="${gid}" cx="50%" cy="50%" r="50%">${stopsXml}</radialGradient>`,
      };
    }

    const rad = ((Number(node.gradient.angle) || 0) * Math.PI) / 180;
    const x1 = Math.round((50 - Math.cos(rad) * 50) * 10) / 10;
    const y1 = Math.round((50 - Math.sin(rad) * 50) * 10) / 10;
    const x2 = Math.round((50 + Math.cos(rad) * 50) * 10) / 10;
    const y2 = Math.round((50 + Math.sin(rad) * 50) * 10) / 10;
    return {
      id: gid,
      defMarkup: `    <linearGradient id="${gid}" x1="${x1}%" y1="${y1}%" x2="${x2}%" y2="${y2}%">${stopsXml}</linearGradient>`,
    };
  }

  function strokeDashSvgAttr(node) {
    const dash = STROKE_DASH_MAP[node.strokeDash || "solid"] || [];
    return dash.length ? ` stroke-dasharray="${dash.join(",")}"` : "";
  }

  /**
   * Fetch authenticated user's BrandKit from /api/brand-kit/.
   */
  async function fetchBrandKit() {
    try {
      const res = await fetch("/api/brand-kit/");
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  /**
   * Save Primary / Secondary colors to /api/brand-kit/.
   */
  async function saveBrandKit(payload) {
    const res = await fetch("/api/brand-kit/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Sign in to sync BrandKit.");
    return data;
  }

  global.StyleSystemEngine = {
    SWATCH_PALETTES,
    GRADIENT_PRESETS,
    STROKE_DASH_MAP,
    resolveFillStyle,
    applyStrokeStyle,
    applyShadowStyle,
    buildGradientDefSvg,
    strokeDashSvgAttr,
    fetchBrandKit,
    saveBrandKit,
  };
})(window);
