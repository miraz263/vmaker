/**
 * M22 — Scientific Labels and Annotations Engine
 * Adapted from BioAlpha's unicode-script.ts.
 * Provides Unicode subscript/superscript conversion, inline LaTeX-lite scientific
 * formula formatting (H_2O -> H₂O, Ca^{2+} -> Ca²⁺, \alpha -> α), leader callout
 * annotations, statistical significance brackets (***, **, *, ns), and custom scale bars.
 */
(function (global) {
  "use strict";

  let _seq = 1;
  const uid = (p) => `${p}_${Date.now().toString(36)}_${_seq++}`;

  const SUPER = {
    "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹",
    "+": "⁺", "-": "⁻", "−": "⁻", "=": "⁼", "(": "⁽", ")": "⁾",
    a: "ᵃ", b: "ᵇ", c: "ᶜ", d: "ᵈ", e: "ᵉ", f: "ᶠ", g: "ᵍ", h: "ʰ", i: "ⁱ", j: "ʲ", k: "ᵏ", l: "ˡ", m: "ᵐ",
    n: "ⁿ", o: "ᵒ", p: "ᵖ", r: "ʳ", s: "ˢ", t: "ᵗ", u: "ᵘ", v: "ᵛ", w: "ʷ", x: "ˣ", y: "ʸ", z: "ᶻ",
  };

  const SUB = {
    "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉",
    "+": "₊", "-": "₋", "−": "₋", "=": "₌", "(": "₍", ")": "₎",
    a: "ₐ", e: "ₑ", h: "ₕ", i: "ᵢ", j: "ⱼ", k: "ₖ", l: "ₗ", m: "ₘ", n: "ₙ", o: "ₒ", p: "ₚ", r: "ᵣ",
    s: "ₛ", t: "ₜ", u: "ᵤ", v: "ᵥ", x: "ₓ",
  };

  const LATEX_SYMBOLS = {
    "\\alpha": "α", "\\beta": "β", "\\gamma": "γ", "\\delta": "δ", "\\Delta": "Δ",
    "\\mu": "µ", "\\lambda": "λ", "\\sigma": "σ", "\\Sigma": "Σ", "\\pi": "π", "\\omega": "ω", "\\Omega": "Ω",
    "\\pm": "±", "\\times": "×", "\\leq": "≤", "\\geq": "≥", "\\neq": "≠", "\\approx": "≈",
    "\\rightarrow": "→", "\\leftarrow": "←", "\\rightleftharpoons": "⇌", "\\degree": "°", "\\infty": "∞",
  };

  const SCIENTIFIC_SYMBOLS = ["α", "β", "γ", "Δ", "µ", "λ", "±", "×", "≤", "≥", "→", "⇌", "°", "²", "³", "₂", "⁺", "⁻"];

  function toScript(text, kind) {
    const map = kind === "super" ? SUPER : (kind === "sub" ? SUB : null);
    if (!map) return String(text || "");
    return Array.from(String(text || "")).map((ch) => map[ch] || ch).join("");
  }

  /**
   * Format LaTeX-lite scientific & chemical expressions into crisp Unicode text:
   * e.g., "H_2O + CO_2 \\rightleftharpoons H_2CO_3" -> "H₂O + CO₂ ⇌ H₂CO₃"
   *       "Ca^{2+} (10^{-3} M)" -> "Ca²⁺ (10⁻³ M)"
   */
  function formatScientificFormula(expr) {
    let out = String(expr || "");
    Object.entries(LATEX_SYMBOLS).forEach(([cmd, sym]) => {
      out = out.split(cmd).join(sym);
    });
    // Braced superscripts/subscripts first: ^{...} and _{...}
    out = out.replace(/\^\{([^}]+)\}/g, (_, inner) => toScript(inner, "super"));
    out = out.replace(/_\{([^}]+)\}/g, (_, inner) => toScript(inner, "sub"));
    // Single-character superscripts/subscripts: ^2, _2
    out = out.replace(/\^([0-9a-zA-Z+\-])/g, (_, ch) => toScript(ch, "super"));
    out = out.replace(/_([0-9a-zA-Z+\-])/g, (_, ch) => toScript(ch, "sub"));
    return out;
  }

  /**
   * Insert a publication-grade leader callout annotation (pointer dot + elbow line + label).
   */
  function addCalloutAnnotation(scene, rawLabel = "Nucleus (DNA)", x, y) {
    const formatted = formatScientificFormula(rawLabel);
    const ab = scene.viewport.artboard;
    const ox = x !== undefined ? x : Math.round(ab.width / 2 - 140 + (scene.nodes.length % 5) * 24);
    const oy = y !== undefined ? y : Math.round(ab.height / 2 - 60 + (scene.nodes.length % 5) * 20);
    return scene.addNode({
      type: "group",
      name: `Callout: ${formatted.slice(0, 24)}`,
      x: ox,
      y: oy,
      width: 280,
      height: 76,
      children: [
        { id: uid("co_dot"), type: "ellipse", name: "Anchor Dot", x: 0, y: 58, width: 12, height: 12, fill: "#0f172a", visible: true },
        { id: uid("co_line"), type: "path", name: "Leader Line", x: 6, y: 20, width: 84, height: 48, fill: "transparent", stroke: "#0f172a", strokeWidth: 2.5, pathData: "M 0 44 L 34 6 L 80 6", visible: true },
        { id: uid("co_txt"), type: "text", name: "Callout Label", x: 92, y: 8, width: 186, height: 40, text: formatted, fontFamily: "Inter", fontSize: 22, fontWeight: 700, fill: "#0f172a", textAlign: "left", visible: true },
      ],
    });
  }

  /**
   * Insert a formatted scientific formula text layer (chemical equation / math expression).
   */
  function addFormulaLabel(scene, rawExpr = "H_2O + CO_2 \\rightleftharpoons H_2CO_3") {
    const formatted = formatScientificFormula(rawExpr);
    const ab = scene.viewport.artboard;
    return scene.addNode({
      type: "text",
      name: `Formula: ${formatted.slice(0, 24)}`,
      x: Math.round(ab.width / 2 - 220),
      y: Math.round(ab.height / 2 - 30 + (scene.nodes.length % 5) * 24),
      width: 460,
      height: 64,
      text: formatted,
      fontFamily: "Inter",
      fontSize: 30,
      fontWeight: 600,
      fill: "#0f172a",
      textAlign: "center",
    });
  }

  /**
   * Insert a journal-style statistical significance bracket (*** / ** / * / ns).
   */
  function addSignificanceBracket(scene, pLabel = "*** (p < 0.001)", width = 180) {
    const ab = scene.viewport.artboard;
    return scene.addNode({
      type: "group",
      name: `Stat Bracket (${pLabel})`,
      x: Math.round(ab.width / 2 - width / 2),
      y: Math.round(ab.height / 2 - 40),
      width,
      height: 54,
      children: [
        { id: uid("sb_ln"), type: "path", name: "Bracket Line", x: 0, y: 28, width, height: 24, fill: "transparent", stroke: "#0f172a", strokeWidth: 2.5, pathData: `M 4 22 L 4 4 L ${width - 4} 4 L ${width - 4} 22`, visible: true },
        { id: uid("sb_tx"), type: "text", name: "Significance Label", x: 0, y: 0, width, height: 28, text: pLabel, fontFamily: "Inter", fontSize: 18, fontWeight: 700, fill: "#0f172a", textAlign: "center", visible: true },
      ],
    });
  }

  function addCustomScaleBar(scene, value = 50, unit = "µm", barWidth = 140) {
    const ab = scene.viewport.artboard;
    const label = `${value} ${unit}`;
    return scene.addNode({
      type: "group",
      name: `Scale Bar (${label})`,
      x: Math.max(40, Math.round(ab.width - barWidth - 70)),
      y: Math.max(40, Math.round(ab.height - 90)),
      width: barWidth,
      height: 52,
      children: [
        { id: uid("sc_b"), type: "rect", name: "Scale Bar", x: 0, y: 0, width: barWidth, height: 10, fill: "#0f172a", visible: true },
        { id: uid("sc_t"), type: "text", name: "Scale Unit", x: 0, y: 14, width: barWidth, height: 34, text: label, fontFamily: "Inter", fontSize: 22, fontWeight: 700, fill: "#0f172a", textAlign: "center", visible: true },
      ],
    });
  }

  global.ScientificAnnotationsEngine = {
    SCIENTIFIC_SYMBOLS,
    toScript,
    formatScientificFormula,
    addCalloutAnnotation,
    addFormulaLabel,
    addSignificanceBracket,
    addCustomScaleBar,
  };
})(window);
