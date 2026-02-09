#!/bin/bash
export OPENCLAW_GATEWAY_URL=http://localhost:18789
export OPENCLAW_GATEWAY_PASSWORD='OpenClaw2026!SecureGateway#Detroit'
export SHIM_PORT=8181
export SHIM_API_KEY=sk-openclaw-test
exec npx tsx src/index.ts
