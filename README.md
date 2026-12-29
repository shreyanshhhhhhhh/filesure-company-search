# FileSure Company Search

A responsive, typo-tolerant Indian Company & LLP search web application built over the 600-company dataset (`companies.csv`).

- **Live Search Page:** https://shreyanshhhhhhhh.github.io/filesure-company-search/
- **Live Compare Page:** https://shreyanshhhhhhhh.github.io/filesure-company-search/compare.html
- **GitHub Repository:** https://github.com/shreyanshhhhhhhh/filesure-company-search
- **Unedited AI Chat Log:** [`ai-chats/antigravity-chat.md`](ai-chats/antigravity-chat.md)

---

## Note for Reviewers & Interviewers

This project was built iteratively using **Google Antigravity** with a focus on **clear prompting, simple zero-build architecture, real verification, and catching/fixing edge cases**. Rather than using heavy frameworks or black-box search libraries, every piece of the search engine, ranking, autocomplete, comparison view, and UI is written in plain, readable HTML, CSS, and Vanilla JavaScript so anyone can inspect and modify it live.

---

## How I Built This (Chat-Flow Walkthrough)

Below is the exact step-by-step progression of what I asked for and how each feature was steered, tested, and refined:

### Step 1 — Understand the Problem & Build the Core Search (`index.html`, `search.js`, `app.js`, `companies.csv`)
- **What I asked:** Explain the FileSure problem statement first, analyze `companies.csv`, and build a clean, easy-to-understand search page step by step that I can modify live in an interview.
- **What was built:**
  - Inspected `companies.csv` (600 companies across 10 states and 4 statuses, 90 `old_name` entries, and exact duplicate "near-twin" names like 5 entries for `Manthan Logistics Private Limited`, including 2 Active entries in Telangana).
  - Built a custom search engine (`search.js`) with abbreviation normalization (`Pvt Ltd` ↔ `Private Limited`, `(India)` ↔ `India`), Damerau-Levenshtein edit-distance matching for typos (`Chnadika Textils` → `Chandika Textiles`), spaceless matching (`Blue Peak` ↔ `Bluepeak`), `old_name` matching (`Everline Foods Pvt Ltd`), and exact/partial/typo `company_number` (CIN) matching.
  - Displayed all distinguishing fields on every card (CIN with 1-click Copy, State, Status badge, Incorporated Date, Paid-up Capital in INR, and `Formerly: ...`) plus State and Status filters.
- **Bugs caught & fixed:**
  - *Search noise bug:* Searching `"Manthan Logistics"` initially returned unrelated `* Logistics` companies because 1-of-2 word matches (`coverage >= 0.5`) were allowed. Tightened multi-word coverage to `>= 0.65` in `search.js` and verified with `node test-search.js`.
  - *Card alignment bug:* Browser default `40px` left margin on `<dd class="meta-value">` indented field values and wrapped 21-digit CINs. Reset `margin: 0` and adjusted grid columns.

### Step 2 — Full Responsiveness, Smooth Landing & UI Transitions (`style.css`, `app.js`)
- **What I asked:** Make the webpage fully responsive across screen sizes, add smooth landing entrance animations and subtle UI transitions on search/hover/click, and refine the visual polish.
- **What was built:**
  - Added GPU-friendly `@keyframes` landing animations (`fadeSlideDown`, `fadeSlideUp`) respecting `prefers-reduced-motion`, staggered card entrance transitions, hover lift on cards, Search button press feedback, active sample-chip highlighting, and green `Copied!` button transitions.
  - Verified zero horizontal overflow at `1280px`, `768px`, `375px`, and `320px` and fixed `"Copied!"` button width (`min-width: 60px`) so it stays on one line.

### Step 3 — First-Letter & Half-Name Recommendation Dropdown + Red–Orange–Yellow Theme (`index.html`, `style.css`, `search.js`, `app.js`)
- **What I asked:** Add a recommendation dropdown whenever the user types even the first letter or half a company name, switch the UI palette to warm red–orange–yellow colors, and add a light ambient webpage background.
- **What was built:**
  - Added `getSuggestions()` in `search.js` and an accessible combobox/listbox dropdown (`#suggestions-list`) with `ArrowDown`/`ArrowUp`/`Enter`/`Escape` keyboard support and mouse selection. Works from 1 letter (`c`, `m`), half names (`manth`, `everline`), CIN prefixes (`u1648`), and half-typed typos (`chnad`).
  - Switched the theme to a warm crimson-red, orange, and soft amber/yellow palette over a light warm ivory-peach gradient background.
- **Bug caught & fixed:**
  - *Stacking overlap bug:* Animated `.results-toolbar` and the State `<select>` overlapped the open dropdown because `transform` animations create stacking contexts. Fixed `z-index` layering (`.site-header` `60`, `.search-autocomplete` `50`, `.search-panel` `30`) and verified in the browser.

### Step 4 — Subtle Typography, Search Ranking, Recent Searches, Intelligent Empty States, CSV Export & Dedicated Compare Page
- **What I asked:**
  1. Choose a subtle, refined font pairing instead of default system fonts.
  2. Add search ranking, recent searches, and make frequently searched companies appear higher/faster.
  3. Build intelligent empty states that suggest similar companies instead of a dead-end "no results" screen.
  4. Allow exporting the current results to CSV while preserving filter/search state.
  5. Add a Compare Companies sidebar that opens a dedicated comparison view on a separate page.
- **What was built:**
  - **Typography:** Added `Plus Jakarta Sans` (UI/headings) and `JetBrains Mono` (21-character CINs).
  - **Ranking, Frequency & Cache:** Added a `Rank / Sort by` control (Relevance + Popularity, Paid-up Capital High→Low, Newest Incorporated, Name A→Z), `localStorage` frequency boost (`popularityMap` + `"Frequently searched"` badge), an in-memory `searchCache`, and clickable `Recent:` search chips.
  - **Intelligent Empty States:** Added `findSimilarCompanies()` in `search.js` so queries like `"Manthan Airlines"` or cross-state queries show `"Did you mean one of these similar companies?"` with clickable cards (and automatically detect matches in other states/statuses).
  - **CSV Export & State Sync:** Added `Export CSV (N)` in the toolbar exporting the currently filtered/sorted rows, and synced `q`, `state`, `status`, and `sort` to URL parameters + `localStorage`.
  - **Compare Sidebar + Separate Page (`compare.html`, `compare.js`):** Added `+ Compare` toggles on cards, a sticky right sidebar (`Compare Companies`), and a dedicated `compare.html` page showing a side-by-side table with automatic `Differs` badges, proportional Paid-up Capital bars, `Export Comparison CSV`, and `← Back to Search` state restoration.
- **Bug caught & fixed:**
  - *Hidden row CSS override:* `.recent-searches-row` used `display: flex`, which overrode HTML `hidden` on initial load. Added `[hidden] { display: none !important; }` in `style.css`.

---

## Project Structure

```text
├── index.html                  # Main search page, recommendation dropdown & Compare sidebar
├── compare.html                # Dedicated side-by-side company comparison page
├── style.css                   # Responsive warm red-orange-yellow styling & animations
├── search.js                   # Normalization, fuzzy edit-distance, ranking, cache & suggestions
├── app.js                      # Search UI, recent searches, CSV export, empty states & sidebar
├── compare.js                  # Separate comparison table, difference detection & CSV export
├── companies.csv               # 600-company dataset
├── test-search.js              # Automated Node assertions for search & suggestion logic
└── ai-chats/                   # Unedited AI chat export (.md)
```

---

## Running Locally & Testing

Because browsers block `fetch('./companies.csv')` on `file://` URLs, serve the folder with any static server when testing locally (the hosted GitHub Pages link works directly with no setup or login):

```bash
python -m http.server 8000
```

Run the automated search engine unit tests:

```bash
node test-search.js
```
