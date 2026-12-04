import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setupTimeCalculator } from "../js/ui/time-calculator.js";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

function createCalculator() {
  const { window } = new JSDOM(html);
  vi.stubGlobal("document", window.document);
  setupTimeCalculator();

  const form = window.document.getElementById("timeCalculator");
  const result = window.document.getElementById("timeResult");
  const setInputs = (hours, minutes, percent) => {
    for (const [name, value] of Object.entries({ hours, minutes, percent })) {
      form.elements.namedItem(name).value = String(value);
    }
  };

  return { window, form, result, setInputs };
}

afterEach(() => vi.unstubAllGlobals());

describe("the time calculator", () => {
  it.each([
    [8, 30, 80, "6時間48分"],
    [8, 30, 0, "0時間0分"],
    [1, 20, 150, "2時間0分"],
    [0, 50, 57, "0時間29分"],
    [0, 20, 12.5, "0時間3分"],
    [0, 59, 101, "1時間0分"],
  ])("calculates %i hours %i minutes at %s percent", (hours, minutes, percent, expected) => {
    const { window, form, result, setInputs } = createCalculator();
    setInputs(hours, minutes, percent);
    form.querySelector("button").click();
    expect(result.value).toBe(expected);

    form.elements.namedItem("percent").dispatchEvent(new window.Event("input", { bubbles: true }));
    expect(result.value).toBe("―");
    window.close();
  });

  it("requires a nonnegative percentage and a minute value below 60", () => {
    const { window, form, setInputs } = createCalculator();
    setInputs(8, 60, 80);
    expect(form.checkValidity()).toBe(false);
    setInputs(8, 30, -1);
    expect(form.checkValidity()).toBe(false);
    window.close();
  });
});
