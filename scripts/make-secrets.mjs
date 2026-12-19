// Skapar secrets.json för första deployen: `node scripts/make-secrets.mjs`
// Kör sedan `npx wrangler deploy --secrets-file secrets.json` och ta bort filen.
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";

const rl = createInterface({ input: process.stdin, output: process.stdout });
const clientId = (await rl.question("GitHub OAuth Client ID: ")).trim();
const clientSecret = (await rl.question("GitHub OAuth Client secret: ")).trim();
const saPath = (await rl.question("Sökväg till tjänstekontots JSON-fil: ")).trim().replace(/^['"]|['"]$/g, "");
rl.close();

const sa = JSON.parse(readFileSync(saPath.replace(/^~/, process.env.HOME), "utf8"));
if (!sa.client_email || !sa.private_key) throw new Error("JSON-filen saknar client_email eller private_key.");

writeFileSync(
	"secrets.json",
	JSON.stringify({
		GITHUB_CLIENT_ID: clientId,
		GITHUB_CLIENT_SECRET: clientSecret,
		COOKIE_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
		GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify(sa),
	}),
	{ mode: 0o600 },
);
console.log(`secrets.json skapad. Tjänstekonto: ${sa.client_email}`);
console.log("Kör: npx wrangler deploy --secrets-file secrets.json && rm secrets.json");
