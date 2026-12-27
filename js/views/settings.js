import { canPickFile } from '../file-export.js';
import { library } from '../library.js';
import { prefs, storage } from '../storage.js';
import { syncRange } from '../ui.js';
import { $, esc, formatBytes, icon, plural } from '../utils.js';
import { pageHead } from '../components.js';

const THEMES = [
  ['midnight', 'Midnight', '#0e0d13', '#1b1a24', '#a899ff', '#3a3748'],
  ['onyx', 'Onyx', '#000000', '#141417', '#a899ff', '#333338'],
  ['daylight', 'Daylight', '#f5f4f8', '#ffffff', '#5a43d8', '#cfcadd'],
];

const KEYS = [['Play or pause', 'Space'], ['Back 5 seconds', '\u2190'], ['Forward 5 seconds', '\u2192'], ['Volume up', '\u2191'], ['Volume down', '\u2193'], ['Next song', 'N'], ['Previous song', 'P'], ['Mute', 'M'], ['Favorite', 'F'], ['Search', '/']];

const row = (title, description, control, className = '') => `<div class="setting ${className}"><div><strong>${title}</strong>${description ? `<p>${description}</p>` : ''}</div>${control}</div>`;
const toggle = (key, label) => `<button class="switch" type="button" role="switch" data-action="toggle-pref" data-pref="${key}" aria-checked="${Boolean(prefs.get(key))}" aria-label="${label}"></button>`;

export const settingsPage = {
  title: () => 'Settings',
  render() {
    const theme = prefs.get('theme');
    return `<div class="settings">${pageHead('Settings', '')}
      <section><h2>Appearance</h2><div class="panel">
        <div class="setting setting--stack"><fieldset style="border:0;padding:0;min-width:0"><legend class="sr-only">Theme</legend><div class="themes">${THEMES.map(([id, name, bg, panel, accent, line]) => `<label class="theme" style="--p-bg:${bg};--p-panel:${panel};--p-accent:${accent};--p-line:${line}"><input type="radio" name="theme" value="${id}" data-change="theme" ${theme === id ? 'checked' : ''}><span class="theme__preview"><i></i></span><span>${name}</span></label>`).join('')}</div></fieldset></div>
        ${row('Your name', 'Used in the greeting on Home. Stays in this browser.', `<input class="input input--short" type="text" maxlength="40" value="${esc(prefs.get('displayName'))}" data-change="name" aria-label="Your name" autocomplete="off">`, 'setting--wrap')}
      </div></section>

      <section class="section"><h2>Playback</h2><div class="panel">
        ${row('Default volume', 'The volume SONORA starts with.', '<input class="range" type="range" min="0" max="100" data-change="default-volume" id="default-volume" aria-label="Default volume">')}
        ${row('Autoplay', 'Continue with the next song when one ends.', toggle('autoplay', 'Autoplay'))}
        ${row('Shuffle', 'Play lists in random order.', toggle('shuffle', 'Shuffle'))}
        ${row('Audio visualizer', 'Show a live spectrum on the Now Playing screen.', toggle('visualizer', 'Audio visualizer'))}
      </div></section>

      <section class="section"><h2>Library and storage</h2><div class="panel">
        <div class="setting setting--stack"><div><strong>Storage</strong><p id="storage-text">Checking storage</p></div><div class="progress" aria-hidden="true"><i id="storage-bar" style="width:0"></i></div><p id="storage-note" class="note" style="margin:0"></p></div>
        ${row('Back up library', 'Saves song details, favorites, play counts and playlists as JSON. Audio files are not included.', `<div class="setting__controls"><button class="btn btn--ghost btn--sm" type="button" data-action="export-library">${icon('download')}Export</button><button class="btn btn--ghost btn--sm" type="button" data-action="import-data">${icon('upload')}Import</button></div>`, 'setting--wrap')}
        ${canPickFile() ? row('Ask where to save', 'Choose a location for every export instead of using your downloads folder.', toggle('askWhereToSave', 'Ask where to save')) : ''}
        ${row('Demo albums', 'Twelve short pieces generated in your browser. They take up no storage.', library.hasDemo()
    ? '<button class="btn btn--ghost btn--sm" type="button" data-action="remove-demo">Remove</button>'
    : '<button class="btn btn--ghost btn--sm" type="button" data-action="install-demo">Restore</button>')}
        ${row('Clear library', 'Deletes every song, playlist and all history from this browser. Your original files are not touched.', `<button class="btn btn--danger btn--sm" type="button" data-action="clear-library">${icon('trash')}Clear library</button>`, 'setting--wrap')}
      </div></section>

      <section class="section"><h2>Keyboard shortcuts</h2><div class="panel"><dl class="keys">${KEYS.map(([label, key]) => `<div><dt>${label}</dt><dd><kbd>${key}</kbd></dd></div>`).join('')}</dl></div></section>

      <section class="section"><h2>About SONORA</h2><div class="panel">
        ${row('Version 1.0.0', 'A local-first music player built with HTML, CSS and vanilla JavaScript. Your music, history and playlists never leave this browser, and SONORA cannot see any file you have not chosen.', '')}
        ${row('Credits', 'Typeface: Mona Sans by GitHub (OFL). Icons: Lucide (ISC). Demo music and covers were generated for this project.', '')}
      </div></section></div>`;
  },
  async mounted(view) {
    syncRange($('#default-volume', view), Math.round(prefs.get('defaultVolume') * 100));
    const [{ usage, quota }, safe] = await Promise.all([storage.estimate(), storage.isProtected()]);
    const { songs, bytes } = library.stats();
    const text = $('#storage-text', view);
    if (!text) return;
    text.textContent = `${plural(songs, 'song')}. Imported audio: ${formatBytes(bytes)}.${quota ? ` SONORA uses about ${formatBytes(usage)} of the ${formatBytes(quota)} this browser allows.` : ''}`;
    $('#storage-bar', view).style.width = `${quota ? Math.max(0.5, (usage / quota) * 100) : 0}%`;
    $('#storage-note', view).textContent = !storage.persistent
      ? 'This browser window blocks permanent storage, so the library disappears when you close the tab.'
      : safe
        ? 'The browser has agreed to keep this library, even when disk space runs low.'
        : 'The browser may delete this library if the disk gets very full. Keep your original files.';
  },
};
