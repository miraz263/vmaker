/**
 * M16 — Import and Export Engine
 * Completes Phase 2 (Graphics Foundation) with high-DPI PNG/JPEG export (1x/2x/3x),
 * Vector SVG export, zero-dependency binary PDF 1.4 export, Lottie 5.10 JSON export,
 * lossless .vmaker.json document export/import, and local raster/SVG image import.
 */
(function (global) {
  "use strict";

  function _triggerDownload(blob, filename) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  /**
   * Render artboard + scene nodes cleanly onto an offscreen canvas (no grid/rulers/handles).
   */
  function renderOffscreenCanvas(scene, options = {}) {
    const scale = Math.max(1, Math.min(4, Number(options.scale) || 2));
    const transparent = Boolean(options.transparent);
    const ab = scene.viewport.artboard;
    const off = document.createElement("canvas");
    off.width = Math.round(ab.width * scale);
    off.height = Math.round(ab.height * scale);
    const ctx = off.getContext("2d");
    ctx.save();
    ctx.scale(scale, scale);

    if (!transparent) {
      ctx.fillStyle = ab.background || "#ffffff";
      ctx.fillRect(0, 0, ab.width, ab.height);
    }

    // Temporarily clear selection so selection outlines/handles are excluded
    const prevSel = new Set(scene.selectedIds);
    scene.selectedIds.clear();
    try {
      for (const n of scene.nodes) {
        scene._renderNode(ctx, n);
      }
    } finally {
      scene.selectedIds = prevSel;
    }
    ctx.restore();
    return off;
  }

  function exportPNG(scene, options = {}) {
    const off = renderOffscreenCanvas(scene, { scale: options.scale || 2, transparent: Boolean(options.transparent) });
    return new Promise((resolve) => {
      off.toBlob((blob) => {
        if (blob) _triggerDownload(blob, options.filename || "storymotion_design.png");
        resolve(blob);
      }, "image/png");
    });
  }

  function exportJPEG(scene, options = {}) {
    const off = renderOffscreenCanvas(scene, { scale: options.scale || 2, transparent: false });
    const quality = Math.max(0.5, Math.min(1.0, Number(options.quality) || 0.94));
    return new Promise((resolve) => {
      off.toBlob((blob) => {
        if (blob) _triggerDownload(blob, options.filename || "storymotion_design.jpg");
        resolve(blob);
      }, "image/jpeg", quality);
    });
  }

  function exportSVG(scene, filename = "storymotion_design.svg") {
    const svg = global.VectorGraphicsEngine.exportDocumentToSVG(scene);
    const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    _triggerDownload(blob, filename);
    return svg;
  }

  /**
   * Build a valid binary PDF 1.4 document embedding a DCTDecode JPEG image at exact page size.
   */
  function buildPdfFromJpegBytes(jpegBytes, imgW, imgH, pageW, pageH) {
    const enc = new TextEncoder();
    const chunks = [];
    const offsets = [0];
    let byteLen = 0;

    const pushBytes = (u8) => { chunks.push(u8); byteLen += u8.length; };
    const pushStr = (s) => pushBytes(enc.encode(s));

    pushStr("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");

    // 1: Catalog
    offsets.push(byteLen);
    pushStr("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

    // 2: Pages
    offsets.push(byteLen);
    pushStr("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");

    // 3: Page
    offsets.push(byteLen);
    pushStr(
      `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] ` +
      `/Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
    );

    // 4: Image XObject (DCTDecode JPEG)
    offsets.push(byteLen);
    pushStr(
      `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
    );
    pushBytes(jpegBytes);
    pushStr("\nendstream\nendobj\n");

    // 5: Page Content Stream
    const content = `q\n${pageW} 0 0 ${pageH} 0 0 cm\n/Im0 Do\nQ\n`;
    offsets.push(byteLen);
    pushStr(`5 0 obj\n<< /Length ${content.length} >>\nstream\n${content}endstream\nendobj\n`);

    // XRef table
    const xrefPos = byteLen;
    pushStr(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
    for (let i = 1; i < offsets.length; i++) {
      pushStr(String(offsets[i]).padStart(10, "0") + " 00000 n \n");
    }
    pushStr(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);

    const total = new Uint8Array(byteLen);
    let pos = 0;
    for (const c of chunks) {
      total.set(c, pos);
      pos += c.length;
    }
    return total;
  }

  async function exportPDF(scene, options = {}) {
    const ab = scene.viewport.artboard;
    const scale = Math.max(1, Math.min(3, Number(options.scale) || 2));
    const off = renderOffscreenCanvas(scene, { scale, transparent: false });
    const dataUrl = off.toDataURL("image/jpeg", 0.94);
    const b64 = dataUrl.split(",")[1];
    const bin = atob(b64);
    const jpegBytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) jpegBytes[i] = bin.charCodeAt(i);

    const pdfBytes = buildPdfFromJpegBytes(jpegBytes, off.width, off.height, ab.width, ab.height);
    const blob = new Blob([pdfBytes], { type: "application/pdf" });
    _triggerDownload(blob, options.filename || "storymotion_design.pdf");
    return blob;
  }

  function _hexToRgbNorm(hex) {
    const h = String(hex || "#3b82f6").replace("#", "");
    if (h.length !== 6) return [0.23, 0.51, 0.96, 1];
    return [
      parseInt(h.slice(0, 2), 16) / 255,
      parseInt(h.slice(2, 4), 16) / 255,
      parseInt(h.slice(4, 6), 16) / 255,
      1,
    ];
  }

  /**
   * Export scene artboard & layers as a standards-compliant Lottie 5.10.2 JSON file.
   */
  function exportLottieJSON(scene, filename = "storymotion_animation.lottie.json") {
    const ab = scene.viewport.artboard;
    const layers = scene.nodes
      .filter((n) => n.visible)
      .map((n, idx) => {
        const cx = n.x + n.width / 2;
        const cy = n.y + n.height / 2;
        const base = {
          ddd: 0,
          ind: idx + 1,
          nm: n.name || `Layer ${idx + 1}`,
          sr: 1,
          ip: 0,
          op: 90,
          st: 0,
          ks: {
            o: { a: 0, k: Math.round((n.opacity !== undefined ? n.opacity : 1) * 100) },
            r: { a: 0, k: Number(n.rotation) || 0 },
            p: { a: 0, k: [cx, cy, 0] },
            a: { a: 0, k: [0, 0, 0] },
            s: { a: 0, k: [n.flipX ? -100 : 100, n.flipY ? -100 : 100, 100] },
          },
        };

        if (n.type === "text") {
          return {
            ...base,
            ty: 5,
            t: {
              d: {
                k: [{
                  s: {
                    s: n.fontSize || 32,
                    f: n.fontFamily || "Inter",
                    t: n.text || "",
                    j: n.textAlign === "center" ? 2 : (n.textAlign === "right" ? 1 : 0),
                    lh: (n.fontSize || 32) * (n.lineHeight || 1.25),
                    fc: _hexToRgbNorm(n.fill).slice(0, 3),
                  },
                  t: 0,
                }],
              },
            },
          };
        }

        const shapeItem = n.type === "ellipse"
          ? { ty: "el", p: { a: 0, k: [0, 0] }, s: { a: 0, k: [n.width, n.height] }, nm: "Ellipse" }
          : { ty: "rc", p: { a: 0, k: [0, 0] }, s: { a: 0, k: [n.width, n.height] }, r: { a: 0, k: 0 }, nm: "Rect" };

        return {
          ...base,
          ty: 4,
          shapes: [
            {
              ty: "gr",
              nm: n.name || "Shape Group",
              it: [
                shapeItem,
                { ty: "fl", c: { a: 0, k: _hexToRgbNorm(n.fill) }, o: { a: 0, k: 100 }, nm: "Fill" },
                { ty: "tr", p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
              ],
            },
          ],
        };
      });

    const lottie = {
      v: "5.10.2",
      fr: 30,
      ip: 0,
      op: 90,
      w: ab.width,
      h: ab.height,
      nm: "StoryMotion Export",
      ddd: 0,
      assets: [],
      layers,
    };
    const blob = new Blob([JSON.stringify(lottie, null, 2)], { type: "application/json;charset=utf-8" });
    _triggerDownload(blob, filename);
    return lottie;
  }

  function exportDocumentJSON(scene, filename = "vmaker_project.vmaker.json") {
    const payload = {
      format: "vmaker-document-v1",
      exportedAt: new Date().toISOString(),
      ...scene.serialize(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
    _triggerDownload(blob, filename);
    return payload;
  }

  function importDocumentJSON(jsonText, scene) {
    const parsed = JSON.parse(String(jsonText || ""));
    if (!parsed || !Array.isArray(parsed.nodes)) {
      throw new Error("Invalid StoryMotion JSON document (missing nodes array).");
    }
    scene.deserialize(parsed);
    scene.viewport.fitToArtboard(48);
    return parsed.nodes.length;
  }

  function importImageFile(file, scene) {
    return new Promise((resolve, reject) => {
      if (!file) return reject(new Error("No file selected."));
      if (file.name.toLowerCase().endsWith(".svg")) {
        file.text().then((txt) => {
          const added = global.VectorGraphicsEngine.importSVGString(txt, scene);
          resolve({ kind: "svg", count: added.length });
        }).catch(reject);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result;
        const img = new Image();
        img.onload = () => {
          const maxDim = 640;
          const ratio = Math.min(1, maxDim / Math.max(img.naturalWidth || 400, img.naturalHeight || 400));
          const w = Math.max(48, Math.round((img.naturalWidth || 400) * ratio));
          const h = Math.max(48, Math.round((img.naturalHeight || 400) * ratio));
          const node = scene.addNode({
            type: "image",
            name: file.name.replace(/\.[^.]+$/, ""),
            src: dataUrl,
            width: w,
            height: h,
          });
          resolve({ kind: "image", node });
        };
        img.onerror = () => reject(new Error("Could not decode image file."));
        img.src = dataUrl;
      };
      reader.onerror = () => reject(new Error("Could not read file."));
      reader.readAsDataURL(file);
    });
  }

  global.ImportExportEngine = {
    renderOffscreenCanvas,
    exportPNG,
    exportJPEG,
    exportSVG,
    buildPdfFromJpegBytes,
    exportPDF,
    exportLottieJSON,
    exportDocumentJSON,
    importDocumentJSON,
    importImageFile,
  };
})(window);
