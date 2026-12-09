(function () {
  async function initAppShell() {
    const sidebar = document.getElementById("shellSidebar");
    const mainRoot = document.getElementById("shellMainContent");
    const wsSelect = document.getElementById("shellWorkspaceSelect");
    const userPill = document.getElementById("shellUserPill");
    const toggleBtn = document.getElementById("shellSidebarToggle");

    if (toggleBtn && sidebar) {
      toggleBtn.onclick = () => sidebar.classList.toggle("collapsed");
    }

    if (!sidebar || !mainRoot) return;

    try {
      const res = await fetch("/api/platform/shell/");
      if (!res.ok) throw new Error("Failed to load platform shell (" + res.status + ")");
      const data = await res.json();

      // 1. User status pill
      if (userPill) {
        if (data.user && data.user.authenticated) {
          const plan = (data.user.subscription && data.user.subscription.plan) || "free";
          userPill.textContent = `👤 ${data.user.username} • ${plan.toUpperCase()}`;
        } else {
          userPill.textContent = "👤 Guest Mode (Free)";
        }
      }

      // 2. Workspace Switcher (persists active workspace ID in localStorage)
      if (wsSelect) {
        wsSelect.textContent = "";
        const personalOpt = document.createElement("option");
        personalOpt.value = "personal";
        personalOpt.textContent = "🏠 Personal Workspace";
        wsSelect.appendChild(personalOpt);

        (data.workspaces || []).forEach((w) => {
          const opt = document.createElement("option");
          opt.value = String(w.id);
          opt.textContent = `👥 ${w.name} (${w.role})`;
          wsSelect.appendChild(opt);
        });

        const savedWs = localStorage.getItem("vmaker_active_workspace") || "personal";
        wsSelect.value = savedWs;
        wsSelect.onchange = () => {
          localStorage.setItem("vmaker_active_workspace", wsSelect.value);
        };
      }

      // 3. Populate Sidebar & Main Studio Hub (strictly distinguishing active vs planned!)
      sidebar.textContent = "";
      mainRoot.textContent = "";

      const activeStudios = (data.studios || []).filter((s) => s.status === "active");
      const plannedStudios = (data.studios || []).filter((s) => s.status !== "active");

      const addSection = (title, items) => {
        const lbl = document.createElement("div");
        lbl.className = "shell-section-lbl";
        lbl.textContent = title;
        sidebar.appendChild(lbl);

        items.forEach((st) => {
          const el = st.status === "active" ? document.createElement("a") : document.createElement("div");
          el.className = "shell-nav-item " + (st.status === "active" ? "active" : "planned");
          if (st.status === "active" && st.url) el.href = st.url;

          const left = document.createElement("span");
          left.textContent = `${st.icon} ${st.label_bn}`;
          const tag = document.createElement("span");
          tag.className = "shell-mod-tag " + (st.status === "active" ? "live" : "");
          tag.textContent = st.status === "active" ? "LIVE" : st.module;

          el.append(left, tag);
          sidebar.appendChild(el);
        });
      };

      addSection("সচল স্টুডিওসমূহ (Active)", activeStudios);
      addSection("রোডম্যাপ স্টুডিও (Planned)", plannedStudios);

      // Main Hub Header + Cards
      const heading = document.createElement("h1");
      heading.style.cssText = "font-size:24px; font-weight:900; margin-bottom:6px;";
      heading.textContent = "🎬 ইউনিফায়েড ক্রিয়েটিভ প্ল্যাটফর্ম হাব (Unified App Shell)";
      const sub = document.createElement("p");
      sub.style.cssText = "color:#94a3b8; font-size:14px;";
      sub.textContent = "যেকোনো সচল স্টুডিও নির্বাচন করে কাজ শুরু করুন। রোডম্যাপের স্টুডিওগুলো ধাপে ধাপে (M03–M80) যুক্ত হবে।";
      mainRoot.append(heading, sub);

      const grid = document.createElement("div");
      grid.className = "shell-grid";
      (data.studios || []).forEach((st) => {
        const card = st.status === "active" ? document.createElement("a") : document.createElement("div");
        card.className = "shell-card " + (st.status === "active" ? "active" : "planned");
        if (st.status === "active" && st.url) card.href = st.url;

        const top = document.createElement("div");
        top.style.cssText = "display:flex; justify-content:space-between; align-items:center;";
        const ico = document.createElement("span");
        ico.style.fontSize = "26px";
        ico.textContent = st.icon;
        const badge = document.createElement("span");
        badge.className = "shell-mod-tag " + (st.status === "active" ? "live" : "");
        badge.textContent = st.status === "active" ? `LIVE • ${st.module}` : `Planned (${st.module})`;
        top.append(ico, badge);

        const nm = document.createElement("div");
        nm.style.cssText = "font-size:16px; font-weight:800;";
        nm.textContent = st.label_bn;
        const en = document.createElement("div");
        en.style.cssText = "font-size:12.5px; color:#94a3b8;";
        en.textContent = st.name;

        card.append(top, nm, en);
        grid.appendChild(card);
      });
      mainRoot.appendChild(grid);
    } catch (err) {
      mainRoot.textContent = "";
      const box = document.createElement("div");
      box.className = "shell-state-box";
      box.style.color = "#f87171";
      box.textContent = "❌ শেল লোড করতে সমস্যা হয়েছে: " + err.message;
      mainRoot.appendChild(box);
    }
  }

  document.addEventListener("DOMContentLoaded", initAppShell);
})();
