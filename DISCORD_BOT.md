# Discord Korean Auto-Translation Bot

This bot listens for new Discord messages from members who have a configured role. It translates non-Korean messages into natural Korean and posts the translation as a reply with no prefix label.

## Environment Variables

Add these to `.env`:

```env
DISCORD_BOT_TOKEN=your_discord_bot_token
DISCORD_TRANSLATE_ROLE_IDS=role_id_to_watch

DEEPL_API_KEY=your_deepl_api_key
DEEPL_API_BASE_URL=

OPENAI_API_KEY=your_openai_api_key
OPENAI_MODEL=gpt-5.4-mini
```

Use multiple roles or channels as comma-separated IDs:

```env
DISCORD_TRANSLATE_ROLE_IDS=role_id_1,role_id_2
DISCORD_TRANSLATE_CHANNEL_IDS=channel_id_1,channel_id_2
DISCORD_REACTION_TRANSLATION_ENABLED=true
DISCORD_TRANSLATION_MIN_SOURCE_LENGTH=4
DISCORD_REACTION_TRANSLATION_FLAGS=🇺🇸,🇬🇧,🇨🇳,🇹🇼,🇪🇸,🇲🇽,🇫🇷,🇯🇵
DISCORD_REACTION_REQUESTER_ROLE_REQUIRED=false
```

The bot skips low-value reactions by default, including number-only messages, emoji-only messages, `ㅋㅋㅋㅋ`, `ㅎㅎ`, `lol`, `www`, `gg`, and similar short reactions. Set `DISCORD_SKIP_LOW_VALUE_MESSAGES=false` if you want to translate everything.

React to a message written by someone without the configured role to translate it into the flag's language. For example, `🇺🇸` translates to American English, `🇬🇧` to British English, `🇨🇳` to simplified Chinese, `🇹🇼` to traditional Chinese, and `🇯🇵` to Japanese. Leave `DISCORD_REACTION_TRANSLATION_FLAGS` blank to allow every built-in flag mapping, or set a comma-separated allowlist. The recommended cost-saving allowlist is `🇺🇸,🇬🇧,🇨🇳,🇹🇼,🇪🇸,🇲🇽,🇫🇷,🇯🇵` for English, Chinese, Spanish, French, and Japanese. Set `DISCORD_REACTION_REQUESTER_ROLE_REQUIRED=true` if only users with the configured role should be allowed to request reaction translations.

Built-in reaction flags:

```text
🇺🇸 English (American), 🇬🇧 English (British), 🇯🇵 Japanese, 🇰🇷 Korean,
🇨🇳 Chinese (Simplified), 🇹🇼 Chinese (Traditional), 🇫🇷 French,
🇩🇪 German, 🇪🇸/🇲🇽 Spanish, 🇧🇷/🇵🇹 Portuguese, 🇮🇹 Italian,
🇳🇱 Dutch, 🇵🇱 Polish, 🇷🇺 Russian, 🇺🇦 Ukrainian, 🇹🇷 Turkish,
🇸🇦 Arabic, 🇮🇩 Indonesian, 🇻🇳 Vietnamese, 🇹🇭 Thai, 🇮🇳 Hindi,
🇳🇴 Norwegian, 🇸🇪 Swedish, 🇩🇰 Danish, 🇫🇮 Finnish
```

`DEEPL_API_BASE_URL` is optional. Leave it blank for auto-detection. If your DeepL key ends in `:fx`, the bot uses `https://api-free.deepl.com`; otherwise it uses `https://api.deepl.com`.

This bot uses Node's built-in `fetch` and `WebSocket`, so use Node.js 22 or newer.

## Discord Setup

Enable these bot settings in the Discord Developer Portal:

- Server Members Intent is not required for this bot.
- Message Content Intent is required.

Invite the bot with permissions:

- View Channels
- Send Messages
- Read Message History

## Run

```powershell
npm run bot
```

DeepL is used first. If DeepL is unavailable, over quota, or cannot translate the message, the bot falls back to OpenAI.

## Keep It Running on Windows

Run the bot in a hidden watchdog process:

```powershell
wscript.exe .\start-discord-bot-hidden.vbs
```

Stop it:

```powershell
.\stop-discord-bot.cmd
```

Install a Windows login startup task:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\install-discord-bot-startup-task.ps1
```

Remove the startup task:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\uninstall-discord-bot-startup-task.ps1
```

This keeps the bot running while this Windows account is logged in. If the computer is shut down, asleep, or disconnected from the internet, the Discord bot goes offline. For true 24/7 uptime, deploy the bot to a VPS or worker host that supports long-running Node.js processes.
