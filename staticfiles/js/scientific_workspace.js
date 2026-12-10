/**
 * M17 — Scientific Illustration Workspace (BioRender-Inspired Studio Mode)
 * Provides journal publication figure presets (Nature, Cell, Elsevier, Graphical Abstract),
 * auto-incrementing panel labels (A, B, C...), calibrated scale bars, multi-panel figure grids,
 * and editable colorblind-safe biological vector stamps.
 */
(function (global) {
  "use strict";

  const JOURNAL_PRESETS = [
    { id: "nature_1col", label: "Nature 1-Col (89mm • 1051×800)", width: 1051, height: 800 },
    { id: "nature_2col", label: "Nature 2-Col (183mm • 2161×1400)", width: 2161, height: 1400 },
    { id: "cell_full", label: "Cell Full Page (2055×2764)", width: 2055, height: 2764 },
    { id: "elsevier_1_5", label: "Elsevier 1.5-Col (1654×1100)", width: 1654, height: 1100 },
    { id: "graphical_abstract", label: "Graphical Abstract (1328×531)", width: 1328, height: 531 },
    { id: "sci_slide", label: "Scientific Slide 16:9 (1920×1080)", width: 1920, height: 1080 },
  ];

  // Editable vector biological stamps (Okabe-Ito colorblind-safe palette)
  const BIO_STAMPS = [
    {
      id: "eukaryotic_cell",
      label: "Eukaryotic Cell",
      icon: "🫧",
      build: (x, y) => ({
        type: "group",
        name: "Eukaryotic Cell",
        x,
        y,
        width: 240,
        height: 240,
        children: [
          { id: `cell_mem_${Date.now()}`, type: "ellipse", name: "Plasma Membrane", x: 0, y: 0, width: 240, height: 240, fill: "#dbeafe", stroke: "#0072B2", strokeWidth: 5, visible: true },
          { id: `cell_nuc_${Date.now() + 1}`, type: "ellipse", name: "Nucleus", x: 75, y: 75, width: 90, height: 90, fill: "#CC79A7", stroke: "#86198f", strokeWidth: 3, visible: true },
          { id: `cell_ncl_${Date.now() + 2}`, type: "ellipse", name: "Nucleolus", x: 105, y: 105, width: 30, height: 30, fill: "#581c87", stroke: "transparent", strokeWidth: 0, visible: true },
        ],
      }),
    },
    {
      id: "mitochondrion",
      label: "Mitochondrion",
      icon: "🫘",
      build: (x, y) => ({
        type: "group",
        name: "Mitochondrion",
        x,
        y,
        width: 220,
        height: 110,
        children: [
          { id: `mito_out_${Date.now()}`, type: "ellipse", name: "Outer Membrane", x: 0, y: 0, width: 220, height: 110, fill: "#fed7aa", stroke: "#D55E00", strokeWidth: 4, visible: true },
          {
            id: `mito_cri_${Date.now() + 1}`,
            type: "path",
            name: "Cristae",
            x: 24,
            y: 20,
            width: 172,
            height: 70,
            fill: "transparent",
            stroke: "#9a3412",
            strokeWidth: 3.5,
            pathData: "M 5 35 C 25 5, 40 5, 45 35 C 50 65, 65 65, 75 35 C 85 5, 100 5, 110 35 C 120 65, 135 65, 145 35 C 155 15, 165 20, 170 35",
            visible: true,
          },
        ],
      }),
    },
    {
      id: "dna_helix",
      label: "DNA Helix",
      icon: "🧬",
      build: (x, y) => ({
        type: "group",
        name: "DNA Double Helix",
        x,
        y,
        width: 260,
        height: 90,
        children: [
          { id: `dna_s1_${Date.now()}`, type: "path", name: "Strand 5'->3'", x: 0, y: 0, width: 260, height: 90, fill: "transparent", stroke: "#0072B2", strokeWidth: 5, pathData: "M 10 20 C 60 85, 110 85, 130 45 C 150 5, 200 5, 250 70", visible: true },
          { id: `dna_s2_${Date.now() + 1}`, type: "path", name: "Strand 3'->5'", x: 0, y: 0, width: 260, height: 90, fill: "transparent", stroke: "#E69F00", strokeWidth: 5, pathData: "M 10 70 C 60 5, 110 5, 130 45 C 150 85, 200 85, 250 20", visible: true },
        ],
      }),
    },
    {
      id: "antibody_igg",
      label: "Antibody (IgG)",
      icon: "🛡️",
      build: (x, y) => ({
        type: "path",
        name: "Antibody (IgG)",
        x,
        y,
        width: 140,
        height: 150,
        fill: "transparent",
        stroke: "#009E73",
        strokeWidth: 7,
        pathData: "M 70 140 L 70 72 M 70 72 L 22 20 M 70 72 L 118 20 M 35 48 L 14 26 M 105 48 L 126 26",
        visible: true,
      }),
    },
    {
      id: "pathway_activate",
      label: "Activation →",
      icon: "➡️",
      build: (x, y) => ({
        type: "path",
        name: "Activation Arrow",
        x,
        y,
        width: 180,
        height: 40,
        fill: "transparent",
        stroke: "#0f172a",
        strokeWidth: 4,
        pathData: "M 8 20 L 166 20 M 148 8 L 168 20 L 148 32",
        visible: true,
      }),
    },
    {
      id: "pathway_inhibit",
      label: "Inhibition ⊣",
      icon: "⊣",
      build: (x, y) => ({
        type: "path",
        name: "Inhibition T-Bar",
        x,
        y,
        width: 180,
        height: 44,
        fill: "transparent",
        stroke: "#D55E00",
        strokeWidth: 4,
        pathData: "M 8 22 L 164 22 M 164 6 L 164 38",
        visible: true,
      }),
    },
  ];

  let _nextPanelIdx = 0;

  function addPanelLabel(scene, customLetter) {
    const letter = customLetter || String.fromCharCode(65 + (_nextPanelIdx++ % 26));
    const offset = ((_nextPanelIdx - 1) % 6) * 40;
    return scene.addNode({
      type: "text",
      name: `Panel ${letter}`,
      x: 48 + offset,
      y: 44,
      width: 68,
      height: 68,
      text: letter,
      fontFamily: "Inter",
      fontSize: 48,
      fontWeight: 800,
      fill: "#0f172a",
      textAlign: "left",
    });
  }

  function addScaleBar(scene, label = "10 µm", barWidth = 140) {
    const ab = scene.viewport.artboard;
    const x = Math.max(40, Math.round(ab.width - barWidth - 80));
    const y = Math.max(40, Math.round(ab.height - 96));
    return scene.addNode({
      type: "group",
      name: `Scale Bar (${label})`,
      x,
      y,
      width: barWidth,
      height: 52,
      children: [
        { id: `sb_bar_${Date.now()}`, type: "rect", name: "Bar", x: 0, y: 0, width: barWidth, height: 10, fill: "#0f172a", stroke: "transparent", strokeWidth: 0, visible: true },
        { id: `sb_lbl_${Date.now() + 1}`, type: "text", name: "Unit", x: 0, y: 14, width: barWidth, height: 34, text: label, fontFamily: "Inter", fontSize: 22, fontWeight: 700, fill: "#0f172a", textAlign: "center", visible: true },
      ],
    });
  }

  function addFigureGrid(scene, cols = 2, rows = 2) {
    const ab = scene.viewport.artboard;
    const pad = 48;
    const gap = 32;
    const cellW = Math.round((ab.width - pad * 2 - gap * (cols - 1)) / cols);
    const cellH = Math.round((ab.height - pad * 2 - gap * (rows - 1)) / rows);
    const created = [];
    let idx = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const letter = String.fromCharCode(65 + idx++);
        const x = pad + c * (cellW + gap);
        const y = pad + r * (cellH + gap);
        created.push(scene.addNode({
          type: "group",
          name: `Figure Panel ${letter}`,
          x,
          y,
          width: cellW,
          height: cellH,
          children: [
            { id: `fg_box_${Date.now()}_${idx}`, type: "rect", name: `Panel ${letter} Frame`, x: 0, y: 0, width: cellW, height: cellH, fill: "#f8fafc", stroke: "#cbd5e1", strokeWidth: 2, visible: true },
            { id: `fg_lbl_${Date.now()}_${idx}`, type: "text", name: `Label ${letter}`, x: 14, y: 10, width: 56, height: 56, text: letter, fontFamily: "Inter", fontSize: 40, fontWeight: 800, fill: "#0f172a", textAlign: "left", visible: true },
          ],
        }));
      }
    }
    return created;
  }

  function insertBioStamp(scene, stampId) {
    const stamp = BIO_STAMPS.find((s) => s.id === stampId);
    if (!stamp) return null;
    const ab = scene.viewport.artboard;
    const cx = Math.round(ab.width / 2 - 110 + (scene.nodes.length % 5) * 28);
    const cy = Math.round(ab.height / 2 - 90 + (scene.nodes.length % 5) * 24);
    return scene.addNode(stamp.build(cx, cy));
  }

  global.ScientificWorkspace = {
    JOURNAL_PRESETS,
    BIO_STAMPS,
    addPanelLabel,
    addScaleBar,
    addFigureGrid,
    insertBioStamp,
  };
})(window);
