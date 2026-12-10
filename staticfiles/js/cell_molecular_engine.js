/**
 * M19 — Cell and Molecular Illustration Engine
 * Procedural biological vector builders for Phospholipid Bilayers (membranes),
 * sequence-aware DNA/RNA Helices (A-T/G-C base pairs), BioAlpha-style 2D Protein
 * Secondary-Structure Topology Diagrams (α-Helix, β-Sheet, Coil), and complete
 * multi-organelle Eukaryotic Cell Cross-Sections.
 */
(function (global) {
  "use strict";

  let _seq = 1;
  const uid = (p) => `${p}_${Date.now().toString(36)}_${_seq++}`;

  const BASE_COLORS = {
    A: "#0072B2", // Adenine (Okabe-Ito Blue)
    T: "#E69F00", // Thymine (Orange)
    U: "#E69F00", // Uracil (Orange)
    G: "#009E73", // Guanine (Bluish Green)
    C: "#CC79A7", // Cytosine (Reddish Purple)
  };

  const COMPLEMENT = { A: "T", T: "A", G: "C", C: "G", U: "A" };

  // Secondary structure presets (H = alpha-helix, E = beta-sheet, C = coil)
  const PROTEIN_PRESETS = {
    gfp: {
      name: "GFP β-Barrel (238 aa)",
      chain: "Chain A",
      ss: "CCEEEEEECCEEEEEECCCHHHHHHCCEEEEEECCEEEEEECCEEEEEECCEEEEEECC",
    },
    insulin: {
      name: "Human Insulin (Chain A)",
      chain: "Chain A",
      ss: "CCHHHHHHHHCCCCCHHHHHHHHHCC",
    },
    hemoglobin: {
      name: "Hemoglobin α-Subunit",
      chain: "Chain α",
      ss: "CCCHHHHHHHHHHCCHHHHHHHHHHHCCCHHHHHHHHCCCHHHHHHHHHHCCC",
    },
    kinase: {
      name: "Protein Kinase Domain",
      chain: "Chain K",
      ss: "CCEEEECCEEEECCCHHHHHHHHHCCEEEECCEEEECCCHHHHHHHHHHHCCCHHHHHHCCC",
    },
  };

  /**
   * Build a Phospholipid Bilayer membrane segment with optional embedded transmembrane channel.
   */
  function buildLipidBilayer(x, y, options = {}) {
    const count = Math.max(6, Math.min(32, Number(options.count) || 16));
    const headR = Number(options.headRadius) || 10;
    const spacing = headR * 2.2;
    const tailLen = Number(options.tailLength) || 26;
    const withChannel = options.withChannel !== false;
    const headColor = options.headColor || "#0072B2";
    const tailColor = options.tailColor || "#64748b";

    const totalW = Math.round(count * spacing + 16);
    const totalH = Math.round(headR * 4 + tailLen * 2 + 12);
    const children = [];
    const midIdx = Math.floor(count / 2);

    const tailPaths = [];
    for (let i = 0; i < count; i++) {
      if (withChannel && (i === midIdx || i === midIdx - 1)) continue;
      const cx = Math.round(12 + i * spacing + headR);
      const topY = headR + 4;
      const botY = totalH - headR - 4;

      // Top polar head
      children.push({
        id: uid("lh_t"),
        type: "ellipse",
        name: `Top Head ${i + 1}`,
        x: cx - headR,
        y: topY - headR,
        width: headR * 2,
        height: headR * 2,
        fill: headColor,
        stroke: "#0f172a",
        strokeWidth: 1.5,
        visible: true,
      });
      // Bottom polar head
      children.push({
        id: uid("lh_b"),
        type: "ellipse",
        name: `Bottom Head ${i + 1}`,
        x: cx - headR,
        y: botY - headR,
        width: headR * 2,
        height: headR * 2,
        fill: headColor,
        stroke: "#0f172a",
        strokeWidth: 1.5,
        visible: true,
      });

      // Twin hydrophobic tails (top & bottom)
      tailPaths.push(
        `M ${cx - 3} ${topY + headR} Q ${cx - 6} ${topY + headR + tailLen * 0.5} ${cx - 3} ${topY + headR + tailLen}`,
        `M ${cx + 3} ${topY + headR} Q ${cx + 6} ${topY + headR + tailLen * 0.5} ${cx + 3} ${topY + headR + tailLen}`,
        `M ${cx - 3} ${botY - headR} Q ${cx - 6} ${botY - headR - tailLen * 0.5} ${cx - 3} ${botY - headR - tailLen}`,
        `M ${cx + 3} ${botY - headR} Q ${cx + 6} ${botY - headR - tailLen * 0.5} ${cx + 3} ${botY - headR - tailLen}`
      );
    }

    // Put tails behind heads
    children.unshift({
      id: uid("ltails"),
      type: "path",
      name: "Hydrophobic Tails",
      x: 0,
      y: 0,
      width: totalW,
      height: totalH,
      fill: "transparent",
      stroke: tailColor,
      strokeWidth: 2,
      pathData: tailPaths.join(" "),
      visible: true,
    });

    if (withChannel) {
      const chX = Math.round(12 + (midIdx - 1) * spacing);
      children.push(
        {
          id: uid("ch_l"),
          type: "rect",
          name: "Channel Subunit L",
          x: chX + 2,
          y: -8,
          width: Math.round(spacing * 0.85),
          height: totalH + 16,
          fill: "#009E73",
          stroke: "#065f46",
          strokeWidth: 2.5,
          visible: true,
        },
        {
          id: uid("ch_r"),
          type: "rect",
          name: "Channel Subunit R",
          x: Math.round(chX + spacing * 1.15),
          y: -8,
          width: Math.round(spacing * 0.85),
          height: totalH + 16,
          fill: "#009E73",
          stroke: "#065f46",
          strokeWidth: 2.5,
          visible: true,
        }
      );
    }

    return {
      type: "group",
      name: withChannel ? "Lipid Bilayer + Channel" : "Phospholipid Bilayer",
      x,
      y,
      width: totalW,
      height: totalH,
      children,
    };
  }

  /**
   * Build a sequence-aware DNA Double Helix with A-T / G-C color-coded base-pair rungs.
   */
  function buildNucleicAcidHelix(x, y, options = {}) {
    const rawSeq = String(options.sequence || "ATGGCCATTGTA").toUpperCase().replace(/[^ATGCU]/g, "") || "ATGGCCATTGTA";
    const seq = rawSeq.slice(0, 24);
    const width = Math.max(260, seq.length * 30);
    const height = 110;
    const midY = height / 2;
    const amp = 34;

    const strand1Pts = [];
    const strand2Pts = [];
    const children = [];

    for (let i = 0; i < seq.length; i++) {
      const t = (i / Math.max(1, seq.length - 1)) * Math.PI * 3;
      const px = Math.round(16 + (i / Math.max(1, seq.length - 1)) * (width - 32));
      const y1 = Math.round(midY + Math.sin(t) * amp);
      const y2 = Math.round(midY - Math.sin(t) * amp);
      strand1Pts.push(`${i === 0 ? "M" : "L"} ${px} ${y1}`);
      strand2Pts.push(`${i === 0 ? "M" : "L"} ${px} ${y2}`);

      const base = seq[i];
      const comp = COMPLEMENT[base] || "T";
      const midRungY = Math.round((y1 + y2) / 2);

      // Base-pair half rungs
      children.push({
        id: uid("bp_a"),
        type: "path",
        name: `Base ${base}`,
        x: 0,
        y: 0,
        width,
        height,
        fill: "transparent",
        stroke: BASE_COLORS[base] || "#0072B2",
        strokeWidth: 4,
        pathData: `M ${px} ${y1} L ${px} ${midRungY}`,
        visible: true,
      });
      children.push({
        id: uid("bp_b"),
        type: "path",
        name: `Base ${comp}`,
        x: 0,
        y: 0,
        width,
        height,
        fill: "transparent",
        stroke: BASE_COLORS[comp] || "#E69F00",
        strokeWidth: 4,
        pathData: `M ${px} ${midRungY} L ${px} ${y2}`,
        visible: true,
      });
    }

    // Sugar-phosphate backbones on top
    children.push(
      {
        id: uid("bb1"),
        type: "path",
        name: "Backbone 5'→3'",
        x: 0,
        y: 0,
        width,
        height,
        fill: "transparent",
        stroke: "#0f172a",
        strokeWidth: 5,
        pathData: strand1Pts.join(" "),
        visible: true,
      },
      {
        id: uid("bb2"),
        type: "path",
        name: "Backbone 3'→5'",
        x: 0,
        y: 0,
        width,
        height,
        fill: "transparent",
        stroke: "#334155",
        strokeWidth: 5,
        pathData: strand2Pts.join(" "),
        visible: true,
      }
    );

    return {
      type: "group",
      name: `DNA Helix (${seq.slice(0, 8)}...)`,
      x,
      y,
      width,
      height,
      children,
    };
  }

  /**
   * Parse secondary structure string (H=helix, E=sheet, C=coil) into contiguous runs (BioAlpha).
   */
  function parseSecondaryStructure(ssString) {
    const s = String(ssString || "CCCHHHHHCCCEEEECCC").toUpperCase();
    const runs = [];
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      const kind = ch === "H" ? "helix" : (ch === "E" ? "sheet" : "coil");
      const last = runs[runs.length - 1];
      if (last && last.kind === kind) last.length += 1;
      else runs.push({ kind, start: i + 1, length: 1 });
    }
    return runs;
  }

  /**
   * Build a 2D Protein Secondary-Structure Topology Diagram (adapted from BioAlpha topology-svg.ts).
   */
  function buildProteinTopology(x, y, presetKey = "gfp") {
    const preset = PROTEIN_PRESETS[presetKey] || PROTEIN_PRESETS.gfp;
    const runs = parseSecondaryStructure(preset.ss);
    const totalLen = Math.max(1, preset.ss.length);
    const width = 620;
    const height = 128;
    const leftM = 74;
    const plotW = width - leftM - 24;
    const resW = plotW / totalLen;
    const centerY = 62;

    const children = [
      { id: uid("pt_bg"), type: "rect", name: "Diagram Frame", x: 0, y: 0, width, height, fill: "#ffffff", stroke: "#cbd5e1", strokeWidth: 2, visible: true },
      { id: uid("pt_title"), type: "text", name: "Protein Title", x: 14, y: 8, width: width - 28, height: 26, text: preset.name, fontFamily: "Inter", fontSize: 16, fontWeight: 700, fill: "#0f172a", visible: true },
      { id: uid("pt_chain"), type: "text", name: "Chain Label", x: 12, y: centerY - 10, width: 58, height: 22, text: preset.chain, fontFamily: "Inter", fontSize: 13, fontWeight: 700, fill: "#334155", visible: true },
      { id: uid("pt_coil"), type: "path", name: "Coil Baseline", x: 0, y: 0, width, height, fill: "transparent", stroke: "#94a3b8", strokeWidth: 3, pathData: `M ${leftM} ${centerY} L ${leftM + plotW} ${centerY}`, visible: true },
    ];

    let offset = 0;
    runs.forEach((run) => {
      const rx = Math.round(leftM + offset * resW);
      const rw = Math.max(8, Math.round(run.length * resW));
      if (run.kind === "helix") {
        children.push({
          id: uid("pt_h"),
          type: "rect",
          name: `α-Helix (${run.start})`,
          x: rx,
          y: centerY - 12,
          width: rw,
          height: 24,
          fill: "#dc2626",
          stroke: "#991b1b",
          strokeWidth: 1.5,
          visible: true,
        });
      } else if (run.kind === "sheet") {
        const headW = Math.min(12, Math.round(rw * 0.4));
        const bodyW = Math.max(0, rw - headW);
        children.push({
          id: uid("pt_e"),
          type: "path",
          name: `β-Sheet (${run.start})`,
          x: rx,
          y: centerY - 14,
          width: rw,
          height: 28,
          fill: "#ca8a04",
          stroke: "#854d0e",
          strokeWidth: 1.5,
          pathData: `M 0 6 L ${bodyW} 6 L ${bodyW} 0 L ${rw} 14 L ${bodyW} 28 L ${bodyW} 22 L 0 22 Z`,
          closed: true,
          visible: true,
        });
      }
      offset += run.length;
    });

    // Legend row
    children.push(
      { id: uid("lg_h"), type: "rect", name: "Legend Helix", x: leftM, y: height - 24, width: 16, height: 10, fill: "#dc2626", visible: true },
      { id: uid("lg_ht"), type: "text", name: "Helix Label", x: leftM + 20, y: height - 29, width: 70, height: 20, text: "α-Helix", fontFamily: "Inter", fontSize: 12, fontWeight: 600, fill: "#334155", visible: true },
      { id: uid("lg_e"), type: "rect", name: "Legend Sheet", x: leftM + 100, y: height - 24, width: 16, height: 10, fill: "#ca8a04", visible: true },
      { id: uid("lg_et"), type: "text", name: "Sheet Label", x: leftM + 120, y: height - 29, width: 70, height: 20, text: "β-Sheet", fontFamily: "Inter", fontSize: 12, fontWeight: 600, fill: "#334155", visible: true },
      { id: uid("lg_c"), type: "rect", name: "Legend Coil", x: leftM + 200, y: height - 21, width: 16, height: 4, fill: "#94a3b8", visible: true },
      { id: uid("lg_ct"), type: "text", name: "Coil Label", x: leftM + 220, y: height - 29, width: 60, height: 20, text: "Coil", fontFamily: "Inter", fontSize: 12, fontWeight: 600, fill: "#334155", visible: true }
    );

    return {
      type: "group",
      name: `Topology: ${preset.name}`,
      x,
      y,
      width,
      height,
      children,
    };
  }

  /**
   * Build a complete multi-organelle Eukaryotic Cell Cross-Section assembly.
   */
  function buildCellCrossSection(x, y) {
    return {
      type: "group",
      name: "Eukaryotic Cell Cross-Section",
      x,
      y,
      width: 420,
      height: 360,
      children: [
        { id: uid("cs_mem"), type: "ellipse", name: "Plasma Membrane", x: 0, y: 0, width: 420, height: 360, fill: "#eff6ff", stroke: "#0072B2", strokeWidth: 7, visible: true },
        { id: uid("cs_er"), type: "path", name: "Rough ER", x: 96, y: 74, width: 180, height: 160, fill: "transparent", stroke: "#56B4E9", strokeWidth: 7, pathData: "M 20 80 C 10 20, 140 10, 150 65 C 160 120, 40 140, 26 95", visible: true },
        { id: uid("cs_nuc"), type: "ellipse", name: "Nucleus", x: 130, y: 100, width: 120, height: 112, fill: "#f5d0fe", stroke: "#CC79A7", strokeWidth: 5, visible: true },
        { id: uid("cs_ncl"), type: "ellipse", name: "Nucleolus", x: 170, y: 136, width: 38, height: 38, fill: "#86198f", visible: true },
        { id: uid("cs_m1"), type: "ellipse", name: "Mitochondrion 1", x: 278, y: 82, width: 92, height: 48, fill: "#fed7aa", stroke: "#D55E00", strokeWidth: 3.5, visible: true },
        { id: uid("cs_m2"), type: "ellipse", name: "Mitochondrion 2", x: 64, y: 242, width: 92, height: 48, fill: "#fed7aa", stroke: "#D55E00", strokeWidth: 3.5, visible: true },
        { id: uid("cs_golgi"), type: "path", name: "Golgi Stack", x: 248, y: 215, width: 110, height: 70, fill: "transparent", stroke: "#E69F00", strokeWidth: 6, pathData: "M 10 15 C 45 5, 75 5, 100 15 M 6 35 C 45 25, 75 25, 104 35 M 14 55 C 45 45, 75 45, 96 55", visible: true },
        { id: uid("cs_ves1"), type: "ellipse", name: "Secretory Vesicle 1", x: 356, y: 200, width: 22, height: 22, fill: "#009E73", visible: true },
        { id: uid("cs_ves2"), type: "ellipse", name: "Secretory Vesicle 2", x: 332, y: 282, width: 18, height: 18, fill: "#009E73", visible: true },
      ],
    };
  }

  global.CellMolecularEngine = {
    BASE_COLORS,
    PROTEIN_PRESETS,
    parseSecondaryStructure,
    buildLipidBilayer,
    buildNucleicAcidHelix,
    buildProteinTopology,
    buildCellCrossSection,
  };
})(window);
