import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createApplication } from "./app.js";
import { createMcpServer } from "./mcp/server.js";

const application = await createApplication();
const server = createMcpServer(application);
await server.connect(new StdioServerTransport());
