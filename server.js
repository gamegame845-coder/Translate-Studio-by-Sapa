const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

loadEnvFile();

const PORT = Number(process.env.PORT || 3000);
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || "";
const OPENAI_MODEL = process.env.OPENAI_MODEL || "gpt-5.4-mini";
const DEEPL_API_KEY = process.env.DEEPL_API_KEY || "";
const DEEPL_API_BASE_URL = stripTrailingSlash(
  process.env.DEEPL_API_BASE_URL || inferDeepLApiBaseUrl(DEEPL_API_KEY)
);
const publicDir = path.join(__dirname, "public");
const pidFile = path.join(__dirname, "server.pid");

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2"
};

const sampleTranslations = buildSampleTranslations();

const server = http.createServer(async (req, res) => {
  try {
    const requestUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);

    if (req.method === "POST" && requestUrl.pathname === "/api/translate") {
      const body = await readJsonBody(req);
      const payload = normalizePayload(body);
      const responsePayload = OPENAI_API_KEY || DEEPL_API_KEY
        ? await requestLiveTranslation(payload)
        : buildDemoResponse(payload);

      sendJson(res, 200, responsePayload);
      return;
    }

    if (req.method === "GET") {
      serveStaticAsset(requestUrl.pathname, res);
      return;
    }

    sendJson(res, 405, { error: "Method not allowed" });
  } catch (error) {
    const statusCode = error && error.statusCode ? error.statusCode : 500;
    const message = error && error.message ? error.message : "Unexpected server error";
    sendJson(res, statusCode, { error: message });
  }
});

server.listen(PORT, () => {
  writePidFile();
  console.log(`Translate Studio by Sapa running at http://localhost:${PORT}`);

  if (!OPENAI_API_KEY && !DEEPL_API_KEY) {
    console.log("OPENAI_API_KEY and DEEPL_API_KEY are not set. The app will use curated demo responses.");
  }
});

server.on("close", cleanupPidFile);
process.on("exit", cleanupPidFile);
process.on("SIGINT", handleShutdownSignal);
process.on("SIGTERM", handleShutdownSignal);

function loadEnvFile() {
  const envPath = path.join(__dirname, ".env");

  if (!fs.existsSync(envPath)) {
    return;
  }

  const envContent = fs.readFileSync(envPath, "utf8");

  for (const rawLine of envContent.split(/\r?\n/)) {
    const line = rawLine.trim();

    if (!line || line.startsWith("#")) {
      continue;
    }

    const separatorIndex = line.indexOf("=");

    if (separatorIndex === -1) {
      continue;
    }

    const key = line.slice(0, separatorIndex).trim();
    const value = stripWrappingQuotes(line.slice(separatorIndex + 1).trim());

    if (key) {
      process.env[key] = value;
    }
  }
}

function stripWrappingQuotes(value) {
  if (
    (value.startsWith("\"") && value.endsWith("\"")) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }

  return value;
}

function stripTrailingSlash(value) {
  return String(value || "").replace(/\/+$/, "");
}

function inferDeepLApiBaseUrl(apiKey) {
  if (!apiKey) {
    return "";
  }

  return apiKey.endsWith(":fx")
    ? "https://api-free.deepl.com"
    : "https://api.deepl.com";
}

function buildDeepLTranslateUrl(baseUrl) {
  const normalized = stripTrailingSlash(baseUrl);

  if (normalized.endsWith("/v2/translate")) {
    return normalized;
  }

  if (normalized.endsWith("/v2")) {
    return `${normalized}/translate`;
  }

  return `${normalized}/v2/translate`;
}

function writePidFile() {
  try {
    fs.writeFileSync(pidFile, String(process.pid), "utf8");
  } catch (error) {
    // Ignore PID file errors so the server can still run.
  }
}

function cleanupPidFile() {
  try {
    if (!fs.existsSync(pidFile)) {
      return;
    }

    const recordedPid = fs.readFileSync(pidFile, "utf8").trim();

    if (recordedPid === String(process.pid)) {
      fs.unlinkSync(pidFile);
    }
  } catch (error) {
    // Ignore cleanup errors during shutdown.
  }
}

function handleShutdownSignal() {
  cleanupPidFile();
  process.exit(0);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";

    req.on("data", (chunk) => {
      raw += chunk;

      if (raw.length > 1_000_000) {
        reject(withStatus("Request body is too large", 413));
      }
    });

    req.on("end", () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }

      try {
        resolve(JSON.parse(raw));
      } catch (error) {
        reject(withStatus("Invalid JSON payload", 400));
      }
    });

    req.on("error", () => {
      reject(withStatus("Failed to read request body", 400));
    });
  });
}

function normalizePayload(body) {
  const text = sanitizeText(body.text || "");
  const sourceLanguage = sanitizeText(body.sourceLanguage || detectSourceLanguage(text));
  const targetLanguage = sanitizeText(body.targetLanguage || "English");
  const sampleId = sanitizeText(body.sampleId || "");
  const tone = sanitizeText(body.tone || "polite");
  const conditions = sanitizeText(body.conditions || body.notes || "");

  if (!text) {
    throw withStatus("번역할 문장을 입력해 주세요.", 400);
  }

  return {
    sourceLanguage,
    targetLanguage,
    sampleId,
    tone,
    conditions,
    text
  };
}

function sanitizeText(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function detectSourceLanguage(text) {
  const value = sanitizeText(text);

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

function serveStaticAsset(pathname, res) {
  const relativePath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const safeRelativePath = path.normalize(relativePath).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(publicDir, safeRelativePath);

  if (!filePath.startsWith(publicDir)) {
    sendJson(res, 403, { error: "Forbidden" });
    return;
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      if (pathname !== "/") {
        fs.readFile(path.join(publicDir, "index.html"), (fallbackError, fallbackContent) => {
          if (fallbackError) {
            sendJson(res, 404, { error: "Not found" });
            return;
          }

          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          res.end(fallbackContent);
        });
        return;
      }

      sendJson(res, 404, { error: "Not found" });
      return;
    }

    const extension = path.extname(filePath).toLowerCase();
    const contentType = mimeTypes[extension] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": contentType });
    res.end(content);
  });
}

async function requestLiveTranslation(payload) {
  const fallbackErrors = [];

  if (!OPENAI_API_KEY && DEEPL_API_KEY) {
    try {
      return await requestDeepLTranslation(payload);
    } catch (error) {
      fallbackErrors.push(`DeepL: ${error.message || error}`);
      console.error(`Live translation failed: ${fallbackErrors.join(" | ")}`);
      return buildLiveFallbackResponse(payload);
    }
  }

  try {
    const schema = {
      type: "object",
      properties: {
        headline: { type: "string" },
        summary: { type: "string" },
        caution: { type: "string" },
        options: {
          type: "array",
          items: {
            type: "object",
            properties: {
              label: { type: "string" },
              translation: { type: "string" },
              bestFor: { type: "string" },
              tone: { type: "string" },
              rationale: { type: "string" },
              recommended: { type: "boolean" }
            },
            required: [
              "label",
              "translation",
              "bestFor",
              "tone",
              "rationale",
              "recommended"
            ],
            additionalProperties: false
          }
        }
      },
      required: ["headline", "summary", "caution", "options"],
      additionalProperties: false
    };

    const toneGuide = {
      friendly: "친근하게",
      polite: "정중하게",
      natural: "자연스럽게"
    };

    const systemPrompt = [
      "You are a precise translation engine.",
      "Your primary job is to preserve the original meaning exactly while making the sentence sound natural in the target language.",
      "Never add, remove, soften, intensify, reinterpret, or replace any meaning from the source text.",
      "Never translate based on a guessed emotional effect or inferred business intention.",
      "Only use the user's explicit conditions to adjust tone, formality, or phrasing.",
      "The source text's facts, promises, subject, scope, intent, and nuance must remain intact.",
      "If the source is ambiguous, keep the ambiguity instead of inventing a clearer meaning.",
      "Return exactly three translation options that are semantically equivalent to the source text and to each other.",
      "The only allowed differences between options are tone, rhythm, and level of formality.",
      "Keep each translation fully in the target language.",
      "Before finalizing, verify that each option keeps the same meaning as the source sentence.",
      "Only options[].translation may be written in the target language.",
      "Every other field is UI copy and MUST be written in Korean regardless of the target language.",
      "Write headline, summary, caution, bestFor, tone, and rationale in Korean for the UI.",
      "Mark exactly one option as recommended=true."
    ].join(" ");

    const userPrompt = [
      `Source language: ${payload.sourceLanguage}`,
      `Target language: ${payload.targetLanguage}`,
      `Preferred tone: ${toneGuide[payload.tone] || payload.tone}`,
      `Requested conditions: ${payload.conditions || "없음"}`,
      "UI copy language: Korean. Do not translate UI copy into the target language.",
      "",
      "Translate this text exactly in meaning, naturally in phrasing:",
      payload.text
    ].join("\n");

    const apiResponse = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: OPENAI_MODEL,
        input: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt }
        ],
        text: {
          format: {
            type: "json_schema",
            name: "translation_recommendations",
            strict: true,
            schema
          }
        }
      })
    });

    const responseData = await apiResponse.json();

    if (!apiResponse.ok) {
      const message = responseData && responseData.error && responseData.error.message
        ? responseData.error.message
        : "OpenAI API 요청에 실패했습니다.";
      throw new Error(message);
    }

    const responseText = extractResponseText(responseData);
    const parsed = JSON.parse(responseText);
    const normalized = normalizeLiveUiCopy(payload, parsed);

    return {
      mode: "live",
      provider: "openai",
      notice: "실시간 AI 번역 결과입니다.",
      ...normalized
    };
  } catch (error) {
    fallbackErrors.push(`OpenAI: ${error.message || error}`);

    if (DEEPL_API_KEY) {
      try {
        return await requestDeepLTranslation(payload);
      } catch (deeplError) {
        fallbackErrors.push(`DeepL: ${deeplError.message || deeplError}`);
      }
    }

    console.error(`Live translation failed: ${fallbackErrors.join(" | ")}`);
    return buildLiveFallbackResponse(payload);
  }
}

function extractResponseText(responseData) {
  if (typeof responseData.output_text === "string" && responseData.output_text.trim()) {
    return responseData.output_text;
  }

  const textParts = [];

  for (const item of responseData.output || []) {
    if (!Array.isArray(item.content)) {
      continue;
    }

    for (const content of item.content) {
      if (typeof content.text === "string") {
        textParts.push(content.text);
      }
    }
  }

  if (!textParts.length) {
    throw new Error("응답에서 번역 결과를 찾지 못했습니다.");
  }

  return textParts.join("\n").trim();
}

function normalizeLiveUiCopy(payload, parsed) {
  const options = Array.isArray(parsed.options) ? parsed.options : [];
  const normalizedOptions = options
    .slice(0, 3)
    .filter((option) => option && option.translation)
    .map((option, index) => {
      const fallback = getOptionUiFallback(index);

      return {
        label: option.label || `Option ${index + 1}`,
        translation: option.translation,
        bestFor: koreanOr(option.bestFor, fallback.bestFor),
        tone: koreanOr(option.tone, fallback.tone),
        rationale: koreanOr(option.rationale, fallback.rationale),
        recommended: Boolean(option.recommended)
      };
    });

  if (normalizedOptions.length && !normalizedOptions.some((option) => option.recommended)) {
    normalizedOptions[0].recommended = true;
  }

  const targetLanguage = getLanguageDisplayName(payload.targetLanguage);

  return {
    headline: koreanOr(parsed.headline, `${targetLanguage} 번역 결과`),
    summary: koreanOr(
      parsed.summary,
      `번역할 내용만 ${targetLanguage}로 변환했고, 안내 문구는 한국어로 정리했습니다.`
    ),
    caution: koreanOr(parsed.caution, buildKoreanCaution(payload)),
    options: normalizedOptions
  };
}

function koreanOr(value, fallback) {
  const text = String(value || "").trim();
  return hasHangul(text) ? text : fallback;
}

function hasHangul(value) {
  return /[가-힣]/.test(String(value || ""));
}

function getOptionUiFallback(index) {
  const fallbacks = [
    {
      bestFor: "가장 무난하게 사용할 수 있는 기본 번역",
      tone: "정중하고 자연스러운 문체",
      rationale: "원문의 의미를 유지하면서 목표 언어에서 자연스럽게 읽히도록 정리했습니다."
    },
    {
      bestFor: "조금 더 간결하게 전달해야 하는 상황",
      tone: "간결하고 선명한 문체",
      rationale: "핵심 의미는 유지하고 문장 흐름을 더 짧게 다듬은 표현입니다."
    },
    {
      bestFor: "상대에게 더 부드럽게 읽히는 표현이 필요한 상황",
      tone: "자연스럽고 부드러운 문체",
      rationale: "번역투를 줄이고 실제 대화나 글에서 쓰기 편한 흐름으로 정리했습니다."
    }
  ];

  return fallbacks[index] || fallbacks[0];
}

function buildKoreanCaution(payload) {
  return payload.conditions
    ? `입력한 조건 "${payload.conditions}"을 참고했습니다.`
    : "상황과 조건을 더 구체적으로 입력하면 표현 조정이 더 쉬워집니다.";
}

function getLanguageDisplayName(language) {
  const labels = {
    Korean: "한국어",
    English: "영어",
    Japanese: "일본어",
    Auto: "목표 언어"
  };

  return labels[language] || language || labels.Auto;
}

async function requestDeepLTranslation(payload) {
  if (!DEEPL_API_KEY || !DEEPL_API_BASE_URL) {
    throw new Error("DeepL API key is not configured.");
  }

  const params = new URLSearchParams();
  params.set("text", payload.text);
  params.set("target_lang", normalizeDeepLLanguage(payload.targetLanguage, "target"));

  const sourceLanguage = normalizeDeepLLanguage(payload.sourceLanguage, "source");
  if (sourceLanguage) {
    params.set("source_lang", sourceLanguage);
  }

  const context = buildDeepLContext(payload);
  if (context) {
    params.set("context", context);
  }

  const apiResponse = await fetch(buildDeepLTranslateUrl(DEEPL_API_BASE_URL), {
    method: "POST",
    headers: {
      Authorization: `DeepL-Auth-Key ${DEEPL_API_KEY}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: params.toString()
  });

  const responseData = await apiResponse.json().catch(() => ({}));

  if (!apiResponse.ok) {
    const message = responseData && responseData.message
      ? responseData.message
      : "DeepL API 요청에 실패했습니다.";
    throw new Error(message);
  }

  const translation = responseData &&
    Array.isArray(responseData.translations) &&
    responseData.translations[0] &&
    responseData.translations[0].text;

  if (!translation) {
    throw new Error("DeepL 응답에서 번역 결과를 찾지 못했습니다.");
  }

  return buildDeepLResponse(payload, translation);
}

function normalizeDeepLLanguage(language, mode) {
  const value = String(language || "").toLowerCase();

  if (!value || value === "auto") {
    return "";
  }

  if (value.includes("korean")) {
    return "KO";
  }

  if (value.includes("japanese")) {
    return "JA";
  }

  if (value.includes("english")) {
    return mode === "target" ? "EN-US" : "EN";
  }

  return mode === "target" ? "EN-US" : "";
}

function buildDeepLContext(payload) {
  const parts = [];

  if (payload.tone) {
    parts.push(`Preferred tone: ${getToneLabel(payload.tone)}`);
  }

  if (payload.conditions) {
    parts.push(`User conditions: ${payload.conditions}`);
  }

  return parts.join("\n").trim();
}

function buildDeepLResponse(payload, translation) {
  return {
    mode: "live",
    provider: "deepl",
    notice: "DeepL 실시간 번역 결과입니다.",
    headline: `${payload.targetLanguage} 번역 결과`,
    summary: "DeepL로 원문의 의미를 보존해 번역했습니다.",
    caution: payload.conditions
      ? `요청 조건 "${payload.conditions}"을 함께 참고했습니다.`
      : "상황과 조건을 더 구체적으로 입력하면 표현 조정이 더 쉬워집니다.",
    options: [
      {
        label: "DeepL Translation",
        translation,
        bestFor: "빠르게 확인할 수 있는 정확한 1차 번역",
        tone: getToneLabel(payload.tone),
        rationale: "DeepL 번역 결과를 목표 언어에 맞춰 그대로 정리했습니다.",
        recommended: true
      }
    ]
  };
}

function getToneLabel(tone) {
  const labels = {
    friendly: "친근하게",
    polite: "정중하게",
    natural: "자연스럽게"
  };

  return labels[tone] || labels.polite;
}

function buildLiveFallbackResponse(payload) {
  return {
    ...buildDemoResponse(payload),
    mode: "demo",
    notice: "AI 연결에 실패하여 데모 추천 결과로 전환했습니다."
  };
}

function buildDemoResponse(payload) {
  const key = payload.sampleId || `${payload.sourceLanguage}|${payload.targetLanguage}|${payload.text}`;
  const matched = sampleTranslations[key];

  if (matched) {
    return {
      mode: "demo",
      notice: "큐레이션된 데모 응답입니다. API를 연결하면 입력 문장마다 실시간 번역을 생성합니다.",
      ...matched
    };
  }

  return {
    mode: "demo",
    notice: "현재 데모 모드입니다.",
    headline: `${payload.targetLanguage} 번역 방향 추천`,
    summary: `${payload.targetLanguage} 번역을 위한 세 가지 톤 방향을 정리해 보여드립니다.`,
    caution: payload.conditions
      ? `입력한 조건 "${payload.conditions}"를 반영한 추천 방향입니다.`
      : "상황과 조건을 함께 입력하면 추천 정확도가 더 높아집니다.",
    options: buildPreviewOptions(payload)
  };
}

function buildPreviewOptions(payload) {
  const excerpt = payload.text.length > 90 ? `${payload.text.slice(0, 90)}...` : payload.text;

  return [
    {
      label: "Option A - 친근하게",
      translation: `[친근한 톤 미리보기] ${excerpt}`,
      bestFor: "브랜드 소개, 캐주얼한 제품 안내, 부드러운 고객 응대",
      tone: "가볍고 가까운 거리감의 문체",
      rationale: "부담을 줄이면서도 핵심 메시지가 또렷하게 전달되도록 구성한 방향입니다.",
      recommended: payload.tone === "friendly"
    },
    {
      label: "Option B - 정중하게",
      translation: `[정중한 톤 미리보기] ${excerpt}`,
      bestFor: "공식 메일, 제안서, 비즈니스 문맥",
      tone: "안정감 있고 정돈된 문체",
      rationale: "신뢰감과 명확성을 우선하는 문맥에서 가장 균형 있게 활용할 수 있는 방향입니다.",
      recommended: payload.tone === "polite"
    },
    {
      label: "Option C - 자연스럽게",
      translation: `[자연스러운 톤 미리보기] ${excerpt}`,
      bestFor: "웹사이트 카피, 일반 안내, 사용자 중심 문장",
      tone: "현지 사용자에게 익숙한 흐름",
      rationale: "번역투를 줄이고 실제 현지 문장처럼 읽히도록 매끄럽게 다듬는 방향입니다.",
      recommended: payload.tone === "natural"
    }
  ];
}

function buildSampleTranslations() {
  const contractResponse = {
    headline: "계약 검토 회신을 위한 3가지 영어 표현",
    summary: "같은 의미라도 거리감과 문장 결에 따라 상대가 받는 인상이 달라질 수 있습니다.",
    caution: "계약 문맥에서는 지나치게 가볍기보다 안정감 있는 표현이 더 잘 어울립니다.",
    options: [
      {
        label: "Option A - 친근하게",
        translation: "We'll review the contract terms internally and follow up with you next week.",
        bestFor: "상대와 어느 정도 친밀감이 있는 커뮤니케이션",
        tone: "부드럽고 가까운 말투",
        rationale: "부담을 줄이면서도 일정 약속은 분명하게 유지하는 표현입니다.",
        recommended: false
      },
      {
        label: "Option B - 정중하게",
        translation: "After reviewing the contract terms internally, we will get back to you by next week.",
        bestFor: "공식 메일, 계약 검토 회신, B2B 업무",
        tone: "정돈되고 신뢰감 있는 말투",
        rationale: "가장 무난하고 안정적으로 사용할 수 있는 비즈니스 표현입니다.",
        recommended: true
      },
      {
        label: "Option C - 자연스럽게",
        translation: "We'll review the terms internally and get back to you next week.",
        bestFor: "일반 비즈니스 커뮤니케이션, 실무형 안내",
        tone: "짧고 자연스러운 흐름",
        rationale: "정보는 유지하면서 문장을 조금 더 간결하게 읽히도록 다듬은 방향입니다.",
        recommended: false
      }
    ]
  };

  const japaneseContractResponse = {
    headline: "일본어 비즈니스 회신 제안",
    summary: "일본어에서는 정중함의 결이 조금만 달라도 회사의 인상과 배려감이 크게 달라집니다.",
    caution: "너무 단정적으로 들리기보다 부드럽고 정중한 회신이 더 자연스럽습니다.",
    options: [
      {
        label: "Option A - 친근하게",
        translation: "社内で契約条件を確認し、来週あらためてご連絡いたします。",
        bestFor: "관계형 커뮤니케이션, 부드러운 후속 안내",
        tone: "유연하고 부드러운 말투",
        rationale: "직접적인 표현을 줄여 상대에 대한 배려가 느껴지도록 정리했습니다.",
        recommended: false
      },
      {
        label: "Option B - 정중하게",
        translation: "契約条件を社内で確認のうえ、来週までにご返信いたします。",
        bestFor: "공식 메일, 거래처 회신, 기업 간 협의",
        tone: "정중하고 안정적인 비즈니스 말투",
        rationale: "가장 보편적이면서도 실무에서 바로 쓰기 좋은 문장입니다.",
        recommended: true
      },
      {
        label: "Option C - 자연스럽게",
        translation: "契約内容を社内で確認し、来週ご連絡します。",
        bestFor: "일반적인 회신, 실무 커뮤니케이션",
        tone: "매끄럽고 부담 없는 흐름",
        rationale: "정중함은 유지하면서도 조금 더 자연스럽게 읽히는 방향으로 다듬었습니다.",
        recommended: false
      }
    ]
  };

  const brandMessage = {
    headline: "브랜드 메시지를 위한 3가지 영어 카피",
    summary: "서비스 소개 문장은 정보 전달만큼이나 브랜드의 온도와 리듬이 중요합니다.",
    caution: "마케팅 문구에서는 직역보다 브랜드 인상과 감정선을 우선하는 편이 더 좋습니다.",
    options: [
      {
        label: "Option A - 친근하게",
        translation: "Our service keeps your brand voice intact while helping local audiences connect with it more naturally.",
        bestFor: "친근한 제품 소개, 고객 대상 안내, 소셜 카피",
        tone: "가볍고 따뜻한 말투",
        rationale: "브랜드 메시지를 조금 더 approachable 하게 전달하는 방향입니다.",
        recommended: false
      },
      {
        label: "Option B - 정중하게",
        translation: "Our service preserves your brand tone while delivering it in a way that aligns naturally with local audiences.",
        bestFor: "제안서, 소개 자료, 비교적 공식적인 소개 문맥",
        tone: "차분하고 정돈된 말투",
        rationale: "브랜드 톤과 현지 수용성의 균형을 안정적으로 잡아주는 표현입니다.",
        recommended: false
      },
      {
        label: "Option C - 자연스럽게",
        translation: "Our service stays true to your brand voice while resonating naturally with local audiences.",
        bestFor: "웹사이트 메인 카피, 브랜드 소개, 제품 헤드라인",
        tone: "세련되고 자연스러운 흐름",
        rationale: "번역투를 줄이고 메시지의 완성도를 높이는 메인 문장으로 적합합니다.",
        recommended: true
      }
    ]
  };

  const productCopy = {
    headline: "글로벌 제품 카피를 위한 한국어 번역 제안",
    summary: "제품 카피는 직역보다 리듬과 읽기 속도, 그리고 제품 인상까지 함께 고려해야 자연스럽습니다.",
    caution: "제품 소개 문맥에서는 지나치게 직역하기보다 이해도와 문장 결의 균형이 중요합니다.",
    options: [
      {
        label: "Option A - 친근하게",
        translation: "글로벌 사용자가 편하게 이해하면서도 로봇처럼 느껴지지 않는 제품 카피가 필요합니다.",
        bestFor: "가볍고 친근한 제품 소개, 고객 대상 설명",
        tone: "부담 없이 읽히는 말투",
        rationale: "조금 더 사용자 친화적인 온도를 만드는 방향입니다.",
        recommended: false
      },
      {
        label: "Option B - 정중하게",
        translation: "글로벌 사용자가 쉽게 이해할 수 있으면서도 기계적으로 느껴지지 않는, 완성도 높은 제품 카피가 필요합니다.",
        bestFor: "전략 문서, 기획안, 비교적 공식적인 소개",
        tone: "정리된 비즈니스형 말투",
        rationale: "조건을 분명하게 전달하면서도 문장의 완성도를 높여주는 방향입니다.",
        recommended: false
      },
      {
        label: "Option C - 자연스럽게",
        translation: "글로벌 사용자가 바로 이해하면서도 기계적이지 않게 읽히는 세련된 제품 카피가 필요합니다.",
        bestFor: "서비스 소개, 제품 설명, 사용자 중심 카피",
        tone: "자연스럽고 읽기 좋은 말투",
        rationale: "메시지와 전달력을 균형 있게 살리는 기본 추천안입니다.",
        recommended: true
      }
    ]
  };

  return {
    "contract-response": contractResponse,
    "Korean|English|이번 계약 조건을 내부 검토 후 다음 주까지 회신드리겠습니다.": contractResponse,
    "Korean|Japanese|이번 계약 조건을 내부 검토 후 다음 주까지 회신드리겠습니다.": japaneseContractResponse,
    "brand-message": brandMessage,
    "Korean|English|우리 서비스는 브랜드의 톤을 유지하면서도 현지 고객의 감정선에 맞춰 자연스럽게 전달됩니다.": brandMessage,
    "product-copy": productCopy,
    "English|Korean|We need copy that feels polished, not robotic, and still easy for global users to understand.": productCopy
  };
}

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

function withStatus(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}
