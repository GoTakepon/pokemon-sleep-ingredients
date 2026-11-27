// ocr-parse.js

// ------------------------------
// 基本の正規化
// ------------------------------
function toHalfwidthAscii(s) {
  // 全角英数・記号のうち、よく出るものだけ半角化（NFKC 相当の軽量版）
  return s.replace(/[！-～]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
}

const UI_GARBAGE_PATTERNS = [
  /バッグ/,
  /どうぐ/,
  /容量/,
  /拡張/,
  /ポケモンのアメ/,
  /ゲームモード/,
  /もどる/,
  /デフォルト/,
  /長する/,
];

function isIngredientLine(line) {
  return line
    && !/^[=＋+\-－]+$/.test(line)
    && !/^\d+(?::\d+)?$/.test(line)
    && !UI_GARBAGE_PATTERNS.some(re => re.test(line));
}

function normalizeSpaces(s) {
  return s
    .replace(/\r?\n/g, " ")
    .replace(/[　]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * 表記ゆらぎを吸収する“照合用”正規化
 * - スペース・句読点・中点などを除去
 * - 長音「ー」を除去（OCRで落ちたり余計に付いたりするため）
 * - ひら/カタ混在の影響を減らす（カタカナ→ひらがな）
 */
function normalizeForMatch(s) {
  const noPunct = s
    .replace(/[ \u3000\u00A0・･\u30FB\.\,\-–—_]/g, "")
    .replace(/ー/g, "");
  // カタカナ → ひらがな
  return noPunct.replace(/[\u30A1-\u30F6]/g, c =>
    String.fromCharCode(c.charCodeAt(0) - 0x60)
  );
}

// ------------------------------
// 入力本文の正規化
// ------------------------------
function normalizeOcrCharacters(s) {
  // iOS OCR sometimes uses Cyrillic characters instead of English letters or numbers
  s = s.replace(/б/g, "6"); // Cyrillic Small Letter Be -> 6
  s = s.replace(/з/g, "3"); // Cyrillic Small Letter Ze -> 3
  s = s.replace(/о/g, "0"); // Cyrillic Small Letter O -> 0

  // よくある「×」「✕」「X」「ｘ」などを全部 x に寄せる
  // ＋、*、乂、メ、х (Cyrillic Ha) なども x に誤爆しやすいので追加
  return toHalfwidthAscii(s.replace(/[×✕✖✗ＸｘX＋\+*＊乂メхХ]/g, "x"));
}

function normalizeInput(raw) {
  const lines = String(raw || "").split(/\r?\n/);
  const normalizedLines = [];
  const offsets = [];

  lines.forEach((line, lineIndex) => {
    if (!isIngredientLine(line.trim())) return;
    const normalized = normalizeOcrCharacters(line);
    normalizedLines.push(normalizeSpaces(normalized));
    // Keep offsets into the original OCR text after removing spaces and punctuation.
    for (let column = 0; column < normalized.length; column++) {
      if (normalizeForMatch(normalized[column].trim())) offsets.push({ lineIndex, column });
    }
  });

  const sourceAt = (start, end) => {
    const first = offsets[start];
    const last = offsets[end - 1];
    const sourceLines = lines.slice(first.lineIndex, last.lineIndex + 1);
    sourceLines[sourceLines.length - 1] = sourceLines.at(-1).slice(0, last.column + 1);
    sourceLines[0] = sourceLines[0].slice(first.column);
    return {
      text: normalizeSpaces(sourceLines.join(" ")),
      line: first.lineIndex + 1,
      endLine: last.lineIndex + 1,
    };
  };

  return { text: normalizedLines.join(" "), sourceAt };
}

// ------------------------------
// OCR → { id: count } 変換本体
// ------------------------------
export function parseOcrText(ocrRaw, ingredients) {
  const { text, sourceAt } = normalizeInput(ocrRaw);
  const textForMatch = normalizeForMatch(text);

  // 1) Find all counts in textForMatch (Added space tolerance)
  const counts = [];
  const reCount = /x\s*(\d{1,3})(?!\d)/gi;
  let m;
  while ((m = reCount.exec(textForMatch))) {
    counts.push({ val: parseInt(m[1], 10), start: m.index, end: m.index + m[0].length, used: false });
  }

  // 2) Expand aliases to ensure robust name matching
  const entries = (ingredients || []).map(ing => {
    const aliases = (ing.aliases || []).filter(a => typeof a === 'string');
    const primary = ing.name || ing.name_ja || "";
    if (primary && !aliases.includes(primary)) aliases.push(primary);
    return {
      id: ing.id,
      name: primary,
      keys: aliases.map(a => normalizeForMatch(a)).filter(a => a.length > 0)
    };
  });

  // Levenshtein distance helper
  function levenshtein(a, b) {
    const matrix = [];
    for (let i = 0; i <= b.length; i++) matrix[i] = [i];
    for (let j = 0; j <= a.length; j++) matrix[0][j] = j;
    for (let i = 1; i <= b.length; i++) {
      for (let j = 1; j <= a.length; j++) {
        if (b.charAt(i - 1) === a.charAt(j - 1)) {
          matrix[i][j] = matrix[i - 1][j - 1];
        } else {
          matrix[i][j] = Math.min(
            matrix[i - 1][j - 1] + 1, // substitution
            Math.min(matrix[i][j - 1] + 1, matrix[i - 1][j] + 1) // insertion, deletion
          );
        }
      }
    }
    return matrix[b.length][a.length];
  }

  // 3) Find all ingredient names in the text using Exact AND Fuzzy matching
  let cursor = 0;
  const orderedNames = [];
  while (cursor < textForMatch.length) {
    let best = null;
    let isFuzzy = false;

    // First try: EXACT MATCH
    for (const e of entries) {
      for (const k of e.keys) {
        const pos = textForMatch.indexOf(k, cursor);
        if (pos === -1) continue;
        // Optimization: Only grab the earliest exact match in the remaining string
        if (!best || pos < best.start || (pos === best.start && k.length > best.key.length)) {
          best = { id: e.id, name: e.name, key: k, start: pos, end: pos + k.length, distance: 0 };
        }
      }
    }

    // Second try: FUZZY MATCH (Sliding window)
    // Only engage fuzzy match if exact match skipped over a bunch of text, or found nothing
    const searchLimit = best ? best.start : textForMatch.length;
    // We only fuzzy search the text BEFORE the next exact match
    if (cursor < searchLimit) {
      const windowText = textForMatch.substring(cursor, searchLimit);
      let bestFuzzy = null;

      for (const e of entries) {
        for (const k of e.keys) {
          if (k.length < 3) continue; // Too short for fuzzy matching without high false positives

          // Slide a window of roughly the key's length across the unaccounted text
          for (let i = 0; i <= windowText.length - k.length + 1; i++) {
            // Check lengths: exactly k.length, or +/- 1 for accidental insertions/deletions
            const checkLengths = [k.length, k.length - 1, k.length + 1];

            for (const len of checkLengths) {
              if (len <= 0 || i + len > windowText.length) continue;
              const snip = windowText.substring(i, i + len);
              const dist = levenshtein(k, snip);

              // Max typos allowed based on word length. Stricter than before to avoid false positives.
              // e.g. "キノコ" (length 3) allows 0 typos. "トマト" (length 3) allows 0. 
              // "ワカクサ大豆" (length 6) allows 2. "あまいミツ" (length 5) allows 1.
              let threshold = 0;
              if (k.length >= 6) threshold = 2;
              else if (k.length >= 4) threshold = 1;

              if (dist <= threshold) {
                const absoluteStart = cursor + i;
                if (!bestFuzzy || dist < bestFuzzy.distance || (dist === bestFuzzy.distance && absoluteStart < bestFuzzy.start)) {
                  bestFuzzy = { id: e.id, name: e.name, key: k, start: absoluteStart, end: absoluteStart + len, distance: dist };
                }
              }
            }
          }
        }
      }

      // If a fuzzy match was found BEFORE the exact match, take it instead
      if (bestFuzzy && (!best || bestFuzzy.start < best.start)) {
        best = bestFuzzy;
        isFuzzy = true;
      }
    }

    if (!best) break;

    // Safety check: prevent infinite loops if end == start (shouldn't happen, but just in case)
    if (best.end === best.start) best.end++;

    orderedNames.push({ ...best, isFuzzy });
    cursor = best.end;
  }

  // 4) Sequence Alignment Matching (Dynamic Programming)
  // This mathematically aligns the arrays to preserve order while minimizing the character distance
  // between matches, gracefully skipping any items the OCR missed without breaking the chain.
  const result = {};
  const duplicatesIgnored = [];
  const issues = [];

  const M = counts.length;
  const N = orderedNames.length;

  // dp[i][j] stores the minimum cost to align the first i counts and first j names
  const dp = Array.from({ length: M + 1 }, () => new Array(N + 1).fill(0));
  
  // choices stores the optimal path: 1 = Match, 2 = Skip Count, 3 = Skip Name
  const choices = Array.from({ length: M + 1 }, () => new Array(N + 1).fill(0));

  const MATCH_REWARD = -1000000;

  for (let i = 1; i <= M; i++) {
    for (let j = 1; j <= N; j++) {
      const c = counts[i - 1];
      const nItem = orderedNames[j - 1];

      // Calculate physical distance between count and name in the string
      let dist = 0;
      if (c.end <= nItem.start) dist = nItem.start - c.end;
      else if (nItem.end <= c.start) dist = c.start - nItem.end;

      // Option 1: Match these two
      const costMatch = dp[i - 1][j - 1] + MATCH_REWARD + dist;
      
      // Option 2: Skip this count
      const costSkipCount = dp[i - 1][j];
      
      // Option 3: Skip this name
      const costSkipName = dp[i][j - 1];

      // Find minimum cost
      if (costMatch <= costSkipCount && costMatch <= costSkipName) {
        dp[i][j] = costMatch;
        choices[i][j] = 1;
      } else if (costSkipCount <= costSkipName) {
        dp[i][j] = costSkipCount;
        choices[i][j] = 2;
      } else {
        dp[i][j] = costSkipName;
        choices[i][j] = 3;
      }
    }
  }

  // Backtrack to find the optimal alignment
  let dpI = M;
  let dpJ = N;
  const alignments = [];

  while (dpI > 0 && dpJ > 0) {
    if (choices[dpI][dpJ] === 1) {
      alignments.push({ countIdx: dpI - 1, nameIdx: dpJ - 1 });
      dpI--;
      dpJ--;
    } else if (choices[dpI][dpJ] === 2) {
      dpI--;
    } else {
      dpJ--;
    }
  }

  // Apply the matched alignments
  const matchedNames = new Set();
  for (const match of alignments) {
    const name = orderedNames[match.nameIdx];
    const count = counts[match.countIdx];
    const { id } = name;
    const { val } = count;
    count.used = true;
    matchedNames.add(match.nameIdx);

    if (Object.prototype.hasOwnProperty.call(result, id)) {
      duplicatesIgnored.push({ id, previous: result[id], skipped: val });
      issues.push({
        type: "duplicate",
        source: sourceAt(name.start, name.end),
        name: name.name,
        kept: result[id],
        skipped: val,
      });
    } else {
      result[id] = val;
      const before = count.start < name.start ? count : name;
      const after = before === count ? name : count;
      const neighbors = [
        counts[match.countIdx - 1],
        counts[match.countIdx + 1],
        orderedNames[match.nameIdx - 1],
        orderedNames[match.nameIdx + 1],
      ];
      if (neighbors.some(token => token && token.start >= before.end && token.end <= after.start)) {
        issues.push({
          type: "ambiguous-pair",
          source: sourceAt(before.start, after.end),
          name: name.name,
          quantity: val,
        });
      }
    }
  }

  for (const count of counts) {
    const source = sourceAt(count.start, count.end);
    if (!count.used) {
      issues.push({ type: "unmatched-quantity", source, quantity: count.val });
    } else if (/[бзо]/.test(source.text)) {
      issues.push({ type: "corrected-quantity", source, quantity: count.val });
    }
  }

  orderedNames.forEach((name, index) => {
    const matched = matchedNames.has(index);
    if (matched && !name.isFuzzy) return;

    const source = sourceAt(name.start, name.end);
    if (!matched) {
      issues.push({ type: "unmatched-name", source, name: name.name });
    } else if (normalizeForMatch(toHalfwidthAscii(source.text)) !== name.key) {
      issues.push({ type: "guessed-name", source, name: name.name });
    }
  });
  issues.sort((a, b) => a.source.line - b.source.line);

  // 5) Debug package
  const debug = {
    countsExtracted: counts.map(c => c.val),
    namesExtracted: orderedNames.map(o => ({ id: o.id, name: o.name, isFuzzy: o.isFuzzy, dist: o.distance, matchedText: textForMatch.substring(o.start, o.end) })),
    rawNormalized: text,
    matchNormalized: textForMatch,
    duplicatesIgnored,
    issues,
  };

  return { result, debug };
}

// ------------------------------
// 失敗時フォールバック（必要なら呼び出し側で利用）
// - 通常パスで names が 0 件の場合、句点・改行で区切って
//   文ごとに再検索する軽い手当て。戻り値の形は parseOcrText と同じ。
// ------------------------------
export function parseOcrTextWithFallback(ocrRaw, ingredients) {
  const r1 = parseOcrText(ocrRaw, ingredients);
  if (Object.keys(r1.result).length > 0) return r1;

  // 文っぽい区切りで分割して合算
  const pieces = String(ocrRaw || "").split(/[。\n\r]/g).filter(Boolean);
  const merged = {};
  const debugs = [];
  for (const p of pieces) {
    const { result, debug } = parseOcrText(p, ingredients);
    for (const [k, v] of Object.entries(result)) {
      merged[k] = (merged[k] || 0) + v;
    }
    debugs.push(debug);
  }
  return {
    result: merged,
    debug: { parts: debugs }
  };
}
