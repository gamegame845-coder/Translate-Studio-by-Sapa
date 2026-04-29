const form = document.querySelector("#translation-form");
const resultTitle = document.querySelector("#result-title");
const resultStatus = document.querySelector("#result-status");
const resultStage = document.querySelector("#result-stage");
const modeIndicator = document.querySelector("#mode-indicator");
const detectedLanguage = document.querySelector("#detected-language");
const targetLanguageControl = document.querySelector('select[name="targetLanguage"]');
const toneInputs = document.querySelectorAll('input[name="tone"]');
const toneTrack = document.querySelector("#tone-track");
const charCount = document.querySelector("#char-count");
const clearButton = document.querySelector("#clear-button");

let latestResponse = null;
let activeOptionIndex = 0;

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  await requestTranslation();
});

clearButton.addEventListener("click", () => {
  form.elements.sampleId.value = "";
  form.elements.conditions.value = "";
  form.elements.text.value = "";
  updateDetectedLanguage();
  updateCharCount();
  renderIdleState();
});

form.elements.text.addEventListener("input", () => {
  form.elements.sampleId.value = "";
  updateDetectedLanguage();
  updateCharCount();
});

form.elements.conditions.addEventListener("input", () => {
  form.elements.sampleId.value = "";
});

targetLanguageControl.addEventListener("change", () => {
  form.elements.sampleId.value = "";
});

toneInputs.forEach((radio) => {
  radio.addEventListener("change", () => {
    form.elements.sampleId.value = "";
    updateToneTrack();
  });
});

updateDetectedLanguage();
updateCharCount();
updateToneTrack();
renderIdleState();

async function requestTranslation(forcedPayload) {
  const payload = forcedPayload || readFormState();

  if (!payload.text) {
    renderIdleState("번역할 문장을 입력해 주세요.");
    return;
  }

  renderLoadingState();

  try {
    const response = await fetch("/api/translate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "번역 요청을 처리하지 못했습니다.");
    }

    renderResults(data);
  } catch (error) {
    resultTitle.textContent = "결과를 불러오지 못했습니다.";
    resultStatus.textContent = error.message || "잠시 후 다시 시도해 주세요.";
    resultStage.innerHTML = "";
    modeIndicator.textContent = "Unavailable";
  }
}

function readFormState() {
  return {
    sourceLanguage: detectSourceLanguage(form.elements.text.value),
    targetLanguage: targetLanguageControl.value,
    sampleId: form.elements.sampleId.value,
    tone: getToneValue(),
    conditions: form.elements.conditions.value,
    text: form.elements.text.value
  };
}

function getToneValue() {
  const selected = document.querySelector('input[name="tone"]:checked');
  return selected ? selected.value : "polite";
}

function detectSourceLanguage(text) {
  const value = String(text || "").trim();

  if (!value) {
    return "Auto";
  }

  if (/[가-힣]/.test(value)) {
    return "Korean";
  }

  if (/[\u3040-\u30ff]/.test(value)) {
    return "Japanese";
  }

  if (/[A-Za-z]/.test(value)) {
    return "English";
  }

  if (/[\u4E00-\u9FFF]/.test(value)) {
    return "Japanese";
  }

  return "Auto";
}

function getDetectedLanguageLabel(language) {
  const labels = {
    Korean: "한국어 감지",
    English: "영어 감지",
    Japanese: "일본어 감지",
    Auto: "입력 언어를 자동으로 감지합니다."
  };

  return labels[language] || labels.Auto;
}

function updateDetectedLanguage() {
  detectedLanguage.textContent = getDetectedLanguageLabel(
    detectSourceLanguage(form.elements.text.value)
  );
}

function updateCharCount() {
  const length = form.elements.text.value.length;
  charCount.textContent = `${length} / 3000`;
}

function updateToneTrack() {
  if (toneTrack) {
    toneTrack.dataset.tone = getToneValue();
  }
}

function renderIdleState(message = "문장을 입력하면 결과가 여기에서 표시됩니다.") {
  latestResponse = null;
  activeOptionIndex = 0;
  resultTitle.textContent = "번역 결과";
  resultStatus.textContent = message;
  resultStage.innerHTML = `
    <div class="result-note">상황과 문장을 입력한 뒤 번역하기를 눌러 주세요.</div>
  `;
}

function renderLoadingState() {
  latestResponse = null;
  resultTitle.textContent = "번역 결과";
  resultStatus.textContent = "입력한 문장에 맞는 표현을 정리하고 있습니다.";
  resultStage.innerHTML = `
    <div class="loading">
      <div class="loading-card"></div>
      <div class="loading-card"></div>
      <div class="loading-card"></div>
    </div>
  `;
}

function renderResults(data) {
  latestResponse = data;
  activeOptionIndex = Math.max(
    0,
    (data.options || []).findIndex((option) => option.recommended)
  );

  modeIndicator.textContent = data.mode === "live" ? "Live AI" : "Demo Mode";
  resultTitle.textContent = data.headline || "추천 번역";
  resultStatus.textContent = data.summary || "정리된 결과입니다.";

  renderActiveOption();
}

function renderActiveOption() {
  const option = latestResponse && latestResponse.options
    ? latestResponse.options[activeOptionIndex]
    : null;

  if (!option) {
    resultStage.innerHTML = "";
    return;
  }

  const recommendedBadge = option.recommended
    ? `<span class="result-recommended">Recommended</span>`
    : "";

  resultStage.innerHTML = `
    <div class="result-primary">
      <div class="result-primary-head">
        <div>
          <strong class="result-primary-tone">${escapeHtml(option.tone || "")}</strong>
          <p class="translation-output">${escapeHtml(option.translation || "")}</p>
        </div>
        ${recommendedBadge}
      </div>
      <div class="result-summary">
        <div class="result-summary-item">
          <strong>추천 상황</strong>
          <p>${escapeHtml(option.bestFor || "")}</p>
        </div>
        <div class="result-summary-item">
          <strong>추천 이유</strong>
          <p>${escapeHtml(option.rationale || "")}</p>
        </div>
      </div>
      <div class="result-note">${escapeHtml(latestResponse.caution || "")}</div>
    </div>
  `;
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
