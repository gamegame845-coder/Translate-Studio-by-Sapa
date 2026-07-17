const test = require("node:test");
const assert = require("node:assert/strict");

const {
  buildAnnouncementContent,
  getAnnouncementAttachmentUrls,
  meetsMinimumSourceLength,
  parseAnnouncementRoutes
} = require("./discord-bot");

test("Chinese messages can be auto-translated from two characters", () => {
  assert.equal(meetsMinimumSourceLength("\u4f60\u597d", 4), true);
  assert.equal(meetsMinimumSourceLength("\u8b1d\u8b1d", 4), true);
  assert.equal(meetsMinimumSourceLength("\u4f60", 4), false);
  assert.equal(meetsMinimumSourceLength("ok", 4), false);
  assert.equal(meetsMinimumSourceLength("test", 4), true);
});

test("announcement routes support multiple languages and source channels", () => {
  const routes = parseAnnouncementRoutes(
    "11111>EN-US:22222,JA:33333;44444>EN-US:55555,JA:66666"
  );

  assert.equal(routes.size, 2);
  assert.deepEqual(routes.get("11111"), [
    {
      channelId: "22222",
      deeplTargetLang: "EN-US",
      languageName: "English"
    },
    {
      channelId: "33333",
      deeplTargetLang: "JA",
      languageName: "Japanese"
    }
  ]);
});

test("announcement routes reject malformed or circular channel mappings", () => {
  assert.throws(
    () => parseAnnouncementRoutes("11111>EN-US"),
    /Expected LANG:target_channel_id/
  );
  assert.throws(
    () => parseAnnouncementRoutes("11111>EN-US:11111"),
    /cannot also be its target/
  );
});

test("announcement content keeps attachment URLs without duplicating existing links", () => {
  const message = {
    attachments: [
      { url: "https://cdn.discordapp.com/attachments/one/banner.png" },
      { url: "https://cdn.discordapp.com/attachments/two/rules.pdf" }
    ]
  };
  const sourceText = "공지 https://cdn.discordapp.com/attachments/one/banner.png";
  const urls = getAnnouncementAttachmentUrls(message, sourceText);

  assert.deepEqual(urls, ["https://cdn.discordapp.com/attachments/two/rules.pdf"]);
  assert.equal(
    buildAnnouncementContent("Announcement", urls),
    "Announcement\nhttps://cdn.discordapp.com/attachments/two/rules.pdf"
  );
});
