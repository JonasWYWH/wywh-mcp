// Skapar secrets.json för första deployen: `node scripts/make-secrets.mjs`
// Kör sedan `npx wrangler deploy --secrets-file secrets.json` och ta bort filen.
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

const rl = createInterface({ input: process.stdin });
const lines = rl[Symbol.asyncIterator]();
async function ask(prompt) {
	process.stdout.write(prompt);
	const { value } = await lines.next();
	return (value ?? "").trim();
}
const clientId = await ask("GitHub OAuth Client ID: ");
const clientSecret = await ask("GitHub OAuth Client secret: ");
const saPath = (await ask("Sökväg till tjänstekontots JSON-fil: ")).replace(/^['"]|['"]$/g, "");
rl.close();
if (!clientId || !clientSecret || !saPath) throw new Error("Alla tre värden behövs.");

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
