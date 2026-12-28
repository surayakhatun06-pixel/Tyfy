// Noticeboard for the scraper's current tunnel link. The PC posts it, the website reads it.
import { getStore } from '@netlify/blobs';
import { createHash } from 'node:crypto';

const KEY_HASH = '671da3c72575499d5a0318e4a675b0e908788ca3353e56996b09c6ff3569005d';

export default async (req: Request) => {
  const store = getStore({ name: 'scraper', consistency: 'strong' });
  if (req.method === 'POST') {
    const key = req.headers.get('x-link-key') || '';
    if (createHash('sha256').update(key).digest('hex') !== KEY_HASH) return new Response('Wrong key', { status: 401 });
    const url = (await req.text()).trim();
    if (!/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(url)) return new Response('Bad link', { status: 400 });
    await store.set('url', url);
  }
  const url = (await store.get('url')) || '';
  return Response.json({ url }, { headers: { 'cache-control': 'no-store' } });
};

export const config = { path: '/scraper-link' };
