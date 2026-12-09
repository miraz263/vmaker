/**
 * M20 — Organ, Tissue and Anatomy Illustration Engine
 * Generates layered, editable anatomical organ diagrams and histological tissue
 * cross-sections (Heart, Brain, Lungs, Kidney, Liver, Columnar Epithelium,
 * Blood Vessel, Myelinated Motor Neuron) as grouped SceneGraphEngine vector nodes.
 */
(function (global) {
  "use strict";

  let _seq = 1;
  const uid = (p) => `${p}_${Date.now().toString(36)}_${_seq++}`;

  const ANATOMY_LIBRARY = [
    {
      id: "human_heart",
      name: "Human Heart (4-Chamber)",
      category: "organ",
      icon: "🫀",
      build: (x, y) => ({
        type: "group",
        name: "Human Heart (Layered)",
        x,
        y,
        width: 240,
        height: 270,
        children: [
          { id: uid("ht_vc"), type: "rect", name: "Superior Vena Cava", x: 56, y: 12, width: 30, height: 74, fill: "#3b82f6", stroke: "#1e3a8a", strokeWidth: 3, visible: true },
          { id: uid("ht_ao"), type: "path", name: "Aortic Arch", x: 78, y: 0, width: 100, height: 95, fill: "transparent", stroke: "#dc2626", strokeWidth: 20, pathData: "M 22 90 C 22 14, 86 14, 86 78", visible: true },
          { id: uid("ht_body"), type: "path", name: "Myocardium Wall", x: 24, y: 66, width: 196, height: 196, fill: "#fca5a5", stroke: "#b91c1c", strokeWidth: 5, pathData: "M 98 16 C 42 4, 8 56, 22 114 C 36 164, 86 190, 108 192 C 134 190, 182 152, 186 98 C 190 42, 146 8, 98 16 Z", closed: true, visible: true },
          { id: uid("ht_ra"), type: "ellipse", name: "Right Atrium", x: 52, y: 92, width: 58, height: 52, fill: "#93c5fd", stroke: "#1d4ed8", strokeWidth: 2.5, visible: true },
          { id: uid("ht_la"), type: "ellipse", name: "Left Atrium", x: 132, y: 90, width: 58, height: 52, fill: "#f87171", stroke: "#991b1b", strokeWidth: 2.5, visible: true },
          { id: uid("ht_rv"), type: "ellipse", name: "Right Ventricle", x: 64, y: 152, width: 56, height: 76, fill: "#60a5fa", stroke: "#1d4ed8", strokeWidth: 2.5, visible: true },
          { id: uid("ht_lv"), type: "ellipse", name: "Left Ventricle", x: 126, y: 150, width: 58, height: 82, fill: "#ef4444", stroke: "#991b1b", strokeWidth: 2.5, visible: true },
        ],
      }),
    },
    {
      id: "human_brain",
      name: "Human Brain (Lobes)",
      category: "organ",
      icon: "🧠",
      build: (x, y) => ({
        type: "group",
        name: "Human Brain (Lobes)",
        x,
        y,
        width: 280,
        height: 220,
        children: [
          { id: uid("br_stem"), type: "rect", name: "Brainstem", x: 132, y: 150, width: 34, height: 66, fill: "#e2e8f0", stroke: "#475569", strokeWidth: 3, visible: true },
          { id: uid("br_cb"), type: "ellipse", name: "Cerebellum", x: 162, y: 128, width: 88, height: 58, fill: "#CC79A7", stroke: "#86198f", strokeWidth: 3, visible: true },
          { id: uid("br_fr"), type: "ellipse", name: "Frontal Lobe", x: 16, y: 24, width: 128, height: 112, fill: "#56B4E9", stroke: "#0072B2", strokeWidth: 3.5, visible: true },
          { id: uid("br_pa"), type: "ellipse", name: "Parietal Lobe", x: 112, y: 12, width: 116, height: 96, fill: "#F0E442", stroke: "#a16207", strokeWidth: 3.5, visible: true },
          { id: uid("br_oc"), type: "ellipse", name: "Occipital Lobe", x: 186, y: 54, width: 82, height: 82, fill: "#009E73", stroke: "#065f46", strokeWidth: 3.5, visible: true },
          { id: uid("br_tm"), type: "ellipse", name: "Temporal Lobe", x: 76, y: 92, width: 126, height: 68, fill: "#E69F00", stroke: "#b45309", strokeWidth: 3.5, visible: true },
        ],
      }),
    },
    {
      id: "human_lungs",
      name: "Lungs & Bronchial Tree",
      category: "organ",
      icon: "🫁",
      build: (x, y) => ({
        type: "group",
        name: "Respiratory System",
        x,
        y,
        width: 280,
        height: 250,
        children: [
          { id: uid("lg_l"), type: "path", name: "Right Lung", x: 10, y: 56, width: 116, height: 184, fill: "#fecdd3", stroke: "#e11d48", strokeWidth: 4, pathData: "M 92 10 C 40 16, 8 92, 12 162 C 14 180, 96 184, 108 164 C 114 120, 110 42, 92 10 Z", closed: true, visible: true },
          { id: uid("lg_r"), type: "path", name: "Left Lung", x: 154, y: 56, width: 116, height: 184, fill: "#fecdd3", stroke: "#e11d48", strokeWidth: 4, pathData: "M 24 10 C 76 16, 108 92, 104 162 C 102 180, 20 184, 8 164 C 2 120, 6 42, 24 10 Z", closed: true, visible: true },
          { id: uid("lg_tr"), type: "path", name: "Trachea & Bronchi", x: 56, y: 8, width: 168, height: 150, fill: "transparent", stroke: "#0072B2", strokeWidth: 10, pathData: "M 84 4 L 84 88 M 84 84 L 24 134 M 84 84 L 144 134", visible: true },
        ],
      }),
    },
    {
      id: "human_kidney",
      name: "Kidney Cross-Section",
      category: "organ",
      icon: "🫘",
      build: (x, y) => ({
        type: "group",
        name: "Kidney Cross-Section",
        x,
        y,
        width: 210,
        height: 260,
        children: [
          { id: uid("kd_ur"), type: "path", name: "Ureter", x: 124, y: 120, width: 76, height: 136, fill: "transparent", stroke: "#E69F00", strokeWidth: 12, pathData: "M 10 10 C 48 24, 52 72, 52 132", visible: true },
          { id: uid("kd_ctx"), type: "path", name: "Renal Cortex", x: 12, y: 14, width: 156, height: 224, fill: "#fed7aa", stroke: "#9a3412", strokeWidth: 5, pathData: "M 108 12 C 36 8, 8 64, 10 116 C 12 172, 42 218, 108 214 C 148 210, 154 166, 128 144 C 110 128, 110 98, 128 82 C 154 60, 148 16, 108 12 Z", closed: true, visible: true },
          { id: uid("kd_p1"), type: "ellipse", name: "Renal Pyramid 1", x: 46, y: 52, width: 44, height: 34, fill: "#D55E00", visible: true },
          { id: uid("kd_p2"), type: "ellipse", name: "Renal Pyramid 2", x: 36, y: 108, width: 44, height: 34, fill: "#D55E00", visible: true },
          { id: uid("kd_p3"), type: "ellipse", name: "Renal Pyramid 3", x: 48, y: 162, width: 44, height: 34, fill: "#D55E00", visible: true },
          { id: uid("kd_pel"), type: "ellipse", name: "Renal Pelvis", x: 92, y: 96, width: 46, height: 56, fill: "#fef08a", stroke: "#ca8a04", strokeWidth: 2.5, visible: true },
        ],
      }),
    },
    {
      id: "human_liver",
      name: "Liver & Gallbladder",
      category: "organ",
      icon: "🤎",
      build: (x, y) => ({
        type: "group",
        name: "Liver & Gallbladder",
        x,
        y,
        width: 280,
        height: 180,
        children: [
          { id: uid("lv_gb"), type: "ellipse", name: "Gallbladder", x: 102, y: 112, width: 48, height: 32, fill: "#009E73", stroke: "#065f46", strokeWidth: 3, visible: true },
          { id: uid("lv_body"), type: "path", name: "Liver Lobes", x: 10, y: 12, width: 260, height: 148, fill: "#b45309", stroke: "#78350f", strokeWidth: 4, pathData: "M 18 118 C 6 54, 48 10, 128 14 C 194 18, 250 32, 254 56 C 258 82, 186 92, 134 114 C 82 136, 28 148, 18 118 Z", closed: true, visible: true },
        ],
      }),
    },
    {
      id: "epithelial_tissue",
      name: "Columnar Epithelium",
      category: "tissue",
      icon: "🧱",
      build: (x, y) => {
        const children = [
          { id: uid("ep_st"), type: "rect", name: "Connective Stroma", x: 0, y: 132, width: 320, height: 48, fill: "#fef3c7", stroke: "#d97706", strokeWidth: 2, visible: true },
          { id: uid("ep_bm"), type: "rect", name: "Basement Membrane", x: 0, y: 118, width: 320, height: 14, fill: "#CC79A7", stroke: "#86198f", strokeWidth: 2, visible: true },
        ];
        for (let i = 0; i < 6; i++) {
          const cx = 10 + i * 50;
          children.push(
            { id: uid("ep_c"), type: "rect", name: `Epithelial Cell ${i + 1}`, x: cx, y: 22, width: 48, height: 96, fill: "#dbeafe", stroke: "#0072B2", strokeWidth: 2.5, visible: true },
            { id: uid("ep_n"), type: "ellipse", name: `Nucleus ${i + 1}`, x: cx + 11, y: 74, width: 26, height: 32, fill: "#6d28d9", visible: true }
          );
        }
        return { type: "group", name: "Columnar Epithelium Tissue", x, y, width: 320, height: 180, children };
      },
    },
    {
      id: "blood_vessel",
      name: "Blood Vessel Cross-Section",
      category: "tissue",
      icon: "🩸",
      build: (x, y) => ({
        type: "group",
        name: "Blood Vessel (Artery)",
        x,
        y,
        width: 340,
        height: 150,
        children: [
          { id: uid("bv_out"), type: "rect", name: "Smooth Muscle Wall", x: 0, y: 0, width: 340, height: 150, fill: "#fca5a5", stroke: "#991b1b", strokeWidth: 4, visible: true },
          { id: uid("bv_end"), type: "rect", name: "Endothelial Lining", x: 0, y: 20, width: 340, height: 110, fill: "#fee2e2", stroke: "#dc2626", strokeWidth: 3, visible: true },
          { id: uid("bv_lum"), type: "rect", name: "Plasma Lumen", x: 0, y: 32, width: 340, height: 86, fill: "#fef2f2", visible: true },
          { id: uid("bv_rbc1"), type: "ellipse", name: "RBC 1", x: 40, y: 54, width: 36, height: 22, fill: "#dc2626", stroke: "#7f1d1d", strokeWidth: 2, visible: true },
          { id: uid("bv_rbc2"), type: "ellipse", name: "RBC 2", x: 124, y: 76, width: 36, height: 22, fill: "#dc2626", stroke: "#7f1d1d", strokeWidth: 2, visible: true },
          { id: uid("bv_wbc"), type: "ellipse", name: "Leukocyte (WBC)", x: 196, y: 48, width: 42, height: 42, fill: "#e0e7ff", stroke: "#4338ca", strokeWidth: 3, visible: true },
          { id: uid("bv_rbc3"), type: "ellipse", name: "RBC 3", x: 268, y: 62, width: 36, height: 22, fill: "#dc2626", stroke: "#7f1d1d", strokeWidth: 2, visible: true },
        ],
      }),
    },
    {
      id: "motor_neuron",
      name: "Myelinated Motor Neuron",
      category: "tissue",
      icon: "⚡",
      build: (x, y) => ({
        type: "group",
        name: "Myelinated Motor Neuron",
        x,
        y,
        width: 440,
        height: 140,
        children: [
          { id: uid("nr_ax"), type: "path", name: "Axon & Dendrites", x: 0, y: 0, width: 440, height: 140, fill: "transparent", stroke: "#0072B2", strokeWidth: 5, pathData: "M 14 26 L 62 66 M 8 70 L 58 70 M 18 114 L 64 76 M 94 70 L 386 70 M 386 70 L 428 40 M 386 70 L 432 70 M 386 70 L 428 100", visible: true },
          { id: uid("nr_soma"), type: "ellipse", name: "Cell Body (Soma)", x: 46, y: 36, width: 68, height: 68, fill: "#56B4E9", stroke: "#0072B2", strokeWidth: 3.5, visible: true },
          { id: uid("nr_nuc"), type: "ellipse", name: "Nucleus", x: 68, y: 58, width: 24, height: 24, fill: "#1e3a8a", visible: true },
          { id: uid("nr_my1"), type: "rect", name: "Myelin Sheath 1", x: 132, y: 54, width: 58, height: 32, fill: "#F0E442", stroke: "#a16207", strokeWidth: 2.5, visible: true },
          { id: uid("nr_my2"), type: "rect", name: "Myelin Sheath 2", x: 204, y: 54, width: 58, height: 32, fill: "#F0E442", stroke: "#a16207", strokeWidth: 2.5, visible: true },
          { id: uid("nr_my3"), type: "rect", name: "Myelin Sheath 3", x: 276, y: 54, width: 58, height: 32, fill: "#F0E442", stroke: "#a16207", strokeWidth: 2.5, visible: true },
        ],
      }),
    },
  ];

  function insertAnatomy(scene, itemId) {
    const item = ANATOMY_LIBRARY.find((a) => a.id === itemId);
    if (!item) return null;
    const ab = scene.viewport.artboard;
    const cx = Math.round(ab.width / 2 - 140 + (scene.nodes.length % 5) * 24);
    const cy = Math.round(ab.height / 2 - 110 + (scene.nodes.length % 5) * 20);
    return scene.addNode(item.build(cx, cy));
  }

  global.OrganAnatomyEngine = {
    ANATOMY_LIBRARY,
    insertAnatomy,
  };
})(window);
