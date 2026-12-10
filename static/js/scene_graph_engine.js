/**
 * M08 — Object, Layer and Group Management Engine
 * Deterministic scene-graph supporting nested groups, Z-order, visibility/lock,
 * multi-selection, hit-testing, snap-aware dragging, and JSON serialization.
 */
(function (global) {
  "use strict";

  let _idSeq = 1;
  function nextId(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${_idSeq++}`;
  }

  class SceneGraphEngine {
    constructor(viewport, options = {}) {
      this.viewport = viewport;
      this.nodes = [];
      this.selectedIds = new Set();
      this.onChange = typeof options.onChange === "function" ? options.onChange : () => {};

      this._dragState = null;
      this._imageCache = new Map();

      // Plug into M07 ViewportEngine render hook
      this.viewport.onRenderContent = (ctx, vp) => this.render(ctx, vp);
      this._bindCanvasInteraction();
    }

    _notify() {
      this.viewport.requestRender();
      this.onChange(this);
    }

    addNode(spec = {}) {
      const type = spec.type || "rect";
      const defaults = {
        rect: { name: "Rectangle", width: 260, height: 160, fill: "#3b82f6", stroke: "#1d4ed8", strokeWidth: 2 },
        ellipse: { name: "Ellipse", width: 200, height: 200, fill: "#10b981", stroke: "#047857", strokeWidth: 2 },
        text: {
          name: "Text Layer",
          width: 420,
          height: 110,
          fill: "#0f172a",
          stroke: "transparent",
          strokeWidth: 0,
          text: "StoryMotion Typography\nবাংলা ও English টেক্সট",
          fontFamily: "Noto Sans Bengali",
          fontSize: 36,
          fontWeight: 700,
          fontStyle: "normal",
          textAlign: "left",
          lineHeight: 1.3,
          letterSpacing: 0,
          textTransform: "none",
          textDecoration: "none",
          textStroke: "transparent",
          textStrokeWidth: 0,
          shadowColor: "rgba(0,0,0,0.45)",
          shadowBlur: 0,
          shadowOffsetX: 0,
          shadowOffsetY: 0,
        },
        path: {
          name: "Bezier Path",
          width: 320,
          height: 180,
          fill: "transparent",
          stroke: "#3b82f6",
          strokeWidth: 4,
          anchors: [
            { x: 10, y: 140, cx2: 90, cy2: 10 },
            { x: 160, y: 90, cx1: 110, cy1: 20, cx2: 210, cy2: 160 },
            { x: 310, y: 40, cx1: 250, cy1: 170 },
          ],
          closed: false,
        },
        image: { name: "Image Layer", width: 420, height: 420, fill: "transparent", stroke: "transparent", strokeWidth: 0, src: "" },
        group: { name: "Group", width: 100, height: 100, fill: "transparent", stroke: "transparent", strokeWidth: 0, children: [] },
      }[type] || {};

      const cx = Math.round((this.viewport.artboard.width - (spec.width || defaults.width || 200)) / 2);
      const cy = Math.round((this.viewport.artboard.height - (spec.height || defaults.height || 140)) / 2);
      const offset = (this.nodes.length % 6) * 24;

      const node = {
        id: spec.id || nextId(type),
        type,
        name: spec.name || `${defaults.name || "Layer"} ${this.nodes.length + 1}`,
        x: spec.x !== undefined ? Number(spec.x) : cx + offset,
        y: spec.y !== undefined ? Number(spec.y) : cy + offset,
        width: Math.max(8, Number(spec.width !== undefined ? spec.width : defaults.width || 200)),
        height: Math.max(8, Number(spec.height !== undefined ? spec.height : defaults.height || 120)),
        rotation: Number(spec.rotation || 0),
        flipX: Boolean(spec.flipX),
        flipY: Boolean(spec.flipY),
        opacity: spec.opacity !== undefined ? Number(spec.opacity) : 1,
        visible: spec.visible !== false,
        locked: Boolean(spec.locked),
        fill: spec.fill !== undefined ? spec.fill : defaults.fill,
        fillType: spec.fillType || "solid",
        gradient: spec.gradient || { type: "linear", angle: 135, stops: [{ offset: 0, color: "#3b82f6" }, { offset: 1, color: "#8b5cf6" }] },
        stroke: spec.stroke !== undefined ? spec.stroke : defaults.stroke,
        strokeWidth: spec.strokeWidth !== undefined ? Number(spec.strokeWidth) : (defaults.strokeWidth || 0),
        strokeDash: spec.strokeDash || "solid",
        blendMode: spec.blendMode || "source-over",
        text: spec.text !== undefined ? spec.text : (defaults.text || ""),
        fontFamily: spec.fontFamily !== undefined ? spec.fontFamily : (defaults.fontFamily || "Inter"),
        fontSize: spec.fontSize !== undefined ? Number(spec.fontSize) : (defaults.fontSize || 28),
        fontWeight: spec.fontWeight !== undefined ? Number(spec.fontWeight) : (defaults.fontWeight || 600),
        fontStyle: spec.fontStyle !== undefined ? spec.fontStyle : (defaults.fontStyle || "normal"),
        textAlign: spec.textAlign !== undefined ? spec.textAlign : (defaults.textAlign || "left"),
        lineHeight: spec.lineHeight !== undefined ? Number(spec.lineHeight) : (defaults.lineHeight || 1.25),
        letterSpacing: spec.letterSpacing !== undefined ? Number(spec.letterSpacing) : (defaults.letterSpacing || 0),
        textTransform: spec.textTransform !== undefined ? spec.textTransform : (defaults.textTransform || "none"),
        textDecoration: spec.textDecoration !== undefined ? spec.textDecoration : (defaults.textDecoration || "none"),
        textStroke: spec.textStroke !== undefined ? spec.textStroke : (defaults.textStroke || "transparent"),
        textStrokeWidth: spec.textStrokeWidth !== undefined ? Number(spec.textStrokeWidth) : (defaults.textStrokeWidth || 0),
        shadowColor: spec.shadowColor !== undefined ? spec.shadowColor : (defaults.shadowColor || "rgba(0,0,0,0.45)"),
        shadowBlur: spec.shadowBlur !== undefined ? Number(spec.shadowBlur) : (defaults.shadowBlur || 0),
        shadowOffsetX: spec.shadowOffsetX !== undefined ? Number(spec.shadowOffsetX) : (defaults.shadowOffsetX || 0),
        shadowOffsetY: spec.shadowOffsetY !== undefined ? Number(spec.shadowOffsetY) : (defaults.shadowOffsetY || 0),
        pathData: spec.pathData !== undefined ? String(spec.pathData) : (defaults.anchors && global.VectorGraphicsEngine ? global.VectorGraphicsEngine.anchorsToPathData(defaults.anchors, Boolean(defaults.closed)) : ""),
        anchors: Array.isArray(spec.anchors) ? spec.anchors : (defaults.anchors ? JSON.parse(JSON.stringify(defaults.anchors)) : undefined),
        closed: spec.closed !== undefined ? Boolean(spec.closed) : Boolean(defaults.closed),
        fillRule: spec.fillRule === "evenodd" ? "evenodd" : "nonzero",
        src: spec.src !== undefined ? String(spec.src) : (defaults.src || ""),
        children: type === "group" ? (Array.isArray(spec.children) ? spec.children : []) : undefined,
      };
      this.nodes.push(node);
      this.selectedIds = new Set([node.id]);
      this._notify();
      return node;
    }

    findNodeById(id, list = this.nodes) {
      for (const n of list) {
        if (n.id === id) return n;
        if (n.type === "group" && Array.isArray(n.children)) {
          const found = this.findNodeById(id, n.children);
          if (found) return found;
        }
      }
      return null;
    }

    getSelectedNodes() {
      return this.nodes.filter(n => this.selectedIds.has(n.id));
    }

    selectAll() {
      this.selectedIds = new Set(this.nodes.filter(n => n.visible && !n.locked).map(n => n.id));
      this._notify();
    }

    select(id, additive = false) {
      if (!id) {
        this.selectedIds.clear();
        this._notify();
        return;
      }
      const node = this.findNodeById(id);
      if (!node || node.locked) return;
      if (additive) {
        if (this.selectedIds.has(id)) this.selectedIds.delete(id);
        else this.selectedIds.add(id);
      } else {
        this.selectedIds = new Set([id]);
      }
      this._notify();
    }

    updateNode(id, patch) {
      const node = this.findNodeById(id);
      if (!node) return null;
      const allowed = [
        "name", "x", "y", "width", "height", "rotation", "flipX", "flipY", "opacity", "visible", "locked",
        "fill", "fillType", "gradient", "stroke", "strokeWidth", "strokeDash", "blendMode",
        "text", "fontFamily", "fontSize", "fontWeight",
        "fontStyle", "textAlign", "lineHeight", "letterSpacing", "textTransform",
        "textDecoration", "textStroke", "textStrokeWidth", "shadowColor", "shadowBlur",
        "shadowOffsetX", "shadowOffsetY", "pathData", "anchors", "closed", "fillRule", "src",
      ];
      allowed.forEach(k => {
        if (patch[k] !== undefined) node[k] = patch[k];
      });
      if (node.locked && this.selectedIds.has(node.id)) {
        this.selectedIds.delete(node.id);
      }
      this._notify();
      return node;
    }

    toggleVisibility(id) {
      const node = this.findNodeById(id);
      if (!node) return;
      node.visible = !node.visible;
      if (!node.visible) this.selectedIds.delete(id);
      this._notify();
    }

    toggleLock(id) {
      const node = this.findNodeById(id);
      if (!node) return;
      node.locked = !node.locked;
      if (node.locked) this.selectedIds.delete(id);
      this._notify();
    }

    removeNodes(ids) {
      const target = new Set(ids || Array.from(this.selectedIds));
      this.nodes = this.nodes.filter(n => !(target.has(n.id) && !n.locked));
      target.forEach(id => this.selectedIds.delete(id));
      this._notify();
    }

    moveLayerUp(id) {
      const idx = this.nodes.findIndex(n => n.id === id);
      if (idx < 0 || idx >= this.nodes.length - 1) return;
      [this.nodes[idx], this.nodes[idx + 1]] = [this.nodes[idx + 1], this.nodes[idx]];
      this._notify();
    }

    moveLayerDown(id) {
      const idx = this.nodes.findIndex(n => n.id === id);
      if (idx <= 0) return;
      [this.nodes[idx], this.nodes[idx - 1]] = [this.nodes[idx - 1], this.nodes[idx]];
      this._notify();
    }

    bringToFront(id) {
      const idx = this.nodes.findIndex(n => n.id === id);
      if (idx < 0 || idx === this.nodes.length - 1) return;
      const [item] = this.nodes.splice(idx, 1);
      this.nodes.push(item);
      this._notify();
    }

    sendToBack(id) {
      const idx = this.nodes.findIndex(n => n.id === id);
      if (idx <= 0) return;
      const [item] = this.nodes.splice(idx, 1);
      this.nodes.unshift(item);
      this._notify();
    }

    groupSelected() {
      const sel = this.nodes.filter(n => this.selectedIds.has(n.id) && !n.locked);
      if (sel.length < 2) return null;

      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      sel.forEach(n => {
        minX = Math.min(minX, n.x);
        minY = Math.min(minY, n.y);
        maxX = Math.max(maxX, n.x + n.width);
        maxY = Math.max(maxY, n.y + n.height);
      });

      const children = sel.map(n => ({
        ...n,
        x: n.x - minX,
        y: n.y - minY,
      }));

      const selSet = new Set(sel.map(n => n.id));
      const insertIdx = this.nodes.findIndex(n => selSet.has(n.id));
      this.nodes = this.nodes.filter(n => !selSet.has(n.id));

      const groupNode = {
        id: nextId("group"),
        type: "group",
        name: `Group (${children.length})`,
        x: minX,
        y: minY,
        width: Math.max(16, maxX - minX),
        height: Math.max(16, maxY - minY),
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        fill: "transparent",
        stroke: "transparent",
        strokeWidth: 0,
        children,
      };

      this.nodes.splice(Math.max(0, insertIdx), 0, groupNode);
      this.selectedIds = new Set([groupNode.id]);
      this._notify();
      return groupNode;
    }

    ungroupSelected() {
      const sel = this.nodes.filter(n => this.selectedIds.has(n.id) && n.type === "group" && !n.locked);
      if (!sel.length) return [];
      const released = [];
      const nextNodes = [];
      for (const n of this.nodes) {
        if (this.selectedIds.has(n.id) && n.type === "group" && !n.locked) {
          (n.children || []).forEach(ch => {
            const worldChild = { ...ch, x: n.x + ch.x, y: n.y + ch.y };
            nextNodes.push(worldChild);
            released.push(worldChild);
          });
        } else {
          nextNodes.push(n);
        }
      }
      this.nodes = nextNodes;
      this.selectedIds = new Set(released.map(c => c.id));
      this._notify();
      return released;
    }

    hitTest(wx, wy) {
      for (let i = this.nodes.length - 1; i >= 0; i--) {
        const n = this.nodes[i];
        if (!n.visible || n.locked) continue;
        if (wx >= n.x && wx <= n.x + n.width && wy >= n.y && wy <= n.y + n.height) {
          return n;
        }
      }
      return null;
    }

    render(ctx, vp) {
      for (const n of this.nodes) {
        this._renderNode(ctx, n);
      }
      // Selection outlines (rotated with node)
      for (const n of this.nodes) {
        if (!this.selectedIds.has(n.id) || !n.visible) continue;
        const cx = n.x + n.width / 2;
        const cy = n.y + n.height / 2;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(((n.rotation || 0) * Math.PI) / 180);
        ctx.translate(-cx, -cy);
        ctx.strokeStyle = "#3b82f6";
        ctx.lineWidth = 2 / vp.zoom;
        ctx.setLineDash(n.type === "group" ? [6 / vp.zoom, 4 / vp.zoom] : []);
        ctx.strokeRect(n.x, n.y, n.width, n.height);
        ctx.restore();
      }
    }

    _renderNode(ctx, n) {
      if (!n.visible) return;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, n.opacity !== undefined ? n.opacity : 1));
      if (n.blendMode && n.blendMode !== "source-over") {
        ctx.globalCompositeOperation = n.blendMode;
      }
      ctx.translate(n.x + n.width / 2, n.y + n.height / 2);
      if (n.rotation) ctx.rotate((n.rotation * Math.PI) / 180);
      if (n.flipX || n.flipY) ctx.scale(n.flipX ? -1 : 1, n.flipY ? -1 : 1);
      ctx.translate(-n.width / 2, -n.height / 2);
      if (global.StyleSystemEngine && n.type !== "text" && n.type !== "group") {
        global.StyleSystemEngine.applyShadowStyle(ctx, n);
      }

      if (n.type === "group" && Array.isArray(n.children)) {
        for (const ch of n.children) {
          this._renderNode(ctx, ch);
        }
      } else if (n.type === "rect") {
        const hasFill = (n.fillType && n.fillType !== "solid") || (n.fill && n.fill !== "transparent");
        if (hasFill) {
          ctx.fillStyle = global.StyleSystemEngine ? global.StyleSystemEngine.resolveFillStyle(ctx, n) : n.fill;
          ctx.fillRect(0, 0, n.width, n.height);
        }
        if (n.stroke && n.strokeWidth > 0) {
          ctx.shadowBlur = 0;
          if (global.StyleSystemEngine) global.StyleSystemEngine.applyStrokeStyle(ctx, n);
          else { ctx.strokeStyle = n.stroke; ctx.lineWidth = n.strokeWidth; }
          ctx.strokeRect(0, 0, n.width, n.height);
        }
      } else if (n.type === "ellipse") {
        ctx.beginPath();
        ctx.ellipse(n.width / 2, n.height / 2, n.width / 2, n.height / 2, 0, 0, Math.PI * 2);
        const hasFill = (n.fillType && n.fillType !== "solid") || (n.fill && n.fill !== "transparent");
        if (hasFill) {
          ctx.fillStyle = global.StyleSystemEngine ? global.StyleSystemEngine.resolveFillStyle(ctx, n) : n.fill;
          ctx.fill();
        }
        if (n.stroke && n.strokeWidth > 0) {
          ctx.shadowBlur = 0;
          if (global.StyleSystemEngine) global.StyleSystemEngine.applyStrokeStyle(ctx, n);
          else { ctx.strokeStyle = n.stroke; ctx.lineWidth = n.strokeWidth; }
          ctx.stroke();
        }
      } else if (n.type === "text") {
        if (global.TypographyEngine) {
          global.TypographyEngine.renderTextNode(ctx, n);
        } else {
          ctx.fillStyle = n.fill || "#0f172a";
          ctx.font = `600 ${n.fontSize || 28}px "Inter", "Noto Sans Bengali", sans-serif`;
          ctx.textBaseline = "top";
          ctx.fillText(n.text || "", 4, 8, n.width - 8);
        }
      } else if (n.type === "path" && global.VectorGraphicsEngine) {
        global.VectorGraphicsEngine.renderPathNode(ctx, n, this.selectedIds.has(n.id), this.viewport.zoom);
      } else if (n.type === "image" && n.src) {
        let img = this._imageCache.get(n.src);
        if (!img) {
          img = new Image();
          img.crossOrigin = "anonymous";
          img.onload = () => this.viewport.requestRender();
          img.src = n.src;
          this._imageCache.set(n.src, img);
        }
        if (img.complete && img.naturalWidth > 0) {
          ctx.drawImage(img, 0, 0, n.width, n.height);
        } else {
          ctx.fillStyle = "rgba(148,163,184,0.18)";
          ctx.fillRect(0, 0, n.width, n.height);
        }
      }

      ctx.restore();
    }

    serialize() {
      return {
        version: 1,
        viewport: this.viewport.serializeViewport(),
        nodes: JSON.parse(JSON.stringify(this.nodes)),
      };
    }

    deserialize(doc) {
      if (!doc || typeof doc !== "object") return;
      if (doc.viewport) this.viewport.deserializeViewport(doc.viewport);
      if (Array.isArray(doc.nodes)) {
        this.nodes = JSON.parse(JSON.stringify(doc.nodes));
        this.selectedIds.clear();
        this._notify();
      }
    }

    _bindCanvasInteraction() {
      const canvas = this.viewport.canvas;

      canvas.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 || this.viewport.tool !== "select" || this.viewport.spacePressed) return;
        const rect = canvas.getBoundingClientRect();
        const world = this.viewport.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
        if (this._transformController && this._transformController.handlePointerDown(e, world)) {
          return;
        }
        const hit = this.hitTest(world.x, world.y);

        if (!hit) {
          if (!e.shiftKey) this.select(null);
          return;
        }
        if (e.shiftKey) {
          this.select(hit.id, true);
        } else if (!this.selectedIds.has(hit.id)) {
          this.select(hit.id, false);
        }

        const moving = this.getSelectedNodes().filter(n => !n.locked);
        if (moving.length) {
          this._dragState = {
            startWorld: world,
            origins: moving.map(n => ({ node: n, x: n.x, y: n.y })),
          };
          canvas.setPointerCapture(e.pointerId);
        }
      });

      canvas.addEventListener("pointermove", (e) => {
        if (!this._dragState) return;
        const rect = canvas.getBoundingClientRect();
        const world = this.viewport.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
        const dx = world.x - this._dragState.startWorld.x;
        const dy = world.y - this._dragState.startWorld.y;

        this._dragState.origins.forEach(({ node, x, y }) => {
          const snapped = this.viewport.snapPoint(x + dx, y + dy);
          node.x = Math.round(snapped.x);
          node.y = Math.round(snapped.y);
          if (this._transformController && this._dragState.origins.length === 1) {
            this._transformController.snapDragNode(node);
          }
        });
        this._notify();
      });

      const stopDrag = () => {
        this._dragState = null;
        if (this._transformController) this._transformController.clearGuides();
      };
      canvas.addEventListener("pointerup", stopDrag);
      canvas.addEventListener("pointercancel", stopDrag);

      window.addEventListener("keydown", (e) => {
        if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "g") {
          e.preventDefault();
          if (e.shiftKey) this.ungroupSelected();
          else this.groupSelected();
        } else if (e.key === "Delete" || e.key === "Backspace") {
          if (this.selectedIds.size) {
            e.preventDefault();
            this.removeNodes();
          }
        }
      });
    }
  }

  global.SceneGraphEngine = SceneGraphEngine;
})(window);
