import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { describe, expect, it, vi } from "vitest";
import { parseOcrText } from "../js/ocr-parse.js";
import { setupOcrUI } from "../js/ui/ocr-ui.js";

const ingredients = JSON.parse(readFileSync(new URL("../public/data/ingredients.json", import.meta.url), "utf8"));

describe("OCR review comments", () => {
  it("points to the original lines for guessed names and corrected quantities", () => {
    const { result, debug } = parseOcrText("\r\n食材バッグ\r\nхб\r\nマXミート", ingredients);

    expect(result).toEqual({ mame_meat: 6 });
    expect(debug.issues).toEqual([
      { type: "corrected-quantity", source: { text: "хб", line: 3, endLine: 3 }, quantity: 6 },
      { type: "guessed-name", source: { text: "マXミート", line: 4, endLine: 4 }, name: "マメミート" },
    ]);
    expect(parseOcrText("×6\nマメミート", ingredients).debug.issues).toEqual([]);
  });

  it("reports unmatched counts and names and lists the quantities used for duplicates", () => {
    const missingName = parseOcrText("×20", ingredients);
    expect(missingName.debug.issues[0]).toMatchObject({ type: "unmatched-quantity", quantity: 20 });

    const missingQuantity = parseOcrText("ピュアなオイル", ingredients);
    expect(missingQuantity.debug.issues[0]).toMatchObject({ type: "unmatched-name", name: "ピュアなオイル" });

    const duplicate = parseOcrText("×5\nとくせんエッグ\n×9\nとくせんエッグ", ingredients);
    expect(duplicate.result).toEqual({ egg: 9 });
    expect(duplicate.debug.issues).toContainEqual({
      type: "duplicate", source: { text: "とくせんエッグ", line: 2, endLine: 2 },
      name: "とくせんエッグ", kept: 9, skipped: 5,
    });
  });

  it("flags potentially mixed up pairs in fused OCR text", () => {
    const { result, debug } = parseOcrText("×1\n×2\nとくせんリンゴあまいミツ", ingredients);

    expect(result).toEqual({ apple: 1, sweet_honey: 2 });
    expect(debug.issues).toEqual([
      expect.objectContaining({ type: "ambiguous-pair", name: "とくせんリンゴ", quantity: 1 }),
      expect.objectContaining({ type: "ambiguous-pair", name: "あまいミツ", quantity: 2 }),
    ]);
  });

  it("clears OCR text and its review without resetting the bag or recipes", () => {
    const { window } = new JSDOM(`<textarea id="ocrInput"></textarea>
      <button id="parseBtn"></button>
      <button id="clearOcrBtn"></button>
      <div id="ocrReview" hidden>
        <p class="ocr-review-summary"></p><ul class="ocr-review-list"></ul>
      </div>`);
    const { document } = window;
    const ocr = document.getElementById("ocrInput");
    const parse = document.getElementById("parseBtn");
    const clear = document.getElementById("clearOcrBtn");
    const ocrReview = document.getElementById("ocrReview");
    const chosen = [{ recipe: "apple-curry", qty: 2 }];
    const next = { CURRY: [{ recipe: "apple-curry", qty: 1 }] };
    const state = { data: { ingredients }, have: { apple: 7 }, chosen, next };
    const saveState = vi.fn();
    const refreshViews = vi.fn();

    setupOcrUI({
      elements: { ocr, parse, clear, ocrReview },
      state,
      saveState,
      refreshViews,
      showToast: vi.fn(),
    });

    ocr.value = "\n食材バッグ\n×20";
    parse.click();
    expect(ocrReview.hidden).toBe(false);
    expect(ocrReview.textContent).toContain("3行目");
    expect(ocrReview.textContent).toContain("×20");
    expect(state.have).toEqual({ apple: 7 });
    expect(saveState).not.toHaveBeenCalled();

    clear.click();
    expect(ocr.value).toBe("");
    expect(ocrReview.hidden).toBe(true);
    expect(state.have).toEqual({ apple: 7 });
    expect(state.chosen).toEqual([{ recipe: "apple-curry", qty: 2 }]);
    expect(state.next).toEqual({ CURRY: [{ recipe: "apple-curry", qty: 1 }] });
    expect(saveState).not.toHaveBeenCalled();
    expect(refreshViews).not.toHaveBeenCalled();

    ocr.value = "×20\nひとくちナッツ";
    parse.click();
    expect(ocrReview.hidden).toBe(true);
    expect(state.have).toEqual({ snackable_nuts: 20 });
    expect(saveState).toHaveBeenCalledTimes(1);
    window.close();
  });
});
