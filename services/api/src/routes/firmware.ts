import { Hono } from 'hono';
import type { AppEnv } from '../env';

export const firmware = new Hono<AppEnv>();

/** List firmware builds for a board, straight from R2 (keys like "FfocwsB-1/0.1.0/firmware.bin"). */
firmware.get('/:board', async (c) => {
  const board = c.req.param('board');
  const listed = await c.env.FIRMWARE.list({ prefix: `${board}/` });
  return c.json({
    board,
    files: listed.objects.map((o) => ({ key: o.key, size: o.size, uploaded: o.uploaded })),
  });
});

// TODO: GET /:board/:version streams the .bin for admin flashing (later OTA), gated by Access or a signed URL.
