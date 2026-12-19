import { z } from "zod";
import { googleFetch } from "../google/auth";
import { errorResult, text, type ToolModule } from "./types";

const SCOPES = ["https://www.googleapis.com/auth/webmasters.readonly"];
const WEBMASTERS = "https://www.googleapis.com/webmasters/v3";
const INSPECT = "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect";

const siteUrlField = z
	.string()
	.optional()
	.describe(
		'Search Console-egendom, t.ex. "sc-domain:wishyouwerehere.se" eller "https://www.wishyouwerehere.se/". Utelämna för standardegendomen.',
	);

function isoDate(d: Date) {
	return d.toISOString().slice(0, 10);
}

function daysAgo(n: number) {
	const d = new Date();
	d.setUTCDate(d.getUTCDate() - n);
	return isoDate(d);
}

type InspectResult = {
	inspectionResult?: {
		inspectionResultLink?: string;
		indexStatusResult?: Record<string, unknown>;
		mobileUsabilityResult?: Record<string, unknown>;
		richResultsResult?: Record<string, unknown>;
	};
};

export const searchConsole: ToolModule = {
	name: "search-console",
	isEnabled: (env) => Boolean(env.GOOGLE_SERVICE_ACCOUNT_JSON),
	register(server, env) {
		const site = (s?: string) => s || env.GSC_DEFAULT_SITE;
		const sa = env.GOOGLE_SERVICE_ACCOUNT_JSON;

		server.registerTool(
			"gsc_list_sites",
			{
				description: "Listar Search Console-egendomar som tjänstekontot har åtkomst till, med behörighetsnivå.",
			},
			async () => {
				try {
					return text(await googleFetch(sa, SCOPES, `${WEBMASTERS}/sites`));
				} catch (e) {
					return errorResult(e);
				}
			},
		);

		server.registerTool(
			"gsc_search_analytics",
			{
				description:
					"Hämtar sökanalys (klick, visningar, CTR, position) från Search Console. Standard: senaste 28 dagarna fram till 3 dagar sedan, grupperat på query. Data har ca 2–3 dagars fördröjning.",
				inputSchema: z.object({
					siteUrl: siteUrlField,
					startDate: z.string().optional().describe("YYYY-MM-DD. Standard: 30 dagar sedan."),
					endDate: z.string().optional().describe("YYYY-MM-DD. Standard: 3 dagar sedan."),
					dimensions: z
						.array(z.enum(["query", "page", "country", "device", "date", "searchAppearance"]))
						.optional()
						.describe('Standard: ["query"]. Tom lista ger totalsummor.'),
					searchType: z
						.enum(["web", "image", "video", "news", "discover", "googleNews"])
						.optional()
						.describe("Standard: web."),
					filters: z
						.array(
							z.object({
								dimension: z.enum(["query", "page", "country", "device", "searchAppearance"]),
								operator: z
									.enum(["equals", "notEquals", "contains", "notContains", "includingRegex", "excludingRegex"])
									.default("contains"),
								expression: z.string(),
							}),
						)
						.optional()
						.describe("Filter som alla måste uppfyllas (AND). Land anges som ISO 3166-1 alpha-3, t.ex. swe."),
					rowLimit: z.number().int().min(1).max(25000).optional().describe("Standard 100, max 25000."),
					startRow: z.number().int().min(0).optional().describe("För paginering."),
					dataState: z.enum(["final", "all"]).optional().describe('"all" tar med färsk, ej slutgiltig data.'),
				}),
			},
			async (args) => {
				try {
					const body: Record<string, unknown> = {
						startDate: args.startDate ?? daysAgo(30),
						endDate: args.endDate ?? daysAgo(3),
						dimensions: args.dimensions ?? ["query"],
						type: args.searchType ?? "web",
						rowLimit: args.rowLimit ?? 100,
						startRow: args.startRow ?? 0,
						dataState: args.dataState ?? "final",
					};
					if (args.filters?.length) {
						body.dimensionFilterGroups = [{ groupType: "and", filters: args.filters }];
					}
					const s = site(args.siteUrl);
					const data = await googleFetch<{
						rows?: { keys?: string[]; clicks: number; impressions: number; ctr: number; position: number }[];
						responseAggregationType?: string;
					}>(sa, SCOPES, `${WEBMASTERS}/sites/${encodeURIComponent(s)}/searchAnalytics/query`, {
						method: "POST",
						body: JSON.stringify(body),
					});
					const dims = body.dimensions as string[];
					const rows = (data.rows ?? []).map((r) => {
						const row: Record<string, string | number> = {};
						dims.forEach((d, i) => (row[d] = r.keys?.[i] ?? ""));
						row.clicks = r.clicks;
						row.impressions = r.impressions;
						row.ctr = Math.round(r.ctr * 10000) / 100;
						row.position = Math.round(r.position * 10) / 10;
						return row;
					});
					return text({
						siteUrl: s,
						startDate: body.startDate,
						endDate: body.endDate,
						aggregation: data.responseAggregationType,
						note: "ctr i procent",
						rowCount: rows.length,
						rows,
					});
				} catch (e) {
					return errorResult(e);
				}
			},
		);

		server.registerTool(
			"gsc_inspect_url",
			{
				description:
					"URL-inspektion i Search Console: indexeringsstatus, senaste genomsökning, kanonisk URL enligt Google och användaren, robots, rich results.",
				inputSchema: z.object({
					url: z.string().url().describe("Fullständig URL att inspektera."),
					siteUrl: siteUrlField,
				}),
			},
			async ({ url, siteUrl }) => {
				try {
					const data = await googleFetch<InspectResult>(sa, SCOPES, INSPECT, {
						method: "POST",
						body: JSON.stringify({ inspectionUrl: url, siteUrl: site(siteUrl), languageCode: "sv-SE" }),
					});
					return text(data.inspectionResult ?? data);
				} catch (e) {
					return errorResult(e);
				}
			},
		);

		server.registerTool(
			"gsc_inspect_urls",
			{
				description:
					"URL-inspektion för upp till 50 URL:er i taget. Returnerar en kort sammanställning per URL (verdict, coverageState, senaste genomsökning, kanoniska URL:er). Kvot: 2000 inspektioner/dag per egendom.",
				inputSchema: z.object({
					urls: z.array(z.string().url()).min(1).max(50),
					siteUrl: siteUrlField,
				}),
			},
			async ({ urls, siteUrl }) => {
				const s = site(siteUrl);
				const results: Record<string, unknown>[] = [];
				const queue = [...urls];
				const worker = async () => {
					while (queue.length) {
						const url = queue.shift()!;
						try {
							const data = await googleFetch<InspectResult>(sa, SCOPES, INSPECT, {
								method: "POST",
								body: JSON.stringify({ inspectionUrl: url, siteUrl: s, languageCode: "sv-SE" }),
							});
							const idx = (data.inspectionResult?.indexStatusResult ?? {}) as Record<string, unknown>;
							results.push({
								url,
								verdict: idx.verdict,
								coverageState: idx.coverageState,
								indexingState: idx.indexingState,
								robotsTxtState: idx.robotsTxtState,
								pageFetchState: idx.pageFetchState,
								lastCrawlTime: idx.lastCrawlTime,
								googleCanonical: idx.googleCanonical,
								userCanonical: idx.userCanonical,
							});
						} catch (e) {
							results.push({ url, error: e instanceof Error ? e.message : String(e) });
						}
					}
				};
				await Promise.all(Array.from({ length: Math.min(5, urls.length) }, worker));
				results.sort((a, b) => urls.indexOf(a.url as string) - urls.indexOf(b.url as string));
				return text({ siteUrl: s, results });
			},
		);

		server.registerTool(
			"gsc_list_sitemaps",
			{
				description: "Listar inskickade sitemaps för egendomen med status, fel, varningar och antal URL:er.",
				inputSchema: z.object({ siteUrl: siteUrlField }),
			},
			async ({ siteUrl }) => {
				try {
					return text(
						await googleFetch(sa, SCOPES, `${WEBMASTERS}/sites/${encodeURIComponent(site(siteUrl))}/sitemaps`),
					);
				} catch (e) {
					return errorResult(e);
				}
			},
		);

		server.registerTool(
			"gsc_get_sitemap",
			{
				description: "Hämtar detaljer för en inskickad sitemap.",
				inputSchema: z.object({
					sitemapUrl: z.string().url().describe("Sitemapens fullständiga URL."),
					siteUrl: siteUrlField,
				}),
			},
			async ({ sitemapUrl, siteUrl }) => {
				try {
					return text(
						await googleFetch(
							sa,
							SCOPES,
							`${WEBMASTERS}/sites/${encodeURIComponent(site(siteUrl))}/sitemaps/${encodeURIComponent(sitemapUrl)}`,
						),
					);
				} catch (e) {
					return errorResult(e);
				}
			},
		);
	},
};
