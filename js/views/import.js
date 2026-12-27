/** Import page plus the controller that keeps an import running while the user browses. */
import { pageHead } from '../components.js';
import { filesFromDrop, formatSupport, importAudio, importDataFile, isPlaylistFile } from '../file-import.js';
import { storage } from '../storage.js';
import { toast } from '../ui.js';
import { $, esc, icon, plural } from '../utils.js';

const state = { running: false, progress: null, report: null, controller: null };
const onImportPage = () => location.hash.startsWith('#/import');

const wave = [28, 52, 84, 46, 100, 66, 38, 90, 58, 74, 34, 62, 24].map((h) => `<i style="--h:${h}"></i>`).join('');

function statusPanel() {
  if (state.running) {
    const { done = 0, total = 0, current = '' } = state.progress ?? {};
    const percent = total ? Math.round((done / total) * 100) : 0;
    return `<div class="panel import-status" role="status">
      <div class="panel__row"><h2>${total ? `Importing ${Math.min(done + 1, total)} of ${total}` : 'Reading files'}</h2><button class="btn btn--ghost btn--sm" type="button" data-action="cancel-import">Cancel</button></div>
      <div class="progress" role="progressbar" aria-label="Import progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><i style="width:${percent}%"></i></div>
      <p class="truncate">${esc(current)}</p>
    </div>`;
  }
  const { report } = state;
  if (!report) return '';
  const details = (title, items, render) => (items.length ? `<details ${items.length <= 5 ? 'open' : ''}><summary>${title}</summary><ul>${items.map(render).join('')}</ul></details>` : '');
  return `<div class="panel" role="status">
    <div class="panel__row"><h2>${esc(summarize(report))}</h2>${report.added.length || report.relinked.length ? '<a class="btn btn--primary btn--sm" href="#/library">View library</a>' : ''}</div>
    ${report.quotaReached ? '<p class="note">The browser ran out of storage space, so the import stopped. Remove some songs or free disk space, then import the remaining files again. Files already in your library will be skipped.</p>' : ''}
    ${report.cancelled ? `<p class="note">You cancelled the import. ${plural(report.skipped, 'file')} not processed.</p>` : ''}
    ${report.ignored ? `<p class="note">${plural(report.ignored, 'file')} ignored because ${report.ignored === 1 ? 'it is' : 'they are'} not audio.</p>` : ''}
    <div class="issues">
      ${details(`${plural(report.duplicates.length, 'file')} already in your library, skipped`, report.duplicates, (d) => `<li>${esc(d.name)}</li>`)}
      ${details(`${plural(report.similar.length, 'possible duplicate')}, held back`, report.similar, (s, i) => `<li><span>${esc(s.title)} by ${esc(s.artist || 'Unknown artist')} has the same title, artist and length as a ${esc(s.match.format)} you already have.</span><button class="btn btn--ghost btn--sm" type="button" data-action="import-similar" data-index="${i}">Import anyway</button></li>`)}
      ${details(`${plural(report.failed.length, 'file')} could not be imported`, report.failed, (f) => `<li><span><strong>${esc(f.name)}</strong><br>${esc(f.reason)}</span></li>`)}
    </div>
  </div>`;
}

function summarize({ added, relinked, duplicates, similar, failed, total }) {
  const parts = [];
  if (added.length) parts.push(`${plural(added.length, 'song')} added`);
  if (relinked.length) parts.push(`${plural(relinked.length, 'missing song')} reconnected`);
  if (!parts.length) {
    if (!total) return 'No audio files found';
    if (duplicates.length + similar.length === total) return total === 1 ? 'This song is already in your library' : 'These songs are already in your library';
    return failed.length ? 'No songs were imported' : 'Nothing new to import';
  }
  return parts.join(', ');
}

function refresh() {
  const slot = $('#import-status');
  if (slot) slot.innerHTML = statusPanel();
  const pill = $('#import-pill');
  pill.hidden = !state.running || onImportPage();
  if (!pill.hidden) {
    const { done = 0, total = 1 } = state.progress ?? {};
    pill.innerHTML = `<p><a href="#/import">Importing music</a><span>${done} of ${total}</span></p><div class="progress"><i style="width:${(done / total) * 100}%"></i></div>`;
  }
}

async function importData(file) {
  try {
    const result = await importDataFile(file);
    if (result.type === 'library') {
      const parts = [result.added && `${plural(result.added, 'song')} restored`, result.merged && `${result.merged} already here`, result.playlists && plural(result.playlists, 'playlist')].filter(Boolean);
      toast(`Backup imported: ${parts.join(', ') || 'nothing new'}.${result.missing ? ' Import the audio files to make restored songs playable.' : ''}`, { type: 'success', duration: 8000 });
    } else {
      const missing = result.total - result.matched;
      toast(`\u201c${result.list.name}\u201d imported. ${missing ? `${result.matched} of ${result.total} songs found in your library.` : `All ${plural(result.total, 'song')} found.`}`, { type: 'success', action: { label: 'Open', run: () => { location.hash = `#/playlist/${result.list.id}`; } } });
    }
  } catch (error) {
    toast(`${file.name}: ${error.message}`, { type: 'error', duration: 8000 });
  }
}

/** Entry point for every import route: pickers, folders and drops. */
export async function startImport(files, options = {}) {
  if (!files.length) return;
  if (state.running) { toast('An import is already running. Try again when it finishes.'); return; }
  const data = files.filter(isPlaylistFile);
  const rest = files.filter((f) => !data.includes(f));

  if (rest.length) {
    state.running = true;
    state.report = null;
    state.progress = null;
    state.controller = new AbortController();
    refresh();
    storage.protect(); // ask once there is something worth protecting
    let last = 0;
    try {
      state.report = await importAudio(rest, {
        ...options,
        signal: state.controller.signal,
        onProgress: (progress) => {
          state.progress = progress;
          if (performance.now() - last > 60 || progress.done === progress.total) { last = performance.now(); refresh(); }
        },
      });
    } catch (error) {
      console.error(error);
      toast(`Import stopped: ${error.message}`, { type: 'error' });
    } finally {
      state.running = false;
      refresh();
    }
    const { report } = state;
    if (report && !onImportPage()) {
      const problems = report.failed.length + report.duplicates.length + report.similar.length;
      toast(`${summarize(report)}.${problems ? ` ${plural(problems, 'file')} skipped.` : ''}`, {
        type: report.added.length || report.relinked.length ? 'success' : 'info',
        action: { label: problems ? 'Details' : 'View', run: () => { location.hash = problems ? '#/import' : '#/library'; } },
      });
    }
  }
  for (const file of data) await importData(file);
}

export const cancelImport = () => state.controller?.abort();

export async function importSimilar(index) {
  const item = state.report?.similar[index];
  if (item) await startImport([item.file], { allowSimilar: true });
}

export function setupDropTarget() {
  const overlay = $('#drop-overlay');
  const hasFiles = (event) => [...(event.dataTransfer?.types ?? [])].includes('Files');
  let depth = 0;
  addEventListener('dragenter', (event) => { if (hasFiles(event)) { event.preventDefault(); depth += 1; overlay.hidden = false; } });
  addEventListener('dragover', (event) => { if (hasFiles(event)) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; } });
  addEventListener('dragleave', (event) => { if (hasFiles(event)) { depth -= 1; if (depth <= 0) { depth = 0; overlay.hidden = true; } } });
  addEventListener('drop', async (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    depth = 0;
    overlay.hidden = true;
    const files = await filesFromDrop(event.dataTransfer);
    if (files.some((f) => !isPlaylistFile(f))) location.hash = '#/import';
    startImport(files);
  });
}

export const importPage = {
  title: () => 'Import Music',
  render() {
    const folders = 'webkitdirectory' in document.createElement('input');
    const formats = formatSupport();
    return `${pageHead('Import Music', 'Files are copied into this browser\u2019s private storage. Nothing is uploaded.')}
      <section class="dropzone">
        <div class="dropzone__wave" aria-hidden="true">${wave}</div>
        <h2>Drop audio files or folders here</h2>
        <p>You can also drop M3U playlists and SONORA exports.</p>
        <div class="dropzone__actions">
          <button class="btn btn--primary" type="button" data-action="pick-files">${icon('file')}Choose files</button>
          ${folders ? `<button class="btn btn--ghost" type="button" data-action="pick-folder">${icon('folder')}Choose folder</button>` : ''}
          <button class="btn btn--ghost" type="button" data-action="import-data">${icon('playlist')}Import playlist or backup</button>
        </div>
      </section>
      <div id="import-status" style="margin-top:var(--s4)">${statusPanel()}</div>
      <div class="columns" style="margin-top:var(--s4)">
        <section class="panel"><h2>Formats this browser can play</h2>
          <ul class="formats">${formats.map((f) => `<li class="${f.supported ? '' : 'is-off'}">${icon(f.supported ? 'check' : 'close')}${f.label}<span class="sr-only">${f.supported ? 'supported' : 'not supported'}</span></li>`).join('')}</ul>
          <p class="note">Support differs between browsers. Protected (DRM) files cannot be played.</p></section>
        <section class="panel"><h2>Where your music lives</h2>
          <p class="note">SONORA only sees files you choose. Your originals are not moved or changed; a copy is kept in this browser, on this device. Clearing site data removes the copy, so keep your original files.</p></section>
      </div>`;
  },
  mounted: refresh,
};

export { refresh as refreshImportStatus };
