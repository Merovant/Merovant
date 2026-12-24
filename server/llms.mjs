// A short page for AI models that arrive at the site by its address: what this is and where to connect. See https://llmstxt.org
export const llms=site=>`# Merovant

> Tokenized US stocks on Ethereum, bought and sold from the person's own wallet. An AI agent or a set of rules writes the orders, the person signs each one. Everything is available over MCP.

Orders are real and use real money. No agent can sign, send or cancel one, and Merovant never holds money or tokens.

## Connect

- MCP address: ${site}/mcp (Streamable HTTP, POST)
- Without a key: market data and token prices
- With a key in the header "Authorization: Bearer": the wallet, orders and funds of the person who made it. Keys are made at ${site}/#mcp
- First call: start_here
- Worth a try: token_radar, compare_tokens, and with a key morning_brief, watch_price, propose_order

## Docs

- [Guide for AI agents](${site}/skill/merovant/SKILL.md): order of work, refusals, ground rules
- [Connect page](${site}/#mcp): keys, client setup and a console to try the tools
- [Documentation](${site}/#docs): how orders, funds, receipts and token prices work

## Good to know

- Stock prices come from Yahoo Finance and may be delayed.
- These tokens are closed to US persons and to people in several other countries. Nothing here is investment advice.
`
