/**
 * M21 — Scientific Diagram Connector Engine
 * Adapted from BioAlpha's orthogonal-route.ts & connector-binding.ts.
 * Provides live object-bound pathway connectors (Activation →, Inhibition ⊣,
 * Binding ●—●, Bidirectional ↔, Catalysis ─○) with Straight, Orthogonal Elbow,
 * and Curved Bezier routing that automatically re-route whenever connected nodes move.
 */
(function (global) {
  "use strict";

  const CONNECTOR_KINDS = [
    { id: "activation", label: "Activation (→)", color: "#0f172a" },
    { id: "inhibition", label: "Inhibition (⊣)", color: "#D55E00" },
    { id: "binding", label: "Binding (●—●)", color: "#0072B2" },
    { id: "bidirectional", label: "Reversible (↔)", color: "#009E73" },
    { id: "catalysis", label: "Catalysis (─○)", color: "#CC79A7" },
  ];

  function boxOf(n) {
    return { left: n.x, top: n.y, right: n.x + n.width, bottom: n.y + n.height };
  }

  function centerOf(n) {
    return { x: n.x + n.width / 2, y: n.y + n.height / 2 };
  }

  function sideToward(fromBox, toward) {
    const cx = (fromBox.left + fromBox.right) / 2;
    const cy = (fromBox.top + fromBox.bottom) / 2;
    const dx = toward.x - cx;
    const dy = toward.y - cy;
    const w = Math.max(1, fromBox.right - fromBox.left);
    const h = Math.max(1, fromBox.bottom - fromBox.top);
    if (Math.abs(dx) * h >= Math.abs(dy) * w) return dx >= 0 ? "right" : "left";
    return dy >= 0 ? "bottom" : "top";
  }

  function sidePoint(box, side) {
    const cx = (box.left + box.right) / 2;
    const cy = (box.top + box.bottom) / 2;
    if (side === "left") return { x: box.left, y: cy };
    if (side === "right") return { x: box.right, y: cy };
    if (side === "top") return { x: cx, y: box.top };
    return { x: cx, y: box.bottom };
  }

  function attachPoint(node, toward) {
    const b = boxOf(node);
    const c = centerOf(node);
    const dx = toward.x - c.x;
    const dy = toward.y - c.y;
    const hw = (b.right - b.left) / 2;
    const hh = (b.bottom - b.top) / 2;
    if ((dx === 0 && dy === 0) || (Math.abs(dx) <= hw && Math.abs(dy) <= hh)) return c;
    const t = Math.min(dx !== 0 ? hw / Math.abs(dx) : Infinity, dy !== 0 ? hh / Math.abs(dy) : Infinity);
    return { x: c.x + dx * t, y: c.y + dy * t };
  }

  function _stub(p, side, len = 22) {
    if (side === "right") return { x: p.x + len, y: p.y };
    if (side === "left") return { x: p.x - len, y: p.y };
    if (side === "bottom") return { x: p.x, y: p.y + len };
    if (side === "top") return { x: p.x, y: p.y - len };
    return p;
  }

  /**
   * Compute clean right-angled orthogonal elbow polyline between two bound sides.
   */
  function routeElbow(start, end, startSide, endSide) {
    const s = _stub(start, startSide, 22);
    const e = _stub(end, endSide, 22);
    const pts = [start, s];
    const startHoriz = startSide === "left" || startSide === "right";
    const endHoriz = endSide === "left" || endSide === "right";
    if (startHoriz && endHoriz) {
      const midX = Math.round((s.x + e.x) / 2);
      pts.push({ x: midX, y: s.y }, { x: midX, y: e.y });
    } else if (!startHoriz && !endHoriz) {
      const midY = Math.round((s.y + e.y) / 2);
      pts.push({ x: s.x, y: midY }, { x: e.x, y: midY });
    } else if (startHoriz) {
      pts.push({ x: e.x, y: s.y });
    } else {
      pts.push({ x: s.x, y: e.y });
    }
    pts.push(e, end);
    return pts;
  }

  function _endpointMarkerPath(tip, prev, kind, isStart = false) {
    const angle = Math.atan2(tip.y - prev.y, tip.x - prev.x);
    const len = 13;
    const r = 5;
    if (kind === "activation" || kind === "bidirectional") {
      if (isStart && kind !== "bidirectional") return "";
      const a1 = angle + Math.PI * 0.82;
      const a2 = angle - Math.PI * 0.82;
      const x1 = Math.round((tip.x + Math.cos(a1) * len) * 10) / 10;
      const y1 = Math.round((tip.y + Math.sin(a1) * len) * 10) / 10;
      const x2 = Math.round((tip.x + Math.cos(a2) * len) * 10) / 10;
      const y2 = Math.round((tip.y + Math.sin(a2) * len) * 10) / 10;
      return ` M ${x1} ${y1} L ${tip.x} ${tip.y} L ${x2} ${y2}`;
    }
    if (kind === "inhibition" && !isStart) {
      const perp = angle + Math.PI / 2;
      const x1 = Math.round((tip.x + Math.cos(perp) * 11) * 10) / 10;
      const y1 = Math.round((tip.y + Math.sin(perp) * 11) * 10) / 10;
      const x2 = Math.round((tip.x - Math.cos(perp) * 11) * 10) / 10;
      const y2 = Math.round((tip.y - Math.sin(perp) * 11) * 10) / 10;
      return ` M ${x1} ${y1} L ${x2} ${y2}`;
    }
    if (kind === "binding" || (kind === "catalysis" && !isStart)) {
      return ` M ${tip.x - r} ${tip.y} A ${r} ${r} 0 1 0 ${tip.x + r} ${tip.y} A ${r} ${r} 0 1 0 ${tip.x - r} ${tip.y}`;
    }
    return "";
  }

  function _buildConnectorGeometry(src, dst, kind, routeMode) {
    const srcBox = boxOf(src);
    const dstBox = boxOf(dst);
    const srcC = centerOf(src);
    const dstC = centerOf(dst);

    let pts;
    let dAbs = "";

    if (routeMode === "elbow") {
      const sSide = sideToward(srcBox, dstC);
      const eSide = sideToward(dstBox, srcC);
      const start = sidePoint(srcBox, sSide);
      const end = sidePoint(dstBox, eSide);
      pts = routeElbow(start, end, sSide, eSide);
    } else {
      const start = attachPoint(src, dstC);
      const end = attachPoint(dst, srcC);
      pts = [start, end];
    }

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    pts.forEach((p) => {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    });
    const pad = 16;
    const ox = Math.round(minX - pad);
    const oy = Math.round(minY - pad);
    const width = Math.max(24, Math.round(maxX - minX + pad * 2));
    const height = Math.max(24, Math.round(maxY - minY + pad * 2));
    const rel = pts.map((p) => ({ x: Math.round((p.x - ox) * 10) / 10, y: Math.round((p.y - oy) * 10) / 10 }));

    if (routeMode === "curved" && rel.length === 2) {
      const [a, b] = rel;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const cx = Math.round((mx - dy * 0.22) * 10) / 10;
      const cy = Math.round((my + dx * 0.22) * 10) / 10;
      dAbs = `M ${a.x} ${a.y} Q ${cx} ${cy} ${b.x} ${b.y}`;
      dAbs += _endpointMarkerPath(b, { x: cx, y: cy }, kind, false);
      dAbs += _endpointMarkerPath(a, { x: cx, y: cy }, kind, true);
    } else {
      dAbs = rel.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");
      dAbs += _endpointMarkerPath(rel[rel.length - 1], rel[rel.length - 2], kind, false);
      dAbs += _endpointMarkerPath(rel[0], rel[1], kind, true);
    }

    return { x: ox, y: oy, width, height, pathData: dAbs };
  }

  /**
   * Create a live object-bound pathway connector between two nodes in SceneGraphEngine.
   */
  function connectNodes(scene, sourceId, targetId, options = {}) {
    const src = scene.findNodeById(sourceId);
    const dst = scene.findNodeById(targetId);
    if (!src || !dst || src.id === dst.id) return null;

    const kind = options.kind || "activation";
    const routeMode = options.routeMode || "elbow";
    const kindInfo = CONNECTOR_KINDS.find((k) => k.id === kind) || CONNECTOR_KINDS[0];
    const geom = _buildConnectorGeometry(src, dst, kind, routeMode);

    const node = scene.addNode({
      type: "path",
      name: `${kindInfo.label}: ${src.name} → ${dst.name}`,
      x: geom.x,
      y: geom.y,
      width: geom.width,
      height: geom.height,
      fill: "transparent",
      stroke: options.stroke || kindInfo.color,
      strokeWidth: Number(options.strokeWidth) || 3.5,
      pathData: geom.pathData,
      closed: false,
    });
    node.connectorMeta = { sourceId: src.id, targetId: dst.id, kind, routeMode };
    scene._notify();
    return node;
  }

  /**
   * Re-route all bound connectors in a SceneGraphEngine whenever objects move or resize.
   */
  function rerouteAll(scene) {
    let changed = false;
    scene.nodes.forEach((n) => {
      if (!n.connectorMeta) return;
      const { sourceId, targetId, kind, routeMode } = n.connectorMeta;
      const src = scene.findNodeById(sourceId);
      const dst = scene.findNodeById(targetId);
      if (!src || !dst) return;
      const geom = _buildConnectorGeometry(src, dst, kind, routeMode);
      if (n.x !== geom.x || n.y !== geom.y || n.width !== geom.width || n.height !== geom.height || n.pathData !== geom.pathData) {
        n.x = geom.x;
        n.y = geom.y;
        n.width = geom.width;
        n.height = geom.height;
        n.pathData = geom.pathData;
        changed = true;
      }
    });
    return changed;
  }

  global.DiagramConnectorEngine = {
    CONNECTOR_KINDS,
    sideToward,
    sidePoint,
    attachPoint,
    routeElbow,
    connectNodes,
    rerouteAll,
  };
})(window);
