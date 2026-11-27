import { parseOcrText } from "../ocr-parse.js";
import { replaceChosen } from "../state/store.js";

function describeIssue({ type, source, name, quantity, kept, skipped }) {
  switch (type) {
    case "guessed-name":
      return `「${source.text}」を「${name}」として読み取りました。食材名をご確認ください。`;
    case "unmatched-name":
      return `「${source.text}」に対応する数量が見つかりませんでした。`;
    case "unmatched-quantity":
      return `数量「${source.text}」に対応する食材名が見つかりませんでした。`;
    case "corrected-quantity":
      return `「${source.text}」を「×${quantity}」に補正しました。数量をご確認ください。`;
    case "ambiguous-pair":
      return `「${name}」と「×${quantity}」を対応づけました。食材名と数量の組み合わせをご確認ください。`;
    case "duplicate":
      return `「${name}」が重複しています。×${kept}を採用し、×${skipped}は反映していません。`;
  }
}

function renderReview(review, issues = [], hasResult = true) {
  if (!review) return;

  const summary = review.querySelector(".ocr-review-summary");
  const list = review.querySelector(".ocr-review-list");
  list.replaceChildren();
  list.hidden = issues.length === 0;
  review.hidden = hasResult && issues.length === 0;
  summary.textContent = issues.length
    ? `要確認 ${issues.length}件。入力を修正して、もう一度解析してください。`
    : hasResult ? "" : "食材名と数量（例：×15）がそろっているか確認してください。";

  for (const issue of issues) {
    const { line, endLine } = issue.source;
    const item = list.ownerDocument.createElement("li");
    const location = line === endLine ? `${line}行目` : `${line}〜${endLine}行目`;
    item.textContent = `${location}　${describeIssue(issue)}`;
    list.append(item);
  }
}

export function setupOcrUI({
  elements,
  state,
  saveState,
  refreshViews,
  showToast,
}) {
  const ocrInput = elements.ocr;
  const review = elements.ocrReview;
  const parseBtn = elements.parse;
  const clearDataBtn = elements.clear;

  if (parseBtn) {
    parseBtn.addEventListener("click", () => {
      const raw = ocrInput?.value || "";
      renderReview(review);
      if (!raw.trim()) {
        return showToast("OCRテキストを入力してください。", "error");
      }

      try {
        const { result, debug } = parseOcrText(raw, state.data.ingredients);
        const hasResult = Object.keys(result).length > 0;
        renderReview(review, debug.issues, hasResult);

        if (!hasResult) {
          showToast("食材が検出されませんでした。", "error");
          return;
        }

        state.have = result;
        saveState();
        refreshViews();
        if (debug.issues.length) {
          showToast("バッグを更新しました。OCRの確認コメントをご覧ください。", "info");
        } else {
          showToast("OCR解析が完了しました。", "success");
        }
      } catch (e) {
        console.error(e);
        showToast("OCR解析中にエラーが発生しました。", "error");
      }
    });
  }

  if (clearDataBtn) {
    clearDataBtn.addEventListener("click", () => {
      if (!confirm("食材バッグ情報をリセットしますか？")) return;

      state.have = {};
      replaceChosen([]);
      if (ocrInput) ocrInput.value = "";
      renderReview(review);

      saveState();
      refreshViews();
      showToast("バッグ情報をリセットしました。", "success");
    });
  }
}
