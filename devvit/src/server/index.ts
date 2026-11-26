import { serve } from '@hono/node-server';
import { createServer, getServerPort } from '@devvit/web/server';
import { app } from './app.js';

serve({ fetch: app.fetch, createServer, port: getServerPort() });
