/**
 * M10 — Shape and Drawing Tools Engine
 * Provides interactive canvas drawing tools (Rectangle, Ellipse, Line, Polygon, Star,
 * Cubic Bezier Pen, Freehand Pencil with RDP simplification & Catmull-Rom smoothing)
 * and 2D Vector Boolean Operations (Union, Subtract, Intersect, Exclude).
 */
(function (global) {
  "use strict";

  // ---------------------------------------------------------------------------
  // Pure Geometry Helpers
  // ---------------------------------------------------------------------------

  function dist(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function pointToSegmentDist(p, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return dist(p, a);
    let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  }

  /**
   * Ramer-Douglas-Peucker (RDP) polyline simplification
   */
  function simplifyPoints(points, tolerance = 2.5) {
    if (!Array.isArray(points) || points.length <= 2) return points || [];
    let maxDist = 0;
    let index = 0;
    const end = points.length - 1;
    for (let i = 1; i < end; i++) {
      const d = pointToSegmentDist(points[i], points[0], points[end]);
      if (d > maxDist) {
        maxDist = d;
        index = i;
      }
    }
    if (maxDist > tolerance) {
      const left = simplifyPoints(points.slice(0, index + 1), tolerance);
      const right = simplifyPoints(points.slice(index), tolerance);
      return left.slice(0, -1).concat(right);
    }
    return [points[0], points[end]];
  }

  /**
   * Convert simplified points into smooth cubic Bezier anchors (Catmull-Rom)
   */
  function smoothPathToBezier(points, tension = 0.25) {
    if (!Array.isArray(points) || points.length === 0) return [];
    if (points.length === 1) return [{ x: points[0].x, y: points[0].y }];
    const anchors = points.map((p) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 }));
    for (let i = 0; i < anchors.length; i++) {
      const prev = anchors[Math.max(0, i - 1)];
      const curr = anchors[i];
      const next = anchors[Math.min(anchors.length - 1, i + 1)];
      const dx = (next.x - prev.x) * tension;
      const dy = (next.y - prev.y) * tension;
      if (i > 0) {
        curr.cx1 = Math.round((curr.x - dx) * 10) / 10;
        curr.cy1 = Math.round((curr.y - dy) * 10) / 10;
      }
      if (i < anchors.length - 1) {
        curr.cx2 = Math.round((curr.x + dx) * 10) / 10;
        curr.cy2 = Math.round((curr.y + dy) * 10) / 10;
      }
    }
    return anchors;
  }

  function createPolygonAnchors(width, height, sides = 6) {
    const n = Math.max(3, Math.min(24, Math.round(sides) || 6));
    const rx = width / 2;
    const ry = height / 2;
    const cx = rx;
    const cy = ry;
    const anchors = [];
    for (let i = 0; i < n; i++) {
      const angle = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      anchors.push({
        x: Math.round((cx + rx * Math.cos(angle)) * 10) / 10,
        y: Math.round((cy + ry * Math.sin(angle)) * 10) / 10,
      });
    }
    return anchors;
  }

  function createStarAnchors(width, height, points = 5, innerRatio = 0.45) {
    const n = Math.max(3, Math.min(24, Math.round(points) || 5));
    const rx = width / 2;
    const ry = height / 2;
    const cx = rx;
    const cy = ry;
    const anchors = [];
    for (let i = 0; i < n * 2; i++) {
      const rScale = i % 2 === 0 ? 1 : innerRatio;
      const angle = -Math.PI / 2 + (i * Math.PI) / n;
      anchors.push({
        x: Math.round((cx + rx * rScale * Math.cos(angle)) * 10) / 10,
        y: Math.round((cy + ry * rScale * Math.sin(angle)) * 10) / 10,
      });
    }
    return anchors;
  }

  function createPolygonPath(width, height, sides = 6) {
    const anchors = createPolygonAnchors(width, height, sides);
    const d = global.VectorGraphicsEngine
      ? global.VectorGraphicsEngine.anchorsToPathData(anchors, true)
      : anchors.map((a, i) => `${i === 0 ? "M" : "L"} ${a.x} ${a.y}`).join(" ") + " Z";
    return { anchors, pathData: d, closed: true };
  }

  function createStarPath(width, height, points = 5, innerRatio = 0.45) {
    const anchors = createStarAnchors(width, height, points, innerRatio);
    const d = global.VectorGraphicsEngine
      ? global.VectorGraphicsEngine.anchorsToPathData(anchors, true)
      : anchors.map((a, i) => `${i === 0 ? "M" : "L"} ${a.x} ${a.y}`).join(" ") + " Z";
    return { anchors, pathData: d, closed: true };
  }

  // ---------------------------------------------------------------------------
  // 2D Vector Boolean Operations (Union, Subtract, Intersect, Exclude)
  // ---------------------------------------------------------------------------

  function nodeToWorldPolygon(node, segments = 32) {
    if (!node) return [];
    if (node.type === "rect") {
      return [
        { x: node.x, y: node.y },
        { x: node.x + node.width, y: node.y },
        { x: node.x + node.width, y: node.y + node.height },
        { x: node.x, y: node.y + node.height },
      ];
    }
    if (node.type === "ellipse") {
      const cx = node.x + node.width / 2;
      const cy = node.y + node.height / 2;
      const rx = node.width / 2;
      const ry = node.height / 2;
      const pts = [];
      for (let i = 0; i < segments; i++) {
        const a = (i * 2 * Math.PI) / segments;
        pts.push({ x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) });
      }
      return pts;
    }
    if (node.type === "path" && Array.isArray(node.anchors) && node.anchors.length >= 3) {
      return node.anchors.map((a) => ({ x: node.x + a.x, y: node.y + a.y }));
    }
    return [
      { x: node.x, y: node.y },
      { x: node.x + node.width, y: node.y },
      { x: node.x + node.width, y: node.y + node.height },
      { x: node.x, y: node.y + node.height },
    ];
  }

  function signedArea(poly) {
    let area = 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      area += a.x * b.y - b.x * a.y;
    }
    return area / 2;
  }

  function ensureWinding(poly, clockwise = true) {
    if (poly.length < 3) return poly;
    const area = signedArea(poly);
    // In screen coordinates (Y down), positive signedArea is clockwise
    const isCW = area > 0;
    return isCW === clockwise ? poly.slice() : poly.slice().reverse();
  }

  // Sutherland-Hodgman polygon intersection (exact for convex clip polygons)
  function clipPolygonIntersect(subjectPoly, clipPoly) {
    const clip = ensureWinding(clipPoly, true);
    let output = ensureWinding(subjectPoly, true);
    for (let i = 0; i < clip.length; i++) {
      const cp1 = clip[i];
      const cp2 = clip[(i + 1) % clip.length];
      const input = output;
      output = [];
      if (!input.length) break;

      const isInside = (p) => (cp2.x - cp1.x) * (p.y - cp1.y) - (cp2.y - cp1.y) * (p.x - cp1.x) >= 0;
      const intersect = (s, e) => {
        const dc = { x: cp1.x - cp2.x, y: cp1.y - cp2.y };
        const dp = { x: s.x - e.x, y: s.y - e.y };
        const n1 = cp1.x * cp2.y - cp1.y * cp2.x;
        const n2 = s.x * e.y - s.y * e.x;
        const denom = dc.x * dp.y - dc.y * dp.x;
        if (Math.abs(denom) < 1e-6) return e;
        return {
          x: (n1 * dp.x - n2 * dc.x) / denom,
          y: (n1 * dp.y - n2 * dc.y) / denom,
        };
      };

      let s = input[input.length - 1];
      for (const e of input) {
        if (isInside(e)) {
          if (!isInside(s)) output.push(intersect(s, e));
          output.push(e);
        } else if (isInside(s)) {
          output.push(intersect(s, e));
        }
        s = e;
      }
    }
    return output;
  }

  function polyToRelativeSubpath(poly, ox, oy) {
    if (!poly || poly.length < 2) return "";
    return (
      poly
        .map((p, i) => `${i === 0 ? "M" : "L"} ${Math.round((p.x - ox) * 10) / 10} ${Math.round((p.y - oy) * 10) / 10}`)
        .join(" ") + " Z"
    );
  }

  function computeBounds(polys) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    polys.forEach((poly) => {
      poly.forEach((p) => {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      });
    });
    if (!isFinite(minX)) return { x: 0, y: 0, width: 100, height: 100 };
    return {
      x: Math.round(minX),
      y: Math.round(minY),
      width: Math.max(8, Math.round(maxX - minX)),
      height: Math.max(8, Math.round(maxY - minY)),
    };
  }

  /**
   * Perform 2D vector boolean operation on two SceneGraphEngine nodes.
   * Supported ops: "union", "subtract", "intersect", "exclude".
   */
  function performBooleanOp(op, baseNode, topNode) {
    const polyA = ensureWinding(nodeToWorldPolygon(baseNode), true);
    const polyB = ensureWinding(nodeToWorldPolygon(topNode), true);

    if (op === "intersect") {
      const clipped = clipPolygonIntersect(polyA, polyB);
      if (clipped.length < 3) return null;
      const bounds = computeBounds([clipped]);
      const relAnchors = clipped.map((p) => ({
        x: Math.round((p.x - bounds.x) * 10) / 10,
        y: Math.round((p.y - bounds.y) * 10) / 10,
      }));
      return {
        type: "path",
        name: `Intersect (${baseNode.name})`,
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        fill: baseNode.fill && baseNode.fill !== "transparent" ? baseNode.fill : "#3b82f6",
        stroke: baseNode.stroke || "#1d4ed8",
        strokeWidth: baseNode.strokeWidth || 2,
        anchors: relAnchors,
        pathData: polyToRelativeSubpath(clipped, bounds.x, bounds.y),
        closed: true,
        fillRule: "nonzero",
      };
    }

    if (op === "subtract") {
      const overlap = clipPolygonIntersect(polyA, polyB);
      const hole = overlap.length >= 3 ? ensureWinding(overlap, false) : ensureWinding(polyB, false);
      const bounds = computeBounds([polyA]);
      const d = `${polyToRelativeSubpath(polyA, bounds.x, bounds.y)} ${polyToRelativeSubpath(hole, bounds.x, bounds.y)}`;
      return {
        type: "path",
        name: `Subtract (${baseNode.name})`,
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        fill: baseNode.fill && baseNode.fill !== "transparent" ? baseNode.fill : "#3b82f6",
        stroke: baseNode.stroke || "#1d4ed8",
        strokeWidth: baseNode.strokeWidth || 2,
        pathData: d,
        closed: true,
        fillRule: "evenodd",
      };
    }

    // union or exclude (compound path with nonzero vs evenodd winding rule)
    const bounds = computeBounds([polyA, polyB]);
    const d = `${polyToRelativeSubpath(polyA, bounds.x, bounds.y)} ${polyToRelativeSubpath(polyB, bounds.x, bounds.y)}`;
    return {
      type: "path",
      name: `${op === "union" ? "Union" : "Exclude"} (${baseNode.name})`,
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      fill: baseNode.fill && baseNode.fill !== "transparent" ? baseNode.fill : "#3b82f6",
      stroke: baseNode.stroke || "#1d4ed8",
      strokeWidth: baseNode.strokeWidth || 2,
      pathData: d,
      closed: true,
      fillRule: op === "exclude" ? "evenodd" : "nonzero",
    };
  }

  // ---------------------------------------------------------------------------
  // Interactive Shape & Drawing Tool Controller
  // ---------------------------------------------------------------------------

  const DRAW_TOOLS = new Set(["rect", "ellipse", "line", "polygon", "star", "pen", "pencil", "text"]);

  class ShapeDrawingTools {
    constructor(viewport, sceneGraph, options = {}) {
      this.viewport = viewport;
      this.scene = sceneGraph;
      this.onStatus = typeof options.onStatus === "function" ? options.onStatus : () => {};

      // Tool configuration
      this.config = {
        fill: "#3b82f6",
        stroke: "#1d4ed8",
        strokeWidth: 3,
        polygonSides: 6,
        starPoints: 5,
        starInnerRatio: 0.45,
        pencilTolerance: 2.5,
      };

      // Active interaction states
      this._shapeDrag = null;
      this._pencilPoints = null;
      this._penState = null; // { anchors: [], draggingHandle: false, cursor: null }

      // Wrap SceneGraph render to draw live tool previews on top
      const baseRender = this.viewport.onRenderContent;
      this.viewport.onRenderContent = (ctx, vp) => {
        if (typeof baseRender === "function") baseRender(ctx, vp);
        this.renderPreview(ctx, vp);
      };

      this._bindEvents();
    }

    isDrawingTool(tool) {
      return DRAW_TOOLS.has(tool || this.viewport.tool);
    }

    setTool(tool) {
      if (this._penState && tool !== "pen") {
        this.finishPenPath(false);
      }
      this.viewport.tool = tool;
      const canvas = this.viewport.canvas;
      if (tool === "hand") canvas.style.cursor = "grab";
      else if (tool === "zoom") canvas.style.cursor = "zoom-in";
      else if (tool === "text") canvas.style.cursor = "text";
      else if (DRAW_TOOLS.has(tool)) canvas.style.cursor = "crosshair";
      else canvas.style.cursor = "default";
      this.viewport.requestRender();
    }

    applyBoolean(op) {
      const sel = this.scene.getSelectedNodes().filter((n) => !n.locked && n.type !== "group" && n.type !== "text");
      if (sel.length < 2) {
        this.onStatus("Select at least 2 shapes to run boolean operations.", true);
        return null;
      }
      const base = sel[0];
      const top = sel[1];
      const resultSpec = performBooleanOp(op, base, top);
      if (!resultSpec) {
        this.onStatus("Shapes do not overlap — intersection is empty.", true);
        return null;
      }
      this.scene.removeNodes([base.id, top.id]);
      const created = this.scene.addNode(resultSpec);
      this.onStatus(`✅ Applied Boolean ${op.toUpperCase()} → ${created.name}`, false);
      return created;
    }

    finishPenPath(closed = false) {
      if (!this._penState || this._penState.anchors.length < 2) {
        this._penState = null;
        this.viewport.requestRender();
        return null;
      }
      const anchorsWorld = this._penState.anchors;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      anchorsWorld.forEach((a) => {
        minX = Math.min(minX, a.x);
        minY = Math.min(minY, a.y);
        maxX = Math.max(maxX, a.x);
        maxY = Math.max(maxY, a.y);
      });
      const ox = Math.round(minX);
      const oy = Math.round(minY);
      const relAnchors = anchorsWorld.map((a) => {
        const out = { x: Math.round((a.x - ox) * 10) / 10, y: Math.round((a.y - oy) * 10) / 10 };
        if (a.cx1 !== undefined) {
          out.cx1 = Math.round((a.cx1 - ox) * 10) / 10;
          out.cy1 = Math.round((a.cy1 - oy) * 10) / 10;
        }
        if (a.cx2 !== undefined) {
          out.cx2 = Math.round((a.cx2 - ox) * 10) / 10;
          out.cy2 = Math.round((a.cy2 - oy) * 10) / 10;
        }
        return out;
      });
      const pathData = global.VectorGraphicsEngine.anchorsToPathData(relAnchors, closed);
      this._penState = null;
      const node = this.scene.addNode({
        type: "path",
        name: closed ? "Pen Shape" : "Pen Path",
        x: ox,
        y: oy,
        width: Math.max(16, Math.round(maxX - minX)),
        height: Math.max(16, Math.round(maxY - minY)),
        fill: closed ? this.config.fill : "transparent",
        stroke: this.config.stroke,
        strokeWidth: this.config.strokeWidth,
        anchors: relAnchors,
        pathData,
        closed,
      });
      this.onStatus(`✅ Created ${node.name} (${relAnchors.length} anchors)`, false);
      return node;
    }

    _getWorldPoint(e, snap = true) {
      const rect = this.viewport.canvas.getBoundingClientRect();
      const pt = this.viewport.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
      return snap ? this.viewport.snapPoint(pt.x, pt.y) : pt;
    }

    _bindEvents() {
      const canvas = this.viewport.canvas;

      canvas.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 || this.viewport.spacePressed) return;
        const tool = this.viewport.tool;
        if (!DRAW_TOOLS.has(tool)) return;

        if (tool === "text") {
          const pt = this._getWorldPoint(e, true);
          this.scene.addNode({
            type: "text",
            x: Math.round(pt.x),
            y: Math.round(pt.y),
            fill: this.config.fill,
          });
          this.setTool("select");
          this.onStatus("✅ Added Text layer — edit font & text in the right Inspector.", false);
          return;
        }

        if (tool === "pen") {
          const pt = this._getWorldPoint(e, true);
          if (!this._penState) {
            this._penState = { anchors: [{ x: pt.x, y: pt.y }], draggingHandle: true, cursor: pt };
          } else {
            // Check if clicking first anchor to close path
            const first = this._penState.anchors[0];
            if (this._penState.anchors.length >= 3 && dist(pt, first) < 12 / this.viewport.zoom) {
              this.finishPenPath(true);
              return;
            }
            this._penState.anchors.push({ x: pt.x, y: pt.y });
            this._penState.draggingHandle = true;
          }
          canvas.setPointerCapture(e.pointerId);
          this.viewport.requestRender();
          return;
        }

        if (tool === "pencil") {
          const pt = this._getWorldPoint(e, false);
          this._pencilPoints = [pt];
          canvas.setPointerCapture(e.pointerId);
          this.viewport.requestRender();
          return;
        }

        // Shape drag tools: rect, ellipse, line, polygon, star
        const start = this._getWorldPoint(e, true);
        this._shapeDrag = { tool, start, current: start, shift: e.shiftKey };
        canvas.setPointerCapture(e.pointerId);
        this.viewport.requestRender();
      });

      canvas.addEventListener("pointermove", (e) => {
        if (this._penState) {
          const pt = this._getWorldPoint(e, false);
          this._penState.cursor = pt;
          if (this._penState.draggingHandle) {
            const curr = this._penState.anchors[this._penState.anchors.length - 1];
            const dx = pt.x - curr.x;
            const dy = pt.y - curr.y;
            if (Math.hypot(dx, dy) > 3) {
              curr.cx2 = pt.x;
              curr.cy2 = pt.y;
              curr.cx1 = curr.x - dx;
              curr.cy1 = curr.y - dy;
            }
          }
          this.viewport.requestRender();
          return;
        }

        if (this._pencilPoints) {
          const pt = this._getWorldPoint(e, false);
          const last = this._pencilPoints[this._pencilPoints.length - 1];
          if (dist(pt, last) >= 2 / this.viewport.zoom) {
            this._pencilPoints.push(pt);
            this.viewport.requestRender();
          }
          return;
        }

        if (this._shapeDrag) {
          this._shapeDrag.current = this._getWorldPoint(e, true);
          this._shapeDrag.shift = e.shiftKey;
          this.viewport.requestRender();
        }
      });

      canvas.addEventListener("pointerup", () => {
        if (this._penState) {
          this._penState.draggingHandle = false;
          this.viewport.requestRender();
          return;
        }

        if (this._pencilPoints) {
          const pts = this._pencilPoints;
          this._pencilPoints = null;
          if (pts.length >= 2) {
            const simplified = simplifyPoints(pts, this.config.pencilTolerance);
            const bounds = computeBounds([simplified]);
            const relPts = simplified.map((p) => ({ x: p.x - bounds.x, y: p.y - bounds.y }));
            const anchors = smoothPathToBezier(relPts, 0.25);
            const pathData = global.VectorGraphicsEngine.anchorsToPathData(anchors, false);
            this.scene.addNode({
              type: "path",
              name: "Pencil Stroke",
              x: bounds.x,
              y: bounds.y,
              width: bounds.width,
              height: bounds.height,
              fill: "transparent",
              stroke: this.config.stroke,
              strokeWidth: this.config.strokeWidth,
              anchors,
              pathData,
              closed: false,
            });
            this.onStatus(`✅ Pencil stroke smoothed (${pts.length} → ${anchors.length} anchors)`, false);
          }
          this.viewport.requestRender();
          return;
        }

        if (this._shapeDrag) {
          this._commitShapeDrag();
          this._shapeDrag = null;
          this.viewport.requestRender();
        }
      });

      canvas.addEventListener("dblclick", () => {
        if (this._penState && this._penState.anchors.length >= 2) {
          this.finishPenPath(false);
        }
      });

      window.addEventListener("keydown", (e) => {
        if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
        const k = e.key.toLowerCase();
        if (e.key === "Enter" && this._penState) {
          e.preventDefault();
          this.finishPenPath(false);
        } else if (k === "c" && this._penState && this._penState.anchors.length >= 3) {
          e.preventDefault();
          this.finishPenPath(true);
        } else if (e.key === "Escape" && this._penState) {
          e.preventDefault();
          this._penState = null;
          this.viewport.requestRender();
        } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
          const map = { r: "rect", o: "ellipse", l: "line", y: "polygon", s: "star", p: "pen", b: "pencil", t: "text" };
          if (map[k]) this.setTool(map[k]);
        }
      });
    }

    _computeDragRect() {
      const { start, current, shift, tool } = this._shapeDrag;
      let dx = current.x - start.x;
      let dy = current.y - start.y;
      if (tool === "line") {
        if (shift) {
          const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
          const len = Math.hypot(dx, dy);
          dx = Math.cos(angle) * len;
          dy = Math.sin(angle) * len;
        }
        return { x1: start.x, y1: start.y, x2: start.x + dx, y2: start.y + dy };
      }
      if (shift) {
        const size = Math.max(Math.abs(dx), Math.abs(dy));
        dx = Math.sign(dx || 1) * size;
        dy = Math.sign(dy || 1) * size;
      }
      const x = Math.min(start.x, start.x + dx);
      const y = Math.min(start.y, start.y + dy);
      const width = Math.max(12, Math.abs(dx));
      const height = Math.max(12, Math.abs(dy));
      return { x, y, width, height };
    }

    _commitShapeDrag() {
      const { tool } = this._shapeDrag;
      if (tool === "line") {
        const r = this._computeDragRect();
        if (Math.hypot(r.x2 - r.x1, r.y2 - r.y1) < 4) return;
        const ox = Math.round(Math.min(r.x1, r.x2));
        const oy = Math.round(Math.min(r.y1, r.y2));
        const anchors = [
          { x: Math.round(r.x1 - ox), y: Math.round(r.y1 - oy) },
          { x: Math.round(r.x2 - ox), y: Math.round(r.y2 - oy) },
        ];
        this.scene.addNode({
          type: "path",
          name: "Line",
          x: ox,
          y: oy,
          width: Math.max(8, Math.round(Math.abs(r.x2 - r.x1))),
          height: Math.max(8, Math.round(Math.abs(r.y2 - r.y1))),
          fill: "transparent",
          stroke: this.config.stroke,
          strokeWidth: this.config.strokeWidth,
          anchors,
          pathData: global.VectorGraphicsEngine.anchorsToPathData(anchors, false),
          closed: false,
        });
        return;
      }

      const box = this._computeDragRect();
      if (box.width < 12 && box.height < 12) return;

      if (tool === "rect" || tool === "ellipse") {
        this.scene.addNode({
          type: tool,
          x: Math.round(box.x),
          y: Math.round(box.y),
          width: Math.round(box.width),
          height: Math.round(box.height),
          fill: this.config.fill,
          stroke: this.config.stroke,
          strokeWidth: this.config.strokeWidth,
        });
      } else if (tool === "polygon") {
        const poly = createPolygonPath(box.width, box.height, this.config.polygonSides);
        this.scene.addNode({
          type: "path",
          name: `${this.config.polygonSides}-gon`,
          x: Math.round(box.x),
          y: Math.round(box.y),
          width: Math.round(box.width),
          height: Math.round(box.height),
          fill: this.config.fill,
          stroke: this.config.stroke,
          strokeWidth: this.config.strokeWidth,
          anchors: poly.anchors,
          pathData: poly.pathData,
          closed: true,
        });
      } else if (tool === "star") {
        const star = createStarPath(box.width, box.height, this.config.starPoints, this.config.starInnerRatio);
        this.scene.addNode({
          type: "path",
          name: `${this.config.starPoints}-Point Star`,
          x: Math.round(box.x),
          y: Math.round(box.y),
          width: Math.round(box.width),
          height: Math.round(box.height),
          fill: this.config.fill,
          stroke: this.config.stroke,
          strokeWidth: this.config.strokeWidth,
          anchors: star.anchors,
          pathData: star.pathData,
          closed: true,
        });
      }
    }

    renderPreview(ctx, vp) {
      const z = vp.zoom || 1;
      ctx.save();
      ctx.strokeStyle = "#3b82f6";
      ctx.fillStyle = "rgba(59, 130, 246, 0.16)";
      ctx.lineWidth = 2 / z;
      ctx.setLineDash([5 / z, 4 / z]);

      if (this._shapeDrag) {
        const { tool } = this._shapeDrag;
        if (tool === "line") {
          const r = this._computeDragRect();
          ctx.beginPath();
          ctx.moveTo(r.x1, r.y1);
          ctx.lineTo(r.x2, r.y2);
          ctx.stroke();
        } else {
          const b = this._computeDragRect();
          if (tool === "rect") {
            ctx.fillRect(b.x, b.y, b.width, b.height);
            ctx.strokeRect(b.x, b.y, b.width, b.height);
          } else if (tool === "ellipse") {
            ctx.beginPath();
            ctx.ellipse(b.x + b.width / 2, b.y + b.height / 2, b.width / 2, b.height / 2, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          } else if (tool === "polygon" || tool === "star") {
            const p = tool === "polygon"
              ? createPolygonPath(b.width, b.height, this.config.polygonSides)
              : createStarPath(b.width, b.height, this.config.starPoints, this.config.starInnerRatio);
            ctx.translate(b.x, b.y);
            const p2d = new Path2D(p.pathData);
            ctx.fill(p2d);
            ctx.stroke(p2d);
          }
        }
      }

      if (this._pencilPoints && this._pencilPoints.length >= 2) {
        ctx.setLineDash([]);
        ctx.strokeStyle = this.config.stroke;
        ctx.lineWidth = Math.max(1.5 / z, this.config.strokeWidth);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(this._pencilPoints[0].x, this._pencilPoints[0].y);
        for (let i = 1; i < this._pencilPoints.length; i++) {
          ctx.lineTo(this._pencilPoints[i].x, this._pencilPoints[i].y);
        }
        ctx.stroke();
      }

      if (this._penState && this._penState.anchors.length) {
        const anchors = this._penState.anchors;
        ctx.setLineDash([]);
        const d = global.VectorGraphicsEngine.anchorsToPathData(anchors, false);
        if (d) {
          ctx.strokeStyle = this.config.stroke;
          ctx.lineWidth = Math.max(2 / z, this.config.strokeWidth);
          ctx.stroke(new Path2D(d));
        }
        // Rubber-band line to cursor
        if (this._penState.cursor) {
          const last = anchors[anchors.length - 1];
          ctx.setLineDash([4 / z, 4 / z]);
          ctx.strokeStyle = "#60a5fa";
          ctx.lineWidth = 1.5 / z;
          ctx.beginPath();
          ctx.moveTo(last.x, last.y);
          ctx.lineTo(this._penState.cursor.x, this._penState.cursor.y);
          ctx.stroke();
        }
        // Anchor dots & handles
        ctx.setLineDash([]);
        const r = 4 / z;
        anchors.forEach((a, idx) => {
          if (a.cx1 !== undefined) {
            ctx.strokeStyle = "#f59e0b";
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(a.cx1, a.cy1); ctx.stroke();
            ctx.fillStyle = "#fbbf24"; ctx.beginPath(); ctx.arc(a.cx1, a.cy1, r * 0.8, 0, Math.PI * 2); ctx.fill();
          }
          if (a.cx2 !== undefined) {
            ctx.strokeStyle = "#f59e0b";
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(a.cx2, a.cy2); ctx.stroke();
            ctx.fillStyle = "#fbbf24"; ctx.beginPath(); ctx.arc(a.cx2, a.cy2, r * 0.8, 0, Math.PI * 2); ctx.fill();
          }
          ctx.fillStyle = idx === 0 ? "#10b981" : "#ffffff";
          ctx.strokeStyle = "#3b82f6";
          ctx.beginPath(); ctx.arc(a.x, a.y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        });
      }

      ctx.restore();
    }
  }

  ShapeDrawingTools.simplifyPoints = simplifyPoints;
  ShapeDrawingTools.smoothPathToBezier = smoothPathToBezier;
  ShapeDrawingTools.createPolygonPath = createPolygonPath;
  ShapeDrawingTools.createStarPath = createStarPath;
  ShapeDrawingTools.performBooleanOp = performBooleanOp;
  ShapeDrawingTools.nodeToWorldPolygon = nodeToWorldPolygon;

  global.ShapeDrawingTools = ShapeDrawingTools;
})(window);
