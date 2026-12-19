/**
 * Hämtar access-token för ett Google-tjänstekonto med signerad JWT (WebCrypto, inga beroenden).
 * Token cachas i isolatens minne tills strax innan den går ut.
 */

type ServiceAccount = {
	client_email: string;
	private_key: string;
	token_uri?: string;
};

const cache = new Map<string, { token: string; expiresAt: number }>();

function base64url(input: ArrayBuffer | string): string {
	const bytes = typeof input === "string" ? new TextEncoder().encode(input) : new Uint8Array(input);
	let bin = "";
	for (const b of bytes) bin += String.fromCharCode(b);
	return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToDer(pem: string): ArrayBuffer {
	const b64 = pem
		.replace(/-----BEGIN [^-]+-----/, "")
		.replace(/-----END [^-]+-----/, "")
		.replace(/\\n/g, "")
		.replace(/\s+/g, "");
	const bin = atob(b64);
	const bytes = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
	return bytes.buffer;
}

export function parseServiceAccount(json: string | undefined): ServiceAccount {
	if (!json) throw new Error("Hemligheten GOOGLE_SERVICE_ACCOUNT_JSON saknas.");
	const sa = JSON.parse(json) as ServiceAccount;
	if (!sa.client_email || !sa.private_key) {
		throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON saknar client_email eller private_key.");
	}
	return sa;
}

export async function getGoogleAccessToken(saJson: string | undefined, scopes: string[]): Promise<string> {
	const sa = parseServiceAccount(saJson);
	const scope = scopes.join(" ");
	const key = `${sa.client_email}|${scope}`;
	const now = Math.floor(Date.now() / 1000);
	const hit = cache.get(key);
	if (hit && hit.expiresAt - 60 > now) return hit.token;

	const tokenUri = sa.token_uri ?? "https://oauth2.googleapis.com/token";
	const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
	const claims = base64url(
		JSON.stringify({ iss: sa.client_email, scope, aud: tokenUri, iat: now, exp: now + 3600 }),
	);
	const unsigned = `${header}.${claims}`;

	const cryptoKey = await crypto.subtle.importKey(
		"pkcs8",
		pemToDer(sa.private_key),
		{ name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
		false,
		["sign"],
	);
	const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", cryptoKey, new TextEncoder().encode(unsigned));
	const assertion = `${unsigned}.${base64url(sig)}`;

	const resp = await fetch(tokenUri, {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
			assertion,
		}),
	});
	if (!resp.ok) {
		throw new Error(`Google-token misslyckades (${resp.status}): ${await resp.text()}`);
	}
	const data = (await resp.json()) as { access_token: string; expires_in: number };
	cache.set(key, { token: data.access_token, expiresAt: now + data.expires_in });
	return data.access_token;
}

/** Anropar ett Google-API med tjänstekontots token och returnerar JSON. */
export async function googleFetch<T = unknown>(
	saJson: string | undefined,
	scopes: string[],
	url: string,
	init: RequestInit = {},
): Promise<T> {
	const token = await getGoogleAccessToken(saJson, scopes);
	const resp = await fetch(url, {
		...init,
		headers: {
			Authorization: `Bearer ${token}`,
			"Content-Type": "application/json",
			...(init.headers ?? {}),
		},
	});
	const text = await resp.text();
	if (!resp.ok) throw new Error(`Google API ${resp.status}: ${text}`);
	return (text ? JSON.parse(text) : {}) as T;
}
