/**
 * M07 — Canvas and Viewport Engine
 * High-DPI infinite pan/zoom viewport with adaptive grid, snap-to-grid,
 * world<->screen coordinate transforms, artboard framing, and live rulers.
 */
(function (global) {
  "use strict";

  const MIN_ZOOM = 0.1;
  const MAX_ZOOM = 16.0;

  class ViewportEngine {
    constructor(canvas, options = {}) {
      if (!canvas) throw new Error("ViewportEngine requires a canvas element.");
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.rulerTop = options.rulerTop || null;
      this.rulerLeft = options.rulerLeft || null;
      this.onChange = typeof options.onChange === "function" ? options.onChange : () => {};
      this.onRenderContent = typeof options.onRenderContent === "function" ? options.onRenderContent : null;

      this.dpr = Math.min(window.devicePixelRatio || 1, 3);
      this.width = 800;
      this.height = 600;

      // Camera state (world origin -> screen pixel = world * zoom + pan)
      this.zoom = options.zoom || 0.55;
      this.panX = 0;
      this.panY = 0;

      // Artboard configuration
      this.artboard = {
        width: options.artboardWidth || 1920,
        height: options.artboardHeight || 1080,
        background: options.artboardBackground || "#ffffff",
      };

      // Grid, Snap & Rulers
      this.showGrid = options.showGrid !== false;
      this.snapToGrid = options.snapToGrid !== false;
      this.showRulers = options.showRulers !== false;
      this.gridSize = options.gridSize || 40;

      // Tool & interaction state
      this.tool = "select"; // "select" | "hand" | "zoom"
      this.spacePressed = false;
      this.isPanning = false;
      this.lastPointer = { x: 0, y: 0 };
      this.cursorWorld = { x: 0, y: 0 };
      this.cursorScreen = { x: -1, y: -1 };
      this.lastRenderMs = 0;
      this._rafId = null;

      this._bindEvents();
      this.resize();
      this.fitToArtboard(64);
    }

    screenToWorld(sx, sy) {
      return {
        x: (sx - this.panX) / this.zoom,
        y: (sy - this.panY) / this.zoom,
      };
    }

    worldToScreen(wx, wy) {
      return {
        x: wx * this.zoom + this.panX,
        y: wy * this.zoom + this.panY,
      };
    }

    snapPoint(wx, wy) {
      if (!this.snapToGrid || this.gridSize <= 0) return { x: wx, y: wy };
      const g = this.gridSize;
      return {
        x: Math.round(wx / g) * g,
        y: Math.round(wy / g) * g,
      };
    }

    setArtboard(width, height, background) {
      this.artboard.width = Math.max(64, Math.min(16384, Number(width) || 1920));
      this.artboard.height = Math.max(64, Math.min(16384, Number(height) || 1080));
      if (background) this.artboard.background = background;
      this.fitToArtboard(64);
    }

    setZoom(nextZoom, anchorSx, anchorSy) {
      const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(nextZoom) || 1));
      const ax = anchorSx !== undefined ? anchorSx : this.width / 2;
      const ay = anchorSy !== undefined ? anchorSy : this.height / 2;
      const worldBefore = this.screenToWorld(ax, ay);
      this.zoom = clamped;
      this.panX = ax - worldBefore.x * this.zoom;
      this.panY = ay - worldBefore.y * this.zoom;
      this.requestRender();
    }

    fitToArtboard(padding = 64) {
      const availW = Math.max(120, this.width - padding * 2);
      const availH = Math.max(120, this.height - padding * 2);
      const scale = Math.min(availW / this.artboard.width, availH / this.artboard.height);
      this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, scale));
      this.panX = (this.width - this.artboard.width * this.zoom) / 2;
      this.panY = (this.height - this.artboard.height * this.zoom) / 2;
      this.requestRender();
    }

    resetView() {
      this.zoom = 1.0;
      this.panX = (this.width - this.artboard.width) / 2;
      this.panY = (this.height - this.artboard.height) / 2;
      this.requestRender();
    }

    resize() {
      const rect = this.canvas.parentElement.getBoundingClientRect();
      this.dpr = Math.min(window.devicePixelRatio || 1, 3);
      this.width = Math.max(200, Math.floor(rect.width));
      this.height = Math.max(200, Math.floor(rect.height));
      this.canvas.width = Math.floor(this.width * this.dpr);
      this.canvas.height = Math.floor(this.height * this.dpr);
      this.canvas.style.width = this.width + "px";
      this.canvas.style.height = this.height + "px";

      if (this.rulerTop) {
        this.rulerTop.width = Math.floor(this.width * this.dpr);
        this.rulerTop.height = Math.floor(24 * this.dpr);
        this.rulerTop.style.width = this.width + "px";
        this.rulerTop.style.height = "24px";
      }
      if (this.rulerLeft) {
        this.rulerLeft.width = Math.floor(24 * this.dpr);
        this.rulerLeft.height = Math.floor(this.height * this.dpr);
        this.rulerLeft.style.width = "24px";
        this.rulerLeft.style.height = this.height + "px";
      }
      this.requestRender();
    }

    serializeViewport() {
      return {
        zoom: Number(this.zoom.toFixed(4)),
        panX: Math.round(this.panX),
        panY: Math.round(this.panY),
        artboard: { ...this.artboard },
        showGrid: this.showGrid,
        snapToGrid: this.snapToGrid,
        showRulers: this.showRulers,
        gridSize: this.gridSize,
      };
    }

    deserializeViewport(data) {
      if (!data || typeof data !== "object") return;
      if (data.artboard) {
        this.artboard.width = Number(data.artboard.width) || this.artboard.width;
        this.artboard.height = Number(data.artboard.height) || this.artboard.height;
        if (data.artboard.background) this.artboard.background = data.artboard.background;
      }
      if (typeof data.zoom === "number") this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, data.zoom));
      if (typeof data.panX === "number") this.panX = data.panX;
      if (typeof data.panY === "number") this.panY = data.panY;
      if (typeof data.showGrid === "boolean") this.showGrid = data.showGrid;
      if (typeof data.snapToGrid === "boolean") this.snapToGrid = data.snapToGrid;
      if (typeof data.showRulers === "boolean") this.showRulers = data.showRulers;
      if (typeof data.gridSize === "number") this.gridSize = Math.max(8, Math.min(256, data.gridSize));
      this.requestRender();
    }

    requestRender() {
      if (this._rafId) return;
      this._rafId = requestAnimationFrame(() => {
        this._rafId = null;
        this.render();
      });
    }

    render() {
      const t0 = performance.now();
      const ctx = this.ctx;
      const isLight = document.documentElement.getAttribute("data-theme") === "light";

      ctx.save();
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

      // 1. Infinite Canvas Backdrop
      ctx.fillStyle = isLight ? "#e5e9f0" : "#0b0f16";
      ctx.fillRect(0, 0, this.width, this.height);

      // 2. Adaptive Infinite World Grid
      if (this.showGrid) {
        this._drawAdaptiveGrid(ctx, isLight);
      }

      // 3. World Transform
      ctx.save();
      ctx.translate(this.panX, this.panY);
      ctx.scale(this.zoom, this.zoom);

      // Artboard Shadow & Surface
      ctx.save();
      ctx.shadowColor = isLight ? "rgba(15,23,42,0.18)" : "rgba(0,0,0,0.55)";
      ctx.shadowBlur = 24 / this.zoom;
      ctx.shadowOffsetY = 8 / this.zoom;
      ctx.fillStyle = this.artboard.background;
      ctx.fillRect(0, 0, this.artboard.width, this.artboard.height);
      ctx.restore();

      // Artboard Clip + Subtle Interior Grid
      if (this.showGrid) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, this.artboard.width, this.artboard.height);
        ctx.clip();
        this._drawArtboardGrid(ctx);
        ctx.restore();
      }

      // Optional Custom Scene Content Hook (for M08–M24 studios)
      if (this.onRenderContent) {
        this.onRenderContent(ctx, this);
      }

      // Artboard Crisp Border & Label
      ctx.strokeStyle = "#3b82f6";
      ctx.lineWidth = 1.5 / this.zoom;
      ctx.strokeRect(0, 0, this.artboard.width, this.artboard.height);

      ctx.fillStyle = isLight ? "#334155" : "#94a3b8";
      ctx.font = `${Math.max(10, 12 / this.zoom)}px Inter, system-ui, sans-serif`;
      ctx.fillText(`Artboard ${this.artboard.width} × ${this.artboard.height}`, 0, -8 / this.zoom);

      ctx.restore();
      ctx.restore();

      // 4. Rulers
      if (this.showRulers) {
        this._drawRulers(isLight);
      }

      this.lastRenderMs = Number((performance.now() - t0).toFixed(2));
      this.onChange(this.getTelemetry());
    }

    _drawAdaptiveGrid(ctx, isLight) {
      let step = this.gridSize;
      while (step * this.zoom < 18) step *= 2;
      while (step * this.zoom > 90) step /= 2;

      const worldLeft = -this.panX / this.zoom;
      const worldTop = -this.panY / this.zoom;
      const worldRight = (this.width - this.panX) / this.zoom;
      const worldBottom = (this.height - this.panY) / this.zoom;

      const startX = Math.floor(worldLeft / step) * step;
      const startY = Math.floor(worldTop / step) * step;

      ctx.beginPath();
      ctx.strokeStyle = isLight ? "rgba(15,23,42,0.06)" : "rgba(148,163,184,0.07)";
      ctx.lineWidth = 1;

      for (let x = startX; x <= worldRight; x += step) {
        const sx = Math.round(x * this.zoom + this.panX) + 0.5;
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, this.height);
      }
      for (let y = startY; y <= worldBottom; y += step) {
        const sy = Math.round(y * this.zoom + this.panY) + 0.5;
        ctx.moveTo(0, sy);
        ctx.lineTo(this.width, sy);
      }
      ctx.stroke();
    }

    _drawArtboardGrid(ctx) {
      let step = this.gridSize;
      while (step * this.zoom < 16) step *= 2;
      ctx.beginPath();
      ctx.strokeStyle = "rgba(59,130,246,0.09)";
      ctx.lineWidth = 1 / this.zoom;
      for (let x = step; x < this.artboard.width; x += step) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, this.artboard.height);
      }
      for (let y = step; y < this.artboard.height; y += step) {
        ctx.moveTo(0, y);
        ctx.lineTo(this.artboard.width, y);
      }
      ctx.stroke();
    }

    _drawRulers(isLight) {
      const bg = isLight ? "#f1f5f9" : "#121722";
      const fg = isLight ? "#475569" : "#8b97ad";
      const border = isLight ? "#cbd5e1" : "#232c3d";

      let step = 50;
      const steps = [10, 20, 50, 100, 200, 500, 1000];
      for (const s of steps) {
        if (s * this.zoom >= 45) {
          step = s;
          break;
        }
      }

      if (this.rulerTop) {
        const c = this.rulerTop.getContext("2d");
        c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        c.fillStyle = bg;
        c.fillRect(0, 0, this.width, 24);
        c.strokeStyle = border;
        c.beginPath();
        c.moveTo(0, 23.5);
        c.lineTo(this.width, 23.5);
        c.stroke();

        const wStart = Math.floor((-this.panX / this.zoom) / step) * step;
        const wEnd = (this.width - this.panX) / this.zoom;
        c.fillStyle = fg;
        c.font = "10px monospace";
        c.beginPath();
        for (let wx = wStart; wx <= wEnd; wx += step) {
          const sx = Math.round(wx * this.zoom + this.panX) + 0.5;
          c.moveTo(sx, 14);
          c.lineTo(sx, 24);
          c.fillText(String(Math.round(wx)), sx + 3, 11);
        }
        c.stroke();

        if (this.cursorScreen.x >= 0) {
          c.strokeStyle = "#3b82f6";
          c.beginPath();
          c.moveTo(this.cursorScreen.x + 0.5, 0);
          c.lineTo(this.cursorScreen.x + 0.5, 24);
          c.stroke();
        }
      }

      if (this.rulerLeft) {
        const c = this.rulerLeft.getContext("2d");
        c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        c.fillStyle = bg;
        c.fillRect(0, 0, 24, this.height);
        c.strokeStyle = border;
        c.beginPath();
        c.moveTo(23.5, 0);
        c.lineTo(23.5, this.height);
        c.stroke();

        const hStart = Math.floor((-this.panY / this.zoom) / step) * step;
        const hEnd = (this.height - this.panY) / this.zoom;
        c.fillStyle = fg;
        c.font = "10px monospace";
        c.beginPath();
        for (let wy = hStart; wy <= hEnd; wy += step) {
          const sy = Math.round(wy * this.zoom + this.panY) + 0.5;
          c.moveTo(14, sy);
          c.lineTo(24, sy);
          c.save();
          c.translate(10, sy + 3);
          c.rotate(-Math.PI / 2);
          c.fillText(String(Math.round(wy)), 0, 0);
          c.restore();
        }
        c.stroke();

        if (this.cursorScreen.y >= 0) {
          c.strokeStyle = "#3b82f6";
          c.beginPath();
          c.moveTo(0, this.cursorScreen.y + 0.5);
          c.lineTo(24, this.cursorScreen.y + 0.5);
          c.stroke();
        }
      }
    }

    getTelemetry() {
      return {
        zoom: this.zoom,
        zoomPercent: Math.round(this.zoom * 100),
        panX: Math.round(this.panX),
        panY: Math.round(this.panY),
        cursorX: Math.round(this.cursorWorld.x),
        cursorY: Math.round(this.cursorWorld.y),
        artboardWidth: this.artboard.width,
        artboardHeight: this.artboard.height,
        dpr: this.dpr,
        tool: this.tool,
        showGrid: this.showGrid,
        snapToGrid: this.snapToGrid,
        showRulers: this.showRulers,
        renderMs: this.lastRenderMs,
      };
    }

    _bindEvents() {
      this.canvas.addEventListener("wheel", (e) => {
        e.preventDefault();
        const rect = this.canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) >= 4) {
          const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
          this.setZoom(this.zoom * factor, sx, sy);
        }
      }, { passive: false });

      this.canvas.addEventListener("pointerdown", (e) => {
        const rect = this.canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        if (e.button === 1 || this.tool === "hand" || this.spacePressed) {
          this.isPanning = true;
          this.lastPointer = { x: e.clientX, y: e.clientY };
          this.canvas.setPointerCapture(e.pointerId);
          this.canvas.style.cursor = "grabbing";
        } else if (this.tool === "zoom") {
          const factor = e.altKey ? 0.75 : 1.35;
          this.setZoom(this.zoom * factor, sx, sy);
        }
      });

      this.canvas.addEventListener("pointermove", (e) => {
        const rect = this.canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        this.cursorScreen = { x: sx, y: sy };
        this.cursorWorld = this.screenToWorld(sx, sy);

        if (this.isPanning) {
          const dx = e.clientX - this.lastPointer.x;
          const dy = e.clientY - this.lastPointer.y;
          this.panX += dx;
          this.panY += dy;
          this.lastPointer = { x: e.clientX, y: e.clientY };
        }
        this.requestRender();
      });

      const endPan = () => {
        if (!this.isPanning) return;
        this.isPanning = false;
        this.canvas.style.cursor = this.tool === "hand" || this.spacePressed ? "grab" : "default";
      };
      this.canvas.addEventListener("pointerup", endPan);
      this.canvas.addEventListener("pointercancel", endPan);

      window.addEventListener("keydown", (e) => {
        if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
        if (e.code === "Space") {
          e.preventDefault();
          this.spacePressed = true;
          this.canvas.style.cursor = "grab";
        } else if (e.key === "=" || e.key === "+") {
          this.setZoom(this.zoom * 1.2);
        } else if (e.key === "-") {
          this.setZoom(this.zoom / 1.2);
        } else if (e.key === "0") {
          this.fitToArtboard(64);
        } else if (e.key === "1") {
          this.resetView();
        } else if (e.key.toLowerCase() === "v") {
          this.tool = "select";
          this.canvas.style.cursor = "default";
          this.requestRender();
        } else if (e.key.toLowerCase() === "h") {
          this.tool = "hand";
          this.canvas.style.cursor = "grab";
          this.requestRender();
        } else if (e.key.toLowerCase() === "z") {
          this.tool = "zoom";
          this.canvas.style.cursor = "zoom-in";
          this.requestRender();
        }
      });

      window.addEventListener("keyup", (e) => {
        if (e.code === "Space") {
          this.spacePressed = false;
          this.canvas.style.cursor = this.tool === "hand" ? "grab" : "default";
        }
      });

      window.addEventListener("resize", () => this.resize());
    }
  }

  global.ViewportEngine = ViewportEngine;
})(window);
