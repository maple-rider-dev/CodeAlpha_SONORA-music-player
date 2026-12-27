import { artImg, artUrl, placeholder } from '../artwork.js';
import { engine } from '../audio-engine.js';
import {
  albumCard, emptyState, href, importButton, registerList, section, shelf, songCard, songTile, trackList,
} from '../components.js';
import { DEMO_TRACKS } from '../demo.js';
import { library } from '../library.js';
import { prefs } from '../storage.js';
import { $, esc, formatDuration, hash53, icon, seededRandom, shuffled } from '../utils.js';

function greeting() {
  const hour = new Date().getHours();
  const time = hour < 5 ? 'Still up' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const name = prefs.get('displayName').trim();
  return name ? `${time}, ${name}` : time;
}

function hero() {
  const track = engine.track ?? library.recentlyPlayed(1)[0];
  if (!track) {
    const covers = [...new Set(DEMO_TRACKS.map((t) => t.artId))].map((artId) => artImg({ artId, artSeed: artId }));
    return `<section class="hero">
      <img class="hero__backdrop art" src="assets/images/covers/totality-sm.webp" alt="">
      <div>
        <p class="hero__label">${esc(greeting())}</p>
        <h1>Your music. Your space. Your experience.</h1>
        <p class="hero__meta">Bring in songs from your device and they stay here, in this browser. ${library.hasDemo() ? 'Four short demo albums are ready to play until then.' : ''}</p>
        <div class="hero__actions">${importButton()}${library.hasDemo() ? `<button class="btn btn--ghost" type="button" data-action="play-demo">${icon('play')}Play the demo</button>` : ''}</div>
      </div>
      <div class="sleeves" aria-hidden="true">${covers.join('')}</div>
    </section>`;
  }
  return `<section class="hero" data-hero="${esc(track.id)}">
    <img class="hero__backdrop art" id="hero-backdrop" alt="">
    <div>
      <p class="hero__label">${esc(greeting())}. <span data-hero-state></span></p>
      <h1>${esc(track.title)}</h1>
      <p class="hero__meta"><a href="${href.artist(track.artistKey)}">${esc(track.artist)}</a>, from <a href="${href.album(track.albumKey)}">${esc(track.album)}</a></p>
      <div class="hero__actions">
        <button class="btn btn--primary" type="button" data-action="resume" data-track-id="${esc(track.id)}">${icon('play')}<span>Play</span></button>
        <a class="btn btn--ghost" href="${href.album(track.albumKey)}">Open album</a>
      </div>
    </div>
    <div>${artImg(track, { size: 'full', className: 'hero__cover' })}</div>
  </section>`;
}

function stats() {
  const { songs, albums, artists, duration, listened } = library.stats();
  const items = [['Songs', songs.toLocaleString()], ['Albums', albums.toLocaleString()], ['Artists', artists.toLocaleString()], ['Total length', formatDuration(duration)], ['Time listened', formatDuration(listened)]];
  return `<dl class="stats" aria-label="Library statistics">${items.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
}

/** Unplayed songs first, reshuffled once a day so the shelf feels fresh but does not jump around. */
function recommendations() {
  const day = Math.floor(Date.now() / 864e5);
  const available = library.all().filter((t) => t.available);
  const unplayed = available.filter((t) => !t.playCount);
  const pool = unplayed.length >= 4 ? unplayed : available;
  return {
    tracks: shuffled(pool, seededRandom(hash53(`home${day}`))).slice(0, 12),
    note: pool === unplayed ? 'Songs in your library you have not played yet' : 'A daily pick from your own library',
  };
}

export default {
  title: () => 'Home',
  render() {
    if (!library.size) {
      return hero() + section('Your library is empty', emptyState({
        inline: true, iconName: 'music', title: 'Nothing here yet', message: 'Import a few songs, or bring back the demo albums to look around.',
        actions: `${importButton()}<button class="btn btn--ghost" type="button" data-action="install-demo">Restore demo albums</button>`,
      }));
    }
    const recent = library.recentlyPlayed(6);
    const favorites = library.favorites();
    const added = library.recentlyAdded(5);
    const albums = [...library.albums()].sort((a, b) => b.plays - a.plays || Number(a.demo) - Number(b.demo) || b.addedAt - a.addedAt).slice(0, 12);
    const picks = recommendations();

    return [
      hero(),
      stats(),
      recent.length ? section('Recently played', `<div class="tiles">${recent.map((t) => songTile(t, registerList('home-recent', recent, { key: 'recent', label: 'Recently played', href: '#/recent' }))).join('')}</div>`, { url: '#/recent' }) : '',
      section('Featured albums', shelf(albums.map(albumCard)), { url: '#/albums' }),
      `<div class="columns section">${[
        section('Favorite songs', favorites.length
          ? trackList(favorites.slice(0, 5), { key: 'home-favorites', compact: true, source: { key: 'favorites', label: 'Favorites', href: '#/favorites' } })
          : emptyState({ inline: true, iconName: 'heart', title: 'No favorites yet', message: 'Press the heart on any song to keep it here.' }), favorites.length ? { url: '#/favorites' } : {}),
        section('Recently added', trackList(added, { key: 'home-added', compact: true, source: { key: 'mix:recently-added', label: 'Recently added', href: href.mix('recently-added') } }), { url: href.mix('recently-added') }),
      ].join('')}</div>`,
      section('Worth a listen', shelf(picks.tracks.map((t) => songCard(t, registerList('home-picks', picks.tracks, { label: 'Worth a listen', href: '#/home' })))), { note: picks.note }),
    ].join('');
  },
  async mounted(view) {
    const backdrop = $('#hero-backdrop', view);
    const track = library.get($('[data-hero]', view)?.dataset.hero);
    if (backdrop && track) backdrop.src = (track.artId && await artUrl(track.artId)) || placeholder(track.artSeed).url;
  },
};

