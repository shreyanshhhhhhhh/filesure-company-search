/* ==========================================================================
   app.js - Main Search Page Logic
   Connects companies.csv, search.js, recent searches, popularity ranking,
   intelligent empty states, CSV export, and the Compare sidebar.
   ========================================================================== */

(function () {
  const PAGE_SIZE = 30;
  const MAX_RECENT = 6;
  const MAX_COMPARE = 4;

  const RECENT_KEY = "filesure_recent_searches";
  const POPULARITY_KEY = "filesure_company_popularity";
  const COMPARE_KEY = "filesure_compare_cins";
  const STATE_KEY = "filesure_search_state";

  // DOM references
  const searchForm = document.getElementById("search-form");
  const searchAutocomplete = document.querySelector(".search-autocomplete");
  const searchInput = document.getElementById("search-input");
  const suggestionsList = document.getElementById("suggestions-list");
  const clearSearchBtn = document.getElementById("clear-search-btn");
  const stateFilter = document.getElementById("state-filter");
  const sortFilter = document.getElementById("sort-filter");
  const statusRadios = document.querySelectorAll('input[name="status"]');
  const exampleChips = document.querySelectorAll(".example-chip");

  const recentSearchesRow = document.getElementById("recent-searches-row");
  const recentChips = document.getElementById("recent-chips");
  const clearRecentBtn = document.getElementById("clear-recent-btn");

  const queryNotice = document.getElementById("query-notice");
  const resultsSummary = document.getElementById("results-summary");
  const exportCsvBtn = document.getElementById("export-csv-btn");
  const resetAllBtn = document.getElementById("reset-all-btn");
  const errorBanner = document.getElementById("error-banner");
  const resultsList = document.getElementById("results-list");
  const emptyState = document.getElementById("empty-state");
  const emptyTitle = document.getElementById("empty-title");
  const emptyMessage = document.getElementById("empty-message");
  const similarWrap = document.getElementById("similar-suggestions-wrap");
  const similarList = document.getElementById("similar-suggestions-list");
  const emptyResetBtn = document.getElementById("empty-reset-btn");
  const loadMoreWrap = document.getElementById("load-more-wrap");
  const loadMoreBtn = document.getElementById("load-more-btn");
  const datasetBadge = document.getElementById("dataset-badge");

  // Compare sidebar DOM
  const headerCompareCount = document.getElementById("header-compare-count");
  const compareCountBadge = document.getElementById("compare-count-badge");
  const compareSidebarList = document.getElementById("compare-sidebar-list");
  const compareEmptyMsg = document.getElementById("compare-empty-msg");
  const openComparePageBtn = document.getElementById("open-compare-page-btn");
  const clearCompareBtn = document.getElementById("clear-compare-btn");

  // Application state
  let allCompanies = [];
  let currentMatches = [];
  let currentSuggestions = [];
  let activeSuggestionIndex = -1;
  let visibleCount = PAGE_SIZE;
  let debounceTimer = null;
  let recentTimer = null;

  let recentSearches = loadJson(RECENT_KEY, []);
  let popularityMap = loadJson(POPULARITY_KEY, {});
  let compareCins = loadJson(COMPARE_KEY, []);

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore storage quota errors
    }
  }

  /**
   * Parses CSV text into an array of objects using the first row as headers.
   */
  function parseCsv(csvText) {
    const lines = csvText.trim().split(/\r?\n/);
    if (lines.length < 2) return [];

    const headers = splitCsvLine(lines[0]);
    const rows = [];

    for (let i = 1; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      const values = splitCsvLine(lines[i]);
      const record = {};
      for (let j = 0; j < headers.length; j++) {
        record[headers[j]] = (values[j] || "").trim();
      }
      rows.push(record);
    }

    return rows;
  }

  function splitCsvLine(line) {
    const result = [];
    let current = "";
    let insideQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"') {
        insideQuotes = !insideQuotes;
      } else if (char === "," && !insideQuotes) {
        result.push(current);
        current = "";
      } else {
        current += char;
      }
    }
    result.push(current);
    return result;
  }

  function escapeHtml(text) {
    return String(text || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function highlightText(text, query) {
    const safeText = escapeHtml(text);
    if (!query) return safeText;

    const words = query
      .trim()
      .split(/\s+/)
      .filter((w) => w.length >= 2)
      .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));

    if (words.length === 0) return safeText;

    const regex = new RegExp("(" + words.join("|") + ")", "gi");
    return safeText.replace(regex, "<mark>$1</mark>");
  }

  function formatDate(isoDate) {
    if (!isoDate) return "—";
    const parts = isoDate.split("-");
    if (parts.length !== 3) return isoDate;
    const date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    if (Number.isNaN(date.getTime())) return isoDate;
    return new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric"
    }).format(date);
  }

  function formatCapital(amount) {
    if (!amount) return "—";
    const formatted = new Intl.NumberFormat("en-IN").format(amount);
    if (amount >= 10000000) {
      return `₹${(amount / 10000000).toFixed(2)} Cr (₹${formatted})`;
    }
    if (amount >= 100000) {
      return `₹${(amount / 100000).toFixed(2)} L (₹${formatted})`;
    }
    return `₹${formatted}`;
  }

  function getSelectedStatus() {
    for (const radio of statusRadios) {
      if (radio.checked) return radio.value;
    }
    return "";
  }

  function getStatusClass(status) {
    return "status-" + status.toLowerCase().replace(/\s+/g, "-");
  }

  function populateStates(companies) {
    const states = Array.from(new Set(companies.map((c) => c.state).filter(Boolean))).sort();
    for (const state of states) {
      const option = document.createElement("option");
      option.value = state;
      option.textContent = state;
      stateFilter.appendChild(option);
    }
  }

  // ==========================================================================
  // Recent Searches & Frequency Tracking
  // ==========================================================================

  function recordRecentSearch(queryText) {
    const clean = String(queryText || "").trim();
    if (clean.length < 2) return;

    recentSearches = [
      clean,
      ...recentSearches.filter((q) => q.toLowerCase() !== clean.toLowerCase())
    ].slice(0, MAX_RECENT);

    saveJson(RECENT_KEY, recentSearches);
    renderRecentSearches();
  }

  function renderRecentSearches() {
    if (!Array.isArray(recentSearches) || recentSearches.length === 0) {
      recentSearchesRow.hidden = true;
      recentChips.innerHTML = "";
      return;
    }

    recentSearchesRow.hidden = false;
    recentChips.innerHTML = recentSearches
      .map(
        (q) =>
          `<button type="button" class="recent-chip" data-query="${escapeHtml(q)}">${escapeHtml(q)}</button>`
      )
      .join("");
  }

  function boostCompanyFrequency(cin) {
    if (!cin) return;
    const key = cin.toUpperCase();
    popularityMap[key] = (popularityMap[key] || 0) + 1;
    saveJson(POPULARITY_KEY, popularityMap);
    window.CompanySearch.clearSearchCache();
  }

  // ==========================================================================
  // Search State Persistence (URL + localStorage)
  // ==========================================================================

  function saveSearchState(query, state, status, sort) {
    saveJson(STATE_KEY, { q: query, state, status, sort });

    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (state) params.set("state", state);
    if (status) params.set("status", status);
    if (sort && sort !== "relevance") params.set("sort", sort);

    const qs = params.toString();
    const newUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, "", newUrl);
  }

  function restoreSearchState() {
    const params = new URLSearchParams(window.location.search);
    const hasUrlParams = params.has("q") || params.has("state") || params.has("status") || params.has("sort");
    const saved = hasUrlParams
      ? {
          q: params.get("q") || "",
          state: params.get("state") || "",
          status: params.get("status") || "",
          sort: params.get("sort") || "relevance"
        }
      : loadJson(STATE_KEY, {});

    if (saved.q) searchInput.value = saved.q;
    if (saved.state) stateFilter.value = saved.state;
    if (saved.sort) sortFilter.value = saved.sort;
    if (saved.status !== undefined) {
      statusRadios.forEach((r) => {
        r.checked = r.value === saved.status;
      });
    }
  }

  // ==========================================================================
  // Compare Sidebar (links to compare.html)
  // ==========================================================================

  function renderCompareSidebar() {
    const valid = compareCins
      .map((cin) => allCompanies.find((c) => c.company_number === cin))
      .filter(Boolean);

    compareCins = valid.map((c) => c.company_number);
    saveJson(COMPARE_KEY, compareCins);

    const count = valid.length;
    headerCompareCount.textContent = String(count);
    compareCountBadge.textContent = `${count} / ${MAX_COMPARE}`;

    if (count === 0) {
      compareSidebarList.innerHTML = "";
      compareEmptyMsg.hidden = false;
      clearCompareBtn.hidden = true;
    } else {
      compareEmptyMsg.hidden = true;
      clearCompareBtn.hidden = false;
      compareSidebarList.innerHTML = valid
        .map(
          (c) => `
          <li class="compare-sidebar-item">
            <div class="compare-item-info">
              <span class="compare-item-name">${escapeHtml(c.name)}</span>
              <span class="compare-item-meta">${escapeHtml(c.state)} &middot; ${escapeHtml(c.status)}</span>
            </div>
            <button
              type="button"
              class="compare-item-remove"
              data-cin="${escapeHtml(c.company_number)}"
              aria-label="Remove ${escapeHtml(c.name)} from comparison"
            >
              &times;
            </button>
          </li>
        `
        )
        .join("");
    }

    const canCompare = count >= 2;
    openComparePageBtn.classList.toggle("is-disabled", !canCompare);
    openComparePageBtn.setAttribute("aria-disabled", canCompare ? "false" : "true");
    openComparePageBtn.href = count > 0
      ? `compare.html?cins=${encodeURIComponent(compareCins.join(","))}`
      : "compare.html";
  }

  function toggleCompareCompany(cin) {
    if (!cin) return;
    if (compareCins.includes(cin)) {
      compareCins = compareCins.filter((id) => id !== cin);
    } else {
      if (compareCins.length >= MAX_COMPARE) {
        queryNotice.textContent = `You can compare up to ${MAX_COMPARE} companies at once. Remove one from the sidebar to add another.`;
        queryNotice.hidden = false;
        return;
      }
      compareCins = [...compareCins, cin];
      boostCompanyFrequency(cin);
    }

    saveJson(COMPARE_KEY, compareCins);
    renderCompareSidebar();

    // Update visible "+ Compare" button states without losing scroll position
    resultsList.querySelectorAll(".compare-toggle-btn").forEach((btn) => {
      const added = compareCins.includes(btn.dataset.cin);
      btn.classList.toggle("is-added", added);
      btn.textContent = added ? "Added ✓" : "+ Compare";
      btn.setAttribute("aria-pressed", added ? "true" : "false");
    });
  }

  // ==========================================================================
  // Export CSV (exports current filtered & ranked companies)
  // ==========================================================================

  function exportFilteredCsv() {
    if (currentMatches.length === 0) return;

    const headers = [
      "company_number",
      "name",
      "old_name",
      "state",
      "incorporated",
      "status",
      "paid_up_capital_inr"
    ];

    const escapeCell = (val) => {
      const s = String(val ?? "");
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };

    const lines = [
      headers.join(","),
      ...currentMatches.map((item) =>
        headers.map((h) => escapeCell(item.company[h])).join(",")
      )
    ];

    const state = stateFilter.value;
    const status = getSelectedStatus();
    const parts = ["filesure-companies"];
    if (state) parts.push(state.toLowerCase().replace(/\s+/g, "-"));
    if (status) parts.push(status.toLowerCase().replace(/\s+/g, "-"));
    const filename = parts.join("-") + ".csv";

    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  // ==========================================================================
  // Core Search & Rendering
  // ==========================================================================

  function syncActiveExampleChip(rawQuery) {
    const clean = rawQuery.trim().toLowerCase();
    exampleChips.forEach((chip) => {
      const chipQuery = (chip.dataset.query || "").trim().toLowerCase();
      chip.classList.toggle("is-active", Boolean(clean && clean === chipQuery));
    });
  }

  function runSearch(resetPagination = true) {
    if (resetPagination) {
      visibleCount = PAGE_SIZE;
    }

    const rawQuery = searchInput.value;
    const state = stateFilter.value;
    const status = getSelectedStatus();
    const sort = sortFilter.value;

    clearSearchBtn.hidden = rawQuery.length === 0;
    resetAllBtn.hidden = rawQuery.trim().length === 0 && !state && !status && sort === "relevance";
    syncActiveExampleChip(rawQuery);

    const { results, wasTrimmed, queryUsed } = window.CompanySearch.searchCompanies(
      allCompanies,
      rawQuery,
      { state, status, sort, popularityMap }
    );

    currentMatches = results;
    saveSearchState(queryUsed, state, status, sort);

    if (wasTrimmed) {
      queryNotice.textContent = `Your search was very long, so only the first ${window.CompanySearch.MAX_QUERY_LENGTH} characters were used.`;
      queryNotice.hidden = false;
    } else {
      queryNotice.hidden = true;
    }

    renderResults(queryUsed, state, status);
  }

  function renderResults(queryUsed, state, status) {
    const total = currentMatches.length;

    if (total === 0) {
      resultsList.innerHTML = "";
      loadMoreWrap.hidden = true;
      exportCsvBtn.hidden = true;
      emptyState.hidden = false;

      const filterParts = [];
      if (state) filterParts.push(`State: ${state}`);
      if (status) filterParts.push(`Status: ${status}`);
      const filterText = filterParts.length > 0 ? ` with filters (${filterParts.join(", ")})` : "";
      const displayQuery = queryUsed.length > 45 ? queryUsed.slice(0, 45) + "..." : queryUsed;

      // Intelligent Empty State: suggest similar companies instead of a dead end
      const { suggestions, outsideFilters } = window.CompanySearch.findSimilarCompanies(
        allCompanies,
        queryUsed,
        { state, status },
        4
      );

      if (suggestions.length > 0) {
        emptyTitle.textContent = `No exact match for "${displayQuery}"`;
        emptyMessage.textContent = outsideFilters
          ? `Nothing matched inside ${filterParts.join(", ")}, but we found similar companies in other states or statuses:`
          : `We couldn’t find an exact match${filterText}. Here are the closest similar companies:`;

        similarWrap.hidden = false;
        similarList.innerHTML = suggestions
          .map(
            (c) => `
            <li class="similar-item">
              <button
                type="button"
                class="similar-btn"
                data-name="${escapeHtml(c.name)}"
                data-reset-filters="${outsideFilters ? "true" : "false"}"
              >
                <span class="similar-name">${escapeHtml(c.name)}</span>
                <span class="similar-meta">${escapeHtml(c.state)} &middot; ${escapeHtml(c.status)} &middot; <code>${escapeHtml(c.company_number)}</code></span>
              </button>
            </li>
          `
          )
          .join("");
      } else {
        emptyTitle.textContent = queryUsed ? `No companies similar to "${displayQuery}"` : "No companies match these filters";
        emptyMessage.textContent = queryUsed
          ? `We searched current names, old names, and CINs${filterText}, and could not find a close match.`
          : `No companies found${filterText}.`;
        similarWrap.hidden = true;
        similarList.innerHTML = "";
      }

      resultsSummary.textContent = "0 matching companies";
      return;
    }

    emptyState.hidden = true;
    similarWrap.hidden = true;
    exportCsvBtn.hidden = false;
    exportCsvBtn.textContent = `Export CSV (${total})`;

    const slice = currentMatches.slice(0, visibleCount);
    const showingCount = slice.length;

    if (!queryUsed && !state && !status) {
      resultsSummary.textContent = `Showing ${showingCount} of ${total} companies`;
    } else {
      const label = total === 1 ? "company" : "companies";
      resultsSummary.textContent = `Found ${total} ${label}` + (showingCount < total ? ` (showing top ${showingCount})` : "");
    }

    const htmlCards = slice.map((item, index) => {
      const c = item.company;
      const enterDelay = Math.min(index, 8) * 30;
      const isCompared = compareCins.includes(c.company_number);

      const oldNameHtml = c.old_name
        ? `<p class="company-old-name">Formerly: <strong>${highlightText(c.old_name, queryUsed)}</strong></p>`
        : "";

      const matchPillHtml = item.matchReason
        ? `<span class="match-pill">${escapeHtml(item.matchReason)}</span>`
        : "";

      const freqPillHtml = item.frequency >= 2
        ? `<span class="freq-pill">Frequently searched</span>`
        : "";

      const twinPillHtml = c.sameNameCount > 1
        ? `<span class="twin-pill">${c.sameNameCount} companies share this name — compare CIN &amp; State</span>`
        : "";

      const notesRow = matchPillHtml || freqPillHtml || twinPillHtml
        ? `<div class="card-notes">${matchPillHtml}${freqPillHtml}${twinPillHtml}</div>`
        : "";

      return `
        <li class="company-card card-enter" style="--enter-delay: ${enterDelay}ms">
          <div class="card-top">
            <div class="card-title-wrap">
              <h2 class="company-name">${highlightText(c.name, queryUsed)}</h2>
              ${oldNameHtml}
            </div>
            <div class="card-badges">
              <span class="status-badge ${getStatusClass(c.status)}">${escapeHtml(c.status)}</span>
              <button
                type="button"
                class="compare-toggle-btn ${isCompared ? "is-added" : ""}"
                data-cin="${escapeHtml(c.company_number)}"
                aria-pressed="${isCompared ? "true" : "false"}"
              >
                ${isCompared ? "Added ✓" : "+ Compare"}
              </button>
            </div>
          </div>
          ${notesRow}
          <dl class="card-meta">
            <div class="meta-item">
              <dt class="meta-label">Company Number (CIN)</dt>
              <dd class="meta-value cin-row">
                <code class="cin-code">${highlightText(c.company_number, queryUsed)}</code>
                <button type="button" class="copy-cin-btn" data-cin="${escapeHtml(c.company_number)}" aria-label="Copy CIN ${escapeHtml(c.company_number)}">
                  Copy
                </button>
              </dd>
            </div>
            <div class="meta-item">
              <dt class="meta-label">State</dt>
              <dd class="meta-value">${escapeHtml(c.state)}</dd>
            </div>
            <div class="meta-item">
              <dt class="meta-label">Incorporated</dt>
              <dd class="meta-value">${formatDate(c.incorporated)}</dd>
            </div>
            <div class="meta-item">
              <dt class="meta-label">Paid-up Capital</dt>
              <dd class="meta-value">${formatCapital(c.paidUpCapital)}</dd>
            </div>
          </dl>
        </li>
      `;
    });

    resultsList.innerHTML = htmlCards.join("");

    const remaining = total - showingCount;
    if (remaining > 0) {
      loadMoreWrap.hidden = false;
      const nextBatch = Math.min(PAGE_SIZE, remaining);
      loadMoreBtn.textContent = `Show ${nextBatch} more (${remaining} remaining)`;
    } else {
      loadMoreWrap.hidden = true;
    }
  }

  // ==========================================================================
  // Autocomplete Recommendation Dropdown
  // ==========================================================================

  function updateSuggestions() {
    const rawQuery = searchInput.value;
    if (!rawQuery.trim() || allCompanies.length === 0) {
      hideSuggestions();
      return;
    }

    const suggestions = window.CompanySearch.getSuggestions(
      allCompanies,
      rawQuery,
      { state: stateFilter.value, status: getSelectedStatus() },
      8
    );

    // Boost suggestions that match frequently searched companies
    suggestions.sort((a, b) => {
      const freqA = popularityMap[a.fillValue] || 0;
      const freqB = popularityMap[b.fillValue] || 0;
      if (freqB !== freqA && Math.abs(b.score - a.score) < 60) {
        return freqB - freqA;
      }
      return b.score - a.score;
    });

    currentSuggestions = suggestions;
    activeSuggestionIndex = -1;
    searchInput.removeAttribute("aria-activedescendant");

    if (suggestions.length === 0) {
      hideSuggestions();
      return;
    }

    const queryClean = rawQuery.trim();
    suggestionsList.innerHTML = suggestions
      .map((item, idx) => {
        const optionId = `suggestion-opt-${idx}`;
        return `
          <li
            id="${optionId}"
            class="suggestion-item"
            role="option"
            aria-selected="false"
            data-index="${idx}"
          >
            <div class="suggestion-main">
              <span class="suggestion-name">${highlightText(item.title, queryClean)}</span>
              <span class="suggestion-badge">${escapeHtml(item.badge)}</span>
            </div>
            <span class="suggestion-sub">${escapeHtml(item.subtitle)}</span>
          </li>
        `;
      })
      .join("");

    suggestionsList.hidden = false;
    searchInput.setAttribute("aria-expanded", "true");
  }

  function hideSuggestions() {
    currentSuggestions = [];
    activeSuggestionIndex = -1;
    suggestionsList.hidden = true;
    suggestionsList.innerHTML = "";
    searchInput.setAttribute("aria-expanded", "false");
    searchInput.removeAttribute("aria-activedescendant");
  }

  function highlightSuggestion(newIndex) {
    const items = suggestionsList.querySelectorAll(".suggestion-item");
    if (items.length === 0) return;

    items.forEach((el, i) => {
      const isSelected = i === newIndex;
      el.classList.toggle("is-highlighted", isSelected);
      el.setAttribute("aria-selected", isSelected ? "true" : "false");
    });

    activeSuggestionIndex = newIndex;
    if (newIndex >= 0 && items[newIndex]) {
      searchInput.setAttribute("aria-activedescendant", items[newIndex].id);
      items[newIndex].scrollIntoView({ block: "nearest" });
    } else {
      searchInput.removeAttribute("aria-activedescendant");
    }
  }

  function selectSuggestion(index) {
    const chosen = currentSuggestions[index];
    if (!chosen) return;

    searchInput.value = chosen.fillValue;
    hideSuggestions();
    recordRecentSearch(chosen.fillValue);

    // Boost popularity for companies matching this suggestion
    const matching = allCompanies.filter(
      (c) => c.name === chosen.title || c.company_number === chosen.fillValue
    );
    matching.slice(0, 2).forEach((c) => boostCompanyFrequency(c.company_number));

    runSearch(true);
    searchInput.focus();
  }

  function resetAll() {
    searchInput.value = "";
    stateFilter.value = "";
    sortFilter.value = "relevance";
    statusRadios.forEach((r) => {
      r.checked = r.value === "";
    });
    hideSuggestions();
    runSearch(true);
    searchInput.focus();
  }

  // ==========================================================================
  // Event Listeners
  // ==========================================================================

  const searchSubmitBtn = searchForm.querySelector(".search-submit-btn");

  searchForm.addEventListener("submit", (event) => {
    event.preventDefault();
    clearTimeout(debounceTimer);
    clearTimeout(recentTimer);
    hideSuggestions();

    if (searchSubmitBtn) {
      searchSubmitBtn.classList.add("is-pressed");
      setTimeout(() => searchSubmitBtn.classList.remove("is-pressed"), 180);
    }

    runSearch(true);
    if (searchInput.value.trim()) {
      recordRecentSearch(searchInput.value);
      if (currentMatches.length > 0 && currentMatches.length <= 5) {
        currentMatches.slice(0, 2).forEach((hit) => boostCompanyFrequency(hit.company.company_number));
        runSearch(true);
      }
    }
    resultsSummary.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });

  searchInput.addEventListener("keydown", (event) => {
    const dropdownOpen = !suggestionsList.hidden && currentSuggestions.length > 0;

    if (event.key === "ArrowDown" && dropdownOpen) {
      event.preventDefault();
      const next = activeSuggestionIndex < currentSuggestions.length - 1 ? activeSuggestionIndex + 1 : 0;
      highlightSuggestion(next);
      return;
    }

    if (event.key === "ArrowUp" && dropdownOpen) {
      event.preventDefault();
      const prev = activeSuggestionIndex > 0 ? activeSuggestionIndex - 1 : currentSuggestions.length - 1;
      highlightSuggestion(prev);
      return;
    }

    if (event.key === "Escape" && dropdownOpen) {
      event.preventDefault();
      hideSuggestions();
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      if (event.isComposing || event.keyCode === 229) return;
      if (dropdownOpen && activeSuggestionIndex >= 0) {
        selectSuggestion(activeSuggestionIndex);
        return;
      }
      searchForm.requestSubmit();
    }
  });

  searchInput.addEventListener("input", () => {
    updateSuggestions();
    clearTimeout(debounceTimer);
    clearTimeout(recentTimer);

    debounceTimer = setTimeout(() => runSearch(true), 120);
    recentTimer = setTimeout(() => {
      if (searchInput.value.trim().length >= 3) {
        recordRecentSearch(searchInput.value);
      }
    }, 1200);
  });

  searchInput.addEventListener("focus", () => {
    if (searchInput.value.trim()) {
      updateSuggestions();
    }
  });

  suggestionsList.addEventListener("mousedown", (event) => {
    const item = event.target.closest(".suggestion-item");
    if (!item) return;
    event.preventDefault();
    selectSuggestion(Number(item.dataset.index));
  });

  document.addEventListener("click", (event) => {
    if (searchAutocomplete && !searchAutocomplete.contains(event.target)) {
      hideSuggestions();
    }
  });

  clearSearchBtn.addEventListener("click", () => {
    searchInput.value = "";
    hideSuggestions();
    runSearch(true);
    searchInput.focus();
  });

  stateFilter.addEventListener("change", () => {
    if (!suggestionsList.hidden) updateSuggestions();
    runSearch(true);
  });

  sortFilter.addEventListener("change", () => runSearch(true));

  statusRadios.forEach((radio) => {
    radio.addEventListener("change", () => {
      if (!suggestionsList.hidden) updateSuggestions();
      runSearch(true);
    });
  });

  exampleChips.forEach((chip) => {
    chip.addEventListener("click", () => {
      const q = chip.dataset.query || "";
      searchInput.value = q;
      hideSuggestions();
      recordRecentSearch(q);
      runSearch(true);
      searchInput.focus();
    });
  });

  recentChips.addEventListener("click", (event) => {
    const btn = event.target.closest(".recent-chip");
    if (!btn) return;
    searchInput.value = btn.dataset.query || "";
    hideSuggestions();
    runSearch(true);
    searchInput.focus();
  });

  clearRecentBtn.addEventListener("click", () => {
    recentSearches = [];
    saveJson(RECENT_KEY, []);
    renderRecentSearches();
  });

  similarList.addEventListener("click", (event) => {
    const btn = event.target.closest(".similar-btn");
    if (!btn) return;
    const name = btn.dataset.name || "";
    if (btn.dataset.resetFilters === "true") {
      stateFilter.value = "";
      statusRadios.forEach((r) => {
        r.checked = r.value === "";
      });
    }
    searchInput.value = name;
    recordRecentSearch(name);
    runSearch(true);
  });

  exportCsvBtn.addEventListener("click", exportFilteredCsv);
  resetAllBtn.addEventListener("click", resetAll);
  emptyResetBtn.addEventListener("click", resetAll);

  loadMoreBtn.addEventListener("click", () => {
    visibleCount += PAGE_SIZE;
    const state = stateFilter.value;
    const status = getSelectedStatus();
    const queryUsed = searchInput.value.slice(0, window.CompanySearch.MAX_QUERY_LENGTH).trim();
    renderResults(queryUsed, state, status);
  });

  // Event delegation on result cards for Copy CIN and + Compare buttons
  resultsList.addEventListener("click", async (event) => {
    const compareBtn = event.target.closest(".compare-toggle-btn");
    if (compareBtn) {
      toggleCompareCompany(compareBtn.dataset.cin);
      return;
    }

    const copyBtn = event.target.closest(".copy-cin-btn");
    if (!copyBtn) return;
    const cin = copyBtn.dataset.cin;
    if (!cin) return;

    boostCompanyFrequency(cin);

    try {
      await navigator.clipboard.writeText(cin);
      copyBtn.textContent = "Copied!";
      copyBtn.classList.add("is-copied");
      setTimeout(() => {
        copyBtn.textContent = "Copy";
        copyBtn.classList.remove("is-copied");
      }, 1400);
    } catch {
      copyBtn.textContent = cin;
    }
  });

  // Compare sidebar events
  compareSidebarList.addEventListener("click", (event) => {
    const btn = event.target.closest(".compare-item-remove");
    if (!btn) return;
    toggleCompareCompany(btn.dataset.cin);
  });

  clearCompareBtn.addEventListener("click", () => {
    compareCins = [];
    saveJson(COMPARE_KEY, []);
    renderCompareSidebar();
    runSearch(false);
  });

  openComparePageBtn.addEventListener("click", (event) => {
    if (compareCins.length < 2) {
      event.preventDefault();
      queryNotice.textContent = "Please select at least 2 companies (+ Compare) before opening the comparison page.";
      queryNotice.hidden = false;
    }
  });

  /**
   * Loads companies.csv on startup and initializes the page.
   */
  async function init() {
    renderRecentSearches();

    try {
      const response = await fetch("./companies.csv");
      if (!response.ok) {
        throw new Error(`Could not load companies.csv (HTTP ${response.status})`);
      }
      const csvText = await response.text();
      const rawRows = parseCsv(csvText);
      allCompanies = window.CompanySearch.prepareCompanies(rawRows);

      datasetBadge.textContent = `${allCompanies.length} Registered Companies`;
      populateStates(allCompanies);
      restoreSearchState();
      renderCompareSidebar();
      runSearch(true);
    } catch (err) {
      resultsSummary.textContent = "Unable to load company data";
      errorBanner.hidden = false;
      errorBanner.textContent =
        "Could not load companies.csv. If you opened index.html directly from your file explorer (file://), please run a local web server (for example: python -m http.server) or open the hosted link.";
      console.error(err);
    }
  }

  init();
})();
