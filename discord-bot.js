const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

loadEnvFile();

const DISCORD_API_BASE_URL = "https://discord.com/api/v10";
const DISCORD_GATEWAY_URL = "wss://gateway.discord.gg/?v=10&encoding=json";
const GATEWAY_INTENTS = 1 | 512 | 1024 | 32768;
const DISCORD_SUPPRESS_NOTIFICATIONS = 1 << 12;
const DISCORD_MESSAGE_LIMIT = 2000;
const pidFile = path.join(__dirname, "discord-bot.pid");
const LANGUAGE_NAMES = new Map([
  ["AR", "Arabic"],
  ["DA", "Danish"],
  ["DE", "German"],
  ["EN", "English"],
  ["EN-GB", "English"],
  ["EN-US", "English"],
  ["ES", "Spanish"],
  ["FI", "Finnish"],
  ["FR", "French"],
  ["HI", "Hindi"],
  ["ID", "Indonesian"],
  ["IT", "Italian"],
  ["JA", "Japanese"],
  ["KO", "Korean"],
  ["ZH", "Chinese"],
  ["ZH-HANS", "Chinese"],
  ["ZH-HANT", "Chinese"],
  ["NB", "Norwegian"],
  ["NL", "Dutch"],
  ["PL", "Polish"],
  ["PT-BR", "Portuguese"],
  ["PT-PT", "Portuguese"],
  ["RU", "Russian"],
  ["SV", "Swedish"],
  ["TH", "Thai"],
  ["TR", "Turkish"],
  ["UK", "Ukrainian"],
  ["VI", "Vietnamese"]
]);
const DEFAULT_FLAG_TRANSLATION_TARGETS = new Map([
  ["🇺🇸", { deeplTargetLang: "EN-US", languageName: "English" }],
  ["🇬🇧", { deeplTargetLang: "EN-GB", languageName: "English" }],
  ["🇯🇵", { deeplTargetLang: "JA", languageName: "Japanese" }],
  ["🇰🇷", { deeplTargetLang: "KO", languageName: "Korean" }],
  ["🇨🇳", { deeplTargetLang: "ZH-HANS", languageName: "Chinese (Simplified)" }],
  ["🇹🇼", { deeplTargetLang: "ZH-HANT", languageName: "Chinese (Traditional)" }],
  ["🇫🇷", { deeplTargetLang: "FR", languageName: "French" }],
  ["🇩🇪", { deeplTargetLang: "DE", languageName: "German" }],
  ["🇪🇸", { deeplTargetLang: "ES", languageName: "Spanish" }],
  ["🇧🇷", { deeplTargetLang: "PT-BR", languageName: "Portuguese" }],
  ["🇵🇹", { deeplTargetLang: "PT-PT", languageName: "Portuguese" }],
  ["🇮🇹", { deeplTargetLang: "IT", languageName: "Italian" }],
  ["🇳🇱", { deeplTargetLang: "NL", languageName: "Dutch" }],
  ["🇵🇱", { deeplTargetLang: "PL", languageName: "Polish" }],
  ["🇷🇺", { deeplTargetLang: "RU", languageName: "Russian" }],
  ["🇺🇦", { deeplTargetLang: "UK", languageName: "Ukrainian" }],
  ["🇹🇷", { deeplTargetLang: "TR", languageName: "Turkish" }],
  ["🇸🇦", { deeplTargetLang: "AR", languageName: "Arabic" }],
  ["🇮🇩", { deeplTargetLang: "ID", languageName: "Indonesian" }],
  ["🇻🇳", { deeplTargetLang: "VI", languageName: "Vietnamese" }],
  ["🇹🇭", { deeplTargetLang: "TH", languageName: "Thai" }],
  ["🇮🇳", { deeplTargetLang: "HI", languageName: "Hindi" }],
  ["🇳🇴", { deeplTargetLang: "NB", languageName: "Norwegian" }],
  ["🇸🇪", { deeplTargetLang: "SV", languageName: "Swedish" }],
  ["🇩🇰", { deeplTargetLang: "DA", languageName: "Danish" }],
  ["🇫🇮", { deeplTargetLang: "FI", languageName: "Finnish" }]
]);
const SHORT_LAUGHTER_REACTION_WORDS = new Set([
  "bruh",
  "hi",
  "hello",
  "huh",
  "lol",
  "lmao",
  "nah",
  "no",
  "nope",
  "ok",
  "okay",
  "omg",
  "what",
  "why",
  "wow",
  "wtf",
  "yeah",
  "yep",
  "yes"
]);

const config = readConfig();
const processedMessageIds = new Set();
const processedReactionTranslationIds = new Set();
const inFlightReactionTranslationIds = new Set();

let socket = null;
let heartbeatStartTimer = null;
let heartbeatTimer = null;
let heartbeatAcked = true;
let lastSequence = null;
let sessionId = null;
let resumeGatewayUrl = "";
let reconnectTimer = null;
let reconnectAttempt = 0;
let shuttingDown = false;
let botUserId = "";

if (require.main === module) {
  startBot().catch((error) => {
    console.error(error.message || error);
    process.exit(1);
  });

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

async function startBot() {
  validateConfig(config);
  writePidFile();
  console.log("Starting Discord Korean auto-translation bot...");

  if (config.roleIds.size) {
    console.log(`Watching role IDs: ${Array.from(config.roleIds).join(", ")}`);
  }

  if (config.announcementRoutes.size) {
    const routeCount = Array.from(config.announcementRoutes.values())
      .reduce((total, targets) => total + targets.length, 0);
    console.log(`Announcement translation routes: ${routeCount}`);
  }

  if (config.channelIds.size) {
    console.log(`Limited to channel IDs: ${Array.from(config.channelIds).join(", ")}`);
  }

  console.log(config.deeplApiKey ? "DeepL provider: enabled" : "DeepL provider: disabled");
  console.log(config.openaiApiKey ? "OpenAI fallback: enabled" : "OpenAI fallback: disabled");

  connectGateway(false);
}

function connectGateway(tryResume) {
  clearReconnectTimer();

  const gatewayUrl = tryResume && resumeGatewayUrl
    ? `${resumeGatewayUrl}?v=10&encoding=json`
    : DISCORD_GATEWAY_URL;

  socket = new WebSocket(gatewayUrl);

  socket.addEventListener("open", () => {
    console.log(tryResume ? "Connected to Discord Gateway for resume." : "Connected to Discord Gateway.");
  });

  socket.addEventListener("message", (event) => {
    void handleGatewayMessage(event.data, tryResume).catch((error) => {
      console.error("Gateway message handling failed:", error.message || error);
    });
  });

  socket.addEventListener("close", () => {
    clearHeartbeat();

    if (!shuttingDown) {
      scheduleReconnect(Boolean(sessionId && lastSequence !== null));
    }
  });

  socket.addEventListener("error", () => {
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.close(4000, "Socket error");
    }
  });
}

async function handleGatewayMessage(rawData, tryResume) {
  const payload = JSON.parse(await normalizeWebSocketData(rawData));

  if (payload.s !== null && payload.s !== undefined) {
    lastSequence = payload.s;
  }

  switch (payload.op) {
    case 0:
      handleDispatch(payload.t, payload.d);
      break;
    case 7:
      reconnectNow(true);
      break;
    case 9:
      handleInvalidSession(Boolean(payload.d));
      break;
    case 10:
      startHeartbeat(payload.d.heartbeat_interval);
      sendGatewayPayload(tryResume && sessionId ? buildResumePayload() : buildIdentifyPayload());
      break;
    case 11:
      heartbeatAcked = true;
      break;
    default:
      break;
  }
}

async function normalizeWebSocketData(rawData) {
  if (typeof rawData === "string") {
    return rawData;
  }

  if (Buffer.isBuffer(rawData)) {
    return rawData.toString("utf8");
  }

  if (rawData instanceof ArrayBuffer) {
    return Buffer.from(rawData).toString("utf8");
  }

  if (rawData && typeof rawData.text === "function") {
    return rawData.text();
  }

  return String(rawData || "");
}

function handleDispatch(eventName, data) {
  if (eventName === "READY") {
    reconnectAttempt = 0;
    sessionId = data.session_id;
    resumeGatewayUrl = data.resume_gateway_url || "";
    botUserId = data.user.id;
    console.log(`Bot is ready as ${data.user.username}#${data.user.discriminator}.`);
    return;
  }

  if (eventName === "RESUMED") {
    reconnectAttempt = 0;
    console.log("Discord Gateway session resumed.");
    return;
  }

  if (eventName === "MESSAGE_CREATE") {
    void handleMessageCreate(data).catch((error) => {
      console.error("Message translation failed:", error.message || error);
    });
  }

  if (eventName === "MESSAGE_REACTION_ADD") {
    void handleReactionAdd(data).catch((error) => {
      console.error("Reaction translation failed:", error.message || error);
    });
  }
}

async function handleMessageCreate(message) {
  if (await handleAnnouncementMessage(message)) {
    return;
  }

  if (!shouldTranslateMessage(message)) {
    return;
  }

  rememberProcessedMessage(message.id);

  const content = normalizeDiscordText(message.content);
  const translation = await translateText(content, {
    deeplTargetLang: config.deeplTargetLang,
    languageName: "Korean"
  });

  if (!isMeaningfulTranslation(content, translation)) {
    return;
  }

  await sendTranslationReply(message, translation, `auto:${message.id}:${config.deeplTargetLang}`);
}

async function handleAnnouncementMessage(message) {
  const targets = config.announcementRoutes.get(message?.channel_id);

  if (!targets || !shouldRelayAnnouncement(message)) {
    return false;
  }

  rememberProcessedMessage(message.id);

  const sourceText = normalizeDiscordText(message.content);
  const attachmentUrls = getAnnouncementAttachmentUrls(message, sourceText);

  if (!sourceText && !attachmentUrls.length) {
    return true;
  }

  const results = await Promise.allSettled(
    targets.map(async (target) => {
      let translatedText = sourceText;

      if (sourceText && hasTranslatableContent(sourceText)) {
        const candidate = await translateText(sourceText, target);
        translatedText = candidate || sourceText;
      }

      const content = buildAnnouncementContent(translatedText, attachmentUrls);
      await sendAnnouncementPost(
        target.channelId,
        content,
        `announcement:${message.id}:${target.channelId}:${target.deeplTargetLang}`
      );
    })
  );

  const failures = results
    .map((result, index) => ({ result, target: targets[index] }))
    .filter(({ result }) => result.status === "rejected");

  if (failures.length) {
    const details = failures
      .map(({ result, target }) => `${target.languageName} (${target.channelId}): ${result.reason?.message || result.reason}`)
      .join(" | ");
    throw new Error(`Announcement translation failed for ${failures.length} route(s). ${details}`);
  }

  return true;
}

function shouldRelayAnnouncement(message) {
  if (!message || !message.guild_id || !message.channel_id || !message.id) {
    return false;
  }

  if (processedMessageIds.has(message.id)) {
    return false;
  }

  return !message.webhook_id && !message.author?.bot;
}

function getAnnouncementAttachmentUrls(message, sourceText = "") {
  const urls = [];

  for (const attachment of message?.attachments || []) {
    const url = attachment?.url || attachment?.proxy_url;

    if (url && !sourceText.includes(url) && !urls.includes(url)) {
      urls.push(url);
    }
  }

  return urls;
}

function buildAnnouncementContent(translatedText, attachmentUrls = []) {
  return [normalizeDiscordText(translatedText), ...attachmentUrls]
    .filter(Boolean)
    .join("\n");
}

function shouldTranslateMessage(message) {
  if (!message || !message.guild_id || !message.channel_id || !message.id) {
    return false;
  }

  if (processedMessageIds.has(message.id)) {
    return false;
  }

  if (message.webhook_id || message.author?.bot) {
    return false;
  }

  if (config.channelIds.size && !config.channelIds.has(message.channel_id)) {
    return false;
  }

  if (!memberHasWatchedRole(message.member)) {
    return false;
  }

  const content = normalizeDiscordText(message.content);

  if (!content || !meetsMinimumSourceLength(content, config.minSourceLength)) {
    return false;
  }

  if (config.skipLowValueMessages && !hasTranslatableContent(content)) {
    return false;
  }

  if (config.skipKoreanMessages && isProbablyKorean(content)) {
    return false;
  }

  return true;
}

function memberHasWatchedRole(member) {
  const roles = Array.isArray(member?.roles) ? member.roles : [];
  return roles.some((roleId) => config.roleIds.has(roleId));
}

async function handleReactionAdd(reaction) {
  const target = getReactionTranslationTarget(reaction?.emoji);

  if (!shouldTranslateReaction(reaction, target)) {
    return;
  }

  const reactionKey = `${reaction.channel_id}:${reaction.message_id}:${target.deeplTargetLang}`;

  if (!tryBeginReactionTranslation(reactionKey)) {
    return;
  }

  try {
    const message = await discordRequest(
      `/channels/${reaction.channel_id}/messages/${reaction.message_id}`
    );

    if (!message || message.author?.bot || message.webhook_id) {
      return;
    }

    const messageWithGuildId = {
      ...message,
      guild_id: message.guild_id || reaction.guild_id
    };

    const authorMember = await resolveMessageAuthorMember(messageWithGuildId);

    if (!authorMember || memberHasWatchedRole(authorMember)) {
      return;
    }

    const content = normalizeDiscordText(messageWithGuildId.content);

    if (!content || !hasTranslatableContent(content) || isSameLanguageTarget(content, target)) {
      return;
    }

    const translation = await translateText(content, target);

    if (!isMeaningfulTranslation(content, translation)) {
      rememberProcessedReactionTranslation(reactionKey);
      return;
    }

    await sendTranslationReply(messageWithGuildId, translation, reactionKey);
    rememberProcessedReactionTranslation(reactionKey);
  } finally {
    inFlightReactionTranslationIds.delete(reactionKey);
  }
}

function shouldTranslateReaction(reaction, target) {
  if (!config.reactionTranslationEnabled) {
    return false;
  }

  if (!target) {
    return false;
  }

  if (!reaction || !reaction.guild_id || !reaction.channel_id || !reaction.message_id) {
    return false;
  }

  if (reaction.user_id === botUserId || reaction.member?.user?.bot) {
    return false;
  }

  if (config.channelIds.size && !config.channelIds.has(reaction.channel_id)) {
    return false;
  }

  if (config.reactionRequesterRoleRequired && !memberHasWatchedRole(reaction.member)) {
    return false;
  }

  return true;
}

function getReactionTranslationTarget(emoji) {
  if (!emoji) {
    return null;
  }

  const flag = emoji.name;

  if (!flag || !DEFAULT_FLAG_TRANSLATION_TARGETS.has(flag)) {
    return null;
  }

  if (config.reactionTranslationFlags.size && !config.reactionTranslationFlags.has(flag)) {
    return null;
  }

  return DEFAULT_FLAG_TRANSLATION_TARGETS.get(flag);
}

function reactionEmojiMatches(emoji) {
  return Boolean(getReactionTranslationTarget(emoji));
}

async function resolveMessageAuthorMember(message) {
  if (Array.isArray(message?.member?.roles)) {
    return message.member;
  }

  if (!message.guild_id || !message.author?.id) {
    return message.member || null;
  }

  try {
    return await discordRequest(`/guilds/${message.guild_id}/members/${message.author.id}`);
  } catch (error) {
    return message.member || null;
  }
}

function isSameLanguageTarget(text, target) {
  return target.deeplTargetLang === "KO" && isProbablyKorean(text);
}

async function translateText(sourceText, target) {
  const prepared = protectDiscordArtifacts(normalizeDiscordText(sourceText));
  const errors = [];

  if (config.deeplApiKey) {
    try {
      const translated = await translateWithDeepL(
        prepared.text,
        target.deeplTargetLang,
        target.languageName
      );
      return finalizeTranslation(translated, prepared.placeholders);
    } catch (error) {
      errors.push(`DeepL: ${error.message || error}`);
    }
  }

  if (config.openaiApiKey) {
    try {
      const translated = await translateWithOpenAI(prepared.text, target.languageName);
      return finalizeTranslation(translated, prepared.placeholders);
    } catch (error) {
      errors.push(`OpenAI: ${error.message || error}`);
    }
  }

  throw new Error(`All translation providers failed. ${errors.join(" | ")}`);
}

async function translateWithDeepL(text, targetLang, targetLanguageName) {
  const body = {
    text: [text],
    target_lang: targetLang,
    preserve_formatting: true,
    context: `A Discord chat message. Translate naturally into ${targetLanguageName}. Preserve mentions, URLs, emoji, code, commands, numbers, and placeholders exactly.`
  };

  if (config.deeplModelType) {
    body.model_type = config.deeplModelType;
  }

  const response = await fetch(`${config.deeplApiBaseUrl}/v2/translate`, {
    method: "POST",
    headers: {
      Authorization: `DeepL-Auth-Key ${config.deeplApiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });

  const data = await readJsonResponse(response);

  if (!response.ok) {
    throw new Error(readProviderError(data, `DeepL request failed with ${response.status}`));
  }

  const translated = data?.translations?.[0]?.text;

  if (!translated) {
    throw new Error("DeepL returned an empty translation.");
  }

  return translated;
}

async function translateWithOpenAI(text, targetLanguageName) {
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.openaiApiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: config.openaiModel,
      input: [
        {
          role: "system",
          content: [
            "You are a Discord chat translation engine.",
            `Translate the user's message into natural ${targetLanguageName}.`,
            "Preserve the source meaning, tone, slang, humor, mentions, URLs, emoji, code, commands, numbers, and placeholders exactly where appropriate.",
            `Return only the ${targetLanguageName} translation text.`,
            "Do not add labels, prefixes, quotes, markdown headings, explanations, or notes."
          ].join(" ")
        },
        {
          role: "user",
          content: text
        }
      ],
      max_output_tokens: config.openaiMaxOutputTokens
    })
  });

  const data = await readJsonResponse(response);

  if (!response.ok) {
    throw new Error(readProviderError(data, `OpenAI request failed with ${response.status}`));
  }

  const translated = extractOpenAIText(data);

  if (!translated) {
    throw new Error("OpenAI returned an empty translation.");
  }

  return translated;
}

function extractOpenAIText(data) {
  if (typeof data?.output_text === "string" && data.output_text.trim()) {
    return data.output_text.trim();
  }

  const parts = [];

  for (const item of data?.output || []) {
    if (!Array.isArray(item.content)) {
      continue;
    }

    for (const content of item.content) {
      if (typeof content.text === "string") {
        parts.push(content.text);
      }
    }
  }

  return parts.join("\n").trim();
}

function finalizeTranslation(text, placeholders) {
  const restored = restoreDiscordArtifacts(cleanProviderText(text), placeholders);
  return normalizeDiscordText(restored);
}

function isMeaningfulTranslation(sourceText, translationText) {
  const source = normalizeComparableTranslation(sourceText);
  const translation = normalizeComparableTranslation(translationText);
  return Boolean(translation) && source !== translation;
}

function normalizeComparableTranslation(value) {
  return normalizeDiscordText(value)
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function cleanProviderText(text) {
  return String(text || "")
    .replace(/^["'`]+|["'`]+$/g, "")
    .replace(/^\s*(?:KR|KO|Korean|\uD55C\uAD6D\uC5B4|EN|English|JA|Japanese|\uC77C\uBCF8\uC5B4|\uC601\uC5B4)\s*:\s*/i, "")
    .trim();
}

function protectDiscordArtifacts(text) {
  const placeholders = [];
  let protectedText = text;

  const patterns = [
    /```[\s\S]*?```/g,
    /`[^`\r\n]+`/g,
    /https?:\/\/[^\s<]+/gi,
    /<\/[^:\s>]+:\d+>/g,
    /<a?:[A-Za-z0-9_]+:\d+>/g,
    /<@!?\d+>/g,
    /<@&\d+>/g,
    /<#\d+>/g,
    /<t:\d+(?::[tTdDfFR])?>/g
  ];

  for (const pattern of patterns) {
    protectedText = protectedText.replace(pattern, (match) => {
      const token = `QZXQ${placeholders.length}XQZQ`;
      placeholders.push({ token, value: match });
      return token;
    });
  }

  return { text: protectedText, placeholders };
}

function restoreDiscordArtifacts(text, placeholders) {
  let restored = text;

  for (const { token, value } of placeholders) {
    restored = restored.split(token).join(value);
  }

  return restored;
}

async function sendTranslationReply(message, translation, dedupeKey = "") {
  const chunks = splitDiscordMessage(translation, DISCORD_MESSAGE_LIMIT);

  for (let index = 0; index < chunks.length; index += 1) {
    const payload = {
      content: chunks[index],
      allowed_mentions: {
        parse: [],
        replied_user: false
      }
    };

    if (dedupeKey) {
      payload.nonce = buildMessageNonce(`${dedupeKey}:${index}`);
      payload.enforce_nonce = true;
    }

    if (config.suppressNotifications) {
      payload.flags = DISCORD_SUPPRESS_NOTIFICATIONS;
    }

    if (index === 0) {
      payload.message_reference = {
        message_id: message.id,
        channel_id: message.channel_id,
        guild_id: message.guild_id,
        fail_if_not_exists: false
      };
    }

    await discordRequest(`/channels/${message.channel_id}/messages`, {
      method: "POST",
      body: payload
    });
  }
}

async function sendAnnouncementPost(targetChannelId, content, dedupeKey) {
  const chunks = splitDiscordMessage(content, DISCORD_MESSAGE_LIMIT);

  for (let index = 0; index < chunks.length; index += 1) {
    const payload = {
      content: chunks[index],
      allowed_mentions: {
        parse: []
      },
      nonce: buildMessageNonce(`${dedupeKey}:${index}`),
      enforce_nonce: true
    };

    if (config.suppressAnnouncementNotifications) {
      payload.flags = DISCORD_SUPPRESS_NOTIFICATIONS;
    }

    await discordRequest(`/channels/${targetChannelId}/messages`, {
      method: "POST",
      body: payload
    });
  }
}

function splitDiscordMessage(text, maxLength) {
  const normalized = normalizeDiscordText(text);

  if (normalized.length <= maxLength) {
    return [normalized];
  }

  const chunks = [];
  let remaining = normalized;

  while (remaining.length > maxLength) {
    let cutIndex = remaining.lastIndexOf("\n", maxLength);

    if (cutIndex < Math.floor(maxLength * 0.6)) {
      cutIndex = remaining.lastIndexOf(" ", maxLength);
    }

    if (cutIndex < Math.floor(maxLength * 0.6)) {
      cutIndex = maxLength;
    }

    chunks.push(remaining.slice(0, cutIndex).trim());
    remaining = remaining.slice(cutIndex).trim();
  }

  if (remaining) {
    chunks.push(remaining);
  }

  return chunks;
}

function buildMessageNonce(value) {
  return crypto
    .createHash("sha256")
    .update(String(value))
    .digest("base64url")
    .slice(0, 24);
}

async function discordRequest(pathname, options = {}) {
  const method = options.method || "GET";
  const url = `${DISCORD_API_BASE_URL}${pathname}`;
  const headers = {
    Authorization: `Bot ${config.discordToken}`,
    "User-Agent": "Translate Studio Discord Bot (https://discord.com, 1.0)",
    ...options.headers
  };

  let body;

  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await fetch(url, { method, headers, body });
    const data = await readJsonResponse(response);

    if (response.status === 429) {
      const retryAfter = Number(data?.retry_after || 1);
      await sleep(Math.ceil(retryAfter * 1000));
      continue;
    }

    if (!response.ok) {
      throw new Error(readProviderError(data, `Discord request failed with ${response.status}`));
    }

    return data;
  }

  throw new Error("Discord request failed after rate-limit retries.");
}

async function readJsonResponse(response) {
  const raw = await response.text();

  if (!raw.trim()) {
    return null;
  }

  try {
    return JSON.parse(raw);
  } catch (error) {
    return { message: raw };
  }
}

function readProviderError(data, fallback) {
  return data?.error?.message || data?.message || fallback;
}

function startHeartbeat(intervalMs) {
  clearHeartbeat();
  heartbeatAcked = true;

  const firstBeatDelay = Math.floor(Math.random() * intervalMs);

  heartbeatStartTimer = setTimeout(() => {
    sendHeartbeat();
    heartbeatTimer = setInterval(sendHeartbeat, intervalMs);
  }, firstBeatDelay);
}

function sendHeartbeat() {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    return;
  }

  if (!heartbeatAcked) {
    socket.close(4000, "Heartbeat ACK timeout");
    return;
  }

  heartbeatAcked = false;
  sendGatewayPayload({ op: 1, d: lastSequence });
}

function clearHeartbeat() {
  if (heartbeatStartTimer) {
    clearTimeout(heartbeatStartTimer);
    heartbeatStartTimer = null;
  }

  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

function buildIdentifyPayload() {
  return {
    op: 2,
    d: {
      token: config.discordToken,
      intents: GATEWAY_INTENTS,
      properties: {
        os: process.platform,
        browser: "translate-studio-by-sapa",
        device: "translate-studio-by-sapa"
      }
    }
  };
}

function buildResumePayload() {
  return {
    op: 6,
    d: {
      token: config.discordToken,
      session_id: sessionId,
      seq: lastSequence
    }
  };
}

function sendGatewayPayload(payload) {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    return;
  }

  socket.send(JSON.stringify(payload));
}

function handleInvalidSession(canResume) {
  sessionId = canResume ? sessionId : null;
  reconnectNow(canResume);
}

function reconnectNow(tryResume) {
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.close(4000, "Reconnect requested");
  } else {
    scheduleReconnect(tryResume);
  }
}

function scheduleReconnect(tryResume) {
  clearReconnectTimer();

  const delayMs = Math.min(30_000, 1000 * 2 ** reconnectAttempt);
  reconnectAttempt += 1;

  reconnectTimer = setTimeout(() => {
    connectGateway(tryResume);
  }, delayMs);
}

function clearReconnectTimer() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function shutdown() {
  shuttingDown = true;
  clearHeartbeat();
  clearReconnectTimer();

  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.close(1000, "Shutdown");
  }

  cleanupPidFile();
  process.exit(0);
}

function rememberProcessedMessage(messageId) {
  processedMessageIds.add(messageId);

  if (processedMessageIds.size <= config.processedMessageCacheSize) {
    return;
  }

  const oldest = processedMessageIds.values().next().value;
  processedMessageIds.delete(oldest);
}

function rememberProcessedReactionTranslation(reactionKey) {
  processedReactionTranslationIds.add(reactionKey);

  if (processedReactionTranslationIds.size <= config.processedMessageCacheSize) {
    return;
  }

  const oldest = processedReactionTranslationIds.values().next().value;
  processedReactionTranslationIds.delete(oldest);
}

function tryBeginReactionTranslation(reactionKey) {
  if (
    processedReactionTranslationIds.has(reactionKey) ||
    inFlightReactionTranslationIds.has(reactionKey)
  ) {
    return false;
  }

  inFlightReactionTranslationIds.add(reactionKey);
  return true;
}

function normalizeDiscordText(value) {
  return String(value || "").replace(/\r\n/g, "\n").trim();
}

function meetsMinimumSourceLength(text, minimumLength) {
  const normalized = normalizeDiscordText(text);

  if (normalized.length >= minimumLength) {
    return true;
  }

  const cjkCount = countMatches(removeProtectedArtifacts(normalized), /[\u4e00-\u9fff]/g);
  return cjkCount >= 2;
}

function isProbablyKorean(text) {
  const withoutProtectedArtifacts = removeProtectedArtifacts(text);

  const hangulCount = countMatches(withoutProtectedArtifacts, /[\uac00-\ud7a3]/g);
  const latinCount = countMatches(withoutProtectedArtifacts, /[A-Za-z]/g);
  const japaneseCount = countMatches(withoutProtectedArtifacts, /[\u3040-\u30ff]/g);
  const cjkCount = countMatches(withoutProtectedArtifacts, /[\u4e00-\u9fff]/g);
  const meaningfulCount = hangulCount + latinCount + japaneseCount + cjkCount;

  if (hangulCount >= 2) {
    return true;
  }

  if (meaningfulCount === 0) {
    return false;
  }

  return hangulCount / meaningfulCount >= 0.45;
}

function hasTranslatableContent(text) {
  const candidate = removeProtectedArtifacts(text)
    .replace(/<:[A-Za-z0-9_]+:\d+>/g, " ")
    .replace(/[\d\s\p{P}\p{S}_]+/gu, " ")
    .trim();

  if (!candidate) {
    return false;
  }

  const hangulCount = countMatches(candidate, /[\uac00-\ud7a3]/g);
  const latinCount = countMatches(candidate, /[A-Za-z]/g);
  const japaneseCount = countMatches(candidate, /[\u3040-\u30ff]/g);
  const cjkCount = countMatches(candidate, /[\u4e00-\u9fff]/g);
  const letterCount = hangulCount + latinCount + japaneseCount + cjkCount;

  if (letterCount < 2) {
    return false;
  }

  const compact = candidate.toLowerCase().replace(/\s+/g, "");

  if (isLowValueReaction(compact)) {
    return false;
  }

  if (latinCount === letterCount && letterCount < 3) {
    return false;
  }

  return true;
}

function isLowValueReaction(value) {
  if (!value) {
    return true;
  }

  const reactionPatterns = [
    /^[\u314B\u314E\u3160\u315C]+$/,
    /^[k]+$/,
    /^[w]+$/,
    /^(?:ha|he|hi|lol|lmao|rofl|ww)+$/,
    /^[x]+d+$/,
    /^[o0]+k+$/,
    /^nice+$/,
    /^gg+$/,
    /^ez+$/
  ];

  return (
    reactionPatterns.some((pattern) => pattern.test(value)) ||
    isShortKoreanLaughterReaction(value)
  );
}

function isShortKoreanLaughterReaction(value) {
  if (!/[\u314B\u314E\u3160\u315C]/.test(value)) {
    return false;
  }

  const withoutLaughter = value.replace(/[\u314B\u314E\u3160\u315C]+/g, "");
  return !withoutLaughter || SHORT_LAUGHTER_REACTION_WORDS.has(withoutLaughter);
}

function removeProtectedArtifacts(text) {
  const protectedResult = protectDiscordArtifacts(text);
  let withoutProtectedArtifacts = protectedResult.text;

  for (const { token } of protectedResult.placeholders) {
    withoutProtectedArtifacts = withoutProtectedArtifacts.split(token).join(" ");
  }

  return withoutProtectedArtifacts;
}

function countMatches(text, pattern) {
  return (text.match(pattern) || []).length;
}

function readConfig() {
  const deeplApiKey = process.env.DEEPL_API_KEY || "";
  return {
    discordToken: process.env.DISCORD_BOT_TOKEN || "",
    roleIds: parseIdSet(process.env.DISCORD_TRANSLATE_ROLE_IDS || process.env.DISCORD_TARGET_ROLE_ID || ""),
    channelIds: parseIdSet(process.env.DISCORD_TRANSLATE_CHANNEL_IDS || ""),
    deeplApiKey,
    deeplApiBaseUrl: stripTrailingSlash(
      process.env.DEEPL_API_BASE_URL || inferDeepLBaseUrl(deeplApiKey)
    ),
    deeplTargetLang: process.env.DEEPL_TARGET_LANG || "KO",
    deeplModelType: process.env.DEEPL_MODEL_TYPE || "",
    openaiApiKey: process.env.OPENAI_API_KEY || "",
    openaiModel: process.env.OPENAI_MODEL || "gpt-5.4-mini",
    openaiMaxOutputTokens: Number(process.env.OPENAI_MAX_OUTPUT_TOKENS || 1200),
    minSourceLength: Number(process.env.DISCORD_TRANSLATION_MIN_SOURCE_LENGTH || 1),
    skipLowValueMessages: readBoolean(process.env.DISCORD_SKIP_LOW_VALUE_MESSAGES, true),
    skipKoreanMessages: readBoolean(process.env.DISCORD_SKIP_KOREAN_MESSAGES, true),
    reactionTranslationEnabled: readBoolean(process.env.DISCORD_REACTION_TRANSLATION_ENABLED, true),
    reactionRequesterRoleRequired: readBoolean(
      process.env.DISCORD_REACTION_REQUESTER_ROLE_REQUIRED,
      false
    ),
    reactionTranslationFlags: parseValueSet(process.env.DISCORD_REACTION_TRANSLATION_FLAGS || ""),
    suppressNotifications: readBoolean(process.env.DISCORD_SUPPRESS_TRANSLATION_NOTIFICATIONS, true),
    announcementRoutes: parseAnnouncementRoutes(process.env.DISCORD_ANNOUNCEMENT_ROUTES || ""),
    suppressAnnouncementNotifications: readBoolean(
      process.env.DISCORD_SUPPRESS_ANNOUNCEMENT_NOTIFICATIONS,
      false
    ),
    processedMessageCacheSize: Number(process.env.DISCORD_PROCESSED_CACHE_SIZE || 500)
  };
}

function validateConfig(values) {
  if (!values.discordToken) {
    throw new Error("DISCORD_BOT_TOKEN is required.");
  }

  if (!values.roleIds.size && !values.announcementRoutes.size) {
    throw new Error(
      "Configure DISCORD_TRANSLATE_ROLE_IDS, DISCORD_ANNOUNCEMENT_ROUTES, or both."
    );
  }

  if (!values.deeplApiKey && !values.openaiApiKey) {
    throw new Error("At least one provider key is required: DEEPL_API_KEY or OPENAI_API_KEY.");
  }
}

function parseIdSet(value) {
  return parseValueSet(value);
}

function parseValueSet(value) {
  return new Set(
    String(value || "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
  );
}

function parseAnnouncementRoutes(value) {
  const routes = new Map();
  const groups = String(value || "")
    .split(";")
    .map((item) => item.trim())
    .filter(Boolean);

  for (const group of groups) {
    const separatorIndex = group.indexOf(">");

    if (separatorIndex <= 0 || separatorIndex === group.length - 1) {
      throw new Error(
        `Invalid DISCORD_ANNOUNCEMENT_ROUTES entry "${group}". Expected source>LANG:target.`
      );
    }

    const sourceChannelId = group.slice(0, separatorIndex).trim();
    const targetEntries = group.slice(separatorIndex + 1).split(",");

    validateDiscordChannelId(sourceChannelId, "source");

    const targets = routes.get(sourceChannelId) || [];

    for (const rawTarget of targetEntries) {
      const targetEntry = rawTarget.trim();
      const targetSeparatorIndex = targetEntry.indexOf(":");

      if (targetSeparatorIndex <= 0 || targetSeparatorIndex === targetEntry.length - 1) {
        throw new Error(
          `Invalid announcement target "${targetEntry}". Expected LANG:target_channel_id.`
        );
      }

      const deeplTargetLang = targetEntry
        .slice(0, targetSeparatorIndex)
        .trim()
        .toUpperCase();
      const channelId = targetEntry.slice(targetSeparatorIndex + 1).trim();

      if (!LANGUAGE_NAMES.has(deeplTargetLang)) {
        throw new Error(`Unsupported announcement target language "${deeplTargetLang}".`);
      }

      validateDiscordChannelId(channelId, "target");

      if (channelId === sourceChannelId) {
        throw new Error("An announcement source channel cannot also be its target channel.");
      }

      if (!targets.some((target) => target.channelId === channelId)) {
        targets.push({
          channelId,
          deeplTargetLang,
          languageName: LANGUAGE_NAMES.get(deeplTargetLang)
        });
      }
    }

    routes.set(sourceChannelId, targets);
  }

  return routes;
}

function validateDiscordChannelId(channelId, kind) {
  if (!/^\d{5,25}$/.test(channelId)) {
    throw new Error(`Invalid announcement ${kind} channel ID "${channelId}".`);
  }
}

function getLanguageNameForTargetLang(targetLang) {
  const normalized = String(targetLang || "").trim().toUpperCase();
  return LANGUAGE_NAMES.get(normalized) || "English";
}

function inferDeepLBaseUrl(apiKey) {
  return apiKey.endsWith(":fx") ? "https://api-free.deepl.com" : "https://api.deepl.com";
}

function stripTrailingSlash(value) {
  return String(value || "").replace(/\/+$/, "");
}

function readBoolean(value, fallback) {
  if (value === undefined || value === null || value === "") {
    return fallback;
  }

  return /^(1|true|yes|on)$/i.test(String(value).trim());
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function writePidFile() {
  try {
    fs.writeFileSync(pidFile, String(process.pid), "utf8");
  } catch (error) {
    // Ignore PID file errors so the bot can still run.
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

    if (key && !process.env[key]) {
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

module.exports = {
  buildAnnouncementContent,
  cleanProviderText,
  finalizeTranslation,
  getAnnouncementAttachmentUrls,
  getLanguageNameForTargetLang,
  getReactionTranslationTarget,
  hasTranslatableContent,
  isMeaningfulTranslation,
  isProbablyKorean,
  meetsMinimumSourceLength,
  parseAnnouncementRoutes,
  protectDiscordArtifacts,
  reactionEmojiMatches,
  restoreDiscordArtifacts,
  splitDiscordMessage
};
