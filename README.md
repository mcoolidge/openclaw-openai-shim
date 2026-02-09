# OpenClaw OpenAI-Compatible Shim

A lightweight adapter that exposes an OpenAI-compatible REST API in front of OpenClaw's WebSocket gateway. This allows any OpenAI-compatible frontend (AnythingLLM, Open WebUI, LibreChat, etc.) to use OpenClaw as a backend.

## Quick Start

```bash
# Install dependencies
npm install

# Copy and edit environment file
cp .env.example .env
# Edit .env with your OpenClaw gateway credentials

# Run in development mode
npm run dev

# Or build and run production
npm run build
npm start
```

## Configuration

Environment variables:

| Variable | Required | Description |
|----------|----------|-------------|
| `OPENCLAW_GATEWAY_URL` | Yes | WebSocket URL of OpenClaw gateway (e.g., `ws://localhost:18789`) |
| `OPENCLAW_GATEWAY_PASSWORD` | Yes* | Gateway password |
| `OPENCLAW_GATEWAY_TOKEN` | Yes* | Gateway token (alternative to password) |
| `SHIM_PORT` | No | Port to run shim on (default: 8080) |
| `SHIM_API_KEY` | No | API key for authenticating frontend requests |
| `SHIM_DEFAULT_AGENT` | No | Default OpenClaw agent to use (default: main) |

*Either password or token is required, depending on your gateway auth config.

## API Endpoints

### `GET /health`
Health check endpoint.

### `GET /v1/models`
List available models (maps to OpenClaw agents).

### `POST /v1/chat/completions`
OpenAI-compatible chat completions endpoint.

**Request:**
```json
{
  "model": "openclaw/main",
  "messages": [
    {"role": "user", "content": "Hello!"}
  ],
  "stream": false
}
```

**Model naming:**
- `openclaw/main` → Uses the `main` agent
- `openclaw/<agent-name>` → Uses a specific agent
- `main`, `default` → Uses the default agent

## Integration with AnythingLLM

1. Start the shim: `npm run dev`
2. In AnythingLLM settings:
   - **LLM Provider:** Generic OpenAI
   - **Base URL:** `http://localhost:8080/v1`
   - **API Key:** Your `SHIM_API_KEY` value
   - **Model:** `openclaw/main`

## Testing

```bash
# Health check
curl http://localhost:8080/health

# List models
curl http://localhost:8080/v1/models \
  -H "Authorization: Bearer your-api-key"

# Chat (non-streaming)
curl http://localhost:8080/v1/chat/completions \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer your-api-key" \
  -d '{
    "model": "openclaw/main",
    "messages": [{"role": "user", "content": "Hello!"}]
  }'

# Chat (streaming)
curl http://localhost:8080/v1/chat/completions \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer your-api-key" \
  -d '{
    "model": "openclaw/main",
    "messages": [{"role": "user", "content": "Tell me a joke"}],
    "stream": true
  }'
```

## Architecture

```
┌─────────────────────────┐
│     AnythingLLM         │
│     (Frontend UI)       │
└───────────┬─────────────┘
            │ HTTP/REST (OpenAI-compatible)
            ▼
┌─────────────────────────┐
│   openclaw-openai-shim  │
│   (This service)        │
└───────────┬─────────────┘
            │ WebSocket
            ▼
┌─────────────────────────┐
│   OpenClaw Gateway      │
│   (Tools, Memory, etc)  │
└─────────────────────────┘
```

## License

MIT
