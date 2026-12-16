// What the About box says. Kept apart from the window so it can be checked without Electron.
export const RELEASES = 'https://github.com/mikemartinez1974/twilite-desktop/releases/latest';

export const ABOUT_BUTTONS = { OK: 0, Check: 1, Releases: 2 };

export function aboutText({ version, installed, electron = '', chrome = '' } = {}) {
  const lines = [
    installed ? 'The installed app. It looks for newer versions by itself and asks before it restarts.' : 'Running from the source folder, so it does not check for updates.',
    '',
    [electron && `Electron ${electron}`, chrome && `Chromium ${chrome}`].filter(Boolean).join(' · '),
    '© Twilite LLC. All rights reserved.'
  ];
  return { message: `Twilite ${version}`, detail: lines.filter((line, i) => line || i === 1).join('\n') };
}

export async function showAbout({ dialog, shell, getWindow, updates, info }) {
  const { response } = await dialog.showMessageBox(getWindow?.() || undefined, {
    type: 'info', title: 'About Twilite', buttons: ['OK', 'Check for updates', 'Release page'], defaultId: ABOUT_BUTTONS.OK, cancelId: ABOUT_BUTTONS.OK,
    ...aboutText(info)
  });
  if (response === ABOUT_BUTTONS.Check) await updates?.check({ asked: true });
  if (response === ABOUT_BUTTONS.Releases) await shell.openExternal(RELEASES);
}
