/* ==========================================================================
   search.js - Simple, Explainable Company Search Engine
   ==========================================================================
   How a search works (from input to ranked results):
   1. Clean & normalize the query (lowercase, expand "Pvt Ltd" -> "private limited").
   2. Check if the query matches the 21-character Company Number (CIN).
   3. Otherwise, score both the current `name` and `old_name`:
      - Exact normalized match or substring match gets the highest score.
      - Word-by-word fuzzy matching handles typos (e.g. "Chnadika" -> "Chandika")
        using edit distance (insert, delete, replace, or adjacent letter swap).
      - Spaceless matching catches missing/extra spaces ("Blue Peak" -> "Bluepeak").
   4. Filter by State and Status, then sort by best match score.
   ========================================================================== */

(function (root) {
  const MAX_QUERY_LENGTH = 120;

  // Generic legal words that appear in almost every Indian company name.
  // We avoid matching a company ONLY because both contain "private" or "limited".
  const GENERIC_WORDS = new Set([
    "private",
    "limited",
    "india",
    "co",
    "company",
    "llp"
  ]);

  /**
   * Normalizes text so variations like "Pvt. Ltd.", "(India)", and extra spaces
   * compare cleanly against official MCA names.
   */
  function normalizeText(text) {
    if (!text) return "";

    return String(text)
      .toLowerCase()
      .replace(/&/g, " and ")
      // Remove punctuation like parentheses, dots, commas, hyphens
      .replace(/[().,/\-_'"`]+/g, " ")
      // Expand common abbreviations into full words
      .replace(/\bpvt\b/g, "private")
      .replace(/\bltd\b/g, "limited")
      .replace(/\bco\b/g, "company")
      // Collapse multiple spaces into one
      .replace(/\s+/g, " ")
      .trim();
  }

  /**
   * Splits normalized text into an array of words.
   */
  function tokenize(normalizedText) {
    if (!normalizedText) return [];
    return normalizedText.split(" ").filter(Boolean);
  }

  /**
   * Counts how many single-character edits (insert, delete, replace, or swap
   * of two neighboring letters) separate word `a` and word `b`.
   * Example: editDistance("chnadika", "chandika") === 1
   */
  function editDistance(a, b) {
    const lenA = a.length;
    const lenB = b.length;

    if (a === b) return 0;
    if (lenA === 0) return lenB;
    if (lenB === 0) return lenA;

    // Create a (lenA + 1) x (lenB + 1) grid
    const dp = Array.from({ length: lenA + 1 }, () => new Array(lenB + 1).fill(0));

    for (let i = 0; i <= lenA; i++) dp[i][0] = i;
    for (let j = 0; j <= lenB; j++) dp[0][j] = j;

    for (let i = 1; i <= lenA; i++) {
      for (let j = 1; j <= lenB; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;

        let best = Math.min(
          dp[i - 1][j] + 1,      // deletion
          dp[i][j - 1] + 1,      // insertion
          dp[i - 1][j - 1] + cost // substitution
        );

        // Adjacent letter swap (transposition), e.g., "na" <-> "an"
        if (
          i > 1 &&
          j > 1 &&
          a[i - 1] === b[j - 2] &&
          a[i - 2] === b[j - 1]
        ) {
          best = Math.min(best, dp[i - 2][j - 2] + 1);
        }

        dp[i][j] = best;
      }
    }

    return dp[lenA][lenB];
  }

  /**
   * Returns how many typos we allow for a word of a given length.
   */
  function maxAllowedTypos(wordLength) {
    if (wordLength <= 2) return 0;
    if (wordLength <= 5) return 1;
    return 2;
  }

  /**
   * Checks if a cleaned query looks like a Company Number (CIN) or serial part.
   */
  function looksLikeCin(cleanCinQuery) {
    if (cleanCinQuery.length < 4) return false;
    const hasDigit = /\d/.test(cleanCinQuery);
    const hasLetter = /[A-Z]/.test(cleanCinQuery);
    const onlyAlphanumeric = /^[A-Z0-9]+$/.test(cleanCinQuery);
    if (!onlyAlphanumeric || !hasDigit) return false;
    // Either pure digits like "100685" or alphanumeric code like "U16488TG"
    return !hasLetter || cleanCinQuery.length >= 6;
  }

  /**
   * Scores how well a single query matches a company's name or old_name.
   * Returns { score, isFuzzy } or null if there is no meaningful match.
   */
  function scoreNameField(queryNorm, queryTokens, targetNorm, targetTokens) {
    if (!targetNorm || queryTokens.length === 0) return null;

    // 1. Exact full match after normalizing abbreviations
    if (targetNorm === queryNorm) {
      return { score: 1000, isFuzzy: false };
    }

    // 2. Full query appears as a continuous phrase inside the target name
    if (targetNorm.includes(queryNorm)) {
      const startsAtBeginning = targetNorm.startsWith(queryNorm);
      return { score: startsAtBeginning ? 920 : 860, isFuzzy: false };
    }

    // 3. Spaceless match (handles "Blue Peak" <-> "Bluepeak" or "chandikatextiles")
    const queryJoined = queryTokens.join("");
    const targetJoined = targetTokens.join("");
    if (queryJoined.length >= 4 && targetJoined.includes(queryJoined)) {
      return { score: 820, isFuzzy: false };
    }

    // 4. Word-by-word matching (handles typos and reordered/omitted words)
    const distinctiveQueryTokens = queryTokens.filter((w) => !GENERIC_WORDS.has(w));
    const activeTokens = distinctiveQueryTokens.length > 0 ? distinctiveQueryTokens : queryTokens;

    let totalTokenScore = 0;
    let matchedCount = 0;
    let usedFuzzy = false;

    for (const qWord of activeTokens) {
      let bestWordScore = 0;
      let wordUsedFuzzy = false;

      for (const tWord of targetTokens) {
        if (tWord === qWord) {
          bestWordScore = Math.max(bestWordScore, 1.0);
          break;
        }
        if (tWord.startsWith(qWord) && qWord.length >= 2) {
          bestWordScore = Math.max(bestWordScore, 0.9);
        } else if (tWord.includes(qWord) && qWord.length >= 4) {
          bestWordScore = Math.max(bestWordScore, 0.8);
        } else {
          const allowed = maxAllowedTypos(Math.max(qWord.length, tWord.length));
          if (allowed > 0 && Math.abs(qWord.length - tWord.length) <= allowed) {
            const dist = editDistance(qWord, tWord);
            if (dist <= allowed) {
              const fuzzyScore = dist === 1 ? 0.72 : 0.58;
              if (fuzzyScore > bestWordScore) {
                bestWordScore = fuzzyScore;
                wordUsedFuzzy = true;
              }
            }
          }
        }
      }

      if (bestWordScore > 0) {
        matchedCount += 1;
        totalTokenScore += bestWordScore;
        if (wordUsedFuzzy) usedFuzzy = true;
      }
    }

    if (matchedCount === 0) {
      // Last fallback: check edit distance on the whole joined distinctive query
      // (catches e.g. "chandika textils" typed as "chandikatextls" against "chandikatextiles")
      if (queryJoined.length >= 6) {
        const targetPrefix = targetJoined.slice(0, queryJoined.length + 2);
        const dist = editDistance(queryJoined, targetPrefix);
        if (dist <= 2) {
          return { score: 520 - dist * 40, isFuzzy: true };
        }
      }
      return null;
    }

    const coverage = matchedCount / activeTokens.length;
    // When user types 2+ distinctive words, require strong overlap:
    // - 2 words -> both words must match (avoids returning 60 unrelated "* Logistics" companies)
    // - 3+ words -> at least 65% of words must match
    if (activeTokens.length >= 2 && coverage < 0.65) {
      return null;
    }

    // Also reward matching any suffix words the user typed (e.g. "Limited" vs "Private Limited")
    let suffixBonus = 0;
    for (const qWord of queryTokens) {
      if (GENERIC_WORDS.has(qWord) && targetTokens.includes(qWord)) {
        suffixBonus += 15;
      }
    }

    const avgQuality = totalTokenScore / activeTokens.length;
    const score = Math.round(coverage * 450 + avgQuality * 300 + suffixBonus);

    return { score, isFuzzy: usedFuzzy };
  }

  /**
   * Precomputes normalized fields once when CSV loads so searching stays instant.
   */
  function prepareCompanies(rawRows) {
    const nameCounts = {};
    for (const row of rawRows) {
      nameCounts[row.name] = (nameCounts[row.name] || 0) + 1;
    }

    return rawRows.map((row) => {
      const nameNorm = normalizeText(row.name);
      const oldNameNorm = normalizeText(row.old_name);
      return {
        ...row,
        paidUpCapital: Number(row.paid_up_capital_inr) || 0,
        cinUpper: String(row.company_number || "").trim().toUpperCase(),
        nameNorm,
        nameTokens: tokenize(nameNorm),
        oldNameNorm,
        oldNameTokens: tokenize(oldNameNorm),
        sameNameCount: nameCounts[row.name] || 1
      };
    });
  }

  /**
   * Evaluates one company against a prepared query.
   * Returns { company, score, matchReason } or null.
   */
  function matchCompany(company, queryInfo) {
    const { norm, tokens, cinClean, isCinLike } = queryInfo;

    // A. Check Company Number (CIN)
    if (cinClean.length >= 3) {
      if (company.cinUpper === cinClean) {
        return { company, score: 1200, matchReason: "Exact Company Number (CIN)" };
      }
      if (company.cinUpper.includes(cinClean)) {
        return { company, score: 960, matchReason: "Matches Company Number (CIN)" };
      }
      // Allow up to 2 typos if the user typed something close to a full 21-char CIN
      if (isCinLike && cinClean.length >= 12 && Math.abs(company.cinUpper.length - cinClean.length) <= 2) {
        const dist = editDistance(cinClean, company.cinUpper);
        if (dist <= 2) {
          return { company, score: 780 - dist * 50, matchReason: "Close Company Number (CIN)" };
        }
      }
    }

    // B. Check Current Name and Old Name
    const nameMatch = scoreNameField(norm, tokens, company.nameNorm, company.nameTokens);
    const oldMatch = company.oldNameNorm
      ? scoreNameField(norm, tokens, company.oldNameNorm, company.oldNameTokens)
      : null;

    // Slightly prefer current name matches when scores tie
    const nameScore = nameMatch ? nameMatch.score + 40 : -1;
    const oldScore = oldMatch ? oldMatch.score : -1;

    if (nameScore < 0 && oldScore < 0) {
      return null;
    }

    if (nameScore >= oldScore) {
      return {
        company,
        score: nameScore,
        matchReason: nameMatch.isFuzzy ? "Close spelling match" : "Matches company name"
      };
    }

    return {
      company,
      score: oldScore,
      matchReason: oldMatch.isFuzzy ? "Close match on old name" : "Matches old name"
    };
  }

  // Lightweight cache so repeated or frequent queries return instantly
  const searchCache = new Map();

  function clearSearchCache() {
    searchCache.clear();
  }

  /**
   * Sorts search hits by the chosen ranking option (relevance, capital, date, or name).
   */
  function sortResults(items, sortBy) {
    return items.slice().sort((a, b) => {
      if (sortBy === "capital-desc") {
        if (b.company.paidUpCapital !== a.company.paidUpCapital) {
          return b.company.paidUpCapital - a.company.paidUpCapital;
        }
      } else if (sortBy === "newest") {
        if (b.company.incorporated !== a.company.incorporated) {
          return b.company.incorporated.localeCompare(a.company.incorporated);
        }
      } else if (sortBy === "name-asc") {
        const nameCmp = a.company.name.localeCompare(b.company.name);
        if (nameCmp !== 0) return nameCmp;
      } else {
        // Default: relevance + frequency ranking
        if (b.score !== a.score) return b.score - a.score;
      }

      const nameCmp = a.company.name.localeCompare(b.company.name);
      if (nameCmp !== 0) return nameCmp;
      return a.company.cinUpper.localeCompare(b.company.cinUpper);
    });
  }

  /**
   * Main search function used by app.js.
   * Applies State/Status filters first, then fuzzy search & ranking.
   */
  function searchCompanies(companies, rawQuery, filters = {}) {
    const {
      state = "",
      status = "",
      sort = "relevance",
      popularityMap = null
    } = filters;

    // Safely cap extremely long input so the browser stays fast
    const rawString = String(rawQuery || "");
    const wasTrimmed = rawString.length > MAX_QUERY_LENGTH;
    const safeQuery = rawString.slice(0, MAX_QUERY_LENGTH).trim();

    // Check fast cache (only when companies array matches current dataset length)
    const popSig = popularityMap ? Object.keys(popularityMap).length : 0;
    const cacheKey = `${companies.length}|${safeQuery}|${state}|${status}|${sort}|${popSig}`;
    if (searchCache.has(cacheKey)) {
      const cached = searchCache.get(cacheKey);
      return { ...cached, wasTrimmed, fromCache: true };
    }

    // 1. Apply dropdown/pill filters
    const filtered = companies.filter((c) => {
      if (state && c.state !== state) return false;
      if (status && c.status !== status) return false;
      return true;
    });

    // 2. If search box is empty, sort according to selected sort or popularity/alphabetical
    if (!safeQuery) {
      const emptyHits = filtered.map((company) => {
        const freq = popularityMap ? (popularityMap[company.cinUpper] || 0) : 0;
        return {
          company,
          score: freq * 20,
          frequency: freq,
          matchReason: ""
        };
      });

      const sorted = sortResults(emptyHits, sort);
      const output = { results: sorted, wasTrimmed, queryUsed: "", fromCache: false };
      if (searchCache.size > 80) searchCache.clear();
      searchCache.set(cacheKey, output);
      return output;
    }

    // 3. Prepare query once and score every filtered company
    const norm = normalizeText(safeQuery);
    const tokens = tokenize(norm);
    const cinClean = safeQuery.toUpperCase().replace(/[^A-Z0-9]/g, "");

    const queryInfo = {
      norm,
      tokens,
      cinClean,
      isCinLike: looksLikeCin(cinClean)
    };

    // If query had only punctuation (e.g. "???"), nothing meaningful can match
    if (tokens.length === 0 && cinClean.length === 0) {
      return { results: [], wasTrimmed, queryUsed: safeQuery, fromCache: false };
    }

    const matches = [];
    for (const company of filtered) {
      const hit = matchCompany(company, queryInfo);
      if (hit) {
        const freq = popularityMap ? (popularityMap[company.cinUpper] || 0) : 0;
        // Frequently searched companies receive a ranking boost so they surface first
        const freqBoost = Math.min(freq * 18, 90);
        hit.score += freqBoost;
        hit.frequency = freq;
        matches.push(hit);
      }
    }

    const sortedMatches = sortResults(matches, sort);
    const output = { results: sortedMatches, wasTrimmed, queryUsed: safeQuery, fromCache: false };
    if (searchCache.size > 80) searchCache.clear();
    searchCache.set(cacheKey, output);
    return output;
  }

  /**
   * Intelligent Empty State helper: when strict search finds 0 matches,
   * suggest the closest similar companies (even if only 1 word matches, a prefix
   * matches, or a match exists in another State/Status).
   */
  function findSimilarCompanies(companies, rawQuery, filters = {}, limit = 4) {
    const safeQuery = String(rawQuery || "").slice(0, MAX_QUERY_LENGTH).trim();
    if (!safeQuery) return { suggestions: [], outsideFilters: false };

    const { state = "", status = "" } = filters;
    const norm = normalizeText(safeQuery);
    const tokens = tokenize(norm).filter((w) => !GENERIC_WORDS.has(w));
    const searchTokens = tokens.length > 0 ? tokens : tokenize(norm);
    const cinClean = safeQuery.toUpperCase().replace(/[^A-Z0-9]/g, "");

    function scoreRelaxed(list) {
      const hits = [];
      for (const c of list) {
        let best = 0;

        if (cinClean.length >= 4 && c.cinUpper.includes(cinClean.slice(-4))) {
          best = Math.max(best, 75);
        }

        const allWords = c.nameTokens.concat(c.oldNameTokens);
        for (const qWord of searchTokens) {
          if (qWord.length < 2) continue;
          for (const tWord of allWords) {
            if (tWord === qWord) {
              best = Math.max(best, 100);
            } else if (tWord.startsWith(qWord.slice(0, 3)) && qWord.length >= 3) {
              best = Math.max(best, 78);
            } else if (qWord.length >= 4 && tWord.length >= 4) {
              const dist = editDistance(qWord, tWord);
              if (dist <= 3) {
                best = Math.max(best, 85 - dist * 15);
              }
            }
          }
        }

        if (best > 0) {
          hits.push({ company: c, score: best });
        }
      }

      hits.sort((a, b) => b.score - a.score || a.company.name.localeCompare(b.company.name));

      // Deduplicate by company name so we show diverse suggestions
      const seen = new Set();
      const unique = [];
      for (const h of hits) {
        if (seen.has(h.company.name)) continue;
        seen.add(h.company.name);
        unique.push(h.company);
        if (unique.length >= limit) break;
      }
      return unique;
    }

    // 1. First look inside the user's current State/Status filters
    const filtered = companies.filter((c) => {
      if (state && c.state !== state) return false;
      if (status && c.status !== status) return false;
      return true;
    });

    const inside = scoreRelaxed(filtered);
    if (inside.length > 0) {
      return { suggestions: inside, outsideFilters: false };
    }

    // 2. If filters were active and hid all similar companies, search across all states/statuses
    if (state || status) {
      const outside = scoreRelaxed(companies);
      if (outside.length > 0) {
        return { suggestions: outside, outsideFilters: true };
      }
    }

    return { suggestions: [], outsideFilters: false };
  }

  /**
   * Returns up to `limit` quick name/CIN recommendations as soon as the user
   * types even a single letter or half a name.
   */
  function getSuggestions(companies, rawQuery, filters = {}, limit = 8) {
    const safeQuery = String(rawQuery || "").slice(0, MAX_QUERY_LENGTH).trim();
    if (!safeQuery) return [];

    const { state = "", status = "" } = filters;
    const norm = normalizeText(safeQuery);
    const cinClean = safeQuery.toUpperCase().replace(/[^A-Z0-9]/g, "");
    const cinLooking = looksLikeCin(cinClean) || (cinClean.length >= 2 && /^U\d+/i.test(cinClean));

    const filtered = companies.filter((c) => {
      if (state && c.state !== state) return false;
      if (status && c.status !== status) return false;
      return true;
    });

    const candidates = [];

    for (const c of filtered) {
      // 1. CIN prefix / substring suggestion
      if (cinLooking && c.cinUpper.includes(cinClean)) {
        const starts = c.cinUpper.startsWith(cinClean);
        candidates.push({
          score: starts ? 1100 : 950,
          fillValue: c.company_number,
          title: c.company_number,
          subtitle: `${c.name} · ${c.state} · ${c.status}`,
          badge: "CIN"
        });
        continue;
      }

      if (!norm) continue;

      // 2. Current name prefix or word-start match (works from 1st letter!)
      let nameScore = 0;
      if (c.nameNorm.startsWith(norm)) {
        nameScore = 1000;
      } else if (c.nameTokens.some((t) => t.startsWith(norm))) {
        nameScore = 850;
      } else if (norm.length >= 3 && c.nameNorm.includes(norm)) {
        nameScore = 760;
      }

      // 3. Old name prefix or word-start match
      let oldScore = 0;
      if (c.oldNameNorm) {
        if (c.oldNameNorm.startsWith(norm)) {
          oldScore = 900;
        } else if (c.oldNameTokens.some((t) => t.startsWith(norm))) {
          oldScore = 780;
        } else if (norm.length >= 3 && c.oldNameNorm.includes(norm)) {
          oldScore = 700;
        }
      }

      if (nameScore === 0 && oldScore === 0) continue;

      if (nameScore >= oldScore) {
        candidates.push({
          score: nameScore,
          fillValue: c.name,
          title: c.name,
          subtitle: c.old_name
            ? `Formerly: ${c.old_name} · ${c.state} · ${c.status}`
            : `${c.state} · ${c.status}`,
          badge: c.sameNameCount > 1 ? `${c.sameNameCount} records` : "Company"
        });
      } else {
        candidates.push({
          score: oldScore,
          fillValue: c.old_name,
          title: c.name,
          subtitle: `Formerly: ${c.old_name} · ${c.state} · ${c.status}`,
          badge: "Old name"
        });
      }
    }

    // 4. Typo fallback: if user typed 3+ letters with a spelling mistake,
    // check both fuzzy search and close prefixes of the first word (e.g. "chnad" -> "Chandika")
    if (candidates.length === 0 && norm.length >= 3) {
      for (const c of filtered) {
        const firstWord = c.nameTokens[0] || "";
        if (firstWord.length >= norm.length) {
          const prefixSlice = firstWord.slice(0, norm.length);
          if (editDistance(norm, prefixSlice) <= 1) {
            candidates.push({
              score: 680,
              fillValue: c.name,
              title: c.name,
              subtitle: c.old_name
                ? `Formerly: ${c.old_name} · ${c.state} · ${c.status}`
                : `${c.state} · ${c.status}`,
              badge: "Close spelling"
            });
          }
        }
      }

      const fuzzy = searchCompanies(filtered, safeQuery);
      for (const hit of fuzzy.results.slice(0, limit * 2)) {
        const c = hit.company;
        candidates.push({
          score: hit.score,
          fillValue: c.name,
          title: c.name,
          subtitle: c.old_name
            ? `Formerly: ${c.old_name} · ${c.state} · ${c.status}`
            : `${c.state} · ${c.status}`,
          badge: hit.matchReason || "Close match"
        });
      }
    }

    // Sort highest score first, then alphabetically
    candidates.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.title.localeCompare(b.title);
    });

    // Deduplicate by fillValue so dropdown shows distinct names cleanly
    const seen = new Set();
    const unique = [];
    for (const item of candidates) {
      const key = item.fillValue.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(item);
      if (unique.length >= limit) break;
    }

    return unique;
  }

  const api = {
    MAX_QUERY_LENGTH,
    normalizeText,
    editDistance,
    prepareCompanies,
    searchCompanies,
    getSuggestions,
    findSimilarCompanies,
    clearSearchCache
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.CompanySearch = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
