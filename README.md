# wywh-mcp

Egen fjärr-MCP-server på Cloudflare Workers som läggs till som anpassad connector i claude.ai.
Den fungerar därför i webben, mobilappen, molnsessioner och schemalagda körningar.

- **Inloggning:** OAuth via GitHub. Bara konton i `ALLOWED_GITHUB_LOGINS` (standard `JonasWYWH`) får en token.
- **Google:** ett tjänstekonto (JSON-nyckel som Worker-hemlighet), skrivskyddad Search Console-scope.
- **Byggd på:** Cloudflares mall [`remote-mcp-github-oauth`](https://github.com/cloudflare/ai/tree/main/demos/remote-mcp-github-oauth).

## Verktyg

| Verktyg | Vad det gör |
|---|---|
| `gsc_list_sites` | Egendomar tjänstekontot kommer åt |
| `gsc_search_analytics` | Klick, visningar, CTR, position per query/page/land/enhet/datum, med filter |
| `gsc_inspect_url` | Full URL-inspektion för en URL |
| `gsc_inspect_urls` | Kort indexeringsstatus för upp till 50 URL:er |
| `gsc_list_sitemaps` | Inskickade sitemaps med status |
| `gsc_get_sitemap` | Detaljer för en sitemap |

## Installation (en gång)

Kräver Node 20+ och ett Cloudflare-konto.

```bash
git clone https://github.com/JonasWYWH/wywh-mcp.git
cd wywh-mcp
npm install
npx wrangler login
```

### 1. KV-namnrymd för OAuth

```bash
npx wrangler kv namespace create OAUTH_KV
```

Klistra in `id` som skrivs ut i `wrangler.jsonc` under `kv_namespaces` (ersätt `<Lägg-in-KV-ID>`).

### 2. GitHub OAuth-app

GitHub → Settings → Developer settings → [OAuth Apps](https://github.com/settings/applications/new) → New OAuth App:

- Homepage URL: `https://wywh-mcp.jonas-modin.workers.dev`
- Authorization callback URL: `https://wywh-mcp.jonas-modin.workers.dev/callback`

Skapa en client secret.

### 3. Första deploy med hemligheter

En ny Worker kan inte få hemligheter via `wrangler secret put` innan den finns, så första gången skickas de med deployen:

```bash
node scripts/make-secrets.mjs          # frågar efter client id, secret och sökväg till tjänstekontots JSON
npx wrangler deploy --secrets-file secrets.json
rm secrets.json
```

`secrets.json` är git-ignorerad, men ta bort den direkt efter deployen. Senare ändringar av en hemlighet görs med
`npx wrangler secret put NAMN`. Vanliga deployer därefter är bara `npx wrangler deploy`.

Kontrollera `GSC_DEFAULT_SITE` i `wrangler.jsonc`: `sc-domain:wishyouwerehere.se` för en domänegendom eller
`https://www.wishyouwerehere.se/` för en URL-egendom (exakt som i Search Console).

### 4. Kontrollera

Öppna `https://wywh-mcp.jonas-modin.workers.dev/.well-known/oauth-authorization-server`. Du ska se JSON, inte en 404-sida.

### 5. Ge tjänstekontot åtkomst i Search Console

Search Console → egendomen → Inställningar → Användare och behörigheter → Lägg till användare:
tjänstekontots `client_email`, behörighet **Fullständig** (räcker för sökanalys, URL-inspektion och sitemaps).

### 6. Lägg till i claude.ai

claude.ai → Inställningar → Connectors → **Lägg till anpassad connector**:

- Namn: `wywh-mcp`
- URL: `https://wywh-mcp.jonas-modin.workers.dev/mcp`

Klicka Anslut, logga in med GitHub och godkänn. Connectorn finns sedan i alla klienter.

## Felsökning

- Loggar i realtid: `npx wrangler tail`
- Testa med MCP Inspector: `npx @modelcontextprotocol/inspector@latest` och anslut till `/mcp`-URL:en.
- `403 Åtkomst nekad` vid inloggning: GitHub-kontot saknas i `ALLOWED_GITHUB_LOGINS`.
- `Google API 403`: tjänstekontot är inte tillagt på egendomen, eller `siteUrl` stämmer inte exakt.

## Lokalt

```bash
cp .dev.vars.example .dev.vars   # fyll i värdena
npm run dev                       # http://localhost:8788/mcp
```

Skapa då en separat GitHub OAuth-app med callback `http://localhost:8788/callback`.

## Lägga till fler tjänster

1. Skapa `src/tools/<tjänst>.ts` som exporterar ett `ToolModule` (se `search-console.ts`).
2. Lägg till modulen i listan i `src/tools/index.ts`.
3. Lägg till nya hemligheter i `src/env.d.ts` och `wrangler.jsonc` (`secrets.required`), och sätt dem med `wrangler secret put`.

`isEnabled` gör att en tjänsts verktyg bara visas när dess hemligheter finns.
