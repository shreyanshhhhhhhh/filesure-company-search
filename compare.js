/* ==========================================================================
   compare.js - Side-by-Side Company Comparison Page
   ========================================================================== */

(function () {
  const COMPARE_KEY = "filesure_compare_cins";
  const STATE_KEY = "filesure_search_state";

  const backToSearchLink = document.getElementById("back-to-search-link");
  const exportCompareCsvBtn = document.getElementById("export-compare-csv-btn");
  const clearAllCompareBtn = document.getElementById("clear-all-compare-btn");
  const compareError = document.getElementById("compare-error");
  const compareEmpty = document.getElementById("compare-empty");
  const compareTableSection = document.getElementById("compare-table-section");
  const compareThead = document.getElementById("compare-thead");
  const compareTbody = document.getElementById("compare-tbody");
  const loadSampleTwinsBtn = document.getElementById("load-sample-twins-btn");

  let allCompanies = [];
  let selectedCins = [];

  function parseCsv(csvText) {
    const lines = csvText.trim().split(/\r?\n/);
    if (lines.length < 2) return [];
    const headers = lines[0].split(",").map((h) => h.trim());
    return lines.slice(1).filter((l) => l.trim()).map((line) => {
      const vals = line.split(",");
      const row = {};
      headers.forEach((h, i) => {
        row[h] = (vals[i] || "").trim();
      });
      return row;
    });
  }

  function escapeHtml(text) {
    return String(text || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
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

  function getAgeYears(isoDate) {
    if (!isoDate) return "";
    const year = Number(isoDate.split("-")[0]);
    if (!year) return "";
    const age = new Date().getFullYear() - year;
    return age >= 0 ? ` (${age} yrs)` : "";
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

  function getStatusClass(status) {
    return "status-" + status.toLowerCase().replace(/\s+/g, "-");
  }

  function loadSelectedCins() {
    // Allow deep-linking with ?cins=CIN1,CIN2 or fall back to localStorage
    const params = new URLSearchParams(window.location.search);
    const urlCins = params.get("cins");
    if (urlCins) {
      const list = urlCins.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 4);
      localStorage.setItem(COMPARE_KEY, JSON.stringify(list));
      return list;
    }
    try {
      const saved = JSON.parse(localStorage.getItem(COMPARE_KEY) || "[]");
      return Array.isArray(saved) ? saved.slice(0, 4) : [];
    } catch {
      return [];
    }
  }

  function saveSelectedCins(cins) {
    selectedCins = cins;
    localStorage.setItem(COMPARE_KEY, JSON.stringify(cins));
  }

  /**
   * Restores the exact search/filter URL query when going back to Search.
   */
  function syncBackLink() {
    try {
      const savedState = JSON.parse(localStorage.getItem(STATE_KEY) || "{}");
      const params = new URLSearchParams();
      if (savedState.q) params.set("q", savedState.q);
      if (savedState.state) params.set("state", savedState.state);
      if (savedState.status) params.set("status", savedState.status);
      if (savedState.sort && savedState.sort !== "relevance") params.set("sort", savedState.sort);
      const qs = params.toString();
      backToSearchLink.href = qs ? `index.html?${qs}` : "index.html";
    } catch {
      backToSearchLink.href = "index.html";
    }
  }

  function renderComparison() {
    const compared = selectedCins
      .map((cin) => allCompanies.find((c) => c.company_number === cin))
      .filter(Boolean);

    if (compared.length === 0) {
      compareTableSection.hidden = true;
      exportCompareCsvBtn.hidden = true;
      clearAllCompareBtn.hidden = true;
      compareEmpty.hidden = false;
      return;
    }

    compareEmpty.hidden = true;
    compareTableSection.hidden = false;
    exportCompareCsvBtn.hidden = false;
    clearAllCompareBtn.hidden = false;
    exportCompareCsvBtn.textContent = `Export Comparison CSV (${compared.length})`;

    const maxCapital = Math.max(...compared.map((c) => c.paidUpCapital || 0), 1);

    // Header row: Company Name + Remove button
    compareThead.innerHTML = `
      <tr>
        <th scope="col" class="compare-attr-col">Attribute</th>
        ${compared
          .map(
            (c) => `
          <th scope="col" class="compare-company-col">
            <div class="compare-col-head">
              <span class="compare-col-name">${escapeHtml(c.name)}</span>
              <button
                type="button"
                class="compare-remove-btn"
                data-cin="${escapeHtml(c.company_number)}"
                aria-label="Remove ${escapeHtml(c.name)}"
              >
                Remove
              </button>
            </div>
          </th>
        `
          )
          .join("")}
      </tr>
    `;

    const rows = [
      {
        label: "Company Number (CIN)",
        values: compared.map((c) => c.company_number),
        render: (c) => `<code class="cin-code">${escapeHtml(c.company_number)}</code>`
      },
      {
        label: "Status",
        values: compared.map((c) => c.status),
        render: (c) => `<span class="status-badge ${getStatusClass(c.status)}">${escapeHtml(c.status)}</span>`
      },
      {
        label: "State",
        values: compared.map((c) => c.state),
        render: (c) => escapeHtml(c.state)
      },
      {
        label: "Incorporated",
        values: compared.map((c) => c.incorporated),
        render: (c) => `${formatDate(c.incorporated)}<span class="compare-age">${getAgeYears(c.incorporated)}</span>`
      },
      {
        label: "Paid-up Capital",
        values: compared.map((c) => String(c.paidUpCapital)),
        render: (c) => {
          const pct = Math.round(((c.paidUpCapital || 0) / maxCapital) * 100);
          return `
            <div class="capital-compare-cell">
              <span>${formatCapital(c.paidUpCapital)}</span>
              <div class="capital-bar-track" aria-hidden="true">
                <div class="capital-bar-fill" style="width: ${pct}%"></div>
              </div>
            </div>
          `;
        }
      },
      {
        label: "Former Name (Old Name)",
        values: compared.map((c) => c.old_name || "—"),
        render: (c) => (c.old_name ? `<strong>${escapeHtml(c.old_name)}</strong>` : `<span class="muted-dash">None recorded</span>`)
      }
    ];

    compareTbody.innerHTML = rows
      .map((row) => {
        const hasDifference = compared.length > 1 && new Set(row.values).size > 1;
        return `
          <tr class="${hasDifference ? "row-differs" : ""}">
            <th scope="row" class="compare-row-label">
              <span>${row.label}</span>
              ${hasDifference ? `<span class="diff-badge">Differs</span>` : ""}
            </th>
            ${compared.map((c) => `<td>${row.render(c)}</td>`).join("")}
          </tr>
        `;
      })
      .join("");
  }

  function downloadCsv(companies) {
    const headers = ["company_number", "name", "old_name", "state", "incorporated", "status", "paid_up_capital_inr"];
    const escapeCell = (val) => {
      const s = String(val ?? "");
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [
      headers.join(","),
      ...companies.map((c) => headers.map((h) => escapeCell(c[h])).join(","))
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "filesure-company-comparison.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  compareThead.addEventListener("click", (event) => {
    const btn = event.target.closest(".compare-remove-btn");
    if (!btn) return;
    const cin = btn.dataset.cin;
    saveSelectedCins(selectedCins.filter((id) => id !== cin));
    renderComparison();
  });

  clearAllCompareBtn.addEventListener("click", () => {
    saveSelectedCins([]);
    renderComparison();
  });

  exportCompareCsvBtn.addEventListener("click", () => {
    const compared = selectedCins
      .map((cin) => allCompanies.find((c) => c.company_number === cin))
      .filter(Boolean);
    if (compared.length > 0) downloadCsv(compared);
  });

  loadSampleTwinsBtn.addEventListener("click", () => {
    const twins = allCompanies
      .filter((c) => c.name === "Manthan Logistics Private Limited")
      .slice(0, 3)
      .map((c) => c.company_number);
    saveSelectedCins(twins);
    renderComparison();
  });

  async function init() {
    syncBackLink();
    selectedCins = loadSelectedCins();

    try {
      const response = await fetch("./companies.csv");
      if (!response.ok) throw new Error("Failed to load companies.csv");
      const csvText = await response.text();
      allCompanies = window.CompanySearch.prepareCompanies(parseCsv(csvText));
      renderComparison();
    } catch (err) {
      compareError.hidden = false;
      compareError.textContent = "Could not load companies.csv. Please open this page from the local or hosted server.";
      console.error(err);
    }
  }

  init();
})();
