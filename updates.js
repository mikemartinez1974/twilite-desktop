// Keeping the app up to date from its GitHub releases. The updater itself (electron-updater) and the window are handed in, so
// this holds only what the app decides and says, and can be tried without Electron.
//
// It looks for a newer release a little after the app opens, and every few hours after that. A newer one is downloaded in the
// background. Nothing restarts the app on its own: when the download is done you are asked, and if you say Later it is
// installed the next time you quit. Only the installed app checks; a copy run from the source never does.
export const CHECK_AFTER_MS = 20 * 1000;
export const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

export const READY = { Restart: 0, Later: 1 };

export function createUpdates({ updater, dialog, getWindow, version, installed, log = () => {} }) {
  let manual = false; // the person asked: say what was found, even when it is nothing
  let downloaded = false;
  let busy = false;
  let timer = null;

  const say = (options) => dialog.showMessageBox(getWindow?.() || undefined, { type: 'info', buttons: ['OK'], defaultId: 0, ...options });

  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true; // "Later" means: when you next quit
  updater.logger = { info: log, warn: log, error: log, debug: () => {} };

  updater.on('update-not-available', () => {
    busy = false;
    if (manual) say({ message: 'Twilite is up to date.', detail: `You have version ${version}, the newest one.` });
    manual = false;
  });
  updater.on('update-available', (info) => {
    if (manual) say({ message: `Twilite ${info?.version || 'a newer version'} is available.`, detail: 'It is downloading now. You will be asked before the app restarts.' });
    manual = false;
  });
  updater.on('error', (error) => {
    busy = false;
    log(`update check failed: ${error?.message || error}`);
    if (manual) say({ type: 'warning', message: 'Could not check for updates.', detail: 'Check your internet connection and try again. Your work is not affected.' });
    manual = false;
  });
  updater.on('update-downloaded', async (info) => {
    busy = false;
    downloaded = true;
    const { response } = await dialog.showMessageBox(getWindow?.() || undefined, {
      type: 'question', buttons: ['Restart and update', 'Later'], defaultId: READY.Later, cancelId: READY.Later,
      message: `Twilite ${info?.version || ''} is ready to install.`.replace('  ', ' '),
      detail: 'Save anything you are working on first. If you choose Later, it is installed the next time you quit.'
    });
    if (response === READY.Restart) updater.quitAndInstall(false, true);
  });

  const check = async ({ asked = false } = {}) => {
    if (!installed) {
      if (asked) await say({ message: 'Updates work in the installed app.', detail: 'This copy was started from the source folder, so it does not check.' });
      return false;
    }
    if (downloaded) {
      if (asked) await say({ message: 'An update is already downloaded.', detail: 'It is installed the next time you quit.' });
      return false;
    }
    if (busy) return false;
    busy = true;
    manual = asked;
    try { await updater.checkForUpdates(); } catch (error) { busy = false; log(`update check failed: ${error?.message || error}`); if (manual) { manual = false; await say({ type: 'warning', message: 'Could not check for updates.', detail: 'Check your internet connection and try again. Your work is not affected.' }); } }
    return true;
  };

  const start = () => {
    if (!installed || timer) return;
    setTimeout(() => check(), CHECK_AFTER_MS).unref?.();
    timer = setInterval(() => check(), CHECK_EVERY_MS);
    timer.unref?.();
  };

  return { check, start };
}
