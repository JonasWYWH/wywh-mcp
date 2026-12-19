// Typer för bindningar, variabler och hemligheter. Håll i synk med wrangler.jsonc.
declare namespace Cloudflare {
	interface Env {
		OAUTH_KV: KVNamespace;
		MCP_RESOURCE: string;
		ALLOWED_GITHUB_LOGINS: string;
		GSC_DEFAULT_SITE: string;
		GITHUB_CLIENT_ID: string;
		GITHUB_CLIENT_SECRET: string;
		COOKIE_ENCRYPTION_KEY: string;
		GOOGLE_SERVICE_ACCOUNT_JSON: string;
	}
}
interface Env extends Cloudflare.Env {}
