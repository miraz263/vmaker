import { create } from "zustand";

export interface SceneCharacter {
  type: string;
  x: number;
  y?: number;
  scale?: number;
  facing?: 1 | -1;
  action: string;
  emotion?: "neutral" | "happy" | "sad" | "scared" | "surprised";
  pathEndX?: number;
  pathEndY?: number;
  style?: { shirtColor?: string; skinTone?: string; hairColor?: string; accessory?: string };
}

export interface StudioScene {
  id: string;
  title: string;
  dialogue: string;
  duration: number;
  biome: string;
  transition: "fade" | "slide_left" | "wipe_right" | "zoom_in" | "none";
  chars: SceneCharacter[];
  props: Array<{ emoji: string; x: number; y: number; scale: number; rotation?: number }>;
  texts: Array<{ text: string; x: number; y: number; fontSize: number; color: string }>;
}

interface StudioState {
  title: string;
  scenes: StudioScene[];
  currentSceneIdx: number;
  playheadSec: number;
  zoom: number;
  voiceVolume: number;
  bgmVolume: number;
  sfxVolume: number;
  history: StudioScene[][];
  future: StudioScene[][];
  setPlayhead: (sec: number) => void;
  setZoom: (z: number) => void;
  commitScenes: (next: StudioScene[]) => void;
  undo: () => void;
  redo: () => void;
}

export const useStudioStore = create<StudioState>((set, get) => ({
  title: "নতুন বাংলা কার্টুন",
  scenes: [],
  currentSceneIdx: 0,
  playheadSec: 0,
  zoom: 1,
  voiceVolume: 1.0,
  bgmVolume: 0.25,
  sfxVolume: 0.85,
  history: [],
  future: [],
  setPlayhead: (sec) => set({ playheadSec: Math.max(0, sec) }),
  setZoom: (z) => set({ zoom: Math.min(4, Math.max(0.5, z)) }),
  commitScenes: (next) =>
    set((s) => ({
      history: [...s.history.slice(-49), s.scenes],
      future: [],
      scenes: next,
    })),
  undo: () => {
    const { history, scenes, future } = get();
    if (!history.length) return;
    const prev = history[history.length - 1];
    set({ scenes: prev, history: history.slice(0, -1), future: [scenes, ...future] });
  },
  redo: () => {
    const { history, scenes, future } = get();
    if (!future.length) return;
    const next = future[0];
    set({ scenes: next, history: [...history, scenes], future: future.slice(1) });
  },
}));
