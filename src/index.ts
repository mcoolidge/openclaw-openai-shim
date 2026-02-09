import { OpenClawClient } from './openclaw-client';
import { createServer, ShimConfig } from './server';

// Load config from environment
const config: ShimConfig = {
  port: parseInt(process.env.SHIM_PORT || '8080', 10),
  apiKey: process.env.SHIM_API_KEY,
  openclawGatewayUrl: process.env.OPENCLAW_GATEWAY_URL || 'http://localhost:18789',
  openclawPassword: process.env.OPENCLAW_GATEWAY_PASSWORD,
  openclawToken: process.env.OPENCLAW_GATEWAY_TOKEN,
  defaultAgent: process.env.SHIM_DEFAULT_AGENT || 'main'
};

async function main() {
  console.log('='.repeat(50));
  console.log('OpenClaw OpenAI-Compatible Shim');
  console.log('='.repeat(50));
  console.log(`Gateway URL: ${config.openclawGatewayUrl}`);
  console.log(`Default Agent: ${config.defaultAgent}`);
  console.log(`API Key: ${config.apiKey ? '***configured***' : 'none (open access)'}`);
  console.log('='.repeat(50));

  // Create OpenClaw HTTP client
  const openclawClient = new OpenClawClient({
    gatewayUrl: config.openclawGatewayUrl,
    password: config.openclawPassword,
    token: config.openclawToken
  });

  // Verify connectivity
  const healthy = await openclawClient.healthCheck();
  if (!healthy) {
    console.error('[Main] Cannot connect to OpenClaw gateway');
    console.error('[Main] Make sure the gateway is running and credentials are correct');
    process.exit(1);
  }
  console.log('[Main] Connected to OpenClaw gateway');

  // Create and start Express server
  const app = createServer(config, openclawClient);
  
  app.listen(config.port, () => {
    console.log('');
    console.log(`🚀 Shim listening on http://localhost:${config.port}`);
    console.log('');
    console.log('Endpoints:');
    console.log(`  GET  /health              - Health check`);
    console.log(`  GET  /v1/models           - List available models (agents)`);
    console.log(`  POST /v1/chat/completions - Chat completions`);
    console.log('');
    console.log('Test with:');
    console.log(`  curl http://localhost:${config.port}/v1/models`);
    console.log('');
  });

  // Graceful shutdown
  process.on('SIGINT', () => {
    console.log('\n[Main] Shutting down...');
    process.exit(0);
  });

  process.on('SIGTERM', () => {
    console.log('\n[Main] Shutting down...');
    process.exit(0);
  });
}

main().catch(err => {
  console.error('[Main] Fatal error:', err);
  process.exit(1);
});
