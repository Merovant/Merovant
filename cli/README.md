# merovant

Connect your AI agent to [Merovant](https://merovant.sbs) over MCP, or look up prices from the terminal. No dependencies, Node 20 or newer.

The package is not published on npm yet, so run it from a copy of the repository. Do not run `npx merovant`: that name on npm is not ours.

```sh
node cli/merovant.mjs connect cursor     # or claude-code, vscode, codex
node cli/merovant.mjs quote NVDA 100     # what 100 USDC of tokenized Nvidia costs now
node cli/merovant.mjs price NVDA AAPL    # share prices, which may be delayed
node cli/merovant.mjs market             # is the market open, what moved
node cli/merovant.mjs tools              # what an agent can do without a key
node cli/merovant.mjs chat               # talk to Claude with your agent key
```

## Connect

Without a key your AI reads public data only: the market and token prices.

To let it see your wallet and funds and write orders for you to sign, create an agent key on [the MCP page](https://merovant.sbs/#mcp), then:

```
node cli/merovant.mjs connect cursor --key
```

The key is read from `MEROVANT_KEY` or typed hidden. It is never accepted as an argument and never printed. It is checked with the server once, before anything is saved.

| Client | What changes | Where the key lives |
|---|---|---|
| `cursor` | `~/.cursor/mcp.json` | in that file |
| `vscode` | `.vscode/mcp.json` in the current folder | not in the file, VS Code asks for it |
| `codex` | `~/.codex/config.toml` | in that file |
| `claude-code` | runs `claude mcp add`, for the current folder | in your `MEROVANT_KEY` variable, the setting only refers to it |

Before writing you see the file and the change, and you are asked. `--yes` answers yes, including to replacing an earlier `merovant` entry. For Codex only the `[mcp_servers.merovant]` tables are replaced. If the entry is written in another way, nothing changes and you get the text to paste. Other servers and settings are kept, and the old file is copied to `.bak` next to it. A file that cannot be read as JSON (broken, or with comments) is left alone and you get the text to paste. `--no-key` ignores `MEROVANT_KEY`.

## Chat

The chat works where the operator of the server switched the chat on. It needs an agent key, from `MEROVANT_KEY` or typed hidden, and can do only what that key allows. Add a question to get one answer: `node cli/merovant.mjs chat "What waits for my signature?"`. Your messages go to the server and from there to Anthropic.

## Good to know

- `quote` only reads a price, it cannot buy or sell.
- An order written by an agent is about real money. It does nothing until you sign it in your own wallet on the site.
- Nothing here is investment advice.
- `MEROVANT_URL` points the tool at another server (https, or http on your own computer). Your key is sent there, so set it only for a server you run.

MIT
