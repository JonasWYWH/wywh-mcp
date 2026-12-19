import type { McpServer } from "@modelcontextprotocol/server";
import { searchConsole } from "./search-console";
import type { ToolModule } from "./types";

// Lägg till nya tjänster här (t.ex. trello, harvest).
const modules: ToolModule[] = [searchConsole];

export function registerAllTools(server: McpServer, env: Env) {
	for (const m of modules) {
		if (m.isEnabled(env)) m.register(server, env);
	}
}
