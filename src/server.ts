import express, { Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { OpenClawClient } from './openclaw-client';

export interface ShimConfig {
  port: number;
  apiKey?: string;
  openclawGatewayUrl: string;
  openclawPassword?: string;
  openclawToken?: string;
  defaultAgent: string;
}

// Store session keys per user for conversation continuity
const userSessions = new Map<string, string>();

export function createServer(config: ShimConfig, openclawClient: OpenClawClient) {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // CORS for local development
  app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') {
      return res.sendStatus(200);
    }
    next();
  });

  // Auth middleware
  const authMiddleware = (req: Request, res: Response, next: Function) => {
    if (config.apiKey) {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: { message: 'Missing authorization header' } });
      }
      const token = authHeader.slice(7);
      if (token !== config.apiKey) {
        return res.status(401).json({ error: { message: 'Invalid API key' } });
      }
    }
    next();
  };

  // Health check
  app.get('/health', async (req, res) => {
    const healthy = await openclawClient.healthCheck();
    res.json({ 
      status: healthy ? 'ok' : 'error',
      gateway: config.openclawGatewayUrl
    });
  });

  // List models (returns available agents as models)
  app.get('/v1/models', authMiddleware, async (req, res) => {
    try {
      // Return default agent + any from sessions
      const models = [
        { id: 'openclaw/main', object: 'model', owned_by: 'openclaw', created: Date.now() }
      ];
      
      if (config.defaultAgent !== 'main') {
        models.push({ 
          id: `openclaw/${config.defaultAgent}`, 
          object: 'model', 
          owned_by: 'openclaw', 
          created: Date.now() 
        });
      }

      res.json({ object: 'list', data: models });
    } catch (err: any) {
      console.error('[Shim] Error listing models:', err);
      res.status(500).json({ error: { message: err.message } });
    }
  });

  // Chat completions
  app.post('/v1/chat/completions', authMiddleware, async (req, res) => {
    try {
      const { model, messages, stream = false, user } = req.body;

      if (!messages || !Array.isArray(messages) || messages.length === 0) {
        return res.status(400).json({ error: { message: 'messages is required' } });
      }

      // Extract the last user message
      const lastUserMsg = messages.filter((m: any) => m.role === 'user').pop();
      if (!lastUserMsg) {
        return res.status(400).json({ error: { message: 'No user message found' } });
      }

      // Build context from message history
      const messageContent = lastUserMsg.content;
      
      // Create a conversation ID from user or generate one
      const conversationId = user || `anon-${uuidv4().slice(0, 8)}`;
      
      console.log(`[Shim] Chat request: model=${model} stream=${stream} user=${conversationId}`);

      if (stream) {
        return handleStreamingChat(req, res, messageContent, conversationId, openclawClient);
      } else {
        return handleNonStreamingChat(req, res, messageContent, conversationId, openclawClient);
      }
    } catch (err: any) {
      console.error('[Shim] Error in chat completions:', err);
      res.status(500).json({ error: { message: err.message } });
    }
  });

  return app;
}

async function handleNonStreamingChat(
  req: Request,
  res: Response,
  message: string,
  conversationId: string,
  client: OpenClawClient
) {
  const startTime = Date.now();
  
  try {
    // Check if we have an existing session for this user
    let sessionKey = userSessions.get(conversationId);
    let result: { content: string; sessionKey?: string };

    if (sessionKey) {
      // Continue existing conversation
      console.log(`[Shim] Continuing session: ${sessionKey}`);
      result = await client.sendToSession(sessionKey, message);
    } else {
      // Start new conversation
      console.log(`[Shim] Starting new session for: ${conversationId}`);
      const spawnResult = await client.runAgent(message, {
        label: `shim-${conversationId}`,
        timeoutSeconds: 300
      });
      result = spawnResult;
      
      // Store session for continuity
      if (spawnResult.sessionKey) {
        userSessions.set(conversationId, spawnResult.sessionKey);
      }
    }

    const duration = Date.now() - startTime;
    console.log(`[Shim] Response received in ${duration}ms`);

    const response = {
      id: `chatcmpl-${uuidv4()}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: 'openclaw/main',
      choices: [
        {
          index: 0,
          message: {
            role: 'assistant',
            content: result.content || 'No response from agent'
          },
          finish_reason: 'stop'
        }
      ],
      usage: {
        prompt_tokens: Math.ceil(message.length / 4),
        completion_tokens: Math.ceil((result.content?.length || 0) / 4),
        total_tokens: Math.ceil((message.length + (result.content?.length || 0)) / 4)
      }
    };

    res.json(response);
  } catch (err: any) {
    console.error('[Shim] Non-streaming chat error:', err);
    res.status(500).json({ error: { message: err.message } });
  }
}

async function handleStreamingChat(
  req: Request,
  res: Response,
  message: string,
  conversationId: string,
  client: OpenClawClient
) {
  // Set up SSE headers
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');

  const completionId = `chatcmpl-${uuidv4()}`;
  const created = Math.floor(Date.now() / 1000);

  const sendChunk = (content: string, finishReason: string | null = null) => {
    const chunk = {
      id: completionId,
      object: 'chat.completion.chunk',
      created,
      model: 'openclaw/main',
      choices: [
        {
          index: 0,
          delta: content ? { content } : {},
          finish_reason: finishReason
        }
      ]
    };
    res.write(`data: ${JSON.stringify(chunk)}\n\n`);
  };

  try {
    let sessionKey = userSessions.get(conversationId);

    if (sessionKey) {
      await client.sendToSession(sessionKey, message, {
        onChunk: (chunk) => sendChunk(chunk)
      });
    } else {
      const result = await client.runAgent(message, {
        label: `shim-${conversationId}`,
        timeoutSeconds: 300,
        onChunk: (chunk) => sendChunk(chunk)
      });
      
      if (result.sessionKey) {
        userSessions.set(conversationId, result.sessionKey);
      }
    }

    sendChunk('', 'stop');
    res.write('data: [DONE]\n\n');
    res.end();
  } catch (err: any) {
    console.error('[Shim] Streaming chat error:', err);
    const errorChunk = { error: { message: err.message } };
    res.write(`data: ${JSON.stringify(errorChunk)}\n\n`);
    res.end();
  }
}
