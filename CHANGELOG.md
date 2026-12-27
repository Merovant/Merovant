# Changelog

## 6.0.0, 27 December 2026

- Cards in the chat: eight tools draw their answer inside AI clients that support MCP Apps (`io.modelcontextprotocol/ui`). Other clients get the same text as before. A card loads only fonts, only from the server it came from, and its buttons only read prices. Checked in a small client of our own under the default policy of the specification, not yet inside Claude or another product.
- The MCP page opens with a dial of all 47 tools. Turn it, run a tool on the spot, or copy a sentence for your own AI. A field lights up when somebody calls that tool over MCP from outside the site.
- Three new tools, all without a key: `buy_check`, `burn_preview` and `server_pulse`. 32 tools without a key now, 47 with every permission.
- `/api/v1/mcp/pulse` counts calls by tool name since the last start, in memory. It holds no visitor data and leaves out the tools about a person's own funds.
- The page shows the setup without a key first to people without a wallet, adds Gemini CLI, and links that open Cursor and VS Code.
- Fixed: leaving the MCP page and coming back could show it without its console.

## 5.0.0, 27 December 2026

- 19 new MCP tools, all without a key: the cost of getting out again (`round_trip`), the price by order size, mixes of stocks, a trading calendar, tools for developers (`token_contract`, `preview_order`, `check_rules`) and six about MRVT. 29 tools without a key now, 44 with every permission.
- Two new prompts: `before_i_buy` and `test_a_mix`.
- A panel under the token block: MRVT burned, in the pool and in wallets, holders, volume and the latest trades, counted from the chain. Every light over the lake is the same number of burned tokens.
- The console on the MCP page knows `sizes`, `trip`, `mrvt`, `burned`, `trades`, `deals`, `stats`, `alike`, `sectors`, `calendar` and `lines`.
- A block for the project's token, MRVT (`0xc8a35799AC1d97de0cDbd4712E465d77707d21E6` on Robinhood Chain): price curve, buying, selling and burning in the person's own wallet. A server shows live figures only with `COIN_ADDRESS` set.
- The address of the token is in the page itself and in `/llms.txt`, so readers without scripts see it too. A test keeps every copy the same.
- Desktop Chrome no longer freezes on the home page. A slowly turning ring in Explore hung its compositor, so it now stands still.
- A clearer first screen, "Connect your AI" next to "Buy stocks", and a shorter home page on phones.

## 4.0.0

What the code in this version does.

- A site and an MCP server for tokenized US stocks on Ethereum, in one Node.js process with a SQLite database.
- Token quotes: the price CoW Protocol offers, next to a fair price and the public pools.
- Orders that an agent, a rule or a person writes, and the owner signs in their own wallet. Orders are off until the operator of a server turns them on.
- Funds with 6 kinds of rules and 5 limits, and receipts chained by hash.
- MCP: 10 tools without a key, 25 with every permission.
- An optional chat with Claude, on when the operator sets an API key.
- A command line tool in `cli/` that connects AI clients and shows quotes. It is not published on npm yet.

Not done: no real purchase on the live network has been made with this code, and there has been no external audit.
