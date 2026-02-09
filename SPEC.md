# OpenClaw OpenAI-Compatible Shim

## Overview

A lightweight adapter that exposes an OpenAI-compatible REST API in front of OpenClaw's WebSocket gateway. This allows any OpenAI-compatible frontend (AnythingLLM, Open WebUI, LibreChat, etc.) to use OpenClaw as a backend while preserving all of OpenClaw's features (tools, skills, memory, agents).

## Architecture

```
┌─────────────────────────┐
│     AnythingLLM         │
│     (Frontend UI)       │
└───────────┬─────────────┘
            │ HTTP/REST (OpenAI-compatible)
            │ POST /v1/chat/completions
            │ GET /v1/models
            ▼
┌─────────────────────────┐
│   openclaw-openai-shim  │
│   (Node.js + Express)   │
│                         │
│   • Translates REST→WS  │
│   • Maps models→agents  │
│   • Handles streaming   │
└───────────┬─────────────┘
            │ WebSocket
            │ OpenClaw Gateway Protocol
            ▼
┌─────────────────────────┐
│   OpenClaw Gateway      │
│                         │
│   • Isolated Agents     │
│   • Tools & Skills      │
│   • Memory & Cron       │
│   • Channel routing     │
└─────────────────────────┘
```

## API Endpoints

### `GET /v1/models`

Lists available OpenClaw agents as "models".

**Response:**
```json
{
  "object": "list",
  "data": [
    {
      "id": "openclaw/main",
      "object": "model",
      "owned_by": "openclaw"
    },
    {
      "id": "openclaw/project-alpha",
      "object": "model",
      "owned_by": "openclaw"
    }
  ]
}
```

### `POST /v1/chat/completions`

Main chat endpoint. Forwards to OpenClaw agent.

**Request:**
```json
{
  "model": "openclaw/main",
  "messages": [
    {"role": "user", "content": "Hello, what can you help me with?"}
  ],
  "stream": true
}
```

**Response (non-streaming):**
```json
{
  "id": "chatcmpl-xxx",
  "object": "chat.completion",
  "created": 1234567890,
  "model": "openclaw/main",
  "choices": [
    {
      "index": 0,
      "message": {
        "role": "assistant",
        "content": "I can help you with..."
      },
      "finish_reason": "stop"
    }
  ]
}
```

**Response (streaming):** Server-Sent Events (SSE) with `data: {...}` chunks.

## Agent/Model Mapping

| Frontend "model" | OpenClaw Target |
|------------------|-----------------|
| `openclaw/main` | Main agent (default workspace) |
| `openclaw/<name>` | Named isolated agent |
| `default` or empty | Falls back to `main` |

### Auto-provisioning (optional)

If `SHIM_AUTO_CREATE_AGENTS=true`, requesting a non-existent agent creates it:
- `openclaw/project-foo` → `openclaw agents add project-foo --workspace ~/workspaces/project-foo`

## Configuration

Environment variables:

```bash
# Required
OPENCLAW_GATEWAY_URL=ws://localhost:18789
OPENCLAW_GATEWAY_PASSWORD=your-password

# Optional
SHIM_PORT=8080
SHIM_API_KEY=sk-your-shim-key          # For frontend auth
SHIM_AUTO_CREATE_AGENTS=false          # Auto-create agents on demand
SHIM_DEFAULT_AGENT=main                # Default when model not specified
SHIM_LOG_LEVEL=info
```

## Implementation Phases

### Phase 1: MVP (non-streaming)
- [x] Project setup (Node.js + TypeScript + Express)
- [ ] `/v1/models` endpoint (hardcoded list initially)
- [ ] `/v1/chat/completions` (non-streaming)
- [ ] WebSocket connection to OpenClaw gateway
- [ ] Basic request/response translation
- [ ] Test with curl

### Phase 2: Streaming
- [ ] SSE streaming support
- [ ] Handle OpenClaw's chunked responses
- [ ] Proper stream termination

### Phase 3: Agent Management
- [ ] Dynamic agent listing from OpenClaw
- [ ] Model→agent routing
- [ ] Auto-provisioning (optional)
- [ ] Session/conversation tracking

### Phase 4: Production Ready
- [ ] Error handling & retries
- [ ] Health check endpoint
- [ ] Docker container
- [ ] Integration with AnythingLLM
- [ ] Documentation

## OpenClaw Gateway Protocol

The shim needs to speak OpenClaw's WebSocket protocol:

### Connection
```javascript
const ws = new WebSocket('ws://localhost:18789');
ws.send(JSON.stringify({
  type: 'auth',
  password: 'your-password'
}));
```

### Sending a message
```javascript
ws.send(JSON.stringify({
  type: 'agent.turn',
  sessionKey: 'agent:main:openai-shim:user-123',
  message: 'Hello',
  // Optional: specify agent
  agentId: 'project-alpha'
}));
```

### Receiving responses
```javascript
ws.on('message', (data) => {
  const msg = JSON.parse(data);
  // msg.type: 'agent.chunk' | 'agent.done' | 'agent.error'
  // msg.content: string (for chunks)
});
```

*Note: Exact protocol TBD based on OpenClaw gateway docs/code inspection.*

## File Structure

```
openclaw-openai-shim/
├── src/
│   ├── index.ts           # Entry point
│   ├── server.ts          # Express app
│   ├── routes/
│   │   ├── models.ts      # GET /v1/models
│   │   └── completions.ts # POST /v1/chat/completions
│   ├── openclaw/
│   │   ├── client.ts      # WebSocket client
│   │   └── protocol.ts    # Message types
│   └── utils/
│       └── transform.ts   # OpenAI ↔ OpenClaw transforms
├── package.json
├── tsconfig.json
├── Dockerfile
└── README.md
```

## Testing

```bash
# List models
curl http://localhost:8080/v1/models

# Chat (non-streaming)
curl http://localhost:8080/v1/chat/completions \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer sk-your-key" \
  -d '{
    "model": "openclaw/main",
    "messages": [{"role": "user", "content": "Hello!"}]
  }'

# Chat (streaming)
curl http://localhost:8080/v1/chat/completions \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer sk-your-key" \
  -d '{
    "model": "openclaw/main",
    "messages": [{"role": "user", "content": "Hello!"}],
    "stream": true
  }'
```

## AnythingLLM Integration

1. Deploy shim alongside OpenClaw
2. In AnythingLLM settings:
   - LLM Provider: "Generic OpenAI"
   - Base URL: `http://localhost:8080/v1`
   - API Key: `sk-your-shim-key`
   - Model: `openclaw/main` (or any agent name)
3. Each AnythingLLM workspace can use a different "model" = different OpenClaw agent

## Future Enhancements

- [ ] Tool call passthrough (expose OpenClaw tools to frontend)
- [ ] Image/multimodal support
- [ ] Embeddings endpoint (`/v1/embeddings`)
- [ ] Fine-tuning endpoint (map to agent customization)
- [ ] Usage tracking / token counting
- [ ] Rate limiting
