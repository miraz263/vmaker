/* ============================================================
   VMAKER 3D CHARACTER UNIVERSE (16 CHARACTERS)
   - 8 Real Animated Skeletal .GLB Models (Humans, Animals, Birds, Robot)
   - 8 Glossy 3D Pixar-Style Storybook Characters (Tortoise, Hare, Tiger,
     Fox, King, Princess, Village Boy, Village Girl)
============================================================ */
(function (global) {
  "use strict";

  const CHARACTER_CATALOG_3D = [
    // Real Skeletal .GLB Humans (Exact Verified Scales)
    { id: "michelle", label: "👧 3D Human Girl (Michelle)", category: "Human", kind: "glb", url: "/static/models/Michelle.glb", fixedScale: 1.55, rotOffset: 0 },
    { id: "soldier",  label: "🧑 3D Human Walk/Run (Soldier)", category: "Human", kind: "glb", url: "/static/models/Soldier.glb", fixedScale: 1.45, rotOffset: Math.PI },
    { id: "xbot",     label: "🏃 3D Action Hero (Xbot)", category: "Human", kind: "glb", url: "/static/models/Xbot.glb", fixedScale: 1.6, rotOffset: 0 },
    // Real Skeletal .GLB Animals & Birds
    { id: "horse",    label: "🐴 3D Galloping Horse", category: "Animal", kind: "glb", url: "/static/models/Horse.glb", fixedScale: 0.013, rotOffset: 0 },
    { id: "parrot",   label: "🦜 3D Flying Parrot (পাখি)", category: "Bird", kind: "glb", url: "/static/models/Parrot.glb", fixedScale: 0.022, hoverY: 2.3, rotOffset: 0 },
    { id: "flamingo", label: "🦩 3D Flying Flamingo", category: "Bird", kind: "glb", url: "/static/models/Flamingo.glb", fixedScale: 0.018, hoverY: 2.4, rotOffset: 0 },
    { id: "stork",    label: "🕊️ 3D Flying Stork (বক)", category: "Bird", kind: "glb", url: "/static/models/Stork.glb", fixedScale: 0.012, hoverY: 2.5, rotOffset: 0 },
    { id: "robot",    label: "🤖 3D Expressive Robot", category: "Cartoon", kind: "glb", url: "/static/models/RobotExpressive.glb", fixedScale: 0.62, rotOffset: 0 },
    // Glossy 3D Bangla Storybook Animals & Royals
    { id: "tortoise", label: "🐢 3D কচ্ছপ (Tortoise)", category: "Animal", kind: "procedural" },
    { id: "hare",     label: "🐇 3D খরগোশ (Hare)", category: "Animal", kind: "procedural" },
    { id: "tiger",    label: "🐯 3D বাঘ মামা (Bengal Tiger)", category: "Animal", kind: "procedural" },
    { id: "fox",      label: "🦊 3D চতুর শিয়াল (Fox)", category: "Animal", kind: "procedural" },
    { id: "king",     label: "👑 3D রাজা (Royal King)", category: "Royal", kind: "procedural" },
    { id: "princess", label: "👸 3D রাজকন্যা (Princess)", category: "Royal", kind: "procedural" },
    { id: "boy",      label: "👦 3D ছোট খোকা (Village Boy)", category: "Kid", kind: "procedural" },
    { id: "girl",     label: "👧 3D ছোট খুকি (Village Girl)", category: "Kid", kind: "procedural" },
  ];

  function createProcedural3DChar(THREE, charId) {
    const root = new THREE.Group();
    const parts = { root, charId, limbs: [], ears: [], tail: null, head: null, mouth: null };

    const mkMat = (color, rough = 0.3, metal = 0.05) =>
      new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });

    const addEyesAndMouth = (parent, zPos, eyeY = 0.08, eyeSpread = 0.16) => {
      const ewMat = mkMat(0xffffff, 0.1);
      const epMat = mkMat(0x0f172a, 0.1);
      [-eyeSpread, eyeSpread].forEach((ex) => {
        const w = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 16), ewMat);
        w.position.set(ex, eyeY, zPos);
        const p = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 16), epMat);
        p.position.set(ex, eyeY, zPos + 0.07);
        parent.add(w, p);
      });
      const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.095, 16, 16), mkMat(0xbe123c, 0.3));
      mouth.scale.set(1.2, 0.45, 0.55);
      mouth.position.set(0, eyeY - 0.22, zPos + 0.03);
      parent.add(mouth);
      parts.mouth = mouth;
    };

    if (charId === "tortoise") {
      const shell = new THREE.Mesh(
        new THREE.SphereGeometry(0.85, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.55),
        mkMat(0x15803d, 0.25)
      );
      shell.scale.set(1.0, 0.85, 1.25);
      shell.position.y = 0.48;
      shell.castShadow = true;
      root.add(shell);

      const belly = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.72, 0.18, 24), mkMat(0xfde047, 0.4));
      belly.scale.set(1, 1, 1.2);
      belly.position.y = 0.44;
      root.add(belly);

      const skin = mkMat(0x4ade80, 0.35);
      [[-0.5, 0.55], [0.5, 0.55], [-0.5, -0.55], [0.5, -0.55]].forEach(([lx, lz]) => {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.5, 14), skin);
        leg.position.set(lx, 0.25, lz);
        leg.castShadow = true;
        root.add(leg);
        parts.limbs.push(leg);
      });

      const head = new THREE.Group();
      head.position.set(0, 0.65, 1.05);
      const skull = new THREE.Mesh(new THREE.SphereGeometry(0.36, 20, 20), skin);
      skull.castShadow = true;
      head.add(skull);
      addEyesAndMouth(head, 0.28, 0.07, 0.14);
      root.add(head);
      parts.head = head;
      return parts;
    }

    if (charId === "hare") {
      const fur = mkMat(0xf8fafc, 0.32);
      const pink = mkMat(0xf472b6, 0.35);
      const vest = mkMat(0x0ea5e9, 0.28);

      const body = new THREE.Mesh(new THREE.SphereGeometry(0.55, 22, 22), vest);
      body.scale.set(0.95, 1.2, 0.88);
      body.position.y = 1.05; body.castShadow = true;
      root.add(body);

      const tail = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 16), fur);
      tail.position.set(0, 0.78, -0.55);
      root.add(tail);
      parts.tail = tail;

      const head = new THREE.Group();
      head.position.set(0, 1.9, 0.05);
      const skull = new THREE.Mesh(new THREE.SphereGeometry(0.45, 22, 22), fur);
      skull.castShadow = true;
      head.add(skull);
      [-0.18, 0.18].forEach((ex) => {
        const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.85, 14), fur);
        ear.position.set(ex, 0.65, 0);
        ear.castShadow = true;
        head.add(ear);
        parts.ears.push(ear);
      });
      const nose = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 12), pink);
      nose.position.set(0, -0.02, 0.44);
      head.add(nose);
      addEyesAndMouth(head, 0.36, 0.1, 0.16);
      root.add(head);
      parts.head = head;

      [[-0.25, 0.38], [0.25, 0.38]].forEach(([lx, ly]) => {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.18, 0.65, 14), fur);
        leg.position.set(lx, ly, 0);
        leg.castShadow = true;
        root.add(leg);
        parts.limbs.push(leg);
      });
      return parts;
    }

    if (charId === "tiger" || charId === "fox") {
      const isTiger = charId === "tiger";
      const mainMat = mkMat(isTiger ? 0xf97316 : 0xea580c, 0.35);
      const darkMat = mkMat(0x1e293b, 0.4);
      const whiteMat = mkMat(0xfff7ed, 0.35);

      const body = new THREE.Mesh(new THREE.SphereGeometry(0.62, 22, 22), mainMat);
      body.scale.set(0.9, 0.82, 1.45);
      body.position.y = 0.85; body.castShadow = true;
      root.add(body);

      const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 1.05, 12), mainMat);
      tail.position.set(0, 0.95, -1.05);
      tail.rotation.x = -0.7;
      root.add(tail);
      parts.tail = tail;

      [[-0.36, 0.52], [0.36, 0.52], [-0.36, -0.52], [0.36, -0.52]].forEach(([lx, lz]) => {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.14, 0.72, 12), isTiger ? mainMat : darkMat);
        leg.position.set(lx, 0.36, lz);
        leg.castShadow = true;
        root.add(leg);
        parts.limbs.push(leg);
      });

      const head = new THREE.Group();
      head.position.set(0, 1.25, 0.88);
      const skull = new THREE.Mesh(new THREE.SphereGeometry(0.44, 22, 22), mainMat);
      skull.castShadow = true;
      head.add(skull);

      const snout = new THREE.Mesh(
        isTiger ? new THREE.SphereGeometry(0.24, 16, 16) : new THREE.ConeGeometry(0.24, 0.55, 16),
        isTiger ? whiteMat : mainMat
      );
      snout.position.set(0, -0.1, 0.42);
      if (!isTiger) snout.rotation.x = Math.PI / 2;
      head.add(snout);

      [-0.28, 0.28].forEach((ex) => {
        const ear = new THREE.Mesh(
          isTiger ? new THREE.SphereGeometry(0.14, 14, 14) : new THREE.ConeGeometry(0.15, 0.38, 12),
          mainMat
        );
        ear.position.set(ex, 0.38, 0);
        head.add(ear);
      });
      addEyesAndMouth(head, 0.36, 0.08, 0.16);
      root.add(head);
      parts.head = head;
      return parts;
    }

    // Humanoid Storybook Characters: king, princess, boy, girl
    const outfitMap = {
      king: 0xb91c1c,
      princess: 0xec4899,
      boy: 0x10b981,
      girl: 0xf43f5e,
    };
    const bodyMat = mkMat(outfitMap[charId] || 0x8b5cf6, 0.28);
    const skinMat = mkMat(0xfdba74, 0.35);
    const hairMat = mkMat(charId === "king" ? 0x334155 : 0x1e293b, 0.4);
    const goldMat = mkMat(0xfacc15, 0.2, 0.55);

    const torso = new THREE.Mesh(
      charId === "princess" || charId === "girl"
        ? new THREE.ConeGeometry(0.62, 1.25, 22)
        : new THREE.CylinderGeometry(0.42, 0.5, 1.1, 20),
      bodyMat
    );
    torso.position.y = 1.15; torso.castShadow = true;
    root.add(torso);

    const head = new THREE.Group();
    head.position.set(0, 2.08, 0);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.46, 22, 22), skinMat);
    skull.castShadow = true;
    head.add(skull);

    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.48, 22, 22, 0, Math.PI * 2, 0, Math.PI * 0.56), hairMat);
    hair.position.y = 0.04;
    head.add(hair);

    if (charId === "king" || charId === "princess") {
      const crown = new THREE.Mesh(
        new THREE.CylinderGeometry(charId === "king" ? 0.34 : 0.26, 0.28, 0.28, 8),
        goldMat
      );
      crown.position.y = 0.52;
      head.add(crown);
    }
    if (charId === "girl" || charId === "princess") {
      [-0.44, 0.44].forEach((bx) => {
        const bun = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 14), hairMat);
        bun.position.set(bx, 0.22, -0.05);
        head.add(bun);
      });
    }
    addEyesAndMouth(head, 0.38, 0.06, 0.16);
    root.add(head);
    parts.head = head;

    // Arms & Legs
    const leftArm = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.1, 0.65, 14), skinMat);
    leftArm.position.set(-0.62, 1.32, 0); leftArm.castShadow = true;
    const rightArm = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.1, 0.65, 14), skinMat);
    rightArm.position.set(0.62, 1.32, 0); rightArm.castShadow = true;
    const leftLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.13, 0.7, 14), mkMat(0x1d4ed8, 0.4));
    leftLeg.position.set(-0.22, 0.38, 0); leftLeg.castShadow = true;
    const rightLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.13, 0.7, 14), mkMat(0x1d4ed8, 0.4));
    rightLeg.position.set(0.22, 0.38, 0); rightLeg.castShadow = true;
    root.add(leftArm, rightArm, leftLeg, rightLeg);
    parts.limbs.push(leftLeg, rightLeg, leftArm, rightArm);

    return parts;
  }

  function detect3DCharactersFromBangla(text) {
    const t = String(text || "").toLowerCase();
    const found = [];
    const rules = [
      ["tortoise", ["কচ্ছপ", "tortoise"]],
      ["hare", ["খরগোশ", "hare", "rabbit"]],
      ["tiger", ["বাঘ", "tiger"]],
      ["fox", ["শিয়াল", "শিয়াল", "fox"]],
      ["horse", ["ঘোড়া", "ঘোড়া", "horse"]],
      ["parrot", ["পাখি", "টিয়া", "কাক", "parrot", "bird", "crow"]],
      ["stork", ["বক", "হাঁস", "stork"]],
      ["king", ["রাজা", "বাদশা", "king"]],
      ["princess", ["রানি", "রাজকন্যা", "princess", "queen"]],
      ["michelle", ["খুকি", "মেয়ে", "মেয়ে", "বালিকা", "girl", "dance", "নাচ"]],
      ["boy", ["খোকা", "ছেলে", "বালক", "কৃষক", "boy"]],
      ["robot", ["রোবট", "robot"]],
    ];
    for (let i = 0; i < rules.length; i++) {
      const [id, kws] = rules[i];
      if (kws.some((k) => t.includes(k))) found.push(id);
    }
    if (found.length === 0) return ["michelle", "soldier"];
    return found.slice(0, 3);
  }

  global.CHARACTER_CATALOG_3D = CHARACTER_CATALOG_3D;
  global.createProcedural3DChar = createProcedural3DChar;
  global.detect3DCharactersFromBangla = detect3DCharactersFromBangla;
})(window);
