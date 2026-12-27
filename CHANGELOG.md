# Changelog

## After 4.0.0, 27 December 2026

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
