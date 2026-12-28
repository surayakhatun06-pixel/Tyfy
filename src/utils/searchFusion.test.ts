import test from 'node:test';
import assert from 'node:assert/strict';
import { fuseSearch } from './searchFusion';
import type { Track } from '../types/music';

const t = (title: string, channel: string, extra: Partial<Track> = {}) =>
  ({ id: title + channel, title, channel, thumb: '', cover: '', duration: 200, ...extra }) as Track;

const real = t('Espresso', 'Sabrina Carpenter');
const lists = [
  { weight: 3, catalog: true, tracks: [real, t('Please Please Please', 'Sabrina Carpenter')] },
  { weight: 2, catalog: true, tracks: [t('Espresso (Karaoke Version)', 'Sing King'), real] },
  { weight: 0.6, tracks: [t('Sabrina Carpenter - Espresso (Official Video)', 'Sabrina Carpenter', { yt: 'abc', viewCount: 9e8 })] },
];

test('original song is first, merged with its playable video', () => {
  const [top] = fuseSearch('espresso', lists);
  assert.equal(top.title, 'Espresso');
  assert.equal(top.yt, 'abc');
});

test('copies are merged and karaoke sinks', () => {
  const out = fuseSearch('espresso', lists);
  assert.equal(out.length, 3);
  assert.match(out[out.length - 1].title, /Karaoke|Please/);
});

test('a typo still finds the song', () => {
  assert.equal(fuseSearch('expresso', lists)[0].title, 'Espresso');
});

test('asking for karaoke keeps it on top', () => {
  assert.match(fuseSearch('espresso karaoke', lists)[0].title, /Karaoke/);
});

test('a famous song beats an unknown one with the same name', () => {
  const [top] = fuseSearch('attention', [
    { weight: 3, catalog: true, tracks: [t('Attention', 'Coral Reef'), t('Attention', 'Charlie Puth', { viewCount: 1.5e9 })] },
    { weight: 2, catalog: true, tracks: [t('Attention', 'Coral Reef', { popularity: 90_000 }), t('Attention', 'Charlie Puth', { popularity: 850_000 })] },
  ]);
  assert.equal(top.channel, 'Charlie Puth');
});
