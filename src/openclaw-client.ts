/**
 * OpenClaw HTTP Client
 * Uses the /tools/invoke HTTP API instead of WebSocket
 */

export interface OpenClawConfig {
  gatewayUrl: string; // http://localhost:18789
  password?: string;
  token?: string;
}

export class OpenClawClient {
  private config: OpenClawConfig;
  private baseUrl: string;

  constructor(config: OpenClawConfig) {
    this.config = config;
    // Convert ws:// to http:// if needed
    this.baseUrl = config.gatewayUrl
      .replace(/^ws:\/\//, 'http://')
      .replace(/^wss:\/\//, 'https://');
  }

  private getAuthHeader(): string {
    return this.config.token || this.config.password || '';
  }

  async invoke(tool: string, args: Record<string, any> = {}): Promise<any> {
    const response = await fetch(`${this.baseUrl}/tools/invoke`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.getAuthHeader()}`
      },
      body: JSON.stringify({ tool, args })
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`OpenClaw API error (${response.status}): ${text}`);
    }

    const result = await response.json();
    if (!result.ok) {
      throw new Error(result.error?.message || 'Tool invocation failed');
    }

    return result.result?.details || result.result;
  }

  async healthCheck(): Promise<boolean> {
    try {
      await this.invoke('session_status', {});
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Run an agent task in an isolated session and wait for completion
   */
  async runAgent(
    message: string,
    options: {
      label?: string;
      timeoutSeconds?: number;
      onChunk?: (content: string) => void;
    } = {}
  ): Promise<{ content: string; sessionKey: string }> {
    const label = options.label || `shim-${Date.now()}`;
    const timeoutSeconds = options.timeoutSeconds || 300; // 5 min default

    // Spawn an isolated session
    const spawnResult = await this.invoke('sessions_spawn', {
      task: message,
      label,
      timeoutSeconds
    });

    const sessionKey = spawnResult.childSessionKey;
    if (!sessionKey) {
      throw new Error('No session key returned from spawn');
    }

    // Poll for completion
    const startTime = Date.now();
    const pollIntervalMs = 500;
    let lastMessageCount = 0;

    while (Date.now() - startTime < timeoutSeconds * 1000) {
      await sleep(pollIntervalMs);

      try {
        const history = await this.invoke('sessions_history', {
          sessionKey,
          limit: 10,
          includeTools: false
        });

        const messages = history.messages || [];
        
        // Look for assistant response
        const assistantMessages = messages.filter((m: any) => m.role === 'assistant');
        
        if (assistantMessages.length > 0) {
          const lastAssistant = assistantMessages[assistantMessages.length - 1];
          const content = extractTextContent(lastAssistant.content);
          
          // Stream chunks if callback provided
          if (options.onChunk && content.length > lastMessageCount) {
            options.onChunk(content.slice(lastMessageCount));
            lastMessageCount = content.length;
          }

          // Check if complete (has stopReason)
          if (lastAssistant.stopReason) {
            return { content, sessionKey };
          }
        }
      } catch (err) {
        console.error('[OpenClaw] Poll error:', err);
      }
    }

    throw new Error('Agent timeout');
  }

  /**
   * Continue an existing session with a new message
   */
  async sendToSession(
    sessionKey: string,
    message: string,
    options: {
      timeoutSeconds?: number;
      onChunk?: (content: string) => void;
    } = {}
  ): Promise<{ content: string }> {
    const timeoutSeconds = options.timeoutSeconds || 300;

    // Send message to existing session
    const result = await this.invoke('sessions_send', {
      sessionKey,
      message,
      timeoutSeconds
    });

    if (result.status === 'error') {
      throw new Error(result.error || 'Failed to send message');
    }

    // Poll for response
    const startTime = Date.now();
    const pollIntervalMs = 500;
    let lastMessageCount = 0;

    while (Date.now() - startTime < timeoutSeconds * 1000) {
      await sleep(pollIntervalMs);

      try {
        const history = await this.invoke('sessions_history', {
          sessionKey,
          limit: 10,
          includeTools: false
        });

        const messages = history.messages || [];
        const assistantMessages = messages.filter((m: any) => m.role === 'assistant');
        
        if (assistantMessages.length > 0) {
          const lastAssistant = assistantMessages[assistantMessages.length - 1];
          const content = extractTextContent(lastAssistant.content);
          
          if (options.onChunk && content.length > lastMessageCount) {
            options.onChunk(content.slice(lastMessageCount));
            lastMessageCount = content.length;
          }

          if (lastAssistant.stopReason) {
            return { content };
          }
        }
      } catch (err) {
        console.error('[OpenClaw] Poll error:', err);
      }
    }

    throw new Error('Agent timeout');
  }

  async listSessions(limit = 20): Promise<any[]> {
    const result = await this.invoke('sessions_list', { limit });
    return result.sessions || [];
  }

  async getSessionHistory(sessionKey: string, limit = 20): Promise<any[]> {
    const result = await this.invoke('sessions_history', { sessionKey, limit });
    return result.messages || [];
  }

  isConnected(): boolean {
    return true; // HTTP doesn't maintain connection state
  }

  close() {
    // No-op for HTTP client
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function extractTextContent(content: any): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .filter((c: any) => c.type === 'text')
      .map((c: any) => c.text)
      .join('');
  }
  return '';
}
