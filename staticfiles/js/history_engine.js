/**
 * M14 — Undo, Redo and History Engine
 * Deterministic 100-step command/snapshot history manager with coalescing,
 * structural deduplication, Undo (Ctrl+Z), Redo (Ctrl+Y / Ctrl+Shift+Z),
 * and direct jumpTo(index) timeline restoration for SceneGraphEngine.
 */
(function (global) {
  "use strict";

  class HistoryEngine {
    constructor(scene, options = {}) {
      this.scene = scene;
      this.maxSteps = Math.max(10, Number(options.maxSteps) || 100);
      this.coalesceMs = Math.max(0, Number(options.coalesceMs !== undefined ? options.coalesceMs : 350));
      this.onChange = typeof options.onChange === "function" ? options.onChange : () => {};

      this.entries = [];
      this.cursor = -1;
      this._isRestoring = false;
      this._lastRecordTime = 0;

      // Capture initial baseline state
      this.record("Initial State", true);
      this._bindShortcuts();
    }

    _snapshot() {
      return JSON.stringify({
        nodes: this.scene.nodes,
        selectedIds: Array.from(this.scene.selectedIds),
      });
    }

    canUndo() {
      return this.cursor > 0;
    }

    canRedo() {
      return this.cursor >= 0 && this.cursor < this.entries.length - 1;
    }

    getEntries() {
      return this.entries.map((e, idx) => ({
        index: idx,
        label: e.label,
        time: e.time,
        active: idx === this.cursor,
        future: idx > this.cursor,
      }));
    }

    record(label = "Edit", force = false) {
      if (this._isRestoring) return false;
      const snap = this._snapshot();
      const now = Date.now();

      // Skip identical consecutive snapshots
      if (!force && this.cursor >= 0 && this.entries[this.cursor] && this.entries[this.cursor].snapshot === snap) {
        return false;
      }

      // Discard redo branch if we are in the middle of history
      if (this.cursor < this.entries.length - 1) {
        this.entries = this.entries.slice(0, this.cursor + 1);
      }

      const timeStr = new Date(now).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

      // Coalesce rapid micro-edits with the same label (e.g., dragging sliders or nodes)
      if (
        !force &&
        this.cursor > 0 &&
        this.entries[this.cursor] &&
        this.entries[this.cursor].label === label &&
        now - this._lastRecordTime <= this.coalesceMs
      ) {
        this.entries[this.cursor].snapshot = snap;
        this.entries[this.cursor].time = timeStr;
        this._lastRecordTime = now;
        this.onChange(this);
        return true;
      }

      this.entries.push({ label, time: timeStr, snapshot: snap });
      if (this.entries.length > this.maxSteps) {
        this.entries.shift();
      }
      this.cursor = this.entries.length - 1;
      this._lastRecordTime = now;
      this.onChange(this);
      return true;
    }

    _applyEntry(index) {
      if (index < 0 || index >= this.entries.length) return false;
      this._isRestoring = true;
      try {
        const parsed = JSON.parse(this.entries[index].snapshot);
        this.scene.nodes = Array.isArray(parsed.nodes) ? parsed.nodes : [];
        this.scene.selectedIds = new Set(Array.isArray(parsed.selectedIds) ? parsed.selectedIds : []);
        this.cursor = index;
        this.scene._notify();
      } finally {
        this._isRestoring = false;
      }
      this.onChange(this);
      return true;
    }

    undo() {
      if (!this.canUndo()) return false;
      return this._applyEntry(this.cursor - 1);
    }

    redo() {
      if (!this.canRedo()) return false;
      return this._applyEntry(this.cursor + 1);
    }

    jumpTo(index) {
      const idx = Number(index);
      if (Number.isNaN(idx) || idx < 0 || idx >= this.entries.length) return false;
      return this._applyEntry(idx);
    }

    clear(label = "Reset History") {
      this.entries = [];
      this.cursor = -1;
      this.record(label, true);
    }

    _bindShortcuts() {
      window.addEventListener("keydown", (e) => {
        if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
        const mod = e.ctrlKey || e.metaKey;
        if (!mod) return;
        const k = e.key.toLowerCase();
        if (k === "z" && !e.shiftKey) {
          e.preventDefault();
          this.undo();
        } else if (k === "y" || (k === "z" && e.shiftKey)) {
          e.preventDefault();
          this.redo();
        }
      });
    }
  }

  global.HistoryEngine = HistoryEngine;
})(window);
