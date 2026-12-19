import { env } from "cloudflare:workers";
import OAuthProvider from "@cloudflare/workers-oauth-provider";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { GitHubHandler } from "./github-handler";
import { registerAllTools } from "./tools";

function createServer() {
	const server = new McpServer({ name: "wywh-mcp", version: "0.1.0" });
	registerAllTools(server, env);
	return server;
}

const mcpHandler = createMcpHandler(createServer);
const apiHandler = {
	fetch(request: Request, bindings: Env, ctx: ExecutionContext) {
		return mcpHandler(request, bindings, ctx);
	},
} satisfies ExportedHandler<Env>;

export default new OAuthProvider<Env>({
	apiHandler,
	apiRoute: "/mcp",
	authorizeEndpoint: "/authorize",
	clientRegistrationEndpoint: "/register",
	defaultHandler: GitHubHandler as any,
	tokenEndpoint: "/token",
	// Adressen som MCP-klienter ansluter till. Varje token är bunden till den.
	resourceMetadata: { resource: env.MCP_RESOURCE },
});
