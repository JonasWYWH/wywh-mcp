// Skapar secrets.json för första deployen: `node scripts/make-secrets.mjs`
// Kör sedan `npx wrangler deploy --secrets-file secrets.json` och ta bort filen.
// Client id och secret visas inte när de matas in. Google-nyckeln testas mot Google innan filen skrivs.
import { createSign, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";

let hidden = true;
const output = new Writable({
	write(chunk, _enc, done) {
		if (!hidden) process.stdout.write(chunk);
		done();
	},
});
const rl = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY });
rl.on("SIGINT", () => {
	console.log("\nAvbrutet.");
	process.exit(130);
});
const lines = rl[Symbol.asyncIterator]();
async function ask(prompt, { hide }) {
	hidden = hide;
	process.stdout.write(prompt);
	const { value, done } = await lines.next();
	if (done) throw new Error("Inmatningen avslutades.");
	const answer = value.trim();
	if (hide) process.stdout.write(`(${answer.length} tecken mottagna)\n`);
	return answer;
}
async function askRequired(prompt, opts) {
	for (;;) {
		const answer = await ask(prompt, opts);
		if (answer) return answer;
		console.log("Värdet får inte vara tomt.");
	}
}

async function verifyKey(sa) {
	const aud = "https://oauth2.googleapis.com/token";
	const now = Math.floor(Date.now() / 1000);
	const enc = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
	const unsigned = `${enc({ alg: "RS256", typ: "JWT" })}.${enc({
		iss: sa.client_email,
		scope: "https://www.googleapis.com/auth/webmasters.readonly",
		aud,
		iat: now,
		exp: now + 3600,
	})}`;
	const signature = createSign("RSA-SHA256").update(unsigned).sign(sa.private_key, "base64url");
	const resp = await fetch(aud, {
		method: "POST",
		body: new URLSearchParams({
			grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
			assertion: `${unsigned}.${signature}`,
		}),
	});
	if (!resp.ok) {
		const err = await resp.json().catch(() => ({}));
		throw new Error(`Google godkände inte nyckeln (${resp.status}): ${err.error_description ?? err.error ?? "okänt fel"}`);
	}
}

const clientId = await askRequired("GitHub OAuth Client ID (visas inte): ", { hide: true });
const clientSecret = await askRequired("GitHub OAuth Client secret (visas inte): ", { hide: true });

let sa;
while (!sa) {
	const answer = await askRequired("Sökväg till tjänstekontots JSON-fil (dra in filen hit): ", { hide: false });
	// Filer som dras in i terminalen får citattecken eller escapade mellanslag.
	const path = answer.replace(/^(['"])(.*)\1$/, "$2").replace(/\\(.)/g, "$1").replace(/^~/, process.env.HOME);
	try {
		const parsed = JSON.parse(readFileSync(path, "utf8"));
		if (!parsed.client_email || !parsed.private_key) throw new Error("Filen saknar client_email eller private_key.");
		await verifyKey(parsed);
		sa = parsed;
	} catch (e) {
		// JSON.parse kan citera filens innehåll i felet, så det skrivs inte ut.
		console.log(e instanceof SyntaxError ? "Filen är inte giltig JSON." : e.message);
		console.log("Försök igen med en annan fil, eller avbryt med Ctrl-C.");
	}
}
rl.close();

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
console.log(`Google-nyckeln fungerar. secrets.json skapad. Tjänstekonto: ${sa.client_email}`);
console.log("Nästa steg: npx wrangler deploy --secrets-file secrets.json && rm secrets.json");
