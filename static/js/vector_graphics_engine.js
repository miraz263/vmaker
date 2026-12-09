/**
 * M09 — Vector Graphics Engine
 * Provides SVG path parsing/serialization, cubic Bezier anchor generation,
 * Path2D high-DPI rendering with control handles, full-document SVG export,
 * and safe SVG import into SceneGraphEngine nodes.
 */
(function (global) {
  "use strict";

  function escapeXml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  function anchorsToPathData(anchors, closed = false) {
    if (!Array.isArray(anchors) || !anchors.length) return "";
    const parts = [`M ${anchors[0].x} ${anchors[0].y}`];
    for (let i = 1; i < anchors.length; i++) {
      const prev = anchors[i - 1];
      const curr = anchors[i];
      if (prev.cx2 !== undefined && curr.cx1 !== undefined) {
        parts.push(`C ${prev.cx2} ${prev.cy2}, ${curr.cx1} ${curr.cy1}, ${curr.x} ${curr.y}`);
      } else {
        parts.push(`L ${curr.x} ${curr.y}`);
      }
    }
    if (closed) parts.push("Z");
    return parts.join(" ");
  }

  function parsePathData(d) {
    const tokens = String(d || "").match(/[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) || [];
    const commands = [];
    let i = 0;
    let cmd = "";
    const argCounts = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
    while (i < tokens.length) {
      if (/^[a-zA-Z]$/.test(tokens[i])) {
        cmd = tokens[i++];
        if (cmd.toUpperCase() === "Z") {
          commands.push({ cmd, args: [] });
          continue;
        }
      }
      const need = argCounts[cmd.toUpperCase()];
      if (need === undefined) break;
      const args = [];
      for (let k = 0; k < need && i < tokens.length; k++) {
        args.push(parseFloat(tokens[i++]) || 0);
      }
      if (args.length === need) commands.push({ cmd, args });
      else break;
    }
    return commands;
  }

  function renderPathNode(ctx, node, isSelected, zoom) {
    const d = node.pathData || anchorsToPathData(node.anchors || [], Boolean(node.closed));
    if (!d) return;
    try {
      const p2d = new Path2D(d);
      const hasFill = (node.fillType && node.fillType !== "solid") || (node.fill && node.fill !== "transparent" && node.fill !== "none");
      if (hasFill) {
        ctx.fillStyle = global.StyleSystemEngine ? global.StyleSystemEngine.resolveFillStyle(ctx, node) : node.fill;
        ctx.fill(p2d, node.fillRule === "evenodd" ? "evenodd" : "nonzero");
      }
      if (node.stroke && node.stroke !== "transparent" && node.stroke !== "none" && (node.strokeWidth || 0) > 0) {
        ctx.shadowBlur = 0;
        if (global.StyleSystemEngine) {
          global.StyleSystemEngine.applyStrokeStyle(ctx, node);
        } else {
          ctx.strokeStyle = node.stroke;
          ctx.lineWidth = node.strokeWidth;
          ctx.lineCap = node.lineCap || "round";
          ctx.lineJoin = node.lineJoin || "round";
        }
        ctx.stroke(p2d);
      }
    } catch {}

    // Draw Bezier anchor points & tangent handles when selected
    if (isSelected && Array.isArray(node.anchors) && node.anchors.length) {
      const z = zoom || 1;
      ctx.save();
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 1.2 / z;
      const r = 4 / z;
      node.anchors.forEach(a => {
        if (a.cx1 !== undefined) {
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(a.cx1, a.cy1); ctx.stroke();
          ctx.fillStyle = "#fbbf24"; ctx.beginPath(); ctx.arc(a.cx1, a.cy1, r * 0.85, 0, Math.PI * 2); ctx.fill();
        }
        if (a.cx2 !== undefined) {
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(a.cx2, a.cy2); ctx.stroke();
          ctx.fillStyle = "#fbbf24"; ctx.beginPath(); ctx.arc(a.cx2, a.cy2, r * 0.85, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = "#3b82f6";
        ctx.beginPath(); ctx.arc(a.x, a.y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      });
      ctx.restore();
    }
  }

  function _nodeToSvg(n, defsBucket) {
    if (!n.visible) return "";
    const op = n.opacity !== undefined && n.opacity < 1 ? ` opacity="${Number(n.opacity).toFixed(2)}"` : "";
    let fill = escapeXml(n.fill && n.fill !== "transparent" ? n.fill : "none");
    if (global.StyleSystemEngine && defsBucket) {
      const gdef = global.StyleSystemEngine.buildGradientDefSvg(n);
      if (gdef) {
        defsBucket.push(gdef.defMarkup);
        fill = `url(#${gdef.id})`;
      }
    }
    const dashAttr = global.StyleSystemEngine ? global.StyleSystemEngine.strokeDashSvgAttr(n) : "";
    const stroke = n.stroke && n.stroke !== "transparent" && (n.strokeWidth || 0) > 0
      ? ` stroke="${escapeXml(n.stroke)}" stroke-width="${Number(n.strokeWidth)}" stroke-linecap="round" stroke-linejoin="round"${dashAttr}`
      : "";

    const rotAttr = n.rotation
      ? ` transform="rotate(${Number(n.rotation)} ${n.x + n.width / 2} ${n.y + n.height / 2})"`
      : "";

    if (n.type === "group") {
      const inner = (n.children || []).map(ch => _nodeToSvg(ch, defsBucket)).join("\n    ");
      return `  <g id="${escapeXml(n.id)}" transform="translate(${n.x}, ${n.y})"${op}>\n    ${inner}\n  </g>`;
    }
    if (n.type === "rect") {
      return `  <rect id="${escapeXml(n.id)}" x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" fill="${fill}"${stroke}${rotAttr}${op} />`;
    }
    if (n.type === "ellipse") {
      const cx = n.x + n.width / 2;
      const cy = n.y + n.height / 2;
      return `  <ellipse id="${escapeXml(n.id)}" cx="${cx}" cy="${cy}" rx="${n.width / 2}" ry="${n.height / 2}" fill="${fill}"${stroke}${rotAttr}${op} />`;
    }
    if (n.type === "text") {
      if (global.TypographyEngine) {
        return global.TypographyEngine.textNodeToSvg(n);
      }
      return `  <text id="${escapeXml(n.id)}" x="${n.x + 4}" y="${n.y + (n.fontSize || 28)}" font-family="Inter, Noto Sans Bengali, sans-serif" font-size="${n.fontSize || 28}" font-weight="600" fill="${fill}"${op}>${escapeXml(n.text || "")}</text>`;
    }
    if (n.type === "path") {
      const d = n.pathData || anchorsToPathData(n.anchors || [], Boolean(n.closed));
      const fr = n.fillRule === "evenodd" ? ` fill-rule="evenodd"` : "";
      return `  <path id="${escapeXml(n.id)}" transform="translate(${n.x}, ${n.y})" d="${escapeXml(d)}" fill="${fill}"${fr}${stroke}${op} />`;
    }
    if (n.type === "image" && n.src) {
      return `  <image id="${escapeXml(n.id)}" x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" href="${escapeXml(n.src)}" preserveAspectRatio="xMidYMid meet"${op} />`;
    }
    return "";
  }

  function exportDocumentToSVG(sceneGraph) {
    const ab = sceneGraph.viewport.artboard;
    const defsBucket = [];
    const body = sceneGraph.nodes.map(n => _nodeToSvg(n, defsBucket)).filter(Boolean).join("\n");
    const defsXml = defsBucket.length ? `  <defs>\n${defsBucket.join("\n")}\n  </defs>` : "";
    return [
      `<?xml version="1.0" encoding="UTF-8"?>`,
      `<svg xmlns="http://www.w3.org/2000/svg" width="${ab.width}" height="${ab.height}" viewBox="0 0 ${ab.width} ${ab.height}">`,
      defsXml,
      `  <rect width="${ab.width}" height="${ab.height}" fill="${escapeXml(ab.background || "#ffffff")}" />`,
      body,
      `</svg>`,
    ].filter(Boolean).join("\n");
  }

  function importSVGString(svgText, sceneGraph) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(String(svgText || ""), "image/svg+xml");
    if (doc.querySelector("parsererror")) {
      throw new Error("Invalid SVG markup.");
    }
    const created = [];
    const svgRoot = doc.querySelector("svg");
    if (!svgRoot) return created;

    const elements = svgRoot.querySelectorAll("rect, circle, ellipse, text, path");
    let count = 0;
    elements.forEach((el) => {
      if (count >= 80) return; // safety cap for complex vectorized SVGs
      const tag = el.tagName.toLowerCase();
      const fill = el.getAttribute("fill") || "#3b82f6";
      const stroke = el.getAttribute("stroke") || "transparent";
      const strokeWidth = parseFloat(el.getAttribute("stroke-width") || "0") || 0;

      if (tag === "rect") {
        const w = parseFloat(el.getAttribute("width") || "0");
        const h = parseFloat(el.getAttribute("height") || "0");
        if (w <= 0 || h <= 0) return;
        created.push(sceneGraph.addNode({
          type: "rect",
          name: el.getAttribute("id") || "SVG Rect",
          x: parseFloat(el.getAttribute("x") || "0") || 0,
          y: parseFloat(el.getAttribute("y") || "0") || 0,
          width: w,
          height: h,
          fill: fill === "none" ? "transparent" : fill,
          stroke: stroke === "none" ? "transparent" : stroke,
          strokeWidth,
        }));
        count++;
      } else if (tag === "circle" || tag === "ellipse") {
        const cx = parseFloat(el.getAttribute("cx") || "100") || 100;
        const cy = parseFloat(el.getAttribute("cy") || "100") || 100;
        const rx = parseFloat(el.getAttribute(tag === "circle" ? "r" : "rx") || "50") || 50;
        const ry = parseFloat(el.getAttribute(tag === "circle" ? "r" : "ry") || "50") || 50;
        created.push(sceneGraph.addNode({
          type: "ellipse",
          name: el.getAttribute("id") || "SVG Ellipse",
          x: cx - rx,
          y: cy - ry,
          width: rx * 2,
          height: ry * 2,
          fill: fill === "none" ? "transparent" : fill,
          stroke: stroke === "none" ? "transparent" : stroke,
          strokeWidth,
        }));
        count++;
      } else if (tag === "text") {
        const txt = (el.textContent || "").trim();
        if (!txt) return;
        created.push(sceneGraph.addNode({
          type: "text",
          name: "SVG Text",
          x: parseFloat(el.getAttribute("x") || "60") || 60,
          y: parseFloat(el.getAttribute("y") || "60") || 60,
          width: Math.max(180, txt.length * 18),
          height: 52,
          text: txt,
          fill: fill === "none" ? "#0f172a" : fill,
          fontSize: parseFloat(el.getAttribute("font-size") || "28") || 28,
        }));
        count++;
      } else if (tag === "path") {
        const d = (el.getAttribute("d") || "").trim();
        if (!d) return;
        created.push(sceneGraph.addNode({
          type: "path",
          name: el.getAttribute("id") || `Vector Path ${count + 1}`,
          x: 60,
          y: 60,
          width: 300,
          height: 220,
          pathData: d,
          fill: fill === "none" ? "transparent" : fill,
          stroke: stroke === "none" ? (fill === "none" ? "#3b82f6" : "transparent") : stroke,
          strokeWidth: strokeWidth || (fill === "none" ? 3 : 0),
        }));
        count++;
      }
    });
    return created;
  }

  global.VectorGraphicsEngine = {
    anchorsToPathData,
    parsePathData,
    renderPathNode,
    exportDocumentToSVG,
    importSVGString,
  };
})(window);
