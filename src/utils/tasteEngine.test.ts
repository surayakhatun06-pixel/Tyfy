import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeTaste,
  buildPersonalizedMixes,
  canonicalTrackKey,
  cleanArtistName,
  cleanTrackTitle,
  extractYoutubeId,
  formatDuration,
  isCompilationAlbum,
  isPhonkOrFunkNoise,
  parseLrc,
  parseViewCountText,
  parseYoutubeInput,
  pickBestLyricsCandidate,
  rankSearchResults,
  splitAndCleanYoutubeTitle,
  upgradeImageQuality,
} from './tasteEngine';
import type { HistoryEntry, Track } from '../types/music';

test('cleanArtistName strips Topic and VEVO suffixes', () => {
  assert.equal(cleanArtistName('The Weeknd - Topic'), 'The Weeknd');
  assert.equal(cleanArtistName('ColdplayVEVO'), 'Coldplay');
  assert.equal(cleanArtistName('Daft Punk Official'), 'Daft Punk');
});

test('cleanTrackTitle strips Official Video/Audio/Lyrics tags', () => {
  assert.equal(cleanTrackTitle('Sweater Weather (Official Video)'), 'Sweater Weather');
  assert.equal(cleanTrackTitle('addiction [Official Audio]'), 'addiction');
  assert.equal(cleanTrackTitle('Starboy (Official Music Video) | Lyrics'), 'Starboy');
  assert.equal(
    cleanTrackTitle('Ariana Grande – bye (Altare Remix) (Slowed + Reverb) 🎧 | Cinematic Edit Audio ✨ #song #audio #edits'),
    'Ariana Grande – bye (Altare Remix) (Slowed + Reverb)'
  );
});

test('extractYoutubeId handles raw IDs, URLs, and Deezer IDs', () => {
  assert.equal(extractYoutubeId({ id: 'fHI8X4OXluQ' }), 'fHI8X4OXluQ');
  assert.equal(extractYoutubeId({ id: 'd12345', yt: 'kJQP7kiw5Fk' }), 'kJQP7kiw5Fk');
  assert.equal(
    extractYoutubeId({ id: 'd99', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }),
    'dQw4w9WgXcQ'
  );
  assert.equal(extractYoutubeId({ id: 'd123456' }), null);
});

test('parseYoutubeInput extracts IDs from watch, share, music, and shorts URLs', () => {
  assert.equal(parseYoutubeInput('https://www.youtube.com/watch?v=4NRXx6U8ABQ&t=12s'), '4NRXx6U8ABQ');
  assert.equal(parseYoutubeInput('https://youtu.be/fHI8X4OXluQ?si=xyz'), 'fHI8X4OXluQ');
  assert.equal(parseYoutubeInput('https://music.youtube.com/watch?v=kJQP7kiw5Fk'), 'kJQP7kiw5Fk');
  assert.equal(parseYoutubeInput('https://www.youtube.com/shorts/aqz-KE-bpKQ'), 'aqz-KE-bpKQ');
  assert.equal(parseYoutubeInput('Blinding Lights'), null);
});

test('analyzeTaste boosts liked & completed artists and penalizes early skips', () => {
  const now = 1_700_000_000_000;
  const history: HistoryEntry[] = [
    {
      id: 't1',
      title: 'Blinding Lights',
      channel: 'The Weeknd',
      thumb: '',
      cover: '',
      duration: 200,
      playedAt: now - 3600_000,
      playCount: 4,
      completionRate: 0.95,
    },
    {
      id: 't2',
      title: 'Skipped Song',
      channel: 'Random Artist',
      thumb: '',
      cover: '',
      duration: 200,
      playedAt: now - 1800_000,
      playCount: 1,
      completionRate: 0.05,
      skippedEarly: true,
    },
  ];
  const liked: Track[] = [
    { id: 't3', title: 'Starboy', channel: 'The Weeknd', thumb: '', cover: '', duration: 230 },
  ];

  const profile = analyzeTaste(history, liked, [], [], {}, now, 21);
  assert.equal(profile.isColdStart, false);
  assert.equal(profile.topArtists[0].name, 'The Weeknd');
  assert.equal(profile.timeContext, 'evening');
  assert.equal(profile.topArtists.some((a) => a.name === 'Random Artist'), false);
});

test('rankSearchResults prioritizes exact & official matches over talks and spam', () => {
  const tracks: Track[] = [
    {
      id: 'ted1',
      title: 'What causes addiction, and why is it so hard to treat?',
      channel: 'TED-Ed',
      thumb: '',
      cover: '',
      duration: 343,
      source: 'youtube',
    },
    {
      id: 'ae1',
      title: 'Intervention: HEAVY Alcoholism',
      channel: 'A&E',
      thumb: '',
      cover: '',
      duration: 742,
      source: 'youtube',
    },
    {
      id: 'song1',
      title: 'addiction',
      channel: 'LONOWN, Asenssia',
      thumb: '',
      cover: '',
      duration: 209,
      source: 'deezer',
    },
    {
      id: 'spam1',
      title: 'addiction 10 Hours Loop',
      channel: 'Loop Channel',
      thumb: '',
      cover: '',
      duration: 36000,
      source: 'youtube',
    },
  ];
  const ranked = rankSearchResults('addiction', tracks);
  assert.equal(ranked[0].id, 'song1');
  assert.equal(ranked[ranked.length - 1].id, 'ae1');
  assert.ok(ranked.findIndex((t) => t.id === 'ted1') > ranked.findIndex((t) => t.id === 'song1'));
});

test('buildPersonalizedMixes creates curated mixes from taste pool', () => {
  const now = Date.now();
  const pool: Track[] = [
    { id: 'a1', title: 'Midnight City', channel: 'M83', thumb: 'x', cover: 'x', duration: 240 },
    { id: 'a2', title: 'Acoustic Rain', channel: 'Bon Iver', thumb: 'y', cover: 'y', duration: 210 },
    { id: 'a3', title: 'Instant Crush', channel: 'Daft Punk', thumb: 'z', cover: 'z', duration: 330 },
    { id: 'a4', title: 'Piano Focus', channel: 'Nils Frahm', thumb: 'w', cover: 'w', duration: 290 },
  ];
  const history: HistoryEntry[] = [
    { ...pool[0], playedAt: now, playCount: 3, completionRate: 0.9 },
  ];
  const profile = analyzeTaste(history, [pool[2]], [], [], {}, now, 10);
  const mixes = buildPersonalizedMixes(profile, pool, history, [pool[2]]);
  assert.ok(mixes.length >= 3);
  assert.ok(mixes[0].tracks.length > 0);
});

import { parseScraperUrlList } from './scraperBridge';

test('parseLrc parses synced timestamps in order with offset and multi-timestamps', () => {
  const lines = parseLrc('[offset:500]\n[00:25.50][00:40.00]Repeated line\n[00:10.00]First line\n[invalid] ignore');
  assert.equal(lines.length, 3);
  assert.equal(lines[0].text, 'First line');
  assert.equal(lines[0].time, 9.5);
  assert.equal(lines[1].text, 'Repeated line');
  assert.equal(lines[1].time, 25);
  assert.equal(lines[2].text, 'Repeated line');
  assert.equal(lines[2].time, 39.5);
});

test('parseScraperUrlList parses dual comma-separated URLs and normalizes 0.0.0.0', () => {
  const urls = parseScraperUrlList('http://0.0.0.0:8000/, http://127.0.0.1:8080/ , http://localhost:8000');
  assert.deepEqual(urls, ['http://localhost:8000', 'http://127.0.0.1:8080']);
});

test('formatDuration formats mm:ss and hh:mm:ss cleanly', () => {
  assert.equal(formatDuration(0), '0:00');
  assert.equal(formatDuration(125), '2:05');
  assert.equal(formatDuration(3665), '1:01:05');
});

test('upgradeImageQuality upscales small Deezer, YTM, iTunes, and YouTube thumbnails', () => {
  assert.equal(
    upgradeImageQuality('https://e-cdns-images.dzcdn.net/images/cover/abc/250x250-000000-80-0-0.jpg'),
    'https://e-cdns-images.dzcdn.net/images/cover/abc/1000x1000-000000-80-0-0.jpg'
  );
  assert.equal(
    upgradeImageQuality('https://lh3.googleusercontent.com/xyz=w300-h300-l90-rj'),
    'https://lh3.googleusercontent.com/xyz=w1000-h1000-l90-rj'
  );
  assert.equal(
    upgradeImageQuality('https://is1-ssl.mzstatic.com/image/thumb/a/300x300bb.jpg'),
    'https://is1-ssl.mzstatic.com/image/thumb/a/1000x1000bb.jpg'
  );
  assert.equal(
    upgradeImageQuality('https://i.ytimg.com/vi/abc12345678/mqdefault.jpg'),
    'https://i.ytimg.com/vi/abc12345678/sddefault.jpg'
  );
});

test('parseViewCountText parses YouTube formatted and compact view counts accurately', () => {
  assert.equal(parseViewCountText('119,984,623 views'), 119984623);
  assert.equal(parseViewCountText('119M views'), 119000000);
  assert.equal(parseViewCountText('4.2K'), 4200);
  assert.equal(parseViewCountText('1.3B views'), 1300000000);
  assert.equal(parseViewCountText(''), undefined);
});

test('rankSearchResults boosts higher-popularity exact matches', () => {
  const tracks: Track[] = [
    { id: 'd1', title: 'Addiction', channel: 'Obscure Band', thumb: '', cover: '', duration: 200, source: 'deezer', popularity: 100 },
    { id: 'd2', title: 'Addiction', channel: 'Major Artist', thumb: '', cover: '', duration: 209, source: 'deezer', popularity: 850000 },
  ];
  const ranked = rankSearchResults('addiction', tracks);
  assert.equal(ranked[0].id, 'd2');
});

import {
  computeTasteMatch,
  formatViewCount,
  interleaveQueue,
  normalizeReleaseDate,
  parseIsoDuration,
  sortTracks,
} from './tasteEngine';

test('normalizeReleaseDate safely parses YYYY, YYYY-MM, YYYY-MM-DD, and invalid input', () => {
  assert.equal(normalizeReleaseDate('2024').year, 2024);
  assert.equal(normalizeReleaseDate('2024').label, '2024');
  assert.equal(normalizeReleaseDate('2024-05').label, '2024-05');
  assert.equal(normalizeReleaseDate('2024-05-12').label, '2024-05-12');
  assert.equal(normalizeReleaseDate('invalid-date').timestamp, 0);
  assert.equal(normalizeReleaseDate('').year, 0);
});

test('parseIsoDuration parses YouTube ISO-8601 durations accurately', () => {
  assert.equal(parseIsoDuration('PT3M33S'), 213);
  assert.equal(parseIsoDuration('PT1H2M5S'), 3725);
  assert.equal(parseIsoDuration('PT45S'), 45);
  assert.equal(parseIsoDuration('bad'), 0);
});

test('formatViewCount formats thousands, millions, and billions cleanly', () => {
  assert.equal(formatViewCount(0), '');
  assert.equal(formatViewCount(842), '842');
  assert.equal(formatViewCount(45200), '45K');
  assert.equal(formatViewCount(4_200_000), '4.2M');
  assert.equal(formatViewCount(1_300_000_000), '1.3B');
});

test('rankSearchResults puts Ravyn Lenae Love Me Not above obscure exact-title tracks', () => {
  const tracks: Track[] = [
    {
      id: 'obs',
      title: 'Love Me Not',
      channel: 'Unknown Bedroom Act',
      thumb: '',
      cover: '',
      duration: 185,
      source: 'deezer',
      popularity: 1200,
    },
    {
      id: 'ravyn',
      title: 'Love Me Not',
      channel: 'Ravyn Lenae',
      thumb: '',
      cover: '',
      duration: 213,
      source: 'deezer',
      popularity: 940000,
      spotifyPopularity: 91,
      viewCount: 68_000_000,
    },
  ];
  const ranked = rankSearchResults('love me not', tracks);
  assert.equal(ranked[0].id, 'ravyn');
  assert.ok((ranked[0].accuracyScore ?? 0) > (ranked[1].accuracyScore ?? 0));
});

test('sortTracks sorts by views, newest, oldest, and popularity without NaN crashes', () => {
  const items: Track[] = [
    { id: 'a', title: 'A', channel: 'X', thumb: '', cover: '', duration: 100, viewCount: 500, releaseDate: '2019-01-01', releaseTimestamp: Date.UTC(2019, 0, 1), spotifyPopularity: 40 },
    { id: 'b', title: 'B', channel: 'Y', thumb: '', cover: '', duration: 100, viewCount: 5_000_000, releaseDate: '2024-06-01', releaseTimestamp: Date.UTC(2024, 5, 1), spotifyPopularity: 92 },
    { id: 'c', title: 'C', channel: 'Z', thumb: '', cover: '', duration: 100, viewCount: 100_000, releaseDate: '', releaseTimestamp: 0, spotifyPopularity: 65 },
  ];
  assert.equal(sortTracks(items, 'views')[0].id, 'b');
  assert.equal(sortTracks(items, 'newest')[0].id, 'b');
  assert.equal(sortTracks(items, 'oldest')[0].id, 'a');
  assert.equal(sortTracks(items, 'popularity')[0].id, 'b');
});

test('interleaveQueue prevents back-to-back repeats of the same artist when alternatives exist', () => {
  const raw: Track[] = [
    { id: '1', title: 'S1', channel: 'Alpha', thumb: '', cover: '', duration: 120 },
    { id: '2', title: 'S2', channel: 'Alpha', thumb: '', cover: '', duration: 120 },
    { id: '3', title: 'S3', channel: 'Beta', thumb: '', cover: '', duration: 120 },
    { id: '4', title: 'S4', channel: 'Gamma', thumb: '', cover: '', duration: 120 },
  ];
  const out = interleaveQueue(raw, 10);
  assert.equal(out.length, 4);
  for (let i = 1; i < out.length; i++) {
    assert.notEqual(out[i].channel, out[i - 1].channel);
  }
});

test('computeTasteMatch returns bounded score and reason string', () => {
  const profile = analyzeTaste([], [], [], [], {});
  const res = computeTasteMatch(
    { id: 'p1', title: 'METAMORPHOSIS (Drift Phonk)', channel: 'INTERWORLD', thumb: '', cover: '', duration: 143, popularity: 800000 },
    profile
  );
  assert.ok(res.score >= 0 && res.score <= 99);
  assert.ok(typeof res.reason === 'string' && res.reason.length > 0);
});

test('rankSearchResults ranks Ravyn Lenae 120M ahead of Emei 3.4M even when Emei is listed first', () => {
  const tracks: Track[] = [
    {
      id: 'emei',
      title: 'Love Me Not',
      channel: 'Emei',
      thumb: '',
      cover: '',
      duration: 141,
      source: 'deezer',
      popularity: 620_000,
      viewCount: 3_400_000,
    },
    {
      id: 'ravyn',
      title: 'Love Me Not',
      channel: 'Ravyn Lenae',
      thumb: '',
      cover: '',
      duration: 213,
      source: 'deezer',
      popularity: 850_000,
      viewCount: 120_000_000,
    },
  ];
  const ranked = rankSearchResults('love me not', tracks);
  assert.equal(ranked[0].id, 'ravyn');
});

test('rankSearchResults ranks viral 19M live performance ahead of obscure Deezer track without views', () => {
  const tracks: Track[] = [
    {
      id: 'obscure-deezer',
      title: 'Love Me Not',
      channel: 'Unknown Artist',
      thumb: '',
      cover: '',
      duration: 190,
      source: 'deezer',
      popularity: 200_000,
    },
    {
      id: 'olivia-live',
      title: 'Olivia Dean - Love Me Not in the Live Lounge',
      channel: 'BBCRadio1VEVO',
      thumb: '',
      cover: '',
      duration: 198,
      source: 'youtube',
      viewCount: 19_000_000,
    },
  ];
  const ranked = rankSearchResults('love me not', tracks);
  assert.equal(ranked[0].id, 'olivia-live');
});

test('cold-start analyzeTaste contains no hardcoded phonk or funk weights or moods', () => {
  const profile = analyzeTaste([], [], [], [], {});
  assert.equal(profile.isColdStart, true);
  assert.equal(profile.tagWeights['phonk'], undefined);
  assert.equal(profile.tagWeights['funk'], undefined);
  assert.equal(profile.tagWeights['brazilian funk'], undefined);
  assert.equal(profile.tagWeights['drift phonk'], undefined);
  const moodsLower = profile.dominantMoods.map((m) => m.toLowerCase());
  assert.equal(moodsLower.includes('phonk'), false);
  assert.equal(moodsLower.includes('funk'), false);
});

test('splitAndCleanYoutubeTitle removes duplicate artist prefixes and swaps backwards pairs', () => {
  assert.deepEqual(
    splitAndCleanYoutubeTitle('Billie Eilish – BIRDS OF A FEATHER', 'Billie Eilish'),
    { title: 'BIRDS OF A FEATHER', artist: 'Billie Eilish' }
  );
  assert.deepEqual(
    splitAndCleanYoutubeTitle('Love Me Not - Ravyn Lenae', 'Ravyn Lenae'),
    { title: 'Love Me Not', artist: 'Ravyn Lenae' }
  );
  assert.deepEqual(
    splitAndCleanYoutubeTitle('Olivia Dean - Love Me Not in the Live Lounge', 'BBCRadio1VEVO'),
    { title: 'Love Me Not in the Live Lounge', artist: 'Olivia Dean' }
  );
});

test('isCompilationAlbum rejects compilation spam while keeping real studio albums', () => {
  assert.equal(isCompilationAlbum('Summer R&B'), true);
  assert.equal(isCompilationAlbum('Pop Internacional'), true);
  assert.equal(isCompilationAlbum('Hits 2026'), true);
  assert.equal(isCompilationAlbum("Bird's Eye"), false);
  assert.equal(isCompilationAlbum('HIT ME HARD AND SOFT'), false);
});

test('isPhonkOrFunkNoise flags phonk/brazilian funk noise and preserves normal artists', () => {
  assert.equal(isPhonkOrFunkNoise('High-Energy Phonk & Funk Picks'), true);
  assert.equal(isPhonkOrFunkNoise('Puxa Puxa (Brazilian Phonk)'), true);
  assert.equal(isPhonkOrFunkNoise('DJ OSSx'), true);
  assert.equal(isPhonkOrFunkNoise('Billie Eilish'), false);
  assert.equal(isPhonkOrFunkNoise('Ravyn Lenae'), false);
});

test('rankSearchResults deduplicates identical songs and keeps studio cover over compilation art', () => {
  assert.equal(
    canonicalTrackKey('Love Me Not (Official Music Video)', 'Ravyn Lenae'),
    canonicalTrackKey('Love Me Not (feat. Rex Orange County)', 'Ravyn Lenae')
  );
  const tracks: Track[] = [
    {
      id: 'comp',
      title: 'Love Me Not',
      channel: 'Ravyn Lenae',
      album: 'Summer R&B',
      thumb: 'https://example.com/summer-rnb.jpg',
      cover: 'https://example.com/summer-rnb.jpg',
      duration: 213,
      source: 'deezer',
      popularity: 300_000,
      viewCount: 120_000_000,
    },
    {
      id: 'studio',
      title: 'Love Me Not',
      channel: 'Ravyn Lenae',
      album: "Bird's Eye",
      thumb: 'https://example.com/birds-eye.jpg',
      cover: 'https://example.com/birds-eye.jpg',
      duration: 213,
      source: 'deezer',
      popularity: 510_000,
    },
  ];
  const ranked = rankSearchResults('love me not', tracks);
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].album, "Bird's Eye");
  assert.equal(ranked[0].cover, 'https://example.com/birds-eye.jpg');
  assert.equal(ranked[0].viewCount, 120_000_000);
});

test('pickBestLyricsCandidate picks matching studio synced lyrics and rejects wrong artists/variants', () => {
  const match = pickBestLyricsCandidate('Billie Eilish – BIRDS OF A FEATHER', 'Billie Eilish', 210, [
    {
      trackName: 'Birds of a Feather (Remix)',
      artistName: 'Billie Eilish',
      duration: 185,
      syncedLyrics: '[00:01.00]remix line',
    },
    {
      trackName: 'BIRDS OF A FEATHER',
      artistName: 'Billie Eilish',
      duration: 210,
      syncedLyrics: '[00:02.00]I want you to stay',
    },
    {
      trackName: 'Birds of a Feather',
      artistName: 'Random Karaoke Channel',
      duration: 210,
      plainLyrics: 'wrong upload',
    },
  ]);
  assert.equal(match?.syncedLyrics, '[00:02.00]I want you to stay');

  const wrong = pickBestLyricsCandidate('Completely Unique Song XYZ', 'Unknown Artist ABC', 200, [
    { trackName: 'Other Track', artistName: 'Other Artist', duration: 90, plainLyrics: 'nope' },
  ]);
  assert.equal(wrong, null);
});

