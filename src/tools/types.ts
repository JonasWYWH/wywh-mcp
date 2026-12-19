import type { McpServer } from "@modelcontextprotocol/server";

/**
 * Ett verktygspaket, t.ex. Search Console, Trello eller Harvest.
 * Lägg till ett nytt paket genom att skapa en fil i src/tools/ och lista det i src/tools/index.ts.
 */
export type ToolModule = {
	name: string;
	/** Returnerar false om hemligheterna för tjänsten saknas, så att verktygen inte visas. */
	isEnabled: (env: Env) => boolean;
	register: (server: McpServer, env: Env) => void;
};

export function text(data: unknown) {
	return {
		content: [
			{ type: "text" as const, text: typeof data === "string" ? data : JSON.stringify(data, null, 2) },
		],
	};
}

export function errorResult(err: unknown) {
	const message = err instanceof Error ? err.message : String(err);
	return { isError: true, content: [{ type: "text" as const, text: message }] };
}
