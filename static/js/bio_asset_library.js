/**
 * M18 — Biological Asset Library + Colorblind Simulation + SVG Recolor/Outline Engine
 * Integrates peer-reviewed biological vector taxonomy (24+ editable icons across 5 categories),
 * Favorites persistence, Machado (2009) linear-RGB Colorblind Simulation & CIE76 ΔE conflict
 * detection (from BioAlpha), and SVG Palette Recoloring & Wireframe Outline (from AlphaVectorAI).
 */
(function (global) {
  "use strict";

  const FAV_STORAGE_KEY = "vmaker_bio_favorites_v1";

  // ---------------------------------------------------------------------------
  // 1. Biological Icon Taxonomy (Searchable, Peer-Reviewed Vector Style)
  // ---------------------------------------------------------------------------
  const BIO_CATEGORIES = [
    { id: "all", label: "All Categories" },
    { id: "cells", label: "Cells & Organelles" },
    { id: "molecules", label: "Nucleic Acids & Proteins" },
    { id: "microbes", label: "Microbiology & Virology" },
    { id: "lab", label: "Lab Equipment & Assays" },
    { id: "pathways", label: "Pathways & Bio Shapes" },
    { id: "favorites", label: "★ Favorites" },
  ];

  let _uid = 1;
  const uid = (p) => `${p}_${Date.now().toString(36)}_${_uid++}`;

  const BIO_ICONS = [
    // --- Cells & Organelles ---
    {
      id: "eukaryotic_cell", name: "Eukaryotic Cell", category: "cells", icon: "🫧", tags: ["cell", "nucleus", "membrane", "biology"],
      build: (x, y) => ({
        type: "group", name: "Eukaryotic Cell", x, y, width: 220, height: 220,
        children: [
          { id: uid("c"), type: "ellipse", name: "Plasma Membrane", x: 0, y: 0, width: 220, height: 220, fill: "#dbeafe", stroke: "#0072B2", strokeWidth: 5, visible: true },
          { id: uid("n"), type: "ellipse", name: "Nucleus", x: 65, y: 65, width: 90, height: 90, fill: "#CC79A7", stroke: "#86198f", strokeWidth: 3, visible: true },
          { id: uid("nl"), type: "ellipse", name: "Nucleolus", x: 96, y: 96, width: 28, height: 28, fill: "#581c87", visible: true },
        ],
      }),
    },
    {
      id: "mitochondrion", name: "Mitochondrion", category: "cells", icon: "🫘", tags: ["atp", "organelle", "cristae", "metabolism"],
      build: (x, y) => ({
        type: "group", name: "Mitochondrion", x, y, width: 210, height: 104,
        children: [
          { id: uid("mo"), type: "ellipse", name: "Outer Membrane", x: 0, y: 0, width: 210, height: 104, fill: "#fed7aa", stroke: "#D55E00", strokeWidth: 4, visible: true },
          { id: uid("mc"), type: "path", name: "Cristae", x: 20, y: 18, width: 170, height: 68, fill: "transparent", stroke: "#9a3412", strokeWidth: 3.5, pathData: "M 5 34 C 24 4, 38 4, 44 34 C 50 64, 64 64, 74 34 C 84 4, 98 4, 108 34 C 118 64, 132 64, 142 34 C 152 14, 162 20, 166 34", visible: true },
        ],
      }),
    },
    {
      id: "chloroplast", name: "Chloroplast", category: "cells", icon: "🌿", tags: ["plant", "photosynthesis", "thylakoid", "organelle"],
      build: (x, y) => ({
        type: "group", name: "Chloroplast", x, y, width: 210, height: 110,
        children: [
          { id: uid("ch"), type: "ellipse", name: "Envelope", x: 0, y: 0, width: 210, height: 110, fill: "#bbf7d0", stroke: "#009E73", strokeWidth: 4, visible: true },
          { id: uid("g1"), type: "rect", name: "Granum 1", x: 45, y: 34, width: 32, height: 12, fill: "#047857", visible: true },
          { id: uid("g2"), type: "rect", name: "Granum 2", x: 45, y: 50, width: 32, height: 12, fill: "#047857", visible: true },
          { id: uid("g3"), type: "rect", name: "Granum 3", x: 118, y: 38, width: 32, height: 12, fill: "#047857", visible: true },
          { id: uid("g4"), type: "rect", name: "Granum 4", x: 118, y: 54, width: 32, height: 12, fill: "#047857", visible: true },
        ],
      }),
    },
    {
      id: "golgi", name: "Golgi Apparatus", category: "cells", icon: "📶", tags: ["secretion", "cisternae", "organelle"],
      build: (x, y) => ({
        type: "path", name: "Golgi Apparatus", x, y, width: 190, height: 110, fill: "transparent", stroke: "#E69F00", strokeWidth: 9,
        pathData: "M 20 20 C 70 5, 120 5, 170 20 M 15 48 C 70 32, 120 32, 175 48 M 22 76 C 70 62, 120 62, 168 76 M 40 100 C 75 90, 115 90, 150 100",
      }),
    },
    {
      id: "rbc", name: "Red Blood Cell", category: "cells", icon: "🩸", tags: ["erythrocyte", "hematology", "blood"],
      build: (x, y) => ({
        type: "group", name: "Red Blood Cell", x, y, width: 140, height: 140,
        children: [
          { id: uid("rb1"), type: "ellipse", name: "Outer Rim", x: 0, y: 0, width: 140, height: 140, fill: "#ef4444", stroke: "#991b1b", strokeWidth: 4, visible: true },
          { id: uid("rb2"), type: "ellipse", name: "Biconcave Center", x: 35, y: 35, width: 70, height: 70, fill: "#fca5a5", opacity: 0.7, visible: true },
        ],
      }),
    },
    {
      id: "ribosome", name: "Ribosome (80S)", category: "cells", icon: "⚪", tags: ["translation", "protein", "rna"],
      build: (x, y) => ({
        type: "group", name: "Ribosome (80S)", x, y, width: 110, height: 120,
        children: [
          { id: uid("r1"), type: "ellipse", name: "Large Subunit (60S)", x: 5, y: 0, width: 100, height: 74, fill: "#56B4E9", stroke: "#0072B2", strokeWidth: 3, visible: true },
          { id: uid("r2"), type: "ellipse", name: "Small Subunit (40S)", x: 18, y: 66, width: 74, height: 50, fill: "#93c5fd", stroke: "#0072B2", strokeWidth: 3, visible: true },
        ],
      }),
    },

    // --- Nucleic Acids & Proteins ---
    {
      id: "dna_helix", name: "DNA Double Helix", category: "molecules", icon: "🧬", tags: ["genetics", "genome", "crispr", "helix"],
      build: (x, y) => ({
        type: "group", name: "DNA Double Helix", x, y, width: 250, height: 86,
        children: [
          { id: uid("d1"), type: "path", name: "Strand 5'-3'", x: 0, y: 0, width: 250, height: 86, fill: "transparent", stroke: "#0072B2", strokeWidth: 5, pathData: "M 10 18 C 58 80, 108 80, 125 43 C 142 6, 192 6, 240 68", visible: true },
          { id: uid("d2"), type: "path", name: "Strand 3'-5'", x: 0, y: 0, width: 250, height: 86, fill: "transparent", stroke: "#E69F00", strokeWidth: 5, pathData: "M 10 68 C 58 6, 108 6, 125 43 C 142 80, 192 80, 240 18", visible: true },
        ],
      }),
    },
    {
      id: "mrna_strand", name: "mRNA Strand", category: "molecules", icon: "〰️", tags: ["transcript", "rna", "vaccine"],
      build: (x, y) => ({
        type: "path", name: "mRNA Strand", x, y, width: 240, height: 60, fill: "transparent", stroke: "#CC79A7", strokeWidth: 5,
        pathData: "M 8 30 C 38 6, 68 54, 98 30 C 128 6, 158 54, 188 30 C 208 14, 224 22, 234 30",
      }),
    },
    {
      id: "antibody_igg", name: "Antibody (IgG)", category: "molecules", icon: "🛡️", tags: ["immunology", "immune", "ig", "antigen"],
      build: (x, y) => ({
        type: "path", name: "Antibody (IgG)", x, y, width: 140, height: 150, fill: "transparent", stroke: "#009E73", strokeWidth: 7,
        pathData: "M 70 140 L 70 72 M 70 72 L 22 20 M 70 72 L 118 20 M 35 48 L 14 26 M 105 48 L 126 26",
      }),
    },
    {
      id: "receptor", name: "Transmembrane Receptor", category: "molecules", icon: "🔌", tags: ["gpcr", "signaling", "membrane", "protein"],
      build: (x, y) => ({
        type: "group", name: "Transmembrane Receptor", x, y, width: 120, height: 170,
        children: [
          { id: uid("rc1"), type: "rect", name: "Channel Helix 1", x: 30, y: 40, width: 24, height: 100, fill: "#0072B2", visible: true },
          { id: uid("rc2"), type: "rect", name: "Channel Helix 2", x: 66, y: 40, width: 24, height: 100, fill: "#0072B2", visible: true },
          { id: uid("rc3"), type: "ellipse", name: "Ligand Binding Pocket", x: 22, y: 4, width: 76, height: 48, fill: "#56B4E9", stroke: "#0072B2", strokeWidth: 3, visible: true },
        ],
      }),
    },
    {
      id: "enzyme_substrate", name: "Enzyme + Substrate", category: "molecules", icon: "🧩", tags: ["catalysis", "biochemistry", "active site"],
      build: (x, y) => ({
        type: "group", name: "Enzyme + Substrate", x, y, width: 160, height: 140,
        children: [
          { id: uid("ez"), type: "path", name: "Enzyme", x: 0, y: 10, width: 120, height: 120, fill: "#009E73", stroke: "#065f46", strokeWidth: 3, pathData: "M 60 60 L 112 24 A 58 58 0 1 0 112 96 Z", closed: true, visible: true },
          { id: uid("sb"), type: "ellipse", name: "Substrate", x: 112, y: 44, width: 42, height: 42, fill: "#F0E442", stroke: "#ca8a04", strokeWidth: 3, visible: true },
        ],
      }),
    },

    // --- Microbiology & Virology ---
    {
      id: "coronavirus", name: "Enveloped Virus", category: "microbes", icon: "🦠", tags: ["virus", "spike", "virology", "pathogen"],
      build: (x, y) => ({
        type: "group", name: "Enveloped Virus", x, y, width: 160, height: 160,
        children: [
          { id: uid("vs"), type: "path", name: "Spike Proteins", x: 0, y: 0, width: 160, height: 160, fill: "transparent", stroke: "#D55E00", strokeWidth: 6, pathData: "M 80 8 L 80 152 M 8 80 L 152 80 M 28 28 L 132 132 M 132 28 L 28 132", visible: true },
          { id: uid("vc"), type: "ellipse", name: "Capsid", x: 30, y: 30, width: 100, height: 100, fill: "#fed7aa", stroke: "#D55E00", strokeWidth: 4, visible: true },
        ],
      }),
    },
    {
      id: "bacteriophage", name: "Bacteriophage", category: "microbes", icon: "👾", tags: ["phage", "virus", "t4", "microbiology"],
      build: (x, y) => ({
        type: "group", name: "Bacteriophage", x, y, width: 140, height: 190,
        children: [
          { id: uid("ph"), type: "path", name: "Icosahedral Head", x: 25, y: 0, width: 90, height: 80, fill: "#56B4E9", stroke: "#0072B2", strokeWidth: 3, pathData: "M 45 2 L 86 24 L 86 58 L 45 78 L 4 58 L 4 24 Z", closed: true, visible: true },
          { id: uid("ps"), type: "path", name: "Tail & Fibers", x: 0, y: 78, width: 140, height: 110, fill: "transparent", stroke: "#0072B2", strokeWidth: 4, pathData: "M 70 0 L 70 64 M 50 64 L 90 64 M 56 64 L 16 104 M 64 64 L 36 106 M 84 64 L 124 104 M 76 64 L 104 106", visible: true },
        ],
      }),
    },
    {
      id: "ecoli", name: "Rod Bacterium (E. coli)", category: "microbes", icon: "💊", tags: ["prokaryote", "bacteria", "flagella"],
      build: (x, y) => ({
        type: "group", name: "Rod Bacterium", x, y, width: 220, height: 84,
        children: [
          { id: uid("ec1"), type: "path", name: "Flagellum", x: 140, y: 12, width: 80, height: 60, fill: "transparent", stroke: "#009E73", strokeWidth: 3, pathData: "M 0 30 C 20 8, 40 52, 60 30 C 70 18, 76 24, 80 30", visible: true },
          { id: uid("ec2"), type: "ellipse", name: "Cell Body", x: 0, y: 8, width: 152, height: 68, fill: "#bbf7d0", stroke: "#009E73", strokeWidth: 4, visible: true },
        ],
      }),
    },
    {
      id: "liposome", name: "Lipid Vesicle", category: "microbes", icon: "🫧", tags: ["nanoparticle", "drug delivery", "bilayer"],
      build: (x, y) => ({
        type: "group", name: "Lipid Vesicle", x, y, width: 140, height: 140,
        children: [
          { id: uid("lp1"), type: "ellipse", name: "Outer Bilayer", x: 0, y: 0, width: 140, height: 140, fill: "#fef3c7", stroke: "#E69F00", strokeWidth: 5, visible: true },
          { id: uid("lp2"), type: "ellipse", name: "Inner Bilayer", x: 18, y: 18, width: 104, height: 104, fill: "#ffffff", stroke: "#E69F00", strokeWidth: 3, visible: true },
        ],
      }),
    },

    // --- Lab Equipment & Assays ---
    {
      id: "petri_dish", name: "Petri Dish", category: "lab", icon: "🧫", tags: ["culture", "agar", "plate", "colonies"],
      build: (x, y) => ({
        type: "group", name: "Petri Dish", x, y, width: 160, height: 160,
        children: [
          { id: uid("pd1"), type: "ellipse", name: "Dish Rim", x: 0, y: 0, width: 160, height: 160, fill: "#e0f2fe", stroke: "#0284c7", strokeWidth: 4, visible: true },
          { id: uid("pd2"), type: "ellipse", name: "Colony 1", x: 42, y: 46, width: 18, height: 18, fill: "#E69F00", visible: true },
          { id: uid("pd3"), type: "ellipse", name: "Colony 2", x: 88, y: 62, width: 22, height: 22, fill: "#D55E00", visible: true },
          { id: uid("pd4"), type: "ellipse", name: "Colony 3", x: 64, y: 102, width: 16, height: 16, fill: "#009E73", visible: true },
        ],
      }),
    },
    {
      id: "flask", name: "Erlenmeyer Flask", category: "lab", icon: "⚗️", tags: ["chemistry", "glassware", "solution"],
      build: (x, y) => ({
        type: "path", name: "Erlenmeyer Flask", x, y, width: 140, height: 160, fill: "#e0f2fe", stroke: "#0072B2", strokeWidth: 4,
        pathData: "M 50 8 L 90 8 L 90 52 L 130 144 Q 134 154 122 154 L 18 154 Q 6 154 10 144 L 50 52 Z", closed: true,
      }),
    },
    {
      id: "microtube", name: "Eppendorf Tube", category: "lab", icon: "🧪", tags: ["pcr", "centrifuge", "sample"],
      build: (x, y) => ({
        type: "path", name: "Eppendorf Tube", x, y, width: 90, height: 160, fill: "#f1f5f9", stroke: "#334155", strokeWidth: 3.5,
        pathData: "M 18 16 L 72 16 L 72 30 L 66 30 L 66 105 L 45 152 L 24 105 L 24 30 L 18 30 Z", closed: true,
      }),
    },
    {
      id: "well_plate", name: "96-Well Plate", category: "lab", icon: "▦", tags: ["elisa", "assay", "screening"],
      build: (x, y) => ({
        type: "group", name: "96-Well Plate", x, y, width: 200, height: 130,
        children: [
          { id: uid("wp0"), type: "rect", name: "Plate Frame", x: 0, y: 0, width: 200, height: 130, fill: "#f8fafc", stroke: "#475569", strokeWidth: 3, visible: true },
          { id: uid("wp1"), type: "ellipse", name: "Well A1", x: 20, y: 20, width: 24, height: 24, fill: "#56B4E9", visible: true },
          { id: uid("wp2"), type: "ellipse", name: "Well A2", x: 64, y: 20, width: 24, height: 24, fill: "#0072B2", visible: true },
          { id: uid("wp3"), type: "ellipse", name: "Well A3", x: 108, y: 20, width: 24, height: 24, fill: "#009E73", visible: true },
          { id: uid("wp4"), type: "ellipse", name: "Well A4", x: 152, y: 20, width: 24, height: 24, fill: "#E69F00", visible: true },
          { id: uid("wp5"), type: "ellipse", name: "Well B1", x: 20, y: 74, width: 24, height: 24, fill: "#CC79A7", visible: true },
          { id: uid("wp6"), type: "ellipse", name: "Well B2", x: 64, y: 74, width: 24, height: 24, fill: "#D55E00", visible: true },
          { id: uid("wp7"), type: "ellipse", name: "Well B3", x: 108, y: 74, width: 24, height: 24, fill: "#56B4E9", visible: true },
          { id: uid("wp8"), type: "ellipse", name: "Well B4", x: 152, y: 74, width: 24, height: 24, fill: "#009E73", visible: true },
        ],
      }),
    },

    // --- Pathways & Bio Shapes (from BioAlpha shape-library-data.ts) ---
    {
      id: "pathway_activate", name: "Activation Arrow →", category: "pathways", icon: "➡️", tags: ["signaling", "arrow", "activate"],
      build: (x, y) => ({ type: "path", name: "Activation Arrow", x, y, width: 180, height: 40, fill: "transparent", stroke: "#0f172a", strokeWidth: 4, pathData: "M 8 20 L 166 20 M 148 8 L 168 20 L 148 32" }),
    },
    {
      id: "pathway_inhibit", name: "Inhibition T-Bar ⊣", category: "pathways", icon: "⊣", tags: ["signaling", "block", "inhibit"],
      build: (x, y) => ({ type: "path", name: "Inhibition T-Bar", x, y, width: 180, height: 44, fill: "transparent", stroke: "#D55E00", strokeWidth: 4, pathData: "M 8 22 L 164 22 M 164 6 L 164 38" }),
    },
    {
      id: "phosphorylation", name: "Phosphorylation (P)", category: "pathways", icon: "℗", tags: ["kinase", "ptm", "phosphate"],
      build: (x, y) => ({
        type: "group", name: "Phosphorylation (P)", x, y, width: 56, height: 56,
        children: [
          { id: uid("ph1"), type: "ellipse", name: "Phosphate Circle", x: 0, y: 0, width: 56, height: 56, fill: "#F0E442", stroke: "#a16207", strokeWidth: 3, visible: true },
          { id: uid("ph2"), type: "text", name: "P", x: 0, y: 8, width: 56, height: 40, text: "P", fontFamily: "Inter", fontSize: 30, fontWeight: 800, fill: "#0f172a", textAlign: "center", visible: true },
        ],
      }),
    },
    {
      id: "block_arrow", name: "Block Arrow", category: "pathways", icon: "⇨", tags: ["flow", "process", "diagram"],
      build: (x, y) => ({ type: "path", name: "Block Arrow", x, y, width: 160, height: 70, fill: "#0072B2", stroke: "#0f172a", strokeWidth: 2, pathData: "M 0 21 L 96 21 L 96 0 L 160 35 L 96 70 L 96 49 L 0 49 Z", closed: true }),
    },
    {
      id: "double_arrow", name: "Equilibrium ⇌", category: "pathways", icon: "⇄", tags: ["reversible", "reaction", "binding"],
      build: (x, y) => ({ type: "path", name: "Equilibrium Arrow", x, y, width: 170, height: 48, fill: "transparent", stroke: "#0072B2", strokeWidth: 3.5, pathData: "M 12 16 L 158 16 M 142 6 L 158 16 M 158 32 L 12 32 M 28 42 L 12 32" }),
    },
  ];

  // Favorites persistence
  function getFavorites() {
    try {
      const raw = localStorage.getItem(FAV_STORAGE_KEY);
      return new Set(raw ? JSON.parse(raw) : []);
    } catch {
      return new Set();
    }
  }

  function toggleFavorite(iconId) {
    const favs = getFavorites();
    if (favs.has(iconId)) favs.delete(iconId);
    else favs.add(iconId);
    try {
      localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(Array.from(favs)));
    } catch {}
    return favs.has(iconId);
  }

  function searchIcons(query = "", category = "all") {
    const q = String(query || "").trim().toLowerCase();
    const favs = getFavorites();
    return BIO_ICONS.filter((ic) => {
      if (category === "favorites" && !favs.has(ic.id)) return false;
      if (category !== "all" && category !== "favorites" && ic.category !== category) return false;
      if (!q) return true;
      return ic.name.toLowerCase().includes(q) || ic.category.includes(q) || ic.tags.some((t) => t.includes(q));
    });
  }

  function insertIcon(scene, iconId) {
    const ic = BIO_ICONS.find((i) => i.id === iconId);
    if (!ic) return null;
    const ab = scene.viewport.artboard;
    const cx = Math.round(ab.width / 2 - 90 + (scene.nodes.length % 6) * 26);
    const cy = Math.round(ab.height / 2 - 80 + (scene.nodes.length % 6) * 22);
    return scene.addNode(ic.build(cx, cy));
  }

  // ---------------------------------------------------------------------------
  // 2. Colorblind Vision Simulation & CIE76 ΔE Conflict Detector (BioAlpha)
  //    Machado, Oliveira & Fernandes (2009) linear-RGB simulation matrices
  // ---------------------------------------------------------------------------
  const COLORBLIND_MATRICES = {
    protanopia: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
    deuteranopia: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
    tritanopia: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
    achromatopsia: [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722],
  };

  const COLORBLIND_FILTER_MATRIX = Object.fromEntries(
    Object.entries(COLORBLIND_MATRICES).map(([mode, m]) => [
      mode,
      `${m[0]} ${m[1]} ${m[2]} 0 0  ${m[3]} ${m[4]} ${m[5]} 0 0  ${m[6]} ${m[7]} ${m[8]} 0 0  0 0 0 1 0`,
    ])
  );

  function _srgbToLin(c) {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  }
  function _linToSrgb(v) {
    const c = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
    return Math.round(Math.min(1, Math.max(0, c)) * 255);
  }
  function _hexToRgb(hex) {
    const clean = String(hex || "#000000").replace("#", "");
    const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
    const num = parseInt(full, 16) || 0;
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  }
  function _rgbToHex(r, g, b) {
    return "#" + [r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("");
  }

  function simulateColorBlindness(hex, mode) {
    const m = COLORBLIND_MATRICES[mode];
    if (!m) return hex;
    const [r, g, b] = _hexToRgb(hex).map(_srgbToLin);
    return _rgbToHex(
      _linToSrgb(m[0] * r + m[1] * g + m[2] * b),
      _linToSrgb(m[3] * r + m[4] * g + m[5] * b),
      _linToSrgb(m[6] * r + m[7] * g + m[8] * b)
    );
  }

  function _hexToLab(hex) {
    const [r, g, b] = _hexToRgb(hex).map(_srgbToLin);
    const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
    const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
    const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
    const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
    const fx = f(x), fy = f(y), fz = f(z);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }

  function colorDistance(hexA, hexB) {
    const [l1, a1, b1] = _hexToLab(hexA);
    const [l2, a2, b2] = _hexToLab(hexB);
    return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
  }

  function detectColorConflicts(scene, mode = "deuteranopia") {
    const hexSet = new Set();
    const walk = (list) => {
      (list || []).forEach((n) => {
        if (!n.visible) return;
        if (n.fill && /^#[0-9a-f]{6}$/i.test(n.fill)) hexSet.add(n.fill.toLowerCase());
        if (n.stroke && /^#[0-9a-f]{6}$/i.test(n.stroke) && (n.strokeWidth || 0) > 0) hexSet.add(n.stroke.toLowerCase());
        if (n.children) walk(n.children);
      });
    };
    walk(scene.nodes);
    const colors = Array.from(hexSet);
    const conflicts = [];
    for (let i = 0; i < colors.length; i++) {
      for (let j = i + 1; j < colors.length; j++) {
        const origDist = colorDistance(colors[i], colors[j]);
        if (origDist < 12) continue;
        const simA = simulateColorBlindness(colors[i], mode);
        const simB = simulateColorBlindness(colors[j], mode);
        const simDist = colorDistance(simA, simB);
        if (simDist < 10) {
          conflicts.push({ colorA: colors[i], colorB: colors[j], deltaE: Math.round(simDist * 10) / 10, mode });
        }
      }
    }
    return conflicts;
  }

  // ---------------------------------------------------------------------------
  // 3. SVG Palette Recolor & Wireframe Outline Engine (AlphaVectorAI)
  // ---------------------------------------------------------------------------
  function _normHex(c) {
    if (!c) return null;
    const v = c.trim().toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(v)) return v;
    if (/^#[0-9a-f]{3}$/.test(v)) return "#" + [...v.slice(1)].map((d) => d + d).join("");
    return null;
  }

  function svgPalette(svgText) {
    const doc = new DOMParser().parseFromString(String(svgText || ""), "image/svg+xml");
    if (doc.querySelector("parsererror")) return [];
    const weights = new Map();
    doc.querySelectorAll("path, circle, ellipse, rect, polygon, text").forEach((el) => {
      const c = _normHex(el.getAttribute("fill")) || _normHex(el.getAttribute("stroke"));
      if (!c) return;
      const w = el.tagName.toLowerCase() === "path" ? (el.getAttribute("d") || "").length : 40;
      weights.set(c, (weights.get(c) || 0) + w);
    });
    return Array.from(weights.entries())
      .map(([color, weight]) => ({ color, weight }))
      .sort((a, b) => b.weight - a.weight);
  }

  function recolorSVG(svgText, colorMap) {
    if (!colorMap || !Object.keys(colorMap).length) return svgText;
    const doc = new DOMParser().parseFromString(String(svgText || ""), "image/svg+xml");
    if (doc.querySelector("parsererror")) return svgText;
    doc.querySelectorAll("path, circle, ellipse, rect, polygon, text").forEach((el) => {
      ["fill", "stroke"].forEach((attr) => {
        const c = _normHex(el.getAttribute(attr));
        if (c && c in colorMap) {
          const next = colorMap[c];
          if (next === null) el.setAttribute(attr, "none");
          else el.setAttribute(attr, next);
        }
      });
    });
    return new XMLSerializer().serializeToString(doc);
  }

  function outlineSVG(svgText, color = "#00e5ff", width = 1.2) {
    const doc = new DOMParser().parseFromString(String(svgText || ""), "image/svg+xml");
    if (doc.querySelector("parsererror")) return null;
    doc.querySelectorAll("path, circle, ellipse, rect, polygon, polyline, line, text").forEach((el) => {
      el.setAttribute("fill", "none");
      el.setAttribute("stroke", color);
      el.setAttribute("stroke-width", String(width));
      el.setAttribute("vector-effect", "non-scaling-stroke");
    });
    return new XMLSerializer().serializeToString(doc);
  }

  global.BioAssetLibrary = {
    BIO_CATEGORIES,
    BIO_ICONS,
    COLORBLIND_FILTER_MATRIX,
    getFavorites,
    toggleFavorite,
    searchIcons,
    insertIcon,
    simulateColorBlindness,
    colorDistance,
    detectColorConflicts,
    svgPalette,
    recolorSVG,
    outlineSVG,
  };
})(window);
