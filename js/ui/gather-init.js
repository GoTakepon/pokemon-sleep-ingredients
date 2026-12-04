import { normalizeGatherArray, normalizeGatherValue } from "../logic/gather.js";

function readGatherRate(raw) {
  const terms = raw.replace(/＋/g, "+").split("+").map(Number);
  return normalizeGatherValue(terms.reduce((total, term) => total + term, 0));
}

export function setupGatherUI({
  table,
  state,
  saveState,
  refreshViews,
  showToast,
  writeToClipboard,
}) {
  const exportButton = document.getElementById("exportGatherRatesBtn");
  const importButton = document.getElementById("importGatherRatesBtn");
  const textarea = document.getElementById("gatherRatesText");

  table?.addEventListener("change", (event) => {
    const input = event.target.closest(".gather-input");
    if (!input) return;

    const { ingId, index } = input.dataset;
    const rates = normalizeGatherArray(state.gatherRates[ingId]);
    rates[Number(index)] = readGatherRate(input.value);
    state.gatherRates[ingId] = rates;
    saveState();
    refreshViews();
  });

  exportButton?.addEventListener("click", () => {
    const text = JSON.stringify({ rates: state.gatherRates }, null, 2);
    textarea.value = text;
    textarea.focus();
    textarea.select();
    writeToClipboard(text);
  });

  importButton?.addEventListener("click", () => {
    try {
      const input = textarea.value.trim();
      if (!input) throw new Error("インポートするデータを入力してください。");

      const { rates } = JSON.parse(input) || {};
      if (!rates || typeof rates !== "object" || Array.isArray(rates)) {
        throw new Error("食材集め能力のデータが見つかりませんでした。");
      }

      state.gatherRates = rates;
      saveState();
      refreshViews();
      showToast("食材集め能力をインポートしました。", "success");
    } catch (error) {
      showToast(`インポートに失敗しました: ${error.message}`, "error");
    }
  });
}
