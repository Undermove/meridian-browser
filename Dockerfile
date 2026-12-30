# The Meridian MCP bridge on its own (for MCP directories such as Glama).
# It answers initialize and tools/list without a browser; tool calls then explain that
# Meridian has to be running on the same machine with AI agent access turned on.
FROM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400
WORKDIR /app
# The MCP SDK at the versions in package-lock.json (npm ci checks their hashes).
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY mcp/meridian-mcp.js mcp/
COPY src/agent/tools.js src/agent/
ENV MERIDIAN_DATA_DIR=/data
ENTRYPOINT ["node", "mcp/meridian-mcp.js"]
