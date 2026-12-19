import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { createApiRouter } from './server/routes.ts';
import { RealtimeHub } from './server/socket.ts';

const PORT = Number(process.env.PORT || 3000);
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

function getAllowedOrigins(): string[] | false {
  const raw = process.env.CORS_ORIGINS?.trim();
  if (!raw) return false;
  const list = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length > 0 ? list : false;
}

async function bootstrap(): Promise<void> {
  const app = express();
  const allowedOrigins = getAllowedOrigins();

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  if (allowedOrigins) {
    app.use(
      cors({
        origin: (origin, callback) => {
          if (!origin || allowedOrigins.includes(origin)) {
            callback(null, true);
            return;
          }
          callback(null, false);
        },
        methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization', 'Range'],
      }),
    );
  }

  const httpServer = http.createServer(app);
  const io = new SocketIOServer(httpServer, {
    cors: allowedOrigins
      ? {
          origin: allowedOrigins,
          methods: ['GET', 'POST'],
        }
      : undefined,
    transports: ['websocket', 'polling'],
  });

  const hub = new RealtimeHub(io);
  app.use('/api', createApiRouter(hub));

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api/')) {
          next();
          return;
        }
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`HM Chat server running on http://0.0.0.0:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start HM Chat server:', err);
  process.exit(1);
});
