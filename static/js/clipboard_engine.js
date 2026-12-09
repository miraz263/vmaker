/**
 * M15 — Clipboard and Object Duplication Engine
 * Cross-scene / cross-studio shared clipboard (localStorage + in-memory),
 * supporting Copy (Ctrl+C), Cut (Ctrl+X), Paste (Ctrl+V), Paste-in-Place (Ctrl+Shift+V),
 * Duplicate (Ctrl+D), recursive group ID regeneration, and cascading paste offsets.
 */
(function (global) {
  "use strict";

  const STORAGE_KEY = "vmaker_platform_clipboard_v1";
  let _memClipboard = null;
  let _idCounter = 1;

  function _freshId(type) {
    return `${type || "node"}_cp_${Date.now().toString(36)}_${_idCounter++}`;
  }

  function _rekeyNode(node) {
    const copy = JSON.parse(JSON.stringify(node));
    copy.id = _freshId(copy.type);
    copy.locked = false;
    if (copy.type === "group" && Array.isArray(copy.children)) {
      copy.children = copy.children.map(_rekeyNode);
    }
    return copy;
  }

  class ClipboardEngine {
    constructor(scene, options = {}) {
      this.scene = scene;
      this.sourceStudio = options.sourceStudio || "graphic_design";
      this.onAction = typeof options.onAction === "function" ? options.onAction : () => {};
      this.onStatus = typeof options.onStatus === "function" ? options.onStatus : () => {};
      this._pasteCount = 0;

      this._bindShortcuts();
    }

    _writePayload(nodes) {
      const payload = {
        format: "vmaker/nodes-v1",
        source: this.sourceStudio,
        copiedAt: new Date().toISOString(),
        nodes: JSON.parse(JSON.stringify(nodes)),
      };
      _memClipboard = payload;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      } catch {}
      this._pasteCount = 0;
      return payload;
    }

    _readPayload() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.format === "vmaker/nodes-v1" && Array.isArray(parsed.nodes)) {
            return parsed;
          }
        }
      } catch {}
      return _memClipboard;
    }

    hasData() {
      const p = this._readPayload();
      return Boolean(p && Array.isArray(p.nodes) && p.nodes.length > 0);
    }

    copy() {
      const sel = this.scene.getSelectedNodes();
      if (!sel.length) {
        this.onStatus("Select one or more layers to copy.", true);
        return 0;
      }
      this._writePayload(sel);
      this.onStatus(`📋 Copied ${sel.length} layer(s) to cross-studio clipboard.`, false);
      return sel.length;
    }

    cut() {
      const sel = this.scene.getSelectedNodes().filter((n) => !n.locked);
      if (!sel.length) {
        this.onStatus("Select unlocked layer(s) to cut.", true);
        return 0;
      }
      this._writePayload(sel);
      this.onAction("Cut Layers");
      this.scene.removeNodes(sel.map((n) => n.id));
      this.onStatus(`✂️ Cut ${sel.length} layer(s) to clipboard.`, false);
      return sel.length;
    }

    paste(stepOffset = 24) {
      const payload = this._readPayload();
      if (!payload || !Array.isArray(payload.nodes) || !payload.nodes.length) {
        this.onStatus("Clipboard is empty.", true);
        return [];
      }
      this._pasteCount += 1;
      const delta = stepOffset > 0 ? stepOffset * this._pasteCount : 0;
      this.onAction(delta === 0 ? "Paste In Place" : "Paste Layers");
      const created = [];
      payload.nodes.forEach((orig) => {
        const clone = _rekeyNode(orig);
        clone.x = Math.round((Number(clone.x) || 0) + delta);
        clone.y = Math.round((Number(clone.y) || 0) + delta);
        clone.name = clone.name.endsWith(" Copy") ? clone.name : `${clone.name} Copy`;
        this.scene.nodes.push(clone);
        created.push(clone);
      });
      this.scene.selectedIds = new Set(created.map((n) => n.id));
      this.scene._notify();
      this.onStatus(`✅ Pasted ${created.length} layer(s).`, false);
      return created;
    }

    pasteInPlace() {
      return this.paste(0);
    }

    duplicate(offset = 24) {
      const sel = this.scene.getSelectedNodes();
      if (!sel.length) {
        this.onStatus("Select one or more layers to duplicate.", true);
        return [];
      }
      this.onAction("Duplicate Layers");
      const created = [];
      sel.forEach((orig) => {
        const clone = _rekeyNode(orig);
        clone.x = Math.round((Number(clone.x) || 0) + offset);
        clone.y = Math.round((Number(clone.y) || 0) + offset);
        clone.name = `${orig.name} Copy`;
        this.scene.nodes.push(clone);
        created.push(clone);
      });
      this.scene.selectedIds = new Set(created.map((n) => n.id));
      this.scene._notify();
      this.onStatus(`✅ Duplicated ${created.length} layer(s).`, false);
      return created;
    }

    _bindShortcuts() {
      window.addEventListener("keydown", (e) => {
        if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
        const mod = e.ctrlKey || e.metaKey;
        if (!mod) return;
        const k = e.key.toLowerCase();
        if (k === "c") {
          e.preventDefault();
          this.copy();
        } else if (k === "x") {
          e.preventDefault();
          this.cut();
        } else if (k === "v") {
          e.preventDefault();
          if (e.shiftKey) this.pasteInPlace();
          else this.paste(24);
        } else if (k === "d") {
          e.preventDefault();
          this.duplicate(24);
        }
      });
    }
  }

  ClipboardEngine.STORAGE_KEY = STORAGE_KEY;
  ClipboardEngine._rekeyNode = _rekeyNode;
  global.ClipboardEngine = ClipboardEngine;
})(window);
