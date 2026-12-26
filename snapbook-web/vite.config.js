import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const healthCheckPlugin = () => ({
  name: 'snapbook-health-check',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const urlPath = (req.url || '').split('?')[0];
      if (urlPath === '/health' || urlPath === '/api/health') {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(
          JSON.stringify({
            status: 'ok',
            service: 'snapbook-web',
            mode: 'dev',
            uptimeSeconds: Math.floor(process.uptime()),
            timestamp: new Date().toISOString()
          })
        );
        return;
      }
      next();
    });
  }
});

export default defineConfig({
  plugins: [react(), healthCheckPlugin()],
  server: {
    port: 5173,
    open: false,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true
      }
    }
  }
});
