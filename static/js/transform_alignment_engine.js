/**
 * M13 — Selection, Transform and Alignment Tools
 * Provides 8-point interactive resize handles, rotation handle with Shift 15° snap,
 * rubber-band marquee multi-select, smart alignment snap guides, Align/Distribute
 * operations, Flip H/V, and keyboard arrow nudging.
 */
(function (global) {
  "use strict";

  const HANDLE_NAMES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

  function getHandlesForNode(n, zoom = 1) {
    const cx = n.x + n.width / 2;
    const cy = n.y + n.height / 2;
    const rotOffset = 26 / (zoom || 1);
    return {
      nw: { x: n.x, y: n.y },
      n: { x: cx, y: n.y },
      ne: { x: n.x + n.width, y: n.y },
      e: { x: n.x + n.width, y: cy },
      se: { x: n.x + n.width, y: n.y + n.height },
      s: { x: cx, y: n.y + n.height },
      sw: { x: n.x, y: n.y + n.height },
      w: { x: n.x, y: cy },
      rotate: { x: cx, y: n.y - rotOffset },
    };
  }

  function rotatePointAround(px, py, cx, cy, deg) {
    const rad = ((deg || 0) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const dx = px - cx;
    const dy = py - cy;
    return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
  }

  function hitTestHandle(node, wx, wy, zoom = 1) {
    const cx = node.x + node.width / 2;
    const cy = node.y + node.height / 2;
    const local = rotatePointAround(wx, wy, cx, cy, -(node.rotation || 0));
    const handles = getHandlesForNode(node, zoom);
    const tol = 9 / (zoom || 1);
    for (const key of ["rotate", ...HANDLE_NAMES]) {
      const h = handles[key];
      if (Math.hypot(local.x - h.x, local.y - h.y) <= tol) {
        return key;
      }
    }
    return null;
  }

  /**
   * Compute smart snap guides against artboard center and sibling nodes.
   */
  function computeSmartGuides(movingNode, allNodes, artboard, threshold = 6) {
    const guides = [];
    let snapX = movingNode.x;
    let snapY = movingNode.y;

    const mLeft = movingNode.x;
    const mMidX = movingNode.x + movingNode.width / 2;
    const mRight = movingNode.x + movingNode.width;
    const mTop = movingNode.y;
    const mMidY = movingNode.y + movingNode.height / 2;
    const mBottom = movingNode.y + movingNode.height;

    const targetXs = [0, artboard.width / 2, artboard.width];
    const targetYs = [0, artboard.height / 2, artboard.height];

    allNodes.forEach((other) => {
      if (other.id === movingNode.id || !other.visible) return;
      targetXs.push(other.x, other.x + other.width / 2, other.x + other.width);
      targetYs.push(other.y, other.y + other.height / 2, other.y + other.height);
    });

    let bestDx = threshold + 1;
    let bestGuideX = null;
    for (const tx of targetXs) {
      for (const [val, offset] of [[mLeft, 0], [mMidX, movingNode.width / 2], [mRight, movingNode.width]]) {
        const diff = Math.abs(tx - val);
        if (diff <= threshold && diff < bestDx) {
          bestDx = diff;
          snapX = tx - offset;
          bestGuideX = tx;
        }
      }
    }
    if (bestGuideX !== null) guides.push({ axis: "x", pos: bestGuideX });

    let bestDy = threshold + 1;
    let bestGuideY = null;
    for (const ty of targetYs) {
      for (const [val, offset] of [[mTop, 0], [mMidY, movingNode.height / 2], [mBottom, movingNode.height]]) {
        const diff = Math.abs(ty - val);
        if (diff <= threshold && diff < bestDy) {
          bestDy = diff;
          snapY = ty - offset;
          bestGuideY = ty;
        }
      }
    }
    if (bestGuideY !== null) guides.push({ axis: "y", pos: bestGuideY });

    return { x: Math.round(snapX), y: Math.round(snapY), guides };
  }

  /**
   * Align selected unlocked nodes ("left", "centerH", "right", "top", "centerV", "bottom").
   * Single node aligns to Artboard; 2+ nodes align to selection bounding box.
   */
  function alignNodes(scene, mode) {
    const sel = scene.getSelectedNodes().filter((n) => !n.locked);
    if (!sel.length) return 0;

    let minX, minY, maxX, maxY;
    if (sel.length === 1) {
      minX = 0;
      minY = 0;
      maxX = scene.viewport.artboard.width;
      maxY = scene.viewport.artboard.height;
    } else {
      minX = Math.min(...sel.map((n) => n.x));
      minY = Math.min(...sel.map((n) => n.y));
      maxX = Math.max(...sel.map((n) => n.x + n.width));
      maxY = Math.max(...sel.map((n) => n.y + n.height));
    }

    sel.forEach((n) => {
      if (mode === "left") n.x = Math.round(minX);
      else if (mode === "centerH") n.x = Math.round((minX + maxX - n.width) / 2);
      else if (mode === "right") n.x = Math.round(maxX - n.width);
      else if (mode === "top") n.y = Math.round(minY);
      else if (mode === "centerV") n.y = Math.round((minY + maxY - n.height) / 2);
      else if (mode === "bottom") n.y = Math.round(maxY - n.height);
    });
    scene._notify();
    return sel.length;
  }

  /**
   * Distribute 3+ selected nodes evenly along "horizontal" or "vertical" axis.
   */
  function distributeNodes(scene, axis) {
    const sel = scene.getSelectedNodes().filter((n) => !n.locked);
    if (sel.length < 3) return 0;
    if (axis === "horizontal") {
      const sorted = sel.slice().sort((a, b) => a.x - b.x);
      const first = sorted[0].x;
      const lastRight = sorted[sorted.length - 1].x + sorted[sorted.length - 1].width;
      const totalW = sorted.reduce((acc, n) => acc + n.width, 0);
      const gap = (lastRight - first - totalW) / (sorted.length - 1);
      let cursor = first;
      sorted.forEach((n) => {
        n.x = Math.round(cursor);
        cursor += n.width + gap;
      });
    } else {
      const sorted = sel.slice().sort((a, b) => a.y - b.y);
      const first = sorted[0].y;
      const lastBottom = sorted[sorted.length - 1].y + sorted[sorted.length - 1].height;
      const totalH = sorted.reduce((acc, n) => acc + n.height, 0);
      const gap = (lastBottom - first - totalH) / (sorted.length - 1);
      let cursor = first;
      sorted.forEach((n) => {
        n.y = Math.round(cursor);
        cursor += n.height + gap;
      });
    }
    scene._notify();
    return sel.length;
  }

  /**
   * Flip selected unlocked nodes horizontally or vertically.
   */
  function flipNodes(scene, axis) {
    const sel = scene.getSelectedNodes().filter((n) => !n.locked);
    if (!sel.length) return 0;
    sel.forEach((n) => {
      if (axis === "horizontal") n.flipX = !n.flipX;
      else n.flipY = !n.flipY;
    });
    scene._notify();
    return sel.length;
  }

  class TransformAlignmentEngine {
    constructor(viewport, scene, options = {}) {
      this.viewport = viewport;
      this.scene = scene;
      this.smartGuidesEnabled = true;
      this.activeGuides = [];
      this.onStatus = typeof options.onStatus === "function" ? options.onStatus : () => {};

      this._mode = null; // { type: "resize"|"rotate"|"marquee", ... }

      // Register as transform controller on SceneGraphEngine
      this.scene._transformController = this;

      // Wrap render to draw rotated transform handles, marquee box & smart guides
      const prevRender = this.viewport.onRenderContent;
      this.viewport.onRenderContent = (ctx, vp) => {
        if (typeof prevRender === "function") prevRender(ctx, vp);
        this.renderOverlay(ctx, vp);
      };

      this._bindEvents();
    }

    handlePointerDown(e, world) {
      if (this.viewport.tool !== "select" || this.viewport.spacePressed) return false;
      const sel = this.scene.getSelectedNodes().filter((n) => !n.locked);

      // 1. Check resize/rotate handle on single selected node
      if (sel.length === 1) {
        const node = sel[0];
        const hit = hitTestHandle(node, world.x, world.y, this.viewport.zoom);
        if (hit === "rotate") {
          const cx = node.x + node.width / 2;
          const cy = node.y + node.height / 2;
          const startAngle = Math.atan2(world.y - cy, world.x - cx);
          this._mode = { type: "rotate", node, cx, cy, startAngle, origRot: node.rotation || 0 };
          this.viewport.canvas.setPointerCapture(e.pointerId);
          return true;
        }
        if (hit) {
          this._mode = {
            type: "resize",
            node,
            handle: hit,
            startWorld: world,
            orig: { x: node.x, y: node.y, width: node.width, height: node.height },
          };
          this.viewport.canvas.setPointerCapture(e.pointerId);
          return true;
        }
      }

      // 2. If clicking empty space, start rubber-band marquee multi-select
      const hitNode = this.scene.hitTest(world.x, world.y);
      if (!hitNode) {
        if (!e.shiftKey) this.scene.select(null);
        this._mode = { type: "marquee", start: world, current: world, additive: e.shiftKey };
        this.viewport.canvas.setPointerCapture(e.pointerId);
        return true;
      }
      return false;
    }

    snapDragNode(node) {
      if (!this.smartGuidesEnabled) {
        this.activeGuides = [];
        return;
      }
      const res = computeSmartGuides(node, this.scene.nodes, this.viewport.artboard, 6 / (this.viewport.zoom || 1));
      node.x = res.x;
      node.y = res.y;
      this.activeGuides = res.guides;
    }

    clearGuides() {
      this.activeGuides = [];
    }

    _bindEvents() {
      const canvas = this.viewport.canvas;

      canvas.addEventListener("pointermove", (e) => {
        if (!this._mode) return;
        const rect = canvas.getBoundingClientRect();
        const world = this.viewport.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);

        if (this._mode.type === "rotate") {
          const { node, cx, cy, startAngle, origRot } = this._mode;
          const currAngle = Math.atan2(world.y - cy, world.x - cx);
          let deg = origRot + ((currAngle - startAngle) * 180) / Math.PI;
          if (e.shiftKey) deg = Math.round(deg / 15) * 15;
          node.rotation = Math.round(((deg % 360) + 360) % 360);
          this.scene._notify();
          return;
        }

        if (this._mode.type === "resize") {
          const { node, handle, startWorld, orig } = this._mode;
          const dx = world.x - startWorld.x;
          const dy = world.y - startWorld.y;
          let x = orig.x, y = orig.y, w = orig.width, h = orig.height;

          if (handle.includes("e")) w = Math.max(12, orig.width + dx);
          if (handle.includes("s")) h = Math.max(12, orig.height + dy);
          if (handle.includes("w")) {
            const nextW = Math.max(12, orig.width - dx);
            x = orig.x + (orig.width - nextW);
            w = nextW;
          }
          if (handle.includes("n")) {
            const nextH = Math.max(12, orig.height - dy);
            y = orig.y + (orig.height - nextH);
            h = nextH;
          }
          if (e.shiftKey && handle.length === 2 && orig.width > 0 && orig.height > 0) {
            const ratio = orig.width / orig.height;
            h = Math.max(12, w / ratio);
          }
          node.x = Math.round(x);
          node.y = Math.round(y);
          node.width = Math.round(w);
          node.height = Math.round(h);
          this.scene._notify();
          return;
        }

        if (this._mode.type === "marquee") {
          this._mode.current = world;
          this.viewport.requestRender();
        }
      });

      const finish = () => {
        if (this._mode && this._mode.type === "marquee") {
          const { start, current, additive } = this._mode;
          const mx1 = Math.min(start.x, current.x);
          const my1 = Math.min(start.y, current.y);
          const mx2 = Math.max(start.x, current.x);
          const my2 = Math.max(start.y, current.y);
          if (mx2 - mx1 > 4 || my2 - my1 > 4) {
            if (!additive) this.scene.selectedIds.clear();
            this.scene.nodes.forEach((n) => {
              if (!n.visible || n.locked) return;
              const intersects = n.x < mx2 && n.x + n.width > mx1 && n.y < my2 && n.y + n.height > my1;
              if (intersects) this.scene.selectedIds.add(n.id);
            });
            this.scene._notify();
          }
        }
        this._mode = null;
        this.activeGuides = [];
        this.viewport.requestRender();
      };
      canvas.addEventListener("pointerup", finish);
      canvas.addEventListener("pointercancel", finish);

      window.addEventListener("keydown", (e) => {
        if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
          e.preventDefault();
          this.scene.selectAll();
          return;
        }
        const arrows = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
        if (arrows[e.key] && this.scene.selectedIds.size) {
          e.preventDefault();
          const step = e.shiftKey ? 10 : 1;
          const [dx, dy] = arrows[e.key];
          this.scene.getSelectedNodes().forEach((n) => {
            if (!n.locked) {
              n.x += dx * step;
              n.y += dy * step;
            }
          });
          this.scene._notify();
        }
      });
    }

    renderOverlay(ctx, vp) {
      const z = vp.zoom || 1;
      const sel = this.scene.getSelectedNodes().filter((n) => n.visible && !n.locked);

      // 1. Draw 8-point handles + rotation knob for single selected node
      if (sel.length === 1) {
        const n = sel[0];
        const cx = n.x + n.width / 2;
        const cy = n.y + n.height / 2;
        const rotOffset = 26 / z;
        const hs = 7 / z;

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(((n.rotation || 0) * Math.PI) / 180);
        ctx.translate(-cx, -cy);

        // Rotation stem & circle
        ctx.strokeStyle = "#3b82f6";
        ctx.lineWidth = 1.5 / z;
        ctx.beginPath();
        ctx.moveTo(cx, n.y);
        ctx.lineTo(cx, n.y - rotOffset);
        ctx.stroke();

        ctx.fillStyle = "#3b82f6";
        ctx.beginPath();
        ctx.arc(cx, n.y - rotOffset, 5 / z, 0, Math.PI * 2);
        ctx.fill();

        // 8 resize handles
        const handles = getHandlesForNode(n, z);
        ctx.fillStyle = "#ffffff";
        HANDLE_NAMES.forEach((k) => {
          const h = handles[k];
          ctx.fillRect(h.x - hs / 2, h.y - hs / 2, hs, hs);
          ctx.strokeRect(h.x - hs / 2, h.y - hs / 2, hs, hs);
        });
        ctx.restore();
      }

      // 2. Draw Marquee Multi-Select Box
      if (this._mode && this._mode.type === "marquee") {
        const { start, current } = this._mode;
        ctx.save();
        ctx.fillStyle = "rgba(59, 130, 246, 0.14)";
        ctx.strokeStyle = "#3b82f6";
        ctx.lineWidth = 1.5 / z;
        ctx.setLineDash([5 / z, 4 / z]);
        const x = Math.min(start.x, current.x);
        const y = Math.min(start.y, current.y);
        const w = Math.abs(current.x - start.x);
        const h = Math.abs(current.y - start.y);
        ctx.fillRect(x, y, w, h);
        ctx.strokeRect(x, y, w, h);
        ctx.restore();
      }

      // 3. Draw Smart Alignment Guides (magenta lines)
      if (this.activeGuides.length) {
        const ab = vp.artboard;
        ctx.save();
        ctx.strokeStyle = "#ec4899";
        ctx.lineWidth = 1.2 / z;
        ctx.setLineDash([6 / z, 4 / z]);
        this.activeGuides.forEach((g) => {
          ctx.beginPath();
          if (g.axis === "x") {
            ctx.moveTo(g.pos, -200);
            ctx.lineTo(g.pos, ab.height + 200);
          } else {
            ctx.moveTo(-200, g.pos);
            ctx.lineTo(ab.width + 200, g.pos);
          }
          ctx.stroke();
        });
        ctx.restore();
      }
    }
  }

  TransformAlignmentEngine.alignNodes = alignNodes;
  TransformAlignmentEngine.distributeNodes = distributeNodes;
  TransformAlignmentEngine.flipNodes = flipNodes;
  TransformAlignmentEngine.computeSmartGuides = computeSmartGuides;
  TransformAlignmentEngine.hitTestHandle = hitTestHandle;

  global.TransformAlignmentEngine = TransformAlignmentEngine;
})(window);
