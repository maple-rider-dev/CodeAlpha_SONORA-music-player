import { artImg, artUrl, placeholder } from '../artwork.js';
import { albumCard, emptyState, href, importButton, mixCard, mosaic, pageHead, playSourceButton, registerList, section, shelf, songCard, trackList } from '../components.js';
import { library } from '../library.js';
import { coversOf, demoMixes, genres, getMix, ruleMixes } from '../mixes.js';
import { $, esc, formatDuration, icon, plural } from '../utils.js';

/** One album per day, chosen by date. Imported music always wins over the demo albums. */
function albumOfTheDay() {
  const albums = library.albums();
  const own = albums.filter((a) => !a.demo && a.tracks.some((t) => t.available));
  const pool = own.length ? own : albums;
  return pool[Math.floor(Date.now() / 864e5) % pool.length];
}

const exploreCard = (url, iconName, title, meta) => `<a class="explore__card" href="${url}">${icon(iconName)}<strong>${esc(title)}</strong><span>${esc(meta)}</span></a>`;

export const discover = {
  title: () => 'Discover',
  render() {
    if (!library.size) {
      return pageHead('Discover', 'Rediscover what you already own.') + emptyState({
        iconName: 'compass', title: 'Nothing to explore yet', message: 'Discover works from the music in your library. Import some songs, or restore the demo albums.',
        actions: `${importButton()}<button class="btn btn--ghost" type="button" data-action="install-demo">Restore demo albums</button>`,
      });
    }
    const featured = albumOfTheDay();
    const popular = library.albums().filter((a) => a.plays).sort((a, b) => b.plays - a.plays).slice(0, 12);
    const added = library.recentlyAdded(12);
    const tags = genres().slice(0, 8);
    const demos = demoMixes();
    return [
      pageHead('Discover', 'New ways into the music you already own. Everything here comes from this library.'),
      `<section class="hero" data-featured="${esc(featured.key)}">
        <img class="hero__backdrop art" id="featured-backdrop" alt="">
        <div>
          <p class="hero__label">Album of the day${featured.demo ? ', from the demo collection' : ', from your library'}</p>
          <h2>${esc(featured.title)}</h2>
          <p class="hero__meta">${esc(featured.artist)}. ${plural(featured.tracks.length, 'song')}, ${formatDuration(featured.duration)}.</p>
          <div class="hero__actions"><button class="btn btn--primary" type="button" data-action="play-source" data-source-only="album:${esc(featured.key)}">${icon('play')}Play album</button><a class="btn btn--ghost" href="${href.album(featured.key)}">View songs</a></div>
        </div>
        <div>${artImg(featured, { size: 'full', className: 'hero__cover' })}</div>
      </section>`,
      section('Explore', `<div class="explore">${ruleMixes().map((mix) => exploreCard(href.mix(mix.id), mix.icon, mix.title, plural(mix.count, 'song'))).join('')}${
        tags.map((genre) => exploreCard(href.mix(`genre-${genre.key}`), 'tag', genre.name, `${plural(genre.tracks.length, 'song')} in this genre`)).join('')}</div>`),
      popular.length ? section('Popular albums', shelf(popular.map(albumCard)), { note: 'Ranked by your own play counts' }) : '',
      demos.length ? section('Sample playlists', shelf(demos.map(mixCard)), { note: 'Demo content, put together by hand from the demo albums' }) : '',
      section('Recently added', shelf(added.map((t) => songCard(t, registerList('discover-added', added, { key: 'mix:recently-added', label: 'Recently added', href: href.mix('recently-added') })))), { url: href.mix('recently-added') }),
    ].join('');
  },
  async mounted(view) {
    const album = library.album($('[data-featured]', view)?.dataset.featured);
    if (album) $('#featured-backdrop', view).src = (album.artId && await artUrl(album.artId)) || placeholder(album.artSeed).url;
  },
};

export const mixPage = {
  title: ([id]) => getMix(id)?.title ?? 'Not found',
  render([id]) {
    const mix = getMix(id);
    if (!mix || !mix.tracks.length) {
      return emptyState({ iconName: 'compass', title: 'Nothing in this mix right now', message: 'It fills up on its own as your library grows.', actions: '<a class="btn btn--ghost" href="#/discover">Back to Discover</a>' });
    }
    return `<header class="detail"><div class="detail__cover">${mosaic(coversOf(mix.tracks))}</div><div class="detail__text">
        <p class="detail__kind">${esc(mix.kind)}</p><h1>${esc(mix.title)}</h1>
        <p class="detail__description">${esc(mix.description)}</p>
        <p class="detail__meta">${plural(mix.tracks.length, 'song')}, ${formatDuration(mix.tracks.reduce((sum, t) => sum + t.duration, 0))}</p></div></header>
      <div class="actions">${playSourceButton(`mix:${id}`, mix.title, 'play-btn--lg')}
        <button class="btn btn--ghost" type="button" data-action="shuffle-source" data-source-only="mix:${esc(id)}">${icon('shuffle')}Shuffle</button>
        <button class="btn btn--ghost" type="button" data-action="save-mix" data-id="${esc(id)}">${icon('list-plus')}Save as playlist</button></div>
      ${trackList(mix.tracks, { key: 'mix', source: { key: `mix:${id}`, label: mix.title, href: href.mix(id) } })}`;
  },
};
