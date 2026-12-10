/**
 * M23 — Scientific Templates and Figure Layouts Engine
 * Provides multi-panel journal figure grid layouts (Nature 2-panel, Nature 3-panel
 * asymmetric, Cell 2×2 4-panel, Elsevier 3×2 6-panel, Graphical Abstract 3-step)
 * and publication-standard Figure Caption / Legend box builders.
 */
(function (global) {
  "use strict";

  let _seq = 1;
  const uid = (p) => `${p}_${Date.now().toString(36)}_${_seq++}`;

  const JOURNAL_LAYOUTS = [
    { id: "nature_2panel_h", label: "Nature 2-Panel (A | B)", width: 2161, height: 1100 },
    { id: "nature_3panel_asym", label: "Nature 3-Panel (A | B/C)", width: 2161, height: 1400 },
    { id: "cell_4panel_grid", label: "Cell 2×2 Grid (A–D)", width: 2055, height: 1800 },
    { id: "elsevier_6panel", label: "Elsevier 3×2 Grid (A–F)", width: 2161, height: 1400 },
    { id: "graphical_abstract_3step", label: "Graphical Abstract (3-Step)", width: 1328, height: 531 },
  ];

  function _panelGroup(letter, x, y, w, h) {
    return {
      type: "group",
      name: `Panel ${letter}`,
      x: Math.round(x),
      y: Math.round(y),
      width: Math.round(w),
      height: Math.round(h),
      children: [
        { id: uid("pf_box"), type: "rect", name: `Frame ${letter}`, x: 0, y: 0, width: Math.round(w), height: Math.round(h), fill: "#f8fafc", stroke: "#cbd5e1", strokeWidth: 2, visible: true },
        { id: uid("pf_lbl"), type: "text", name: `Label ${letter}`, x: 16, y: 12, width: 56, height: 56, text: letter, fontFamily: "Inter", fontSize: 42, fontWeight: 800, fill: "#0f172a", textAlign: "left", visible: true },
      ],
    };
  }

  function applyJournalLayout(scene, layoutId) {
    const spec = JOURNAL_LAYOUTS.find((l) => l.id === layoutId) || JOURNAL_LAYOUTS[1];
    scene.viewport.setArtboard(spec.width, spec.height);
    const pad = 48;
    const gap = 32;
    const legendH = 110;
    const usableW = spec.width - pad * 2;
    const usableH = spec.height - pad * 2 - legendH;
    const created = [];

    if (spec.id === "nature_2panel_h") {
      const w = (usableW - gap) / 2;
      created.push(scene.addNode(_panelGroup("A", pad, pad, w, usableH)));
      created.push(scene.addNode(_panelGroup("B", pad + w + gap, pad, w, usableH)));
    } else if (spec.id === "nature_3panel_asym") {
      const leftW = usableW * 0.56;
      const rightW = usableW - leftW - gap;
      const rightH = (usableH - gap) / 2;
      created.push(scene.addNode(_panelGroup("A", pad, pad, leftW, usableH)));
      created.push(scene.addNode(_panelGroup("B", pad + leftW + gap, pad, rightW, rightH)));
      created.push(scene.addNode(_panelGroup("C", pad + leftW + gap, pad + rightH + gap, rightW, rightH)));
    } else if (spec.id === "cell_4panel_grid") {
      const w = (usableW - gap) / 2;
      const h = (usableH - gap) / 2;
      ["A", "B", "C", "D"].forEach((ltr, i) => {
        created.push(scene.addNode(_panelGroup(ltr, pad + (i % 2) * (w + gap), pad + Math.floor(i / 2) * (h + gap), w, h)));
      });
    } else if (spec.id === "elsevier_6panel") {
      const w = (usableW - gap * 2) / 3;
      const h = (usableH - gap) / 2;
      ["A", "B", "C", "D", "E", "F"].forEach((ltr, i) => {
        created.push(scene.addNode(_panelGroup(ltr, pad + (i % 3) * (w + gap), pad + Math.floor(i / 3) * (h + gap), w, h)));
      });
    } else if (spec.id === "graphical_abstract_3step") {
      const w = (usableW - gap * 2) / 3;
      const h = spec.height - pad * 2;
      ["1. Input", "2. Mechanism", "3. Outcome"].forEach((title, i) => {
        const x = pad + i * (w + gap);
        created.push(scene.addNode({
          type: "group",
          name: title,
          x: Math.round(x),
          y: pad,
          width: Math.round(w),
          height: Math.round(h),
          children: [
            { id: uid("ga_b"), type: "rect", name: "Box", x: 0, y: 0, width: Math.round(w), height: Math.round(h), fill: "#f8fafc", stroke: "#0072B2", strokeWidth: 3, visible: true },
            { id: uid("ga_t"), type: "text", name: "Title", x: 16, y: 14, width: Math.round(w - 32), height: 40, text: title, fontFamily: "Inter", fontSize: 26, fontWeight: 700, fill: "#0072B2", textAlign: "center", visible: true },
          ],
        }));
      });
      scene.viewport.fitToArtboard(48);
      return created;
    }

    addFigureLegend(scene, "Figure 1. Multi-panel scientific illustration. (A) Overview; (B) Molecular mechanism; (C) Quantitative outcome. Scale bar = 10 µm.");
    scene.viewport.fitToArtboard(48);
    return created;
  }

  function addFigureLegend(scene, caption = "Figure 1. Publication figure caption.") {
    const ab = scene.viewport.artboard;
    return scene.addNode({
      type: "text",
      name: "Figure Legend",
      x: 48,
      y: Math.max(40, ab.height - 110),
      width: Math.max(300, ab.width - 96),
      height: 84,
      text: caption,
      fontFamily: "Inter",
      fontSize: 22,
      fontWeight: 400,
      lineHeight: 1.35,
      fill: "#334155",
      textAlign: "left",
    });
  }

  global.ScientificTemplatesEngine = {
    JOURNAL_LAYOUTS,
    applyJournalLayout,
    addFigureLegend,
  };
})(window);
