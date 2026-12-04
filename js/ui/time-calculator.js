export function setupTimeCalculator() {
  const form = document.getElementById("timeCalculator");
  if (!form) return;

  const hours = form.elements.namedItem("hours");
  const minutes = form.elements.namedItem("minutes");
  const percent = form.elements.namedItem("percent");
  const result = document.getElementById("timeResult");

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const duration = hours.valueAsNumber * 60 + minutes.valueAsNumber;
    const scaledMinutes = Math.round(duration * percent.valueAsNumber / 100);

    if (!Number.isSafeInteger(duration) || !Number.isSafeInteger(scaledMinutes)) {
      result.value = "計算できる範囲を超えています。";
      return;
    }

    result.value = `${Math.floor(scaledMinutes / 60)}時間${scaledMinutes % 60}分`;
  });

  form.addEventListener("input", () => { result.value = "―"; });
}
