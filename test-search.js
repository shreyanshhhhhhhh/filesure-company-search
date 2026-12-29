/* ==========================================================================
   test-search.js - Automated checks for search.js against companies.csv
   Run with: node test-search.js
   ========================================================================== */

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { prepareCompanies, searchCompanies, getSuggestions, findSimilarCompanies } = require("./search.js");

// Load and parse companies.csv
const csvPath = path.join(__dirname, "companies.csv");
const lines = fs.readFileSync(csvPath, "utf8").trim().split(/\r?\n/);
const headers = lines[0].split(",");
const rawRows = lines.slice(1).map((line) => {
  const vals = line.split(",");
  const obj = {};
  headers.forEach((h, i) => {
    obj[h] = (vals[i] || "").trim();
  });
  return obj;
});

const companies = prepareCompanies(rawRows);
assert.strictEqual(companies.length, 600, "Expected 600 companies in CSV");

function runCase(label, query, filters = {}) {
  const start = Date.now();
  const out = searchCompanies(companies, query, filters);
  const ms = Date.now() - start;
  console.log(`\n[${label}] query="${query.slice(0, 40)}" filters=${JSON.stringify(filters)} -> ${out.results.length} results (${ms}ms)`);
  out.results.slice(0, 3).forEach((r) => {
    console.log(`   * ${r.company.name} | ${r.company.company_number} | ${r.company.state} | ${r.company.status}${r.company.old_name ? " | old: " + r.company.old_name : ""} [${r.matchReason}]`);
  });
  return out;
}

// 1. Empty input returns all 600 companies
const emptyRes = runCase("Empty input", "");
assert.strictEqual(emptyRes.results.length, 600);
assert.strictEqual(emptyRes.wasTrimmed, false);

// 2. Near-twins (Manthan Logistics appears multiple times, including 2 Active in Telangana)
const twinsRes = runCase("Near-twins", "Manthan Logistics");
assert.ok(twinsRes.results.length >= 5, "Should find all Manthan Logistics near-twins");
const tgActiveRes = runCase("Near-twins + Telangana + Active", "Manthan Logistics", {
  state: "Telangana",
  status: "Active"
});
assert.strictEqual(tgActiveRes.results.length, 2, "Should find both Telangana Active Manthan Logistics companies");

// 3. Abbreviations (Pvt. Ltd. -> Private Limited)
const abbrRes = runCase("Abbreviation Pvt. Ltd.", "Chandika Textiles Pvt. Ltd.");
assert.ok(abbrRes.results.some((r) => r.company.name === "Chandika Textiles Private Limited"));

// 4. Old name exact & typo
const oldRes = runCase("Old name exact", "Everline Foods Pvt Ltd");
assert.strictEqual(oldRes.results[0].company.name, "Quillon Agro India Private Limited");

const oldTypoRes = runCase("Old name with typos", "Evrline Fods");
assert.ok(oldTypoRes.results.some((r) => r.company.old_name === "Everline Foods Pvt Ltd"));

// 5. Misspelt current names
const typo1 = runCase("Name typo 1", "Chnadika Textils");
assert.ok(typo1.results[0].company.name.includes("Chandika Textiles"));

const typo2 = runCase("Name typo 2", "Sahyadrya Helthcare");
assert.ok(typo2.results[0].company.name.includes("Sahyadriya Healthcare"));

// 6. Spaceless / split words
const splitRes = runCase("Split word (Blue Peak)", "Blue Peak");
assert.ok(splitRes.results.some((r) => r.company.name.includes("Bluepeak")));

const joinedRes = runCase("Joined words", "chandikatextiles");
assert.ok(joinedRes.results.some((r) => r.company.name.includes("Chandika Textiles")));

// 7. CIN exact, partial, and typo
const cinExact = runCase("CIN exact", "U16488TG1997PTC100685");
assert.strictEqual(cinExact.results[0].company.company_number, "U16488TG1997PTC100685");

const cinPartial = runCase("CIN partial", "100685");
assert.strictEqual(cinPartial.results[0].company.company_number, "U16488TG1997PTC100685");

const cinTypo = runCase("CIN 1-digit typo", "U16488TG1997PTC100684");
assert.strictEqual(cinTypo.results[0].company.company_number, "U16488TG1997PTC100685");

// 8. Parentheses omitted
const parenRes = runCase("Parens omitted", "Girnar Infra India Limited");
assert.strictEqual(parenRes.results[0].company.name, "Girnar Infra (India) Limited");

// 9. Wrong / unmatched & punctuation-only inputs
const wrongRes = runCase("Wrong input", "Apple Microsoft Google");
assert.strictEqual(wrongRes.results.length, 0);

const punctRes = runCase("Punctuation only", "???!!!");
assert.strictEqual(punctRes.results.length, 0);

// 10. Very long input is safely trimmed and fast
const longRes = runCase("Very long input", "Chandika ".repeat(40));
assert.strictEqual(longRes.wasTrimmed, true);
assert.ok(longRes.results.length > 0);

// 11. Autocomplete / recommendation dropdown tests (1st letter, half name, old name, typo, CIN)
const sug1Letter = getSuggestions(companies, "c");
assert.ok(sug1Letter.length > 0 && sug1Letter.length <= 8, "1-letter query should return up to 8 suggestions");
assert.ok(sug1Letter[0].title.toLowerCase().startsWith("c"), "1-letter 'c' should prioritize names starting with C");

const sugHalf = getSuggestions(companies, "manth");
assert.ok(sugHalf.some((s) => s.title.includes("Manthan")), "Half name 'manth' should suggest Manthan companies");

const sugOld = getSuggestions(companies, "everline foods");
assert.ok(sugOld.some((s) => s.subtitle.includes("Everline Foods")), "Half old name 'everline foods' should suggest old name Everline Foods");

const sugTypo = getSuggestions(companies, "chnad");
assert.ok(sugTypo.some((s) => s.title.includes("Chandika")), "Typo 'chnad' should suggest Chandika companies");

const sugCin = getSuggestions(companies, "u1648");
assert.ok(sugCin.some((s) => s.title.startsWith("U1648")), "CIN prefix 'u1648' should suggest matching CIN");

// 12. Frequency ranking boost (frequently searched company rises to top among equal matches)
const popMap = { U98736TG2000PTC157129: 5 };
const boostedRes = searchCompanies(companies, "Manthan Logistics", {
  state: "Telangana",
  status: "Active",
  popularityMap: popMap
});
assert.strictEqual(boostedRes.results[0].company.company_number, "U98736TG2000PTC157129", "Frequently searched company should rank first");

// 13. Intelligent empty state fallback (similar companies when wrong query has 0 exact matches)
const simWrong = findSimilarCompanies(companies, "Manthan Airlines");
assert.ok(simWrong.suggestions.length > 0 && simWrong.suggestions.some((c) => c.name.includes("Manthan")), "Should suggest Manthan companies for 'Manthan Airlines'");

const simCrossState = findSimilarCompanies(companies, "U16488TG1997PTC100685", { state: "Kerala" });
assert.ok(simCrossState.suggestions.length > 0 && simCrossState.outsideFilters === true, "Should detect similar company outside active state filter");

console.log("\nALL TESTS PASSED!");
