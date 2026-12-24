# Changelog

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
