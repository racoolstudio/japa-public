// Docker's health check (Dockerfile): exit 0 when the game in this container answers its own home page, 1 when not.
import { get } from 'node:http';

get({ host: 'localhost', port: process.env.PORT ?? 3000, path: '/' }, (res) => process.exit(res.statusCode === 200 ? 0 : 1)).on('error', () => process.exit(1));
