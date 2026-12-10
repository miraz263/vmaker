(function () {
  "use strict";

  const state = {
    activeView: "dashboard",
    viewMode: localStorage.getItem("vmaker_proj_view") || "grid",
    activeWorkspace: localStorage.getItem("vmaker_active_workspace") || "all",
    searchQuery: "",
    filterFolder: "all",
    filterFavOnly: false,
    sortBy: "updated",
    studioCategory: "All",
    shell: null,
    projects: [],
    sharedProjects: [],
    assets: [],
    pendingDeleteId: null,
    versionProject: null,
  };

  function el(tag, attrs, text) {
    const node = document.createElement(tag);
    if (attrs) {
      Object.entries(attrs).forEach(([k, v]) => {
        if (k === "class") node.className = v;
        else if (k === "style") node.style.cssText = v;
        else if (k.startsWith("on") && typeof v === "function") node[k] = v;
        else if (v !== null && v !== undefined) node.setAttribute(k, String(v));
      });
    }
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function formatDate(iso) {
    if (!iso) return "—";
    try { return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }); }
    catch { return iso; }
  }

  async function loadAllData() {
    const wsQuery = state.activeWorkspace && state.activeWorkspace !== "all"
      ? `?workspace=${encodeURIComponent(state.activeWorkspace)}`
      : "";
    const [shellRes, projRes, sharedRes, assetRes] = await Promise.all([
      fetch("/api/platform/shell/"),
      fetch("/api/studio/projects/" + wsQuery),
      fetch("/api/studio/projects/?workspace=shared"),
      fetch("/api/assets/2d/"),
    ]);
    if (!shellRes.ok) throw new Error("Shell bootstrap failed (" + shellRes.status + ")");
    state.shell = await shellRes.json();
    state.projects = projRes.ok ? await projRes.json() : [];
    state.sharedProjects = sharedRes.ok ? await sharedRes.json() : [];
    state.assets = assetRes.ok ? await assetRes.json() : [];
    if (!Array.isArray(state.projects)) state.projects = [];
    if (!Array.isArray(state.sharedProjects)) state.sharedProjects = [];
    if (!Array.isArray(state.assets)) state.assets = [];
    hydrateHeader();
    renderActiveView();
  }

  function hydrateHeader() {
    const { user, workspaces, notifications, studios, templates } = state.shell;
    document.getElementById("navProjCount").textContent = String(state.projects.length);
    document.getElementById("notifCount").textContent = String((notifications || []).length);

    // Header user label & profile popover
    const uLabel = document.getElementById("headerUserLabel");
    const profSum = document.getElementById("profileSummary");
    const signInLink = document.getElementById("profileSignInLink");
    const adminLink = document.getElementById("profileAdminLink");
    const logoutBtn = document.getElementById("btnLogoutAction");
    profSum.textContent = "";

    if (user && user.authenticated) {
      uLabel.textContent = user.username;
      const plan = (user.subscription && user.subscription.plan) || "free";
      profSum.append(
        el("div", { style: "font-weight:700;" }, user.username),
        el("div", { style: "font-size:12px; color:var(--muted);" }, `${user.email || "Member"} • ${plan.toUpperCase()}`)
      );
      if (signInLink) signInLink.style.display = "none";
      adminLink.style.display = user.is_staff ? "flex" : "none";
      logoutBtn.style.display = "flex";
    } else {
      uLabel.textContent = "Guest";
      profSum.append(
        el("div", { style: "font-weight:700;" }, "Guest Session"),
        el("div", { style: "font-size:12px; color:var(--muted);" }, "Sign in to manage private workspaces and settings.")
      );
      if (signInLink) signInLink.style.display = "flex";
      adminLink.style.display = "none";
      logoutBtn.style.display = "none";
    }

    // Workspace Switcher
    const wsSel = document.getElementById("workspaceSwitcher");
    wsSel.textContent = "";
    wsSel.appendChild(el("option", { value: "all" }, "🌐 All Accessible Projects"));
    wsSel.appendChild(el("option", { value: "personal" }, "🏠 Personal Workspace"));
    (workspaces || []).forEach((w) => {
      wsSel.appendChild(el("option", { value: String(w.id) }, `🏢 ${w.name} (${w.role})`));
    });
    const savedWs = state.activeWorkspace || "all";
    wsSel.value = Array.from(wsSel.options).some(o => o.value === savedWs) ? savedWs : "all";
    state.activeWorkspace = wsSel.value;
    wsSel.onchange = async () => {
      state.activeWorkspace = wsSel.value;
      localStorage.setItem("vmaker_active_workspace", state.activeWorkspace);
      await loadAllData();
    };

    // Populate NewProjectDialog Workspace selector (Personal + editor+ workspaces)
    const npWs = document.getElementById("npWorkspace");
    if (npWs) {
      npWs.textContent = "";
      npWs.appendChild(el("option", { value: "personal" }, "🏠 Personal Workspace"));
      (workspaces || []).filter(w => w.can_edit !== false).forEach((w) => {
        npWs.appendChild(el("option", { value: String(w.id) }, `🏢 ${w.name} (${w.role})`));
      });
      if (Array.from(npWs.options).some(o => o.value === state.activeWorkspace)) {
        npWs.value = state.activeWorkspace;
      }
    }

    // Notifications list
    const nList = document.getElementById("notificationList");
    nList.textContent = "";
    if (!notifications || !notifications.length) {
      nList.appendChild(el("div", { class: "empty-box", style: "padding:16px;" }, "No recent notifications."));
    } else {
      notifications.forEach((n) => {
        const item = el("div", { class: "activity-item" });
        item.append(
          el("div", null, (n.level === "success" ? "✅ " : "⚠️ ") + n.message),
          el("div", { class: "activity-time" }, formatDate(n.created_at))
        );
        nList.appendChild(item);
      });
    }

    // Populate NewProjectDialog selects (active studios only!)
    const npStudio = document.getElementById("npStudio");
    npStudio.textContent = "";
    (studios || []).filter(s => s.status === "active").forEach(s => {
      npStudio.appendChild(el("option", { value: s.id }, `${s.icon} ${s.name}`));
    });
    const npTpl = document.getElementById("npTemplate");
    npTpl.textContent = "";
    (templates || []).forEach(t => {
      npTpl.appendChild(el("option", { value: t.id }, `${t.title} (${t.dimensions})`));
    });
  }

  function setNavActive(navId) {
    state.activeView = navId;
    document.querySelectorAll(".shell-sidebar .nav-btn").forEach((b) => {
      b.classList.toggle("active", b.getAttribute("data-nav") === navId);
    });
    renderActiveView();
  }

  function getFilteredProjects(subset) {
    let list = (subset || state.projects).slice();
    if (state.filterFavOnly) list = list.filter(p => p.favorite);
    if (state.filterFolder !== "all") list = list.filter(p => (p.folder || "General") === state.filterFolder);
    if (state.searchQuery.trim()) {
      const q = state.searchQuery.trim().toLowerCase();
      list = list.filter(p => (p.title || "").toLowerCase().includes(q) || (p.folder || "").toLowerCase().includes(q));
    }
    if (state.sortBy === "name") list.sort((a, b) => (a.title || "").localeCompare(b.title || ""));
    else if (state.sortBy === "scenes") list.sort((a, b) => (b.scene_count || 0) - (a.scene_count || 0));
    else list.sort((a, b) => new Date(b.updated_at || 0) - new Date(a.updated_at || 0));
    return list;
  }

  async function patchProject(id, payload) {
    const res = await fetch(`/api/studio/projects/${id}/`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) await loadAllData();
  }

  async function duplicateProject(id) {
    const res = await fetch(`/api/studio/projects/${id}/duplicate/`, { method: "POST" });
    if (res.ok) await loadAllData();
  }

  function openDeleteModal(p) {
    state.pendingDeleteId = p.id;
    document.getElementById("deleteModalMsg").textContent = `Are you sure you want to permanently delete "${p.title}"? This cannot be undone.`;
    document.getElementById("deleteModal").classList.add("open");
  }

  function buildStudioCard(st) {
    const card = el("div", { class: `studio-card ${st.status}` });
    const top = el("div", { style: "display:flex; justify-content:space-between; align-items:center;" });
    top.append(
      el("span", { style: "font-size:20px;" }, st.icon),
      el("span", { class: st.status === "active" ? "pill live" : "pill soon" }, st.status === "active" ? "Active" : `Coming Soon (${st.module})`)
    );
    const body = el("div");
    body.append(
      el("div", { style: "font-weight:700; font-size:13.5px; margin-bottom:4px;" }, st.name),
      el("div", { class: "studio-desc" }, st.description)
    );
    const foot = el("div", { style: "display:flex; justify-content:space-between; align-items:center; margin-top:4px;" });
    foot.append(el("span", { class: "pill" }, st.category));
    if (st.status === "active" && st.url) {
      foot.append(el("a", { href: st.url, class: "mini-btn", style: "background:var(--primary); color:#fff; border-color:var(--primary);" }, "Launch →"));
    } else {
      foot.append(el("span", { style: "font-size:11px; color:var(--muted);" }, "In Roadmap"));
    }
    card.append(top, body, foot);
    return card;
  }

  function buildProjectBrowser(container, projectsOverride, showControls = true) {
    if (showControls) {
      const bar = el("div", { class: "toolbar-row" });
      const search = el("input", { class: "shell-input", placeholder: "Search projects...", value: state.searchQuery, style: "width:230px;" });
      search.oninput = (e) => { state.searchQuery = e.target.value; renderActiveView(); };

      const folders = Array.from(new Set(["General", ...state.projects.map(p => p.folder || "General")]));
      const folderSel = el("select", { class: "shell-select" });
      folderSel.appendChild(el("option", { value: "all" }, "All Folders"));
      folders.forEach(f => folderSel.appendChild(el("option", { value: f }, `📂 ${f}`)));
      folderSel.value = state.filterFolder;
      folderSel.onchange = (e) => { state.filterFolder = e.target.value; renderActiveView(); };

      const favBtn = el("button", { class: "icon-btn", style: state.filterFavOnly ? "border-color:var(--warn); color:var(--warn);" : "" }, state.filterFavOnly ? "★ Favorites Only" : "☆ Favorites");
      favBtn.onclick = () => { state.filterFavOnly = !state.filterFavOnly; renderActiveView(); };

      const sortSel = el("select", { class: "shell-select" });
      [["updated", "Sort: Last Modified"], ["name", "Sort: Name (A–Z)"], ["scenes", "Sort: Scene Count"]].forEach(([v, lbl]) => {
        sortSel.appendChild(el("option", { value: v }, lbl));
      });
      sortSel.value = state.sortBy;
      sortSel.onchange = (e) => { state.sortBy = e.target.value; renderActiveView(); };

      const toggleView = el("button", { class: "icon-btn" }, state.viewMode === "grid" ? "☰ List View" : "⊞ Grid View");
      toggleView.onclick = () => {
        state.viewMode = state.viewMode === "grid" ? "list" : "grid";
        localStorage.setItem("vmaker_proj_view", state.viewMode);
        renderActiveView();
      };
      bar.append(search, folderSel, favBtn, sortSel, toggleView);
      container.appendChild(bar);
    }

    const items = getFilteredProjects(projectsOverride);
    if (!items.length) {
      container.appendChild(el("div", { class: "empty-box" }, "No projects match the current filter. Click '+ New Project' to create one."));
      return;
    }

    if (state.viewMode === "list") {
      const tbl = el("table", { class: "proj-table" });
      const thead = el("thead");
      const hr = el("tr");
      ["Name", "Type", "Folder", "Scenes", "Modified", "Actions"].forEach(h => hr.appendChild(el("th", null, h)));
      thead.appendChild(hr);
      tbl.appendChild(thead);
      const tb = el("tbody");
      items.forEach((p) => {
        const tr = el("tr");
        const fav = el("button", { class: "mini-btn", style: "margin-right:6px;", title: "Toggle Favorite" }, p.favorite ? "★" : "☆");
        fav.onclick = () => patchProject(p.id, { favorite: !p.favorite });
        const tdName = el("td");
        tdName.append(fav, el("span", { style: "font-weight:600;" }, p.title));
        tr.append(
          tdName,
          el("td", null, p.style || "2d_cute"),
          el("td", null, p.folder || "General"),
          el("td", null, String(p.scene_count || 0)),
          el("td", null, formatDate(p.updated_at))
        );
        const tdAct = el("td");
        tdAct.appendChild(buildProjectActions(p));
        tr.appendChild(tdAct);
        tb.appendChild(tr);
      });
      tbl.appendChild(tb);
      container.appendChild(tbl);
      return;
    }

    const grid = el("div", { class: "proj-grid" });
    items.forEach((p) => {
      const card = el("div", { class: "proj-card" });
      const thumb = el("div", { class: "proj-thumb" }, p.latest_video_url ? "🎬" : "🎨");
      thumb.appendChild(el("span", { class: "pill", style: "position:absolute; top:8px; left:8px;" }, p.style || "2D Studio"));
      const favBtn = el("button", { class: "mini-btn", style: "position:absolute; top:8px; right:8px;", title: "Favorite" }, p.favorite ? "★" : "☆");
      favBtn.onclick = () => patchProject(p.id, { favorite: !p.favorite });
      thumb.appendChild(favBtn);

      const body = el("div", { class: "proj-body" });
      const wsTag = p.workspace_id ? `🏢 ${p.workspace_name}` : "🏠 Personal";
      body.append(
        el("div", { class: "proj-name", title: p.title }, p.title),
        el("div", { class: "proj-meta" }, `${wsTag} • 📂 ${p.folder || "General"} • ${p.scene_count || 0} scenes • ${formatDate(p.updated_at)}`),
        buildProjectActions(p)
      );
      card.append(thumb, body);
      grid.appendChild(card);
    });
    container.appendChild(grid);
  }

  function buildProjectActions(p) {
    const wrap = el("div", { class: "proj-actions" });
    const open = el("a", { class: "mini-btn", href: "/studio/" }, "Open");
    wrap.appendChild(open);
    const hist = el("button", { class: "mini-btn" }, "🕒 History");
    hist.onclick = () => openVersionModal(p);
    wrap.appendChild(hist);
    if (p.can_edit !== false) {
      const ren = el("button", { class: "mini-btn" }, "Rename");
      ren.onclick = () => {
        const next = prompt("Rename project:", p.title);
        if (next && next.trim() && next.trim() !== p.title) patchProject(p.id, { title: next.trim() });
      };
      const dup = el("button", { class: "mini-btn" }, "Duplicate");
      dup.onclick = () => duplicateProject(p.id);
      const fld = el("button", { class: "mini-btn" }, "Folder");
      fld.onclick = () => {
        const f = prompt("Move to folder:", p.folder || "General");
        if (f && f.trim()) patchProject(p.id, { folder: f.trim() });
      };
      wrap.append(ren, dup, fld);
    }
    if (p.can_delete !== false) {
      const del = el("button", { class: "mini-btn danger" }, "Delete");
      del.onclick = () => openDeleteModal(p);
      wrap.appendChild(del);
    }
    return wrap;
  }

  async function openVersionModal(p) {
    state.versionProject = p;
    document.getElementById("verModalHeading").textContent = `Version History — ${p.title}`;
    document.getElementById("verLabelInput").value = "";
    document.getElementById("verModalStatus").textContent = "";
    document.getElementById("verCreateRow").style.display = p.can_edit !== false ? "flex" : "none";
    document.getElementById("versionModal").classList.add("open");
    await refreshVersionList();
  }

  async function refreshVersionList() {
    const p = state.versionProject;
    if (!p) return;
    const listEl = document.getElementById("versionList");
    listEl.textContent = "Loading versions...";
    const res = await fetch(`/api/studio/projects/${p.id}/versions/`);
    listEl.textContent = "";
    if (!res.ok) {
      listEl.appendChild(el("div", { class: "empty-box", style: "padding:14px;" }, "Could not load version history."));
      return;
    }
    const versions = await res.json();
    if (!versions.length) {
      listEl.appendChild(el("div", { class: "empty-box", style: "padding:14px;" }, "No snapshots saved yet. Save a snapshot to enable 1-click restore."));
      return;
    }
    versions.forEach(v => {
      const row = el("div", { class: "activity-item", style: "display:flex; justify-content:space-between; align-items:center; gap:8px;" });
      const left = el("div");
      left.append(
        el("div", { style: "font-weight:600; font-size:13px;" }, `v${v.version_number} — ${v.label}`),
        el("div", { class: "activity-time" }, `By ${v.created_by || "Member"} • ${formatDate(v.created_at)}`)
      );
      row.appendChild(left);
      if (p.can_edit !== false) {
        const rb = el("button", { class: "mini-btn" }, "Restore");
        rb.onclick = async () => {
          const st = document.getElementById("verModalStatus");
          st.style.color = "var(--muted)";
          st.textContent = "Restoring...";
          const r = await fetch(`/api/studio/projects/${p.id}/versions/${v.id}/restore/`, { method: "POST" });
          if (r.ok) {
            st.style.color = "#86efac";
            st.textContent = `✅ Restored to v${v.version_number}.`;
            await loadAllData();
          } else {
            st.style.color = "#fca5a5";
            st.textContent = "Restore failed.";
          }
        };
        row.appendChild(rb);
      }
      listEl.appendChild(row);
    });
  }

  function renderDashboard(root) {
    const { user, studios, templates, activity, storage, workspaces } = state.shell;
    const head = el("div", { class: "page-header" });
    head.append(
      el("div", null),
      el("button", { class: "btn-primary", onclick: openNewProjectModal }, "+ Create New Project")
    );
    head.firstChild.append(
      el("h1", { class: "page-title" }, user && user.authenticated ? `Welcome back, ${user.username}` : "Welcome to StoryMotion Studio"),
      el("div", { class: "page-sub" }, "Unified Visual Creation Platform — manage projects, launch studios, and track renders.")
    );
    root.appendChild(head);

    const split = el("div", { class: "dash-split" });
    const left = el("div");
    const right = el("div");

    // 1. Recently Used / Active Studios
    const stSec = el("div", { class: "section-card" });
    const stHead = el("div", { class: "section-head" });
    stHead.append(el("h2", null, "Active Studios"), el("button", { class: "mini-btn", onclick: () => setNavActive("studios") }, "View All 15 Studios →"));
    stSec.appendChild(stHead);
    const stGrid = el("div", { class: "studio-grid" });
    (studios || []).filter(s => s.status === "active").forEach(s => stGrid.appendChild(buildStudioCard(s)));
    stSec.appendChild(stGrid);
    left.appendChild(stSec);

    // 2. Recent Projects
    const recSec = el("div", { class: "section-card" });
    const recHead = el("div", { class: "section-head" });
    recHead.append(el("h2", null, "Recent Projects"), el("button", { class: "mini-btn", onclick: () => setNavActive("projects") }, "Manage All →"));
    recSec.appendChild(recHead);
    buildProjectBrowser(recSec, state.projects.slice(0, 6), false);
    left.appendChild(recSec);

    // 3. Favorite Projects
    const favs = state.projects.filter(p => p.favorite);
    const favSec = el("div", { class: "section-card" });
    favSec.appendChild(el("div", { class: "section-head" })).appendChild(el("h2", null, `Favorite Projects (${favs.length})`));
    if (favs.length) buildProjectBrowser(favSec, favs, false);
    else favSec.appendChild(el("div", { class: "empty-box", style: "padding:18px;" }, "Star any project (☆) to pin it here."));
    left.appendChild(favSec);

    // 4. Project Templates
    const tplSec = el("div", { class: "section-card" });
    tplSec.appendChild(el("div", { class: "section-head" })).appendChild(el("h2", null, "Starter Templates"));
    const tplGrid = el("div", { class: "studio-grid" });
    (templates || []).forEach(t => {
      const c = el("div", { class: "studio-card active" });
      c.append(
        el("div", { style: "font-weight:600;" }, t.title),
        el("div", { class: "studio-desc" }, `${t.category} • ${t.dimensions}`),
        el("button", { class: "mini-btn", onclick: () => { openNewProjectModal(t.studio, t.id); } }, "Use Template")
      );
      tplGrid.appendChild(c);
    });
    tplSec.appendChild(tplGrid);
    left.appendChild(tplSec);

    // Right Column: Storage, Workspace Info, Shared Projects, Activity History
    const storCard = el("div", { class: "section-card" });
    storCard.appendChild(el("div", { class: "section-head" })).appendChild(el("h2", null, "Storage & Render Quota"));
    const pct = Math.min(100, Math.round(((storage.renders_used || 0) / Math.max(1, storage.monthly_limit || 3)) * 100));
    const meter = el("div", { class: "meter-bar" });
    meter.appendChild(el("div", { class: "meter-fill", style: `width:${pct}%;` }));
    storCard.append(
      el("div", { style: "font-size:12.5px;" }, `Monthly Renders: ${storage.renders_used} / ${storage.monthly_limit}`),
      meter,
      el("div", { class: "proj-meta" }, `Projects: ${storage.project_count} • 2D Assets: ${storage.asset_count} • Media: ${storage.storage_used_mb || 0} MB (${storage.storage_backend || "local"})`)
    );
    right.appendChild(storCard);

    const wsCard = el("div", { class: "section-card" });
    wsCard.appendChild(el("div", { class: "section-head" })).appendChild(el("h2", null, "Workspace Information"));
    wsCard.append(
      el("div", { style: "font-size:12.5px; margin-bottom:6px;" }, `Workspaces Joined: ${(workspaces || []).length}`),
      el("div", { class: "proj-meta" }, `Shared Team Projects: ${storage.shared_project_count || 0}`)
    );
    right.appendChild(wsCard);

    const actCard = el("div", { class: "section-card" });
    actCard.appendChild(el("div", { class: "section-head" })).appendChild(el("h2", null, "Activity History"));
    const actList = el("div", { class: "activity-list" });
    if (!activity || !activity.length) {
      actList.appendChild(el("div", { class: "proj-meta" }, "No recent activity yet."));
    } else {
      activity.forEach(a => {
        const row = el("div", { class: "activity-item" });
        row.append(el("div", null, a.text), el("div", { class: "activity-time" }, formatDate(a.created_at)));
        actList.appendChild(row);
      });
    }
    actCard.appendChild(actList);
    right.appendChild(actCard);

    split.append(left, right);
    root.appendChild(split);
  }

  function renderStudioLauncher(root) {
    const studios = state.shell.studios || [];
    root.appendChild(el("div", { class: "page-header" })).appendChild(el("div", null)).append(
      el("h1", { class: "page-title" }, "Studio Launcher (15 Platform Studios)"),
      el("div", { class: "page-sub" }, "Launch implemented studios immediately. Upcoming modules show their roadmap status.")
    );
    const cats = ["All", ...Array.from(new Set(studios.map(s => s.category)))];
    const bar = el("div", { class: "toolbar-row" });
    cats.forEach(c => {
      const b = el("button", { class: "icon-btn", style: state.studioCategory === c ? "border-color:var(--primary); color:#93c5fd;" : "" }, c);
      b.onclick = () => { state.studioCategory = c; renderActiveView(); };
      bar.appendChild(b);
    });
    root.appendChild(bar);
    const grid = el("div", { class: "studio-grid" });
    studios.filter(s => state.studioCategory === "All" || s.category === state.studioCategory).forEach(s => grid.appendChild(buildStudioCard(s)));
    root.appendChild(grid);
  }

  function renderTeamWorkspaces(root) {
    const user = state.shell && state.shell.user;
    root.appendChild(el("h1", { class: "page-title", style: "margin-bottom:14px;" }, "Team Workspaces & RBAC"));

    if (!user || !user.authenticated) {
      const card = el("div", { class: "section-card" });
      card.append(
        el("h2", { style: "margin:0 0 8px 0; font-size:15px;" }, "Sign In to Manage Workspaces"),
        el("p", { style: "color:var(--muted); font-size:13px; margin:0 0 14px 0;" }, "Create team workspaces, invite editors/viewers, and collaborate on shared projects."),
        el("a", { href: "/auth/?next=/app/", class: "btn-primary", style: "width:fit-content; text-decoration:none;" }, "🔑 Sign In / Register")
      );
      root.appendChild(card);
      return;
    }

    // Create Workspace Card
    const createSec = el("div", { class: "section-card" });
    createSec.appendChild(el("div", { class: "section-head" })).appendChild(el("h2", null, "Create New Team Workspace"));
    const cRow = el("form", { style: "display:flex; gap:8px; flex-wrap:wrap; align-items:center;" });
    const nameIn = el("input", { class: "shell-input", placeholder: "e.g., Dhaka Animation Studio", maxlength: "120", style: "flex:1; min-width:220px;" });
    const cBtn = el("button", { type: "submit", class: "btn-primary" }, "+ Create Workspace");
    const cMsg = el("div", { style: "width:100%; font-size:12.5px; margin-top:4px;" });
    cRow.append(nameIn, cBtn, cMsg);
    cRow.onsubmit = async (e) => {
      e.preventDefault();
      const name = nameIn.value.trim();
      if (!name) { cMsg.style.color = "#fca5a5"; cMsg.textContent = "Workspace name is required."; return; }
      cBtn.disabled = true;
      const res = await fetch("/api/workspaces/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      cBtn.disabled = false;
      if (!res.ok) {
        cMsg.style.color = "#fca5a5";
        cMsg.textContent = "Could not create workspace.";
        return;
      }
      nameIn.value = "";
      await loadAllData();
    };
    createSec.appendChild(cRow);
    root.appendChild(createSec);

    const wsList = state.shell.workspaces || [];
    if (!wsList.length) {
      root.appendChild(el("div", { class: "empty-box" }, "You are not a member of any team workspace yet. Create one above to get started."));
      return;
    }

    wsList.forEach(w => {
      const card = el("div", { class: "section-card" });
      const head = el("div", { class: "section-head" });
      const titleBox = el("div");
      titleBox.append(
        el("h2", { style: "margin:0;" }, `🏢 ${w.name}`),
        el("div", { class: "proj-meta" }, `Role: ${w.role.toUpperCase()} • ${w.member_count || 1} members • ${w.project_count || 0} projects`)
      );
      const btns = el("div", { style: "display:flex; gap:6px; flex-wrap:wrap;" });
      const viewProjBtn = el("button", { class: "mini-btn" }, "Open Projects");
      viewProjBtn.onclick = async () => {
        state.activeWorkspace = String(w.id);
        localStorage.setItem("vmaker_active_workspace", state.activeWorkspace);
        state.activeView = "projects";
        await loadAllData();
      };
      btns.appendChild(viewProjBtn);

      if (w.role === "owner") {
        const renBtn = el("button", { class: "mini-btn" }, "Rename");
        renBtn.onclick = async () => {
          const next = prompt("Rename workspace:", w.name);
          if (next && next.trim() && next.trim() !== w.name) {
            const r = await fetch(`/api/workspaces/${w.id}/`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ name: next.trim() }),
            });
            if (r.ok) await loadAllData();
          }
        };
        const delBtn = el("button", { class: "mini-btn danger" }, "Delete");
        delBtn.onclick = async () => {
          if (!confirm(`Delete workspace "${w.name}"? Existing projects will remain in their owners' Personal Workspace.`)) return;
          const r = await fetch(`/api/workspaces/${w.id}/`, { method: "DELETE" });
          if (r.ok) {
            if (state.activeWorkspace === String(w.id)) state.activeWorkspace = "all";
            await loadAllData();
          }
        };
        btns.append(renBtn, delBtn);
      }

      const memWrap = el("div", { style: "display:none; margin-top:12px; padding-top:12px; border-top:1px solid var(--border);" });
      const toggleMemBtn = el("button", { class: "mini-btn" }, "👥 Manage Members");
      toggleMemBtn.onclick = async () => {
        const opening = memWrap.style.display === "none";
        memWrap.style.display = opening ? "block" : "none";
        if (opening) await loadWorkspaceMembers(w, memWrap);
      };
      btns.appendChild(toggleMemBtn);

      head.append(titleBox, btns);
      card.append(head, memWrap);
      root.appendChild(card);
    });
  }

  async function loadWorkspaceMembers(w, container) {
    container.textContent = "Loading members...";
    const res = await fetch(`/api/workspaces/${w.id}/members/`);
    container.textContent = "";
    if (!res.ok) {
      container.appendChild(el("div", { style: "color:#fca5a5; font-size:12.5px;" }, "Failed to load members."));
      return;
    }
    const members = await res.json();
    const list = el("div", { class: "activity-list", style: "margin-bottom:10px;" });
    members.forEach(m => {
      const row = el("div", { class: "activity-item", style: "display:flex; justify-content:space-between; align-items:center;" });
      row.append(
        el("div", null, `${m.username} `),
        el("span", { class: "pill" }, m.role)
      );
      if ((w.role === "owner" || w.role === "admin") && m.role !== "owner") {
        const rm = el("button", { class: "mini-btn danger" }, "Remove");
        rm.onclick = async () => {
          const r = await fetch(`/api/workspaces/${w.id}/members/${encodeURIComponent(m.username)}/`, { method: "DELETE" });
          if (r.ok) await loadAllData();
        };
        row.appendChild(rm);
      }
      list.appendChild(row);
    });
    container.appendChild(list);

    if (w.role === "owner" || w.role === "admin") {
      const addForm = el("form", { style: "display:flex; gap:8px; flex-wrap:wrap; align-items:center;" });
      const uIn = el("input", { class: "shell-input", placeholder: "Username to add/update", style: "width:190px;" });
      const rSel = el("select", { class: "shell-select" });
      [["editor", "Editor"], ["viewer", "Viewer"], ["admin", "Admin"]].forEach(([val, lbl]) => rSel.appendChild(el("option", { value: val }, lbl)));
      const aBtn = el("button", { type: "submit", class: "btn-primary" }, "Save Member");
      const aMsg = el("span", { style: "font-size:12px;" });
      addForm.append(uIn, rSel, aBtn, aMsg);
      addForm.onsubmit = async (e) => {
        e.preventDefault();
        const username = uIn.value.trim();
        if (!username) return;
        const r = await fetch(`/api/workspaces/${w.id}/members/`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username, role: rSel.value }),
        });
        const d = await r.json();
        if (!r.ok) {
          aMsg.style.color = "#fca5a5";
          aMsg.textContent = d.error || "Failed.";
        } else {
          aMsg.style.color = "#86efac";
          aMsg.textContent = `✅ ${d.username} -> ${d.role}`;
          uIn.value = "";
          await loadWorkspaceMembers(w, container);
        }
      };
      container.appendChild(addForm);
    }
  }

  function renderAccountSettings(root) {
    const user = state.shell && state.shell.user;
    root.appendChild(el("h1", { class: "page-title", style: "margin-bottom:14px;" }, "Account & Security Settings"));

    if (!user || !user.authenticated) {
      const guestCard = el("div", { class: "section-card" });
      guestCard.append(
        el("h2", { style: "margin:0 0 8px 0; font-size:15px;" }, "Sign In Required"),
        el("p", { style: "color:var(--muted); font-size:13px; margin:0 0 14px 0;" }, "Sign in or create an account to update your profile, change your password, and manage private workspaces."),
        el("a", { href: "/auth/?next=/app/", class: "btn-primary", style: "width:fit-content; text-decoration:none;" }, "🔑 Sign In / Create Account")
      );
      root.appendChild(guestCard);
      return;
    }

    const grid = el("div", { class: "dash-split" });

    // 1. Profile Update Card
    const profCard = el("div", { class: "section-card" });
    profCard.appendChild(el("div", { class: "section-head" })).appendChild(el("h2", null, "Profile Information"));
    const pForm = el("form", { style: "display:flex; flex-direction:column; gap:12px;" });
    const fFirst = el("input", { class: "shell-input", type: "text", value: user.first_name || "", placeholder: "First name", maxlength: "150" });
    const fLast = el("input", { class: "shell-input", type: "text", value: user.last_name || "", placeholder: "Last name", maxlength: "150" });
    const fEmail = el("input", { class: "shell-input", type: "email", value: user.email || "", placeholder: "you@example.com" });
    const pStatus = el("div", { style: "font-size:12.5px; min-height:18px;" });
    const pBtn = el("button", { type: "submit", class: "btn-primary", style: "width:fit-content;" }, "Save Profile");

    const fg1 = el("div", { class: "field-group" }); fg1.append(el("label", null, "Username (read-only)"), el("input", { class: "shell-input", value: user.username, disabled: "true" }));
    const fg2 = el("div", { class: "field-group" }); fg2.append(el("label", null, "First Name"), fFirst);
    const fg3 = el("div", { class: "field-group" }); fg3.append(el("label", null, "Last Name"), fLast);
    const fg4 = el("div", { class: "field-group" }); fg4.append(el("label", null, "Email Address"), fEmail);
    pForm.append(fg1, fg2, fg3, fg4, pStatus, pBtn);

    pForm.onsubmit = async (e) => {
      e.preventDefault();
      pBtn.disabled = true;
      pBtn.textContent = "Saving...";
      pStatus.textContent = "";
      try {
        const res = await fetch("/api/auth/profile/", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            first_name: fFirst.value.trim(),
            last_name: fLast.value.trim(),
            email: fEmail.value.trim(),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          pStatus.style.color = "#fca5a5";
          pStatus.textContent = data.error || "Failed to update profile.";
        } else {
          pStatus.style.color = "#86efac";
          pStatus.textContent = "✅ Profile updated successfully.";
          await loadAllData();
        }
      } catch (err) {
        pStatus.style.color = "#fca5a5";
        pStatus.textContent = "Network error: " + err.message;
      } finally {
        pBtn.disabled = false;
        pBtn.textContent = "Save Profile";
      }
    };
    profCard.appendChild(pForm);

    // 2. Change Password Card
    const pwCard = el("div", { class: "section-card" });
    pwCard.appendChild(el("div", { class: "section-head" })).appendChild(el("h2", null, "Change Password"));
    const pwForm = el("form", { style: "display:flex; flex-direction:column; gap:12px;" });
    const fCurr = el("input", { class: "shell-input", type: "password", autocomplete: "current-password", placeholder: "Current password" });
    const fNew = el("input", { class: "shell-input", type: "password", autocomplete: "new-password", placeholder: "New password (min 8 chars)" });
    const fConf = el("input", { class: "shell-input", type: "password", autocomplete: "new-password", placeholder: "Confirm new password" });
    const pwStatus = el("div", { style: "font-size:12.5px; min-height:18px;" });
    const pwBtn = el("button", { type: "submit", class: "btn-primary", style: "width:fit-content;" }, "Update Password");

    const pg1 = el("div", { class: "field-group" }); pg1.append(el("label", null, "Current Password *"), fCurr);
    const pg2 = el("div", { class: "field-group" }); pg2.append(el("label", null, "New Password *"), fNew);
    const pg3 = el("div", { class: "field-group" }); pg3.append(el("label", null, "Confirm New Password *"), fConf);
    pwForm.append(pg1, pg2, pg3, pwStatus, pwBtn);

    pwForm.onsubmit = async (e) => {
      e.preventDefault();
      pwStatus.textContent = "";
      if (!fCurr.value || fNew.value.length < 8) {
        pwStatus.style.color = "#fca5a5";
        pwStatus.textContent = "Enter your current password and a new password of at least 8 characters.";
        return;
      }
      if (fNew.value !== fConf.value) {
        pwStatus.style.color = "#fca5a5";
        pwStatus.textContent = "New passwords do not match.";
        return;
      }
      pwBtn.disabled = true;
      pwBtn.textContent = "Updating...";
      try {
        const res = await fetch("/api/auth/change-password/", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ current_password: fCurr.value, new_password: fNew.value }),
        });
        const data = await res.json();
        if (!res.ok) {
          pwStatus.style.color = "#fca5a5";
          pwStatus.textContent = data.error || "Password update failed.";
        } else {
          pwStatus.style.color = "#86efac";
          pwStatus.textContent = "✅ " + (data.message || "Password updated.");
          fCurr.value = ""; fNew.value = ""; fConf.value = "";
        }
      } catch (err) {
        pwStatus.style.color = "#fca5a5";
        pwStatus.textContent = "Network error: " + err.message;
      } finally {
        pwBtn.disabled = false;
        pwBtn.textContent = "Update Password";
      }
    };
    pwCard.appendChild(pwForm);

    grid.append(profCard, pwCard);
    root.appendChild(grid);

    // Quick links for Brand Kit / Billing / Admin
    const extras = el("div", { class: "section-card", style: "margin-top:16px; display:flex; gap:10px; flex-wrap:wrap; align-items:center;" });
    extras.append(
      el("span", { style: "font-size:13px; color:var(--muted);" }, "Related Settings:"),
      el("a", { href: "/studio/", class: "mini-btn" }, "🎨 Brand Kit & Subscription Billing")
    );
    if (user.is_staff) {
      extras.append(el("a", { href: "/admin-panel/", class: "mini-btn" }, "🛡️ SaaS Admin Console"));
    }
    root.appendChild(extras);
  }

  function renderActiveView() {
    const root = document.getElementById("shellMain");
    root.textContent = "";
    if (!state.shell) return;

    if (state.activeView === "dashboard") {
      renderDashboard(root);
    } else if (state.activeView === "projects" || state.activeView === "recent") {
      const h = el("div", { class: "page-header" });
      h.append(el("h1", { class: "page-title" }, state.activeView === "recent" ? "Recent Projects" : "My Projects"), el("button", { class: "btn-primary", onclick: openNewProjectModal }, "+ New Project"));
      root.appendChild(h);
      const sec = el("div", { class: "section-card" });
      buildProjectBrowser(sec, state.projects, true);
      root.appendChild(sec);
    } else if (state.activeView === "studios") {
      renderStudioLauncher(root);
    } else if (state.activeView === "shared") {
      root.appendChild(el("h1", { class: "page-title", style: "margin-bottom:14px;" }, `Shared With Me (${state.sharedProjects.length})`));
      if (!state.sharedProjects.length) {
        root.appendChild(el("div", { class: "empty-box" }, "No team projects have been shared with you yet. Join or create a Team Workspace to collaborate."));
      } else {
        const sec = el("div", { class: "section-card" });
        buildProjectBrowser(sec, state.sharedProjects, true);
        root.appendChild(sec);
      }
    } else if (state.activeView === "templates") {
      root.appendChild(el("h1", { class: "page-title", style: "margin-bottom:14px;" }, "Template Gallery"));
      const grid = el("div", { class: "studio-grid" });
      (state.shell.templates || []).forEach(t => {
        const c = el("div", { class: "studio-card active" });
        const actBtn = (t.studio === "graphic_design" || t.studio === "scientific_illustration")
          ? el("a", { href: `${t.studio === "scientific_illustration" ? "/scientific/" : "/canvas/"}?template=${encodeURIComponent(t.id)}`, class: "btn-primary", style: "width:fit-content; text-decoration:none;" }, "Open Template →")
          : el("button", { class: "btn-primary", style: "width:fit-content;", onclick: () => openNewProjectModal(t.studio, t.id) }, "Use Template");
        c.append(
          el("div", { style: "font-size:20px;" }, t.icon || "📐"),
          el("div", { style: "font-weight:700;" }, t.title),
          el("div", { class: "studio-desc" }, `${t.category} • ${t.dimensions}`),
          actBtn
        );
        grid.appendChild(c);
      });
      root.appendChild(grid);
    } else if (state.activeView === "assets") {
      root.appendChild(el("h1", { class: "page-title", style: "margin-bottom:14px;" }, `Asset Library (${state.assets.length})`));

      // Free Internet Character & Picture Quick Generator
      const genCard = el("div", { class: "section-card", style: "margin-bottom:16px;" });
      genCard.appendChild(el("div", { class: "section-head" })).appendChild(el("h2", null, "✨ Free Internet Character & Picture Generator"));
      const genRow = el("div", { style: "display:flex; gap:8px; flex-wrap:wrap; align-items:center;" });
      const modeSel = el("select", { class: "shell-select" });
      modeSel.append(
        el("option", { value: "char" }, "🧑 Free SVG Character (DiceBear)"),
        el("option", { value: "ai" }, "🖼️ Free AI Picture (Pollinations)")
      );
      const styleSel = el("select", { class: "shell-select" });
      [
        ["adventurer", "Adventurer Cartoon"], ["big-smile", "Kids Big Smile"], ["avataaars", "Modern Avatar"],
        ["bottts", "Cute Robot"], ["open-peeps", "Hand-Drawn"], ["cartoon_2d", "AI 2D Cartoon"], ["pixar_3d", "AI Pixar 3D"],
      ].forEach(([v, lbl]) => styleSel.appendChild(el("option", { value: v }, lbl)));
      const promptIn = el("input", { class: "shell-input", placeholder: "Character name or AI picture prompt...", style: "flex:1; min-width:220px;" });
      const genBtn = el("button", { class: "btn-primary" }, "✨ Generate Free");
      const genMsg = el("div", { style: "width:100%; font-size:12.5px; margin-top:4px; color:var(--muted);" });
      genBtn.onclick = async () => {
        const val = promptIn.value.trim() || "HeroCharacter";
        genBtn.disabled = true;
        genMsg.style.color = "var(--muted)";
        genMsg.textContent = "Generating free asset from internet...";
        try {
          const isChar = modeSel.value === "char";
          const endpoint = isChar ? "/api/assets/generate-character/" : "/api/assets/generate-picture/";
          const body = isChar
            ? { style: ["cartoon_2d", "pixar_3d"].includes(styleSel.value) ? "adventurer" : styleSel.value, seed: val }
            : { prompt: val, style: ["cartoon_2d", "pixar_3d"].includes(styleSel.value) ? styleSel.value : "cartoon_2d", kind: "character" };
          const res = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Generation failed");
          genMsg.style.color = "#86efac";
          genMsg.textContent = `✅ Saved "${data.name}" to your Asset Library!`;
          promptIn.value = "";
          await loadAllData();
        } catch (err) {
          genMsg.style.color = "#fca5a5";
          genMsg.textContent = "Error: " + err.message;
        } finally {
          genBtn.disabled = false;
        }
      };
      genRow.append(modeSel, styleSel, promptIn, genBtn, genMsg);
      genCard.appendChild(genRow);
      root.appendChild(genCard);

      if (!state.assets.length) {
        root.appendChild(el("div", { class: "empty-box" }, "No assets yet. Use the Free Generator above or upload inside 2D / Graphic Studio."));
      } else {
        const g = el("div", { class: "studio-grid" });
        state.assets.forEach(a => {
          const c = el("div", { class: "studio-card" });
          if (a.image_url) {
            c.appendChild(el("img", { src: a.image_url, alt: a.name, style: "width:100%; height:110px; object-fit:contain; background:rgba(15,23,42,0.35); border-radius:6px;" }));
          }
          c.append(el("div", { style: "font-weight:600; font-size:13px;" }, a.name), el("span", { class: "pill" }, a.kind));
          g.appendChild(c);
        });
        root.appendChild(g);
      }
    } else if (state.activeView === "marketplace") {
      root.appendChild(el("h1", { class: "page-title", style: "margin-bottom:14px;" }, "Asset Marketplace"));
      root.appendChild(el("div", { class: "empty-box" }, "Coming Soon (Module M66) — Creator packs, scientific icons, and licensed audio."));
    } else if (state.activeView === "ai") {
      root.appendChild(el("h1", { class: "page-title", style: "margin-bottom:14px;" }, "AI Creation Tools"));
      const g = el("div", { class: "studio-grid" });
      [
        ["✨ AI Script & Story-to-Video", "Generate scripts via Gemini/Groq/OpenAI and render 1080p/4K MP4.", "/create/"],
        ["📐 Free PNG → SVG Vectorizer", "Convert raster cartoon PNGs into scalable vector SVGs via vtracer.", "/studio/"],
        ["🧸 AI 3D Pixar Movie Engine", "Dispatch fal.ai Kling/Veo 3D cinematic renders with Bangla TTS.", "/studio-3d/"],
      ].forEach(([t, d, u]) => {
        const c = el("div", { class: "studio-card active" });
        c.append(el("div", { style: "font-weight:700;" }, t), el("div", { class: "studio-desc" }, d), el("a", { href: u, class: "mini-btn" }, "Open Tool →"));
        g.appendChild(c);
      });
      root.appendChild(g);
    } else if (state.activeView === "team") {
      renderTeamWorkspaces(root);
    } else if (state.activeView === "settings") {
      renderAccountSettings(root);
    } else if (state.activeView === "help") {
      root.appendChild(el("h1", { class: "page-title", style: "margin-bottom:14px;" }, "Help & Documentation"));
      const sec = el("div", { class: "section-card" });
      sec.append(
        el("p", { style: "color:var(--muted); margin-bottom:10px;" }, "Shortcuts in 2D Studio: Ctrl+Z (Undo), Ctrl+Y (Redo), Ctrl+C/V (Copy/Paste Character), Space (Play/Pause), Arrow Keys (Nudge), Delete (Remove)."),
        el("div", { style: "display:flex; gap:8px; flex-wrap:wrap;" })
      );
      sec.lastChild.append(
        el("a", { href: "/design-system/", class: "mini-btn" }, "🎨 Design System Showcase (M06)"),
        el("a", { href: "/healthz/", class: "mini-btn" }, "🩺 Check System Health (/healthz/)")
      );
      root.appendChild(sec);
    }
  }

  function openNewProjectModal(preStudio, preTemplate) {
    document.getElementById("npError").textContent = "";
    document.getElementById("npName").value = "";
    if (preStudio) document.getElementById("npStudio").value = preStudio;
    if (preTemplate) document.getElementById("npTemplate").value = preTemplate;
    document.getElementById("newProjectModal").classList.add("open");
    document.getElementById("npName").focus();
  }

  function closeNewProjectModal() {
    document.getElementById("newProjectModal").classList.remove("open");
  }

  document.addEventListener("DOMContentLoaded", () => {
    const savedTheme = localStorage.getItem("vmaker_theme") || "dark";
    document.documentElement.setAttribute("data-theme", savedTheme);
    const themeBtn = document.getElementById("btnThemeToggle");
    if (themeBtn) {
      themeBtn.onclick = () => {
        const next = document.documentElement.getAttribute("data-theme") === "light" ? "dark" : "light";
        document.documentElement.setAttribute("data-theme", next);
        localStorage.setItem("vmaker_theme", next);
      };
    }

    document.getElementById("btnToggleSidebar").onclick = () => document.getElementById("globalSidebar").classList.toggle("collapsed");
    document.getElementById("btnOpenNewProject").onclick = () => openNewProjectModal();
    document.getElementById("btnCancelNewProj").onclick = closeNewProjectModal;
    document.getElementById("btnCancelNewProjTop").onclick = closeNewProjectModal;

    document.getElementById("btnNotifications").onclick = () => {
      document.getElementById("userProfileMenu").classList.remove("open");
      document.getElementById("notificationPanel").classList.toggle("open");
    };
    document.getElementById("btnCloseNotif").onclick = () => document.getElementById("notificationPanel").classList.remove("open");

    document.getElementById("btnProfileMenu").onclick = () => {
      document.getElementById("notificationPanel").classList.remove("open");
      document.getElementById("userProfileMenu").classList.toggle("open");
    };
    document.getElementById("btnHelpMenu").onclick = () => setNavActive("help");

    document.querySelectorAll("[data-nav]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.getElementById("userProfileMenu").classList.remove("open");
        setNavActive(btn.getAttribute("data-nav"));
      });
    });

    document.getElementById("btnLogoutAction").onclick = async () => {
      await fetch("/api/auth/logout/", { method: "POST" });
      window.location.reload();
    };

    document.getElementById("btnConfirmNewProj").onclick = async () => {
      const name = document.getElementById("npName").value.trim();
      const studioId = document.getElementById("npStudio").value;
      const wsVal = (document.getElementById("npWorkspace") || {}).value || "personal";
      const dims = document.getElementById("npDimensions").value;
      const errEl = document.getElementById("npError");
      if (!name) { errEl.textContent = "Project name is required."; return; }
      errEl.textContent = "";
      const aspect = dims === "9:16" ? "9:16" : "16:9";
      const payload = {
        title: name,
        aspect_ratio: aspect,
        scenes: [{ title: "Scene 1", dialogue: "নতুন দৃশ্য", duration: 5.0, biome: "forest", chars: [{ type: "boy", x: 0.4 }] }],
      };
      if (wsVal && wsVal !== "personal") payload.workspace_id = Number(wsVal);
      const res = await fetch("/api/studio/projects/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        let d = {};
        try { d = await res.json(); } catch {}
        errEl.textContent = d.error || "Failed to create project.";
        return;
      }
      closeNewProjectModal();
      const targetStudio = (state.shell.studios || []).find(s => s.id === studioId);
      if (targetStudio && targetStudio.url) window.location.href = targetStudio.url;
      else await loadAllData();
    };

    document.getElementById("btnCloseVersionModal").onclick = () => document.getElementById("versionModal").classList.remove("open");
    document.getElementById("btnSaveSnapshot").onclick = async () => {
      if (!state.versionProject) return;
      const label = document.getElementById("verLabelInput").value.trim();
      const st = document.getElementById("verModalStatus");
      st.style.color = "var(--muted)";
      st.textContent = "Saving snapshot...";
      const res = await fetch(`/api/studio/projects/${state.versionProject.id}/versions/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label }),
      });
      if (res.ok) {
        document.getElementById("verLabelInput").value = "";
        st.style.color = "#86efac";
        st.textContent = "✅ Snapshot saved.";
        await refreshVersionList();
      } else {
        st.style.color = "#fca5a5";
        st.textContent = "Could not save snapshot.";
      }
    };

    document.getElementById("btnCancelDelete").onclick = () => document.getElementById("deleteModal").classList.remove("open");
    document.getElementById("btnConfirmDelete").onclick = async () => {
      if (!state.pendingDeleteId) return;
      await fetch(`/api/studio/projects/${state.pendingDeleteId}/`, { method: "DELETE" });
      state.pendingDeleteId = null;
      document.getElementById("deleteModal").classList.remove("open");
      await loadAllData();
    };

    loadAllData().catch((err) => {
      const root = document.getElementById("shellMain");
      root.textContent = "";
      root.appendChild(el("div", { class: "empty-box", style: "color:#f87171;" }, "Error loading shell: " + err.message));
    });
  });
})();
