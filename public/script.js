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
const submitButton = document.querySelector(".translate-button");
const historyList = document.querySelector("#history-list");
const historyPagination = document.querySelector("#history-pagination");
const historyClearButton = document.querySelector("#history-clear-button");

const HISTORY_KEY = "sapaTranslationHistory";
const HISTORY_PAGE_SIZE = 5;
const MAX_HISTORY_ITEMS = 100;

let latestResponse = null;
let activeOptionIndex = 0;
let historyItems = loadHistory();
let historyPage = 1;

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  await requestTranslation();
});

clearButton.addEventListener("click", () => {
  form.elements.sampleId.value = "";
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

targetLanguageControl.addEventListener("change", () => {
  form.elements.sampleId.value = "";
});

toneInputs.forEach((radio) => {
  radio.addEventListener("change", () => {
    form.elements.sampleId.value = "";
    updateToneTrack();
  });
});

historyClearButton.addEventListener("click", () => {
  historyItems = [];
  historyPage = 1;
  saveHistory();
  renderHistory();
});

historyPagination.addEventListener("click", (event) => {
  const button = event.target.closest("[data-page]");

  if (!button || button.disabled) {
    return;
  }

  setHistoryPage(Number(button.dataset.page));
});

historyList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-history-delete]");

  if (!button) {
    return;
  }

  deleteHistoryItem(button.dataset.historyDelete);
});

updateDetectedLanguage();
updateCharCount();
updateToneTrack();
renderIdleState();
renderHistory();

async function requestTranslation(forcedPayload) {
  const payload = forcedPayload || readFormState();

  if (!payload.text) {
    renderIdleState("번역할 문장을 입력해 주세요.");
    return;
  }

  renderLoadingState();
  setSubmitting(true);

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
    addHistoryItem(payload, data);
  } catch (error) {
    resultTitle.textContent = "결과를 불러오지 못했습니다.";
    resultStatus.textContent = error.message || "잠시 후 다시 시도해 주세요.";
    resultStage.innerHTML = "";
    modeIndicator.textContent = "Unavailable";
  } finally {
    setSubmitting(false);
  }
}

function readFormState() {
  return {
    sourceLanguage: detectSourceLanguage(form.elements.text.value),
    targetLanguage: targetLanguageControl.value,
    sampleId: form.elements.sampleId.value,
    tone: getToneValue(),
    text: form.elements.text.value.trim()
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

function setSubmitting(isSubmitting) {
  submitButton.disabled = isSubmitting;
  submitButton.textContent = isSubmitting ? "번역 중" : "번역하기";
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

  modeIndicator.textContent = getModeLabel(data);
  resultTitle.textContent = koreanUiText(data.headline, "번역 결과");
  resultStatus.textContent = koreanUiText(
    data.summary || data.notice,
    "번역할 내용만 목표 언어로 변환했습니다."
  );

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
  const caution = latestResponse.caution
    ? `<div class="result-note">${escapeHtml(koreanUiText(latestResponse.caution, "상황과 조건을 더 구체적으로 입력하면 표현 조정이 더 쉬워집니다."))}</div>`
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
          <p>${escapeHtml(koreanUiText(option.bestFor, "가장 무난하게 사용할 수 있는 번역입니다."))}</p>
        </div>
        <div class="result-summary-item">
          <strong>추천 이유</strong>
          <p>${escapeHtml(koreanUiText(option.rationale, "원문의 의미를 유지하면서 자연스럽게 정리했습니다."))}</p>
        </div>
      </div>
      ${caution}
    </div>
  `;
}

function getModeLabel(data) {
  if (data.provider === "deepl") {
    return "DeepL";
  }

  return data.mode === "live" ? "Live AI" : "Demo Mode";
}

function koreanUiText(value, fallback) {
  const text = String(value || "").trim();
  return /[가-힣]/.test(text) ? text : fallback;
}

function addHistoryItem(payload, data) {
  const option = (data.options || []).find((item) => item.recommended) || (data.options || [])[0];

  if (!option || !option.translation) {
    return;
  }

  const item = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
    mode: data.mode || "demo",
    provider: data.provider || "",
    sourceLanguage: payload.sourceLanguage,
    targetLanguage: payload.targetLanguage,
    tone: payload.tone,
    sourceText: payload.text,
    translation: option.translation,
    bestFor: option.bestFor || ""
  };

  historyItems = [item, ...historyItems].slice(0, MAX_HISTORY_ITEMS);
  historyPage = 1;
  saveHistory();
  renderHistory();
}

function loadHistory() {
  try {
    const saved = localStorage.getItem(HISTORY_KEY);
    const parsed = saved ? JSON.parse(saved) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    return [];
  }
}

function saveHistory() {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(historyItems));
  } catch (error) {
    // Local storage can be unavailable in private or restricted browser contexts.
  }
}

function renderHistory() {
  historyClearButton.disabled = historyItems.length === 0;

  if (!historyItems.length) {
    historyList.innerHTML = `
      <div class="history-empty">아직 번역 기록이 없습니다.</div>
    `;
    historyPagination.innerHTML = "";
    return;
  }

  const totalPages = Math.max(1, Math.ceil(historyItems.length / HISTORY_PAGE_SIZE));
  historyPage = Math.min(Math.max(historyPage, 1), totalPages);
  const start = (historyPage - 1) * HISTORY_PAGE_SIZE;
  const visibleItems = historyItems.slice(start, start + HISTORY_PAGE_SIZE);

  historyList.innerHTML = visibleItems.map(renderHistoryCard).join("");
  renderHistoryPagination(totalPages);
}

function renderHistoryCard(item) {
  const modeLabel = item.provider === "deepl"
    ? "DeepL"
    : item.mode === "live"
      ? "Live AI"
      : "Demo";
  return `
    <article class="history-card">
      <div class="history-card-top">
        <span>${escapeHtml(getLanguageLabel(item.sourceLanguage))} → ${escapeHtml(getLanguageLabel(item.targetLanguage))}</span>
        <div class="history-card-actions">
          <span>${escapeHtml(formatHistoryDate(item.createdAt))}</span>
          <button
            class="history-delete"
            type="button"
            data-history-delete="${escapeHtml(item.id)}"
            aria-label="번역 기록 삭제"
          >
            삭제
          </button>
        </div>
      </div>
      <div class="history-texts">
        <p>${escapeHtml(item.sourceText)}</p>
        <p>${escapeHtml(item.translation)}</p>
      </div>
      <div class="history-tags">
        <span>${escapeHtml(modeLabel)}</span>
        <span>${escapeHtml(getToneLabel(item.tone))}</span>
      </div>
    </article>
  `;
}

function deleteHistoryItem(id) {
  if (!id) {
    return;
  }

  historyItems = historyItems.filter((item) => item.id !== id);
  const totalPages = Math.max(1, Math.ceil(historyItems.length / HISTORY_PAGE_SIZE));
  historyPage = Math.min(historyPage, totalPages);
  saveHistory();
  renderHistory();
}

function renderHistoryPagination(totalPages) {
  if (totalPages <= 1) {
    historyPagination.innerHTML = "";
    return;
  }

  const tokens = buildPageTokens(historyPage, totalPages);
  const controls = [
    renderPagerButton("PREV", historyPage - 1, historyPage <= 1, "pager-nav"),
    ...tokens.map((token) => {
      if (typeof token !== "number") {
        return `<span class="pager-ellipsis">…</span>`;
      }

      return renderPagerButton(String(token), token, false, token === historyPage ? "is-active" : "");
    }),
    renderPagerButton("NEXT", historyPage + 1, historyPage >= totalPages, "pager-nav")
  ].join("");

  historyPagination.innerHTML = `<div class="pager-shell">${controls}</div>`;
}

function renderPagerButton(label, page, disabled, extraClass) {
  const classes = ["pager-button", extraClass].filter(Boolean).join(" ");

  return `
    <button
      class="${classes}"
      type="button"
      data-page="${page}"
      ${disabled ? "disabled" : ""}
      ${label === String(historyPage) ? 'aria-current="page"' : ""}
    >
      ${label}
    </button>
  `;
}

function buildPageTokens(currentPage, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  const pages = new Set([1, totalPages, currentPage - 1, currentPage, currentPage + 1]);

  if (currentPage <= 3) {
    pages.add(2);
    pages.add(3);
    pages.add(4);
  }

  if (currentPage >= totalPages - 2) {
    pages.add(totalPages - 1);
    pages.add(totalPages - 2);
    pages.add(totalPages - 3);
  }

  const sorted = Array.from(pages)
    .filter((page) => page >= 1 && page <= totalPages)
    .sort((a, b) => a - b);
  const tokens = [];

  sorted.forEach((page, index) => {
    const previous = sorted[index - 1];
    if (previous && page - previous > 1) {
      tokens.push(previous === 1 ? "ellipsis-left" : "ellipsis-right");
    }
    tokens.push(page);
  });

  return tokens;
}

function setHistoryPage(page) {
  const totalPages = Math.max(1, Math.ceil(historyItems.length / HISTORY_PAGE_SIZE));
  historyPage = Math.min(Math.max(page, 1), totalPages);
  renderHistory();
}

function getLanguageLabel(language) {
  const labels = {
    Auto: "자동",
    Korean: "한국어",
    English: "영어",
    Japanese: "일본어"
  };

  return labels[language] || language || "자동";
}

function getToneLabel(tone) {
  const labels = {
    friendly: "친근하게",
    polite: "정중하게",
    natural: "자연스럽게"
  };

  return labels[tone] || labels.polite;
}

function formatHistoryDate(value) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return new Intl.DateTimeFormat("ko-KR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
