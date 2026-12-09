/**
 * M25 — Character Creation Engine (Modular Vector Puppet Builder)
 * Generates rig-ready, multi-part hierarchical vector puppets (Head, Hair,
 * Eyes, Expression/Viseme Mouth, Torso/Outfit, Left/Right Arms, Left/Right Legs,
 * Accessories) with deterministic bone/pivot metadata for M26–M28 animation & rigging,
 * plus 1-click export to SVG & 2D Asset Library (/api/assets/2d/).
 */
(function (global) {
  "use strict";

  let _seq = 1;
  const uid = (p) => `${p}_${Date.now().toString(36)}_${_seq++}`;

  const SKIN_TONES = [
    { id: "fair", label: "Fair", hex: "#fde2c4", stroke: "#d4a373" },
    { id: "warm", label: "Warm South Asian", hex: "#e6b083", stroke: "#a87046" },
    { id: "olive", label: "Olive Tan", hex: "#c88d5c", stroke: "#8c5930" },
    { id: "deep", label: "Deep Brown", hex: "#8d5524", stroke: "#5c3412" },
  ];

  const HAIR_STYLES = [
    { id: "short_modern", label: "Short Modern" },
    { id: "long_wave", label: "Long Wavy" },
    { id: "bob_cut", label: "Bob Cut" },
    { id: "spiky_kid", label: "Spiky Cartoon" },
    { id: "hijab", label: "Hijab / Scarf" },
    { id: "bald", label: "None / Bald" },
  ];

  const OUTFIT_STYLES = [
    { id: "casual_tee", label: "Casual T-Shirt", defaultColor: "#3b82f6" },
    { id: "lab_coat", label: "Scientist Lab Coat", defaultColor: "#f8fafc" },
    { id: "panjabi", label: "Traditional Panjabi", defaultColor: "#10b981" },
    { id: "saree_kurti", label: "Traditional Kurti", defaultColor: "#ec4899" },
    { id: "business_suit", label: "Business Suit", defaultColor: "#1e293b" },
    { id: "hoodie", label: "Creator Hoodie", defaultColor: "#8b5cf6" },
  ];

  const EXPRESSIONS = [
    { id: "happy", label: "😊 Happy Smile" },
    { id: "neutral", label: "😐 Neutral" },
    { id: "surprised", label: "😮 Surprised" },
    { id: "talking", label: "🗣️ Talking (Open)" },
    { id: "determined", label: "😤 Determined" },
  ];

  const ACCESSORIES = [
    { id: "none", label: "None" },
    { id: "glasses", label: "👓 Glasses" },
    { id: "cap", label: "🧢 Cap" },
    { id: "stethoscope", label: "🩺 Stethoscope" },
    { id: "backpack", label: "🎒 Backpack" },
  ];

  const PUPPET_PRESETS = {
    raju_student: { name: "Raju (Student)", skin: "warm", hair: "short_modern", hairColor: "#1e293b", outfit: "casual_tee", outfitColor: "#3b82f6", pantsColor: "#1e3a8a", expression: "happy", accessory: "backpack" },
    meena_hero: { name: "Meena (Story Hero)", skin: "warm", hair: "long_wave", hairColor: "#111827", outfit: "saree_kurti", outfitColor: "#ec4899", pantsColor: "#831843", expression: "happy", accessory: "none" },
    dr_ayesha: { name: "Dr. Ayesha (Scientist)", skin: "olive", hair: "hijab", hairColor: "#0072B2", outfit: "lab_coat", outfitColor: "#f8fafc", pantsColor: "#334155", expression: "happy", accessory: "stethoscope" },
    prof_karim: { name: "Prof. Karim (Educator)", skin: "olive", hair: "short_modern", hairColor: "#475569", outfit: "business_suit", outfitColor: "#1e293b", pantsColor: "#0f172a", expression: "talking", accessory: "glasses" },
    titu_kid: { name: "Titu (Cartoon Kid)", skin: "fair", hair: "spiky_kid", hairColor: "#451a03", outfit: "hoodie", outfitColor: "#8b5cf6", pantsColor: "#312e81", expression: "surprised", accessory: "cap" },
  };

  function _mouthPath(expression) {
    if (expression === "happy") return "M 92 106 Q 110 122 128 106";
    if (expression === "surprised") return "M 103 108 A 7 9 0 1 0 117 108 A 7 9 0 1 0 103 108";
    if (expression === "talking") return "M 94 106 Q 110 124 126 106 Z";
    if (expression === "determined") return "M 94 112 Q 110 106 126 112";
    return "M 96 110 L 124 110";
  }

  /**
   * Build a modular, rig-ready hierarchical Vector Puppet group node for SceneGraphEngine.
   */
  function buildVectorPuppet(x, y, spec = {}) {
    const skinObj = SKIN_TONES.find((s) => s.id === spec.skin) || SKIN_TONES[1];
    const hairStyle = spec.hair || "short_modern";
    const hairColor = spec.hairColor || "#1e293b";
    const outfitStyle = spec.outfit || "casual_tee";
    const outfitColor = spec.outfitColor || "#3b82f6";
    const pantsColor = spec.pantsColor || "#1e3a8a";
    const expression = spec.expression || "happy";
    const accessory = spec.accessory || "none";
    const name = spec.name || "Modular Puppet";

    const children = [];

    // 1. Optional Backpack behind body
    if (accessory === "backpack") {
      children.push({
        id: uid("p_bp"), type: "rect", name: "Accessory: Backpack",
        x: 54, y: 146, width: 112, height: 100, fill: "#f59e0b", stroke: "#b45309", strokeWidth: 3, visible: true,
      });
    }

    // 2. Long Hair Back Layer
    if (hairStyle === "long_wave" || hairStyle === "hijab") {
      children.push({
        id: uid("p_hb"), type: "ellipse", name: "Hair/Scarf Back",
        x: 50, y: 24, width: 120, height: 132, fill: hairColor, stroke: "#0f172a", strokeWidth: 3, visible: true,
      });
    }

    // 3. Legs & Shoes (Rigged Left/Right Leg limbs)
    children.push(
      { id: uid("p_lleg"), type: "rect", name: "Left Leg", x: 78, y: 252, width: 26, height: 96, fill: pantsColor, stroke: "#0f172a", strokeWidth: 3, visible: true },
      { id: uid("p_rleg"), type: "rect", name: "Right Leg", x: 116, y: 252, width: 26, height: 96, fill: pantsColor, stroke: "#0f172a", strokeWidth: 3, visible: true },
      { id: uid("p_lshoe"), type: "ellipse", name: "Left Shoe", x: 70, y: 340, width: 38, height: 18, fill: "#0f172a", visible: true },
      { id: uid("p_rshoe"), type: "ellipse", name: "Right Shoe", x: 112, y: 340, width: 38, height: 18, fill: "#0f172a", visible: true }
    );

    // 4. Arms & Hands (Rigged Left/Right Arm limbs)
    children.push(
      { id: uid("p_larm"), type: "rect", name: "Left Arm", x: 42, y: 150, width: 24, height: 88, fill: outfitColor, stroke: "#0f172a", strokeWidth: 3, rotation: 10, visible: true },
      { id: uid("p_rarm"), type: "rect", name: "Right Arm", x: 154, y: 150, width: 24, height: 88, fill: outfitColor, stroke: "#0f172a", strokeWidth: 3, rotation: -10, visible: true },
      { id: uid("p_lhand"), type: "ellipse", name: "Left Hand", x: 38, y: 232, width: 24, height: 24, fill: skinObj.hex, stroke: skinObj.stroke, strokeWidth: 2, visible: true },
      { id: uid("p_rhand"), type: "ellipse", name: "Right Hand", x: 158, y: 232, width: 24, height: 24, fill: skinObj.hex, stroke: skinObj.stroke, strokeWidth: 2, visible: true }
    );

    // 5. Torso / Outfit
    const torsoH = (outfitStyle === "panjabi" || outfitStyle === "lab_coat" || outfitStyle === "saree_kurti") ? 132 : 110;
    children.push({
      id: uid("p_torso"), type: "rect", name: `Torso (${outfitStyle})`,
      x: 66, y: 146, width: 88, height: torsoH, fill: outfitColor, stroke: "#0f172a", strokeWidth: 3, visible: true,
    });
    if (outfitStyle === "business_suit") {
      children.push({ id: uid("p_tie"), type: "path", name: "Tie", x: 102, y: 150, width: 16, height: 64, fill: "#ef4444", stroke: "#991b1b", strokeWidth: 1.5, pathData: "M 8 0 L 14 14 L 8 60 L 2 14 Z", closed: true, visible: true });
    }
    if (accessory === "stethoscope") {
      children.push({ id: uid("p_steth"), type: "path", name: "Accessory: Stethoscope", x: 76, y: 144, width: 68, height: 56, fill: "transparent", stroke: "#334155", strokeWidth: 4, pathData: "M 10 4 C 10 46, 58 46, 58 4 M 34 36 L 34 52", visible: true });
    }

    // 6. Neck & Head
    children.push(
      { id: uid("p_neck"), type: "rect", name: "Neck", x: 98, y: 126, width: 24, height: 24, fill: skinObj.hex, stroke: skinObj.stroke, strokeWidth: 2, visible: true },
      { id: uid("p_head"), type: "ellipse", name: "Head", x: 64, y: 36, width: 92, height: 98, fill: skinObj.hex, stroke: skinObj.stroke, strokeWidth: 3, visible: true }
    );

    // 7. Eyes, Brows & Expression Mouth
    children.push(
      { id: uid("p_leye"), type: "ellipse", name: "Left Eye", x: 86, y: 74, width: 12, height: 14, fill: "#0f172a", visible: true },
      { id: uid("p_reye"), type: "ellipse", name: "Right Eye", x: 122, y: 74, width: 12, height: 14, fill: "#0f172a", visible: true },
      { id: uid("p_mouth"), type: "path", name: `Mouth (${expression})`, x: 0, y: 0, width: 220, height: 140, fill: expression === "talking" ? "#ef4444" : "transparent", stroke: "#0f172a", strokeWidth: 3.5, pathData: _mouthPath(expression), visible: true }
    );

    // 8. Front Hair Styles
    if (hairStyle === "short_modern") {
      children.push({ id: uid("p_hf"), type: "path", name: "Hair: Short Modern", x: 60, y: 24, width: 100, height: 48, fill: hairColor, stroke: "#0f172a", strokeWidth: 2.5, pathData: "M 6 42 C 12 4, 88 4, 94 42 C 74 26, 26 26, 6 42 Z", closed: true, visible: true });
    } else if (hairStyle === "spiky_kid") {
      children.push({ id: uid("p_hf"), type: "path", name: "Hair: Spiky", x: 58, y: 14, width: 104, height: 54, fill: hairColor, stroke: "#0f172a", strokeWidth: 2.5, pathData: "M 8 46 L 18 12 L 36 30 L 52 4 L 68 30 L 86 12 L 96 46 Z", closed: true, visible: true });
    } else if (hairStyle === "bob_cut") {
      children.push({ id: uid("p_hf"), type: "path", name: "Hair: Bob", x: 56, y: 24, width: 108, height: 74, fill: hairColor, stroke: "#0f172a", strokeWidth: 2.5, pathData: "M 6 70 C 4 8, 104 8, 102 70 L 92 70 C 90 28, 18 28, 16 70 Z", closed: true, visible: true });
    }

    // 9. Head Accessories (Glasses / Cap)
    if (accessory === "glasses") {
      children.push(
        { id: uid("p_gl1"), type: "rect", name: "Left Lens", x: 78, y: 68, width: 28, height: 22, fill: "rgba(186,230,253,0.35)", stroke: "#0f172a", strokeWidth: 3, visible: true },
        { id: uid("p_gl2"), type: "rect", name: "Right Lens", x: 114, y: 68, width: 28, height: 22, fill: "rgba(186,230,253,0.35)", stroke: "#0f172a", strokeWidth: 3, visible: true }
      );
    } else if (accessory === "cap") {
      children.push(
        { id: uid("p_cap"), type: "path", name: "Accessory: Cap", x: 58, y: 18, width: 120, height: 42, fill: "#ef4444", stroke: "#991b1b", strokeWidth: 2.5, pathData: "M 10 34 C 16 4, 88 4, 94 34 L 116 34 L 116 40 L 6 40 Z", closed: true, visible: true }
      );
    }

    return {
      type: "group",
      name,
      x,
      y,
      width: 220,
      height: 365,
      puppetRig: {
        schema: "vmaker-puppet-v1",
        pivots: {
          root: { x: 110, y: 252 },
          neck: { x: 110, y: 134 },
          leftShoulder: { x: 64, y: 154 },
          rightShoulder: { x: 156, y: 154 },
          leftHip: { x: 90, y: 252 },
          rightHip: { x: 130, y: 252 },
        },
        spec: { skin: skinObj.id, hair: hairStyle, hairColor, outfit: outfitStyle, outfitColor, pantsColor, expression, accessory },
      },
      children,
    };
  }

  /**
   * Export a built puppet directly to the user's 2D Asset Library (/api/assets/2d/) as SVG.
   */
  async function savePuppetToAssetLibrary(scene, puppetNode) {
    const svg = global.VectorGraphicsEngine.exportDocumentToSVG(scene);
    const blob = new Blob([svg], { type: "image/svg+xml" });
    const fd = new FormData();
    fd.append("name", (puppetNode && puppetNode.name) || "Modular Puppet");
    fd.append("kind", "character");
    fd.append("image", blob, `${((puppetNode && puppetNode.name) || "puppet").replace(/[^a-zA-Z0-9_-]+/g, "_")}.svg`);
    const res = await fetch("/api/assets/2d/", { method: "POST", body: fd });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to save puppet to Asset Library");
    return data;
  }

  const CUSTOM_PRESETS_KEY = "vmaker_custom_puppets_v1";

  /**
   * M26 — Non-destructively update an existing puppet node in place (preserving id, x, y, rotation, opacity).
   */
  function updatePuppetInPlace(scene, puppetNode, patch = {}) {
    if (!puppetNode || !puppetNode.puppetRig) return null;
    const mergedSpec = { ...(puppetNode.puppetRig.spec || {}), ...patch, name: patch.name || puppetNode.name };
    const rebuilt = buildVectorPuppet(puppetNode.x, puppetNode.y, mergedSpec);
    puppetNode.name = rebuilt.name;
    puppetNode.children = rebuilt.children;
    puppetNode.puppetRig = rebuilt.puppetRig;
    scene._notify();
    return puppetNode;
  }

  /**
   * M26 — Generate a randomized character customization spec.
   */
  function randomizeSpec() {
    const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
    const hairPalette = ["#111827", "#1e293b", "#451a03", "#78350f", "#475569", "#0072B2"];
    const outfitPalette = ["#3b82f6", "#10b981", "#ec4899", "#8b5cf6", "#f59e0b", "#ef4444", "#0f172a"];
    const pantsPalette = ["#1e3a8a", "#0f172a", "#334155", "#312e81", "#3f3f46"];
    return {
      skin: pick(SKIN_TONES).id,
      hair: pick(HAIR_STYLES).id,
      hairColor: pick(hairPalette),
      outfit: pick(OUTFIT_STYLES).id,
      outfitColor: pick(outfitPalette),
      pantsColor: pick(pantsPalette),
      expression: pick(EXPRESSIONS).id,
      accessory: pick(ACCESSORIES).id,
    };
  }

  function loadCustomPresets() {
    try {
      const raw = localStorage.getItem(CUSTOM_PRESETS_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  function saveCustomPreset(name, spec) {
    const clean = String(name || "").trim() || `Character ${Date.now().toString(36).slice(-3)}`;
    const list = loadCustomPresets().filter((p) => p.name !== clean);
    list.unshift({ name: clean, spec: { ...spec }, savedAt: new Date().toISOString() });
    const trimmed = list.slice(0, 20);
    try {
      localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(trimmed));
    } catch {}
    return trimmed;
  }

  global.CharacterPuppetEngine = {
    SKIN_TONES,
    HAIR_STYLES,
    OUTFIT_STYLES,
    EXPRESSIONS,
    ACCESSORIES,
    PUPPET_PRESETS,
    buildVectorPuppet,
    updatePuppetInPlace,
    randomizeSpec,
    loadCustomPresets,
    saveCustomPreset,
    savePuppetToAssetLibrary,
  };
})(window);
