// js/main.js
console.log("DEBUG: main.js loaded");

import {
  state,
  saveState,
  normalizePokemonCount,
  setData as storeSetData,
  findRecipeById,
  incChosen,
  decChosen,
  setChosenQty,
  removeChosen,
  incNextRecipe,
  decNextRecipe,
  setNextRecipeQty,
  removeNextRecipe,
  incNextExtra,
  decNextExtra,
  setNextExtraQty,
  removeNextExtra,
} from "./state/store.js";

import { normalizeLevel } from "./logic/energy.js";
import { normalizeGatherArray } from "./logic/gather.js";
import { computeRecipeEnergyStats, computeIngredientHours } from "./logic/energy-stats.js";

import { bindMenuCardOpsDelegation } from "./ui/card-ops.js";
import {
  setupCategorySelects,
  setupCollapsers,
} from "./ui/init.js";
import {
  setupNextWeekSelects,
  setupNextExtraSelect,
  populateNextWeekSelects,
  populateNextExtraSelect,
} from "./ui/next-week-selects.js";
import { setupIngredientsFilter } from "./ui/ingredients-filter.js";
import { setupGatherUI } from "./ui/gather-init.js";
import { setupOcrUI } from "./ui/ocr-ui.js";
import { setupEnergyUI } from "./ui/energy-ui.js";
import { setupTimeCalculator } from "./ui/time-calculator.js";
import { setupSettingsUI } from "./ui/settings-ui.js";
import { setupVersionUI } from "./ui/version-ui.js";
import { showToast } from "./ui/toast.js";

import { renderMenuList as renderMenuListView, renderNextChosen as renderNextChosenView } from "./render/menu.js";
import { renderTables as renderTablesView, renderSuggestionsTable as renderSuggestionsTableView } from "./render/tables.js";
import { CATEGORY_LABELS, CATEGORY_TO_GROUP } from "./constants.js";

const APP_VERSION = '20260307-1807';

/* ----------------- State Variables ----------------- */
// Variables are declared here to be available globally within the module
console.log("main.js starting execution");
/* ----------------- DOM Elements ----------------- */
const els = {
  cat: document.getElementById("categorySelect"),
  rec: document.getElementById("recipeSelect"),
  chosen: document.getElementById("menuList"),
  ocr: document.getElementById("ocrInput"),
  ocrReview: document.getElementById("ocrReview"),
  parse: document.getElementById("parseBtn"),
  clear: document.getElementById("clearOcrBtn"),

  nwRecCurry: document.getElementById("nwRecCurry"),
  nwRecSalad: document.getElementById("nwRecSalad"),
  nwRecSweets: document.getElementById("nwRecSweets"),
  nwListCurry: document.getElementById("nwListCurry"),
  nwListSalad: document.getElementById("nwListSalad"),
  nwListSweets: document.getElementById("nwListSweets"),
  nwExtraSelect: document.getElementById("nwExtraSelect"),
  nwExtraList: document.getElementById("nwExtraList"),

  energyTable: document.getElementById("energyTable"),
  gatherTable: document.getElementById("gatherTable"),
  globalCat: document.getElementById("globalCategorySelect"),

  energyExportBtn: document.getElementById("exportRecipeLevelsBtn"),
  energyImportBtn: document.getElementById("importRecipeLevelsBtn"),
  energyLevelsText: document.getElementById("recipeLevelsText"),

  suggestFieldBonus: document.getElementById("suggestFieldBonusInput"),
  suggestEventBonus: document.getElementById("suggestEventBonusInput"),
  recommendTable: document.getElementById("recommendTable"),
};

if (typeof window !== "undefined") {
  window.appState = state;
}

let buildingRecipeOptions = false;

/* ----------------- Helpers ----------------- */
function em(ingId) {
  const ing = state.data.ingredients.find(x => x.id === ingId);
  return ing?.emoji || "";
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString("ja-JP");
}

function formatHours(value) {
  if (!Number.isFinite(value) || value <= 0) return "—";
  if (value >= 100) return Math.round(value).toString();
  return (Math.round(value * 10) / 10).toFixed(1);
}

function formatEnergyPerHour(value) {
  if (!Number.isFinite(value) || value <= 0) return "—";
  return formatNumber(Math.round(value));
}

function getCurrentCategory(fallbackToFirst = true) {
  const fromUi = els.globalCat?.value || els.cat?.value;
  if (fromUi) return fromUi;
  const stored = localStorage.getItem("lastCategory");
  if (stored) return stored;
  if (!fallbackToFirst) return null;
  const recipesByCat = state.data?.recipes || {};
  return Object.keys(recipesByCat)[0] || null;
}

function writeToClipboard(text) {
  if (navigator?.clipboard?.writeText) {
    return navigator.clipboard.writeText(text).catch(() => { });
  }
  return Promise.resolve();
}

/* ----------------- Render Functions ----------------- */
function refresh() {
  if (!state.data) return;
  renderMenuList();
  renderNextChosen();
  rerenderTablesAndSuggestions();
  renderEnergyTable(getCurrentCategory(true));
  renderGatherTable();
}

function renderMenuList() {
  if (!state.data) return;
  renderMenuListView({
    state,
    elements: {
      menuList: els.chosen,
    },
    findRecipeById,
    em,
  });
}

function renderNextChosen() {
  if (!state.data) return;
  renderNextChosenView({
    state,
    elements: {
      nwListCurry: els.nwListCurry,
      nwListSalad: els.nwListSalad,
      nwListSweets: els.nwListSweets,
      nwExtraList: els.nwExtraList,
    },
    findRecipeById,
    em,
  });
}

function rerenderTablesAndSuggestions() {
  if (!state.data) return;
  renderTables();
  renderSuggestionsTable();
}

function renderTables() {
  if (!state.data) return;
  renderTablesView({
    state,
    findRecipeById,
    computeShortageHours: (ingId, shortage) => {
      if (!shortage || shortage <= 0) return "-";
      const result = computeIngredientHours(ingId, shortage, {
        usePokemonCount: true,
        pokemonCount: state.gatherPokemonCount,
        gatherRates: state.gatherRates,
        normalizePokemonCount,
      });
      const hours = result?.totalHours;
      if (!Number.isFinite(hours) || hours <= 0) return "-";
      return formatHours(hours);
    },
    elements: {
      usedTable: document.getElementById("usedTable"),
      otherTable: document.getElementById("otherTable"),
    }
  });
}

function renderSuggestionsTable() {
  if (!state.data) return;
  renderSuggestionsTableView({
    state,
    elements: {
      recommendTable: els.recommendTable,
      cat: els.cat,
    },
    categoryKey: getCurrentCategory(true),
    findRecipeById,
    em,
  });
}

function renderEnergyTable(selectedCategory = null) {
  const table = els.energyTable;
  if (!table || !state?.data?.recipes) return;

  const { fieldBonusPercent, eventBonusMultiplier, levels = {} } = state.energyConfig || {};
  const recipesByCat = state.data.recipes || {};
  const categoryLabelEl = document.getElementById("energyCategoryLabel"); // Might not exist in HTML? Check if needed.

  const filterKey = selectedCategory || getCurrentCategory(true);
  const targetList = filterKey ? recipesByCat[filterKey] || [] : Object.values(recipesByCat).flat();

  if (categoryLabelEl) {
    categoryLabelEl.textContent = CATEGORY_LABELS[filterKey] || filterKey || "-";
  }

  const rows = [];
  (targetList || []).forEach((recipe) => {
    const level = normalizeLevel(levels[recipe.id] ?? 0);
    const { finalEnergy, hoursRequired, energyPerHour } = computeRecipeEnergyStats(recipe, {
      level,
      fieldBonusPercent,
      eventBonusMultiplier,
      usePokemonCount: false,
      gatherRates: state.gatherRates,
      normalizePokemonCount,
    });
    const hoursDisplay = formatHours(hoursRequired);
    const energyPerHourDisplay = formatEnergyPerHour(energyPerHour);
    const pods = Object.entries(recipe.needs || {}).map(([id, qty]) => `
      <div class="need-pod">
        <div class="em">${em(id)}</div>
        <div class="num">×${qty}</div>
      </div>
    `).join("");
    rows.push({
      category: CATEGORY_LABELS[filterKey] || filterKey || "-",
      recipe,
      level,
      finalEnergy,
      hoursRequired,
      energyPerHour,
      pods,
      hoursDisplay,
      energyPerHourDisplay,
    });
  });

  rows.sort((a, b) => b.finalEnergy - a.finalEnergy || a.recipe.title.localeCompare(b.recipe.title, "ja"));

  const tbody = rows.length
    ? rows.map((row) => `
        <tr>
          <td class="energy-title-cell">
            <div class="energy-title">${row.recipe.title}</div>
            ${row.pods ? `<div class="need-pods">${row.pods}</div>` : ""}
          </td>
          <td>
            <input
              type="number"
              min="0"
              max="65"
              step="1"
              class="input energy-level-input"
              aria-label="レシピレベル"
              data-recipe-id="${row.recipe.id}"
              value="${row.level}"
            >
          </td>
          <td class="num">${formatNumber(row.finalEnergy)}</td>
          <td class="num">${row.hoursDisplay}</td>
          <td class="num">${row.energyPerHourDisplay}</td>
        </tr>
      `).join("")
    : `<tr><td class="muted center" colspan="5">（データなし）</td></tr>`;

  table.innerHTML = `
    <thead>
      <tr>
        <th>料理名</th>
        <th>レシピLv</th>
        <th class="num">最終エナジー</th>
        <th class="num">必要時間 (h)</th>
        <th class="num">エナジー/時</th>
      </tr>
    </thead>
    <tbody>${tbody}</tbody>
  `;
}

function renderGatherTable() {
  const table = els.gatherTable;
  if (!table || !state?.data?.ingredients) return;

  const headerLabels = ["食材ポケ", "きのポケ", "他常駐"];
  const rows = (state.data.ingredients || []).map((ing) => {
    const rates = normalizeGatherArray(state.gatherRates?.[ing.id]);
    const inputs = rates.map((val, idx) => `
      <td class="num">
        <input
          type="text"
          inputmode="decimal"
          class="gather-input"
          data-ing-id="${ing.id}"
          data-index="${idx}"
          value="${val}"
        >
      </td>
    `).join("");
    return `
      <tr>
        <td class="cell-ing">
          <span class="em">${ing.emoji || ""}</span>
          <span class="name">${ing.name || ing.id}</span>
        </td>
        ${inputs}
      </tr>
    `;
  }).join("");

  table.innerHTML = `
    <thead>
      <tr>
        <th>食材名</th>
        ${headerLabels.map((label) => `<th class="num">${label}</th>`).join("")}
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  `;
}

/* ----------------- Setup ----------------- */
function buildRecipeOptions(forcedCategory) {
  const cat = forcedCategory || els.cat?.value || els.globalCat?.value;
  if (!cat) return;
  localStorage.setItem("lastCategory", cat);
  if (els.cat && els.cat.value !== cat) els.cat.value = cat;
  if (els.globalCat && els.globalCat.value !== cat) els.globalCat.value = cat;

  if (!state.data || !state.data.recipes) return; // Added check
  const list = state.data.recipes[cat] || [];
  buildingRecipeOptions = true;
  if (els.rec) {
    const options = list.map(r => `<option value="${r.id}">${r.title}</option>`).join("");
    els.rec.innerHTML = `<option value="" disabled selected>料理を追加</option>${options}`;
  }
  buildingRecipeOptions = false;
  renderEnergyTable(cat);
}

function addRecipeById(id) {
  if (!id) return;
  if (incChosen(id)) {
    saveState();
    refresh();
    const cat = CATEGORY_TO_GROUP[localStorage.getItem("lastCategory") || ""];
    if (cat) {
      renderEnergyTable(cat.toLowerCase());
    }
  }
}

function setupTabs() {
  const tabList = document.querySelector('.tabs');
  const btns = Array.from(tabList?.querySelectorAll('.tab') || []);
  const panels = {
    this: document.getElementById('tab_this_week'),
    next: document.getElementById('tab_next_week'),
    time: document.getElementById('tab_time'),
  };
  if (!btns.length || !panels.this) return;

  const activate = (key) => {
    btns.forEach((btn) => {
      const active = btn.dataset.tab === key;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
      btn.tabIndex = active ? 0 : -1;
    });

    Object.entries(panels).forEach(([panelKey, panel]) => {
      if (!panel) return;
      const active = panelKey === key;
      panel.hidden = !active;
      panel.classList.toggle('is-active', active);
    });

    localStorage.setItem('activeTab', key);

    if (key === 'next') {
      renderNextChosen();
      rerenderTablesAndSuggestions();
      renderEnergyTable(getCurrentCategory(true));
    } else if (key === 'this') {
      rerenderTablesAndSuggestions();
    }
  };

  const selectTab = (key) => {
    activate(key);
    const panel = panels[key];
    if (panel.getBoundingClientRect().top < tabList.getBoundingClientRect().bottom) {
      panel.scrollIntoView();
    }
  };

  btns.forEach((btn, index) => {
    btn.addEventListener('click', () => selectTab(btn.dataset.tab));
    btn.addEventListener('keydown', (event) => {
      const destinations = {
        ArrowLeft: (index + btns.length - 1) % btns.length,
        ArrowRight: (index + 1) % btns.length,
        Home: 0,
        End: btns.length - 1,
      };
      if (!Object.hasOwn(destinations, event.key)) return;

      event.preventDefault();
      const target = btns[destinations[event.key]];
      selectTab(target.dataset.tab);
      target.focus({ preventScroll: true });
    });
  });

  const saved = localStorage.getItem('activeTab');
  const defaultKey = saved && panels[saved] ? saved : 'this';
  activate(defaultKey);
}

function buildCategoryOptions(recipes) {
  const order = ["curry", "salad", "dessert"].filter(k => recipes[k]);
  const options = order.map(k => `<option value="${k}">${CATEGORY_LABELS[k] || k}</option>`).join("");
  const saved = localStorage.getItem("lastCategory") || "";
  if (els.cat) els.cat.innerHTML = options;
  if (els.globalCat) els.globalCat.innerHTML = options;
  const active = order.includes(saved) ? saved : order[0] || "";
  if (active) {
    if (els.cat) els.cat.value = active;
    if (els.globalCat) els.globalCat.value = active;
  }
  buildRecipeOptions(active);
}

async function loadData() {
  try {
    const [ingredients, recipes] = await Promise.all([
      fetch(`./data/ingredients.json?v=${APP_VERSION}`).then(r => r.json()),
      fetch(`./data/recipes.json?v=${APP_VERSION}`).then(r => r.json()),
    ]);
    storeSetData({ ingredients, recipes });
    buildCategoryOptions(recipes);
    populateNextWeekSelects(recipes, els);
    populateNextExtraSelect(ingredients, els.nwExtraSelect);

    refresh();
  } catch (e) {
    console.error("Data load failed:", e);
    showToast("データの読み込みに失敗しました。", "error");
  }
}

function setupUI() {
  setupTabs();
  setupTimeCalculator();

  setupCategorySelects({
    els,
    buildRecipeOptions,
    addRecipeById,
  });

  setupOcrUI({
    elements: els,
    state,
    saveState,
    refreshViews: refresh,
    showToast,
  });

  setupEnergyUI({
    elements: els,
    state,
    saveState,
    renderEnergyTable,
    getCurrentCategory,
    showToast,
    writeToClipboard,
  });

  setupSettingsUI({
    elements: els,
    state,
    saveState,
    buildRecipeOptions,
    addRecipeById,
    renderEnergyTable,
    refreshViews: refresh,
  });

  setupGatherUI({
    table: els.gatherTable,
    state,
    saveState,
    refreshViews: refresh,
    showToast,
    writeToClipboard,
  });

  bindMenuCardOpsDelegation({
    rootIds: ["menuList", "nwListCurry", "nwListSalad", "nwListSweets", "nwExtraList"],
    handlers: {
      incChosen: (id) => { incChosen(id); saveState(); },
      decChosen: (id) => { decChosen(id); saveState(); },
      setChosenQty: (id, q) => { setChosenQty(id, q); saveState(); },
      removeChosen: (id) => { removeChosen(id); saveState(); },
      incNextRecipe: (cat, id) => { incNextRecipe(cat, id); saveState(); },
      decNextRecipe: (cat, id) => { decNextRecipe(cat, id); saveState(); },
      setNextRecipeQty: (cat, id, q) => { setNextRecipeQty(cat, id, q); saveState(); },
      removeNextRecipe: (cat, id) => { removeNextRecipe(cat, id); saveState(); },
      incNextExtra: (id) => { incNextExtra(id); saveState(); },
      decNextExtra: (id) => { decNextExtra(id); saveState(); },
      setNextExtraQty: (id, q) => { setNextExtraQty(id, q); saveState(); },
      removeNextExtra: (id) => { removeNextExtra(id); saveState(); },
    },
    renderers: {
      renderMenuList,
      renderNextChosen,
      renderTables,
      renderSuggestionsTable,
    }
  });

  setupNextWeekSelects({
    elements: els,
    state,
    onAddRecipe: (cat, id) => { incNextRecipe(cat, id); saveState(); renderNextChosen(); rerenderTablesAndSuggestions(); },
  });

  setupCollapsers();

  setupNextExtraSelect({
    elements: els,
    state,
    onAddExtra: (id) => { incNextExtra(id); saveState(); renderNextChosen(); rerenderTablesAndSuggestions(); },
  });

  setupIngredientsFilter({
    state,
    renderTables,
  });
}

// Start
try {
  setupVersionUI(__APP_BUILD__);
  setupUI();
  loadData();
} catch (e) {
  console.error("Initialization failed:", e);
  showToast(`初期化エラー: ${e.message}`, "error");
}
