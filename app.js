(() => {
  const STORAGE_KEY = "podcast_hge_state_v1";
  const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];

  const defaultState = {
    positions: {},   // id -> seconds
    completed: {},   // id -> boolean
    favorites: {},   // id -> boolean
    lastEpisodeId: null,
    speed: 1,
    volume: 1,
    autoplay: true,
    theme: null,
  };

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...defaultState };
      return { ...defaultState, ...JSON.parse(raw) };
    } catch {
      return { ...defaultState };
    }
  }

  let state = loadState();
  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {}
  }

  // Theme setup
  const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  const activeTheme = state.theme || (prefersDark ? "dark" : "light");
  document.documentElement.setAttribute("data-theme", activeTheme);

  // DOM refs
  const audio = document.getElementById("audio");
  const headerStats = document.getElementById("header-stats");
  const btnResume = document.getElementById("btn-resume");
  const btnResumeLabel = document.getElementById("btn-resume-label");
  const themeToggle = document.getElementById("theme-toggle");

  const searchInput = document.getElementById("search-input");
  const clearSearchBtn = document.getElementById("clear-search");
  const speakerFilter = document.getElementById("speaker-filter");
  const yearFilter = document.getElementById("year-filter");
  const statusFilter = document.getElementById("status-filter");
  const sortSelect = document.getElementById("sort-select");
  const categoryPills = document.getElementById("category-pills");
  const resultsCount = document.getElementById("results-count");
  const autoplayCheckbox = document.getElementById("autoplay-checkbox");
  const resetFiltersBtn = document.getElementById("reset-filters");
  const emptyResetBtn = document.getElementById("empty-reset");
  const episodeListEl = document.getElementById("episode-list");
  const emptyStateEl = document.getElementById("empty-state");

  const playerCategory = document.getElementById("player-category");
  const playerTitle = document.getElementById("player-title");
  const playerSpeaker = document.getElementById("player-speaker");
  const btnPrev = document.getElementById("btn-prev");
  const btnRew = document.getElementById("btn-rew");
  const btnPlay = document.getElementById("btn-play");
  const btnFwd = document.getElementById("btn-fwd");
  const btnNext = document.getElementById("btn-next");
  const iconPlay = btnPlay.querySelector(".icon-play");
  const iconPause = btnPlay.querySelector(".icon-pause");
  const spinner = btnPlay.querySelector(".spinner");

  const progressWrap = document.getElementById("progress-wrap");
  const progressFill = document.getElementById("progress-fill");
  const progressBuffer = document.getElementById("progress-buffer");
  const timeCurrent = document.getElementById("time-current");
  const timeTotal = document.getElementById("time-total");
  const speedBtn = document.getElementById("speed-btn");
  const muteBtn = document.getElementById("mute-btn");
  const iconVol = muteBtn.querySelector(".icon-vol");
  const iconMute = muteBtn.querySelector(".icon-mute");
  const volumeSlider = document.getElementById("volume-slider");

  // Data
  let episodes = [];
  let filteredEpisodes = [];
  let selectedCategory = "";
  let currentEpisode = null;
  let lastSaveTime = 0;

  // Formatters
  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "0:00";
    const total = Math.floor(sec);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function formatDurationLabel(sec) {
    if (!Number.isFinite(sec) || sec <= 0) return "—";
    const m = Math.round(sec / 60);
    if (m >= 60) {
      const h = Math.floor(m / 60);
      const rm = m % 60;
      return `${h}h${String(rm).padStart(2, "0")}`;
    }
    return `${m} min`;
  }

  function formatDateFR(dateStr) {
    if (!dateStr) return "";
    const parts = dateStr.split("-");
    if (parts.length !== 3) return dateStr;
    const months = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
    const m = parseInt(parts[1], 10) - 1;
    const d = parseInt(parts[2], 10);
    return `${d} ${months[m] || parts[1]} ${parts[0]}`;
  }

  function normalizeText(str) {
    return (str || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/œ/g, "oe");
  }

  function getProgressRatio(ep) {
    if (state.completed[ep.id]) return 1;
    const pos = state.positions[ep.id] || 0;
    const dur = ep.duration || 0;
    if (!dur || pos < 2) return 0;
    return Math.min(1, pos / dur);
  }

  function updateHeaderStats() {
    const totalMin = Math.round(episodes.reduce((acc, e) => acc + (e.duration || 0), 0) / 60);
    const totalH = Math.floor(totalMin / 60);
    const remM = totalMin % 60;
    const doneCount = episodes.filter(e => state.completed[e.id]).length;
    headerStats.textContent = `${episodes.length} épisodes · ${totalH}h${String(remM).padStart(2, "0")} · ${doneCount} terminé${doneCount > 1 ? "s" : ""}`;

    if (state.lastEpisodeId) {
      const last = episodes.find(e => e.id === state.lastEpisodeId);
      if (last) {
        btnResume.classList.remove("hidden");
        btnResumeLabel.textContent = `Reprendre · ${last.speaker}`;
      }
    }
  }

  function populateFilters() {
    // Speakers
    const speakers = [...new Set(episodes.map(e => e.speaker))].sort((a, b) => a.localeCompare(b, "fr"));
    speakerFilter.innerHTML = `<option value="">Tous les orateurs (${speakers.length})</option>` +
      speakers.map(s => `<option value="${s.replace(/"/g, "&quot;")}">${s}</option>`).join("");

    // Years
    const years = [...new Set(episodes.map(e => e.year).filter(Boolean))].sort((a, b) => b.localeCompare(a));
    yearFilter.innerHTML = `<option value="">Toutes les années</option>` +
      years.map(y => `<option value="${y}">${y}</option>`).join("");

    // Categories
    const counts = {};
    episodes.forEach(e => { counts[e.category] = (counts[e.category] || 0) + 1; });
    const cats = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);

    categoryPills.innerHTML = [
      `<button class="pill ${selectedCategory === "" ? "active" : ""}" data-cat="" type="button">Tout <span class="pill-count">${episodes.length}</span></button>`,
      ...cats.map(c => `<button class="pill ${selectedCategory === c ? "active" : ""}" data-cat="${c.replace(/"/g, "&quot;")}" type="button">${c} <span class="pill-count">${counts[c]}</span></button>`)
    ].join("");
  }

  function applyFilters() {
    const q = normalizeText(searchInput.value.trim());
    const sp = speakerFilter.value;
    const yr = yearFilter.value;
    const st = statusFilter.value;
    const sort = sortSelect.value;

    clearSearchBtn.classList.toggle("hidden", !searchInput.value);
    const hasFilter = Boolean(q || sp || yr || selectedCategory || st !== "all");
    resetFiltersBtn.classList.toggle("hidden", !hasFilter);

    filteredEpisodes = episodes.filter(ep => {
      if (selectedCategory && ep.category !== selectedCategory) return false;
      if (sp && ep.speaker !== sp) return false;
      if (yr && ep.year !== yr) return false;
      if (st === "completed" && !state.completed[ep.id]) return false;
      if (st === "favorites" && !state.favorites[ep.id]) return false;
      if (st === "in_progress") {
        const pos = state.positions[ep.id] || 0;
        if (state.completed[ep.id] || pos < 5) return false;
      }
      if (st === "unplayed") {
        const pos = state.positions[ep.id] || 0;
        if (state.completed[ep.id] || pos >= 5) return false;
      }
      if (q) {
        const hay = normalizeText(`${ep.title} ${ep.speaker} ${ep.category} ${ep.date}`);
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    filteredEpisodes.sort((a, b) => {
      switch (sort) {
        case "date_asc": return (a.date || "").localeCompare(b.date || "") || a.title.localeCompare(b.title, "fr");
        case "title_asc": return a.title.localeCompare(b.title, "fr");
        case "speaker_asc": return a.speaker.localeCompare(b.speaker, "fr") || (b.date || "").localeCompare(a.date || "");
        case "duration_asc": return (a.duration || 0) - (b.duration || 0);
        case "duration_desc": return (b.duration || 0) - (a.duration || 0);
        case "date_desc":
        default:
          return (b.date || "").localeCompare(a.date || "") || a.speaker.localeCompare(b.speaker, "fr");
      }
    });

    resultsCount.textContent = `${filteredEpisodes.length} épisode${filteredEpisodes.length > 1 ? "s" : ""}`;
    renderList();
  }

  function renderList() {
    emptyStateEl.classList.toggle("hidden", filteredEpisodes.length > 0);
    if (!filteredEpisodes.length) {
      episodeListEl.innerHTML = "";
      return;
    }

    episodeListEl.innerHTML = filteredEpisodes.map(ep => {
      const isCurrent = currentEpisode && currentEpisode.id === ep.id;
      const isPlayingNow = isCurrent && !audio.paused && !audio.ended;
      const isDone = Boolean(state.completed[ep.id]);
      const isFav = Boolean(state.favorites[ep.id]);
      const pos = state.positions[ep.id] || 0;
      const ratio = getProgressRatio(ep);

      let statusHtml = "";
      if (isDone) {
        statusHtml = `<span class="ep-status-done">✓ Terminé</span>`;
      } else if (pos >= 5) {
        const rem = Math.max(0, (ep.duration || 0) - pos);
        statusHtml = `<span class="ep-status-progress">En cours · reste ${formatDurationLabel(rem)}</span>`;
      }

      const playSvg = isPlayingNow
        ? `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>`
        : `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>`;

      return `
        <article class="episode-card ${isCurrent ? "active" : ""} ${isDone ? "completed" : ""}" data-id="${ep.id}">
          <button class="play-btn" type="button" data-action="play" aria-label="${isPlayingNow ? "Mettre en pause" : "Lire"} ${ep.title.replace(/"/g, "&quot;")}">
            ${playSvg}
          </button>
          <div class="ep-body">
            <h2 class="ep-title">${ep.title}</h2>
            <div class="ep-meta">
              <span class="ep-speaker">${ep.speaker}</span>
              <span>·</span>
              <span>${formatDateFR(ep.date)}</span>
              <span class="ep-badge">${ep.category}</span>
              ${statusHtml}
            </div>
          </div>
          <div class="ep-right">
            <span class="ep-duration">${formatDurationLabel(ep.duration)}</span>
            <button class="ep-action-btn ${isFav ? "fav-active" : ""}" type="button" data-action="fav" title="${isFav ? "Retirer des favoris" : "Ajouter aux favoris"}" aria-label="Favori">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="${isFav ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2" stroke-linejoin="round">
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
              </svg>
            </button>
            <button class="ep-action-btn ${isDone ? "done-active" : ""}" type="button" data-action="done" title="${isDone ? "Marquer non terminé" : "Marquer terminé"}" aria-label="Terminé">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M20 6 9 17l-5-5"/>
              </svg>
            </button>
          </div>
          ${ratio > 0 ? `<div class="card-progress-bar" style="width:${(ratio * 100).toFixed(1)}%"></div>` : ""}
        </article>
      `;
    }).join("");
  }

  // Player controls
  function setLoading(isLoading) {
    spinner.classList.toggle("hidden", !isLoading);
    if (isLoading) {
      iconPlay.classList.add("hidden");
      iconPause.classList.add("hidden");
    } else {
      updatePlayIcon();
    }
  }

  function updatePlayIcon() {
    const playing = !audio.paused && !audio.ended;
    iconPlay.classList.toggle("hidden", playing);
    iconPause.classList.toggle("hidden", !playing);
    spinner.classList.add("hidden");
  }

  function updateMediaSession() {
    if (!("mediaSession" in navigator) || !currentEpisode) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: currentEpisode.title,
      artist: currentEpisode.speaker,
      album: `Podcasts HGE · ${currentEpisode.category}`,
    });
  }

  function loadEpisode(ep, autoplay = true) {
    if (!ep) return;
    const isSame = currentEpisode && currentEpisode.id === ep.id;
    if (isSame) {
      if (autoplay) {
        if (audio.paused) audio.play().catch(() => {});
        else audio.pause();
      }
      return;
    }

    currentEpisode = ep;
    state.lastEpisodeId = ep.id;
    saveState();

    btnPlay.disabled = false;
    playerCategory.textContent = ep.category;
    playerTitle.textContent = ep.title;
    playerSpeaker.textContent = `${ep.speaker} · ${formatDateFR(ep.date)}`;
    timeTotal.textContent = formatTime(ep.duration || 0);

    const savedPos = state.completed[ep.id] ? 0 : (state.positions[ep.id] || 0);
    timeCurrent.textContent = formatTime(savedPos);
    const pct = ep.duration ? (savedPos / ep.duration) * 100 : 0;
    progressFill.style.width = `${pct}%`;

    audio.src = `./${ep.file}`;
    audio.playbackRate = state.speed;
    audio.volume = state.volume;

    const onLoaded = () => {
      if (savedPos > 1 && savedPos < (audio.duration || Infinity) - 2) {
        audio.currentTime = savedPos;
      }
      timeTotal.textContent = formatTime(audio.duration || ep.duration || 0);
      if (autoplay) {
        setLoading(true);
        audio.play().catch(() => setLoading(false));
      }
    };
    audio.addEventListener("loadedmetadata", onLoaded, { once: true });

    updateMediaSession();
    updateHeaderStats();
    renderList();
  }

  function playRelative(offset) {
    if (!filteredEpisodes.length && !episodes.length) return;
    const list = filteredEpisodes.length ? filteredEpisodes : episodes;
    const idx = currentEpisode ? list.findIndex(e => e.id === currentEpisode.id) : -1;
    const nextIdx = idx === -1 ? 0 : idx + offset;
    if (nextIdx >= 0 && nextIdx < list.length) {
      loadEpisode(list[nextIdx], true);
    }
  }

  // Audio events
  audio.addEventListener("play", () => {
    updatePlayIcon();
    renderList();
  });

  audio.addEventListener("pause", () => {
    updatePlayIcon();
    if (currentEpisode && audio.currentTime > 1) {
      state.positions[currentEpisode.id] = audio.currentTime;
      saveState();
    }
    renderList();
  });

  audio.addEventListener("waiting", () => setLoading(true));
  audio.addEventListener("playing", () => setLoading(false));
  audio.addEventListener("canplay", () => setLoading(false));

  audio.addEventListener("timeupdate", () => {
    if (!currentEpisode) return;
    const cur = audio.currentTime || 0;
    const dur = audio.duration || currentEpisode.duration || 0;
    timeCurrent.textContent = formatTime(cur);
    if (dur > 0) {
      timeTotal.textContent = formatTime(dur);
      const pct = Math.min(100, (cur / dur) * 100);
      progressFill.style.width = `${pct}%`;
      progressWrap.setAttribute("aria-valuenow", String(Math.round(pct)));
    }
    const now = Date.now();
    if (now - lastSaveTime > 2000) {
      lastSaveTime = now;
      state.positions[currentEpisode.id] = cur;
      if (dur > 0 && cur / dur >= 0.98) {
        state.completed[currentEpisode.id] = true;
      }
      saveState();
    }
  });

  audio.addEventListener("progress", () => {
    if (!audio.duration || !audio.buffered.length) return;
    const end = audio.buffered.end(audio.buffered.length - 1);
    const pct = Math.min(100, (end / audio.duration) * 100);
    progressBuffer.style.width = `${pct}%`;
  });

  audio.addEventListener("ended", () => {
    if (currentEpisode) {
      state.completed[currentEpisode.id] = true;
      state.positions[currentEpisode.id] = 0;
      saveState();
      updateHeaderStats();
      renderList();
    }
    if (state.autoplay) {
      playRelative(1);
    }
  });

  // UI Event listeners
  episodeListEl.addEventListener("click", (e) => {
    const card = e.target.closest(".episode-card");
    if (!card) return;
    const id = card.dataset.id;
    const ep = episodes.find(x => x.id === id);
    if (!ep) return;

    const actionEl = e.target.closest("[data-action]");
    const action = actionEl ? actionEl.dataset.action : "play";

    if (action === "fav") {
      e.stopPropagation();
      state.favorites[id] = !state.favorites[id];
      saveState();
      applyFilters();
      return;
    }
    if (action === "done") {
      e.stopPropagation();
      state.completed[id] = !state.completed[id];
      if (state.completed[id]) state.positions[id] = 0;
      saveState();
      updateHeaderStats();
      applyFilters();
      return;
    }
    loadEpisode(ep, true);
  });

  categoryPills.addEventListener("click", (e) => {
    const pill = e.target.closest(".pill");
    if (!pill) return;
    selectedCategory = pill.dataset.cat || "";
    categoryPills.querySelectorAll(".pill").forEach(p => p.classList.toggle("active", p === pill));
    applyFilters();
  });

  searchInput.addEventListener("input", applyFilters);
  clearSearchBtn.addEventListener("click", () => {
    searchInput.value = "";
    applyFilters();
    searchInput.focus();
  });
  speakerFilter.addEventListener("change", applyFilters);
  yearFilter.addEventListener("change", applyFilters);
  statusFilter.addEventListener("change", applyFilters);
  sortSelect.addEventListener("change", applyFilters);

  function resetAllFilters() {
    searchInput.value = "";
    speakerFilter.value = "";
    yearFilter.value = "";
    statusFilter.value = "all";
    selectedCategory = "";
    categoryPills.querySelectorAll(".pill").forEach(p => p.classList.toggle("active", p.dataset.cat === ""));
    applyFilters();
  }
  resetFiltersBtn.addEventListener("click", resetAllFilters);
  emptyResetBtn.addEventListener("click", resetAllFilters);

  autoplayCheckbox.checked = Boolean(state.autoplay);
  autoplayCheckbox.addEventListener("change", () => {
    state.autoplay = autoplayCheckbox.checked;
    saveState();
  });

  btnResume.addEventListener("click", () => {
    const last = episodes.find(e => e.id === state.lastEpisodeId);
    if (last) loadEpisode(last, true);
  });

  themeToggle.addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    state.theme = next;
    saveState();
  });

  btnPlay.addEventListener("click", () => {
    if (!currentEpisode) return;
    if (audio.paused) audio.play().catch(() => {});
    else audio.pause();
  });

  btnRew.addEventListener("click", () => {
    if (!currentEpisode) return;
    audio.currentTime = Math.max(0, audio.currentTime - 15);
  });

  btnFwd.addEventListener("click", () => {
    if (!currentEpisode) return;
    audio.currentTime = Math.min(audio.duration || Infinity, audio.currentTime + 30);
  });

  btnPrev.addEventListener("click", () => playRelative(-1));
  btnNext.addEventListener("click", () => playRelative(1));

  // Progress bar seek
  function seekAtEvent(e) {
    if (!currentEpisode || !audio.duration) return;
    const rect = progressWrap.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    audio.currentTime = ratio * audio.duration;
  }
  progressWrap.addEventListener("click", seekAtEvent);

  // Speed
  function applySpeedLabel() {
    speedBtn.textContent = `${state.speed}×`;
    audio.playbackRate = state.speed;
  }
  applySpeedLabel();
  speedBtn.addEventListener("click", () => {
    const idx = SPEEDS.indexOf(state.speed);
    state.speed = SPEEDS[(idx + 1) % SPEEDS.length];
    applySpeedLabel();
    saveState();
  });

  // Volume
  audio.volume = state.volume;
  volumeSlider.value = String(state.volume);
  function updateMuteIcon() {
    const muted = audio.muted || audio.volume === 0;
    iconVol.classList.toggle("hidden", muted);
    iconMute.classList.toggle("hidden", !muted);
  }
  updateMuteIcon();
  volumeSlider.addEventListener("input", () => {
    const v = parseFloat(volumeSlider.value);
    audio.volume = v;
    audio.muted = v === 0;
    state.volume = v;
    saveState();
    updateMuteIcon();
  });
  muteBtn.addEventListener("click", () => {
    audio.muted = !audio.muted;
    updateMuteIcon();
  });

  // Keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    if (["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement?.tagName)) return;
    if (!currentEpisode) return;
    if (e.code === "Space") {
      e.preventDefault();
      if (audio.paused) audio.play().catch(() => {});
      else audio.pause();
    } else if (e.code === "ArrowLeft") {
      e.preventDefault();
      audio.currentTime = Math.max(0, audio.currentTime - 15);
    } else if (e.code === "ArrowRight") {
      e.preventDefault();
      audio.currentTime = Math.min(audio.duration || Infinity, audio.currentTime + 30);
    } else if (e.key.toLowerCase() === "n") {
      playRelative(1);
    } else if (e.key.toLowerCase() === "p") {
      playRelative(-1);
    }
  });

  // Media Session handlers
  if ("mediaSession" in navigator) {
    navigator.mediaSession.setActionHandler("play", () => audio.play().catch(() => {}));
    navigator.mediaSession.setActionHandler("pause", () => audio.pause());
    navigator.mediaSession.setActionHandler("seekbackward", () => { audio.currentTime = Math.max(0, audio.currentTime - 15); });
    navigator.mediaSession.setActionHandler("seekforward", () => { audio.currentTime = Math.min(audio.duration || Infinity, audio.currentTime + 30); });
    navigator.mediaSession.setActionHandler("previoustrack", () => playRelative(-1));
    navigator.mediaSession.setActionHandler("nexttrack", () => playRelative(1));
  }

  // Init
  fetch("./episodes.json")
    .then(r => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    })
    .then(data => {
      episodes = data;
      populateFilters();
      updateHeaderStats();
      applyFilters();
      if (state.lastEpisodeId) {
        const last = episodes.find(e => e.id === state.lastEpisodeId);
        if (last) loadEpisode(last, false);
      }
    })
    .catch(err => {
      headerStats.textContent = "Erreur de chargement du catalogue";
      episodeListEl.innerHTML = `<div class="empty-state"><p>Impossible de charger <code>episodes.json</code> (${err.message}).</p></div>`;
    });
})();
