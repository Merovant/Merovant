// A short page for AI models that arrive at the site by its address: what this is and where to connect. See https://llmstxt.org
export const llms=site=>`# Merovant

> Tokenized US stocks on Ethereum, bought and sold from the person's own wallet. An AI agent or a set of rules writes the orders, the person signs each one. Everything is available over MCP.

Orders are real and use real money. No agent can sign, send or cancel one, and Merovant never holds money or tokens.

## Connect

- MCP address: ${site}/mcp (Streamable HTTP, POST)
- Without a key: market data and token prices
- With a key in the header "Authorization: Bearer": the wallet, orders and funds of the person who made it. Keys are made at ${site}/#mcp
- For developers: token_contract, preview_order, check_rules
- First call: start_here
- Worth a try: token_radar, compare_tokens, price_by_size, round_trip, tradable_now, check_basket, check_mrvt, and with a key morning_brief, watch_price, propose_order

## Docs

- [Guide for AI agents](${site}/skill/merovant/SKILL.md): order of work, refusals, ground rules
- [Connect page](${site}/#mcp): keys, client setup, a dial and a console to try the tools
- [Documentation](${site}/#docs): how orders, funds, receipts and token prices work

## The MRVT token

- Merovant (MRVT) is the project's own token, live since 27 December 2026. It was launched through Pons v3 on Robinhood Chain (chain id 4663).
- Official contract: 0xc8a35799AC1d97de0cDbd4712E465d77707d21E6
- The site shows the same address with the price, buying, selling and burning: ${site}/#token
- Live figures as JSON: ${site}/api/v1/coin, and burns, holders and trades: ${site}/api/v1/coin/ledger
- MCP tools about it: check_mrvt, mrvt_ledger, mrvt_activity, mrvt_curve, mrvt_sell_quote, check_burn, burn_preview
- It is separate from the stock tokens, and nothing on the site requires it. Every trade pays 4%: 1% to Pons and the creator, and a 3% creator tax.
- Buying is closed in some places, the EU and the UK included. The token is small and can lose all its value. Pons has published no audit of its contracts, and Merovant has had no external audit.

## Good to know

- Stock prices come from Yahoo Finance and may be delayed.
- These tokens are closed to US persons and to people in several other countries. Nothing here is investment advice.
`
