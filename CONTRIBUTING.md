# Contributing

1. Run `npm ci --ignore-scripts`, then `npm test`. The tests need no network.
2. A change to rules, limits, keys or receipts needs a test that fails without it.
3. Rules and agents must write orders through the same limits in `server/engine.mjs`. The books of a fund change only when CoW Protocol reports a filled order. Do not add a way around it.
4. Text from people goes through `esc()` or `textContent`. No files from other sites: the content policy blocks them.
5. A new dependency needs a reason in the pull request.

If you change MCP tools or prompts, update `public/skill/merovant/SKILL.md`, `docs/MCP.md` and the lists in `public/terminal.js`.

Report security problems privately, as described in [SECURITY.md](SECURITY.md).
