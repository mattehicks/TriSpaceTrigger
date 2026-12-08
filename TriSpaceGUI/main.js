// TriSpace GUI - Electron main process.
// Serial access uses the Web Serial API in the renderer; this process only grants
// permission and picks the port when the renderer calls navigator.serial.requestPort().

const { app, BrowserWindow } = require('electron');
const path = require('path');

// USB vendor IDs, most preferred first: Espressif native USB (ESP32-C3), WCH (CH343).
const PREFERRED_VIDS = [0x303a, 0x1a86];

function vidRank(vendorId) {
  if (vendorId === undefined || vendorId === null || vendorId === '') return -1;
  const s = String(vendorId).toLowerCase().replace(/^0x/, '');
  // Electron reports the VID as a string; accept decimal or hex spellings.
  const candidates = [parseInt(s, 16), /^[0-9]+$/.test(s) ? parseInt(s, 10) : NaN];
  for (let i = 0; i < PREFERRED_VIDS.length; i++) {
    if (candidates.includes(PREFERRED_VIDS[i])) return PREFERRED_VIDS.length - i;
  }
  return 0;
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: '#121417',
    title: 'TriSpace',
    icon: path.join(__dirname, 'icon.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const ses = win.webContents.session;

  ses.on('select-serial-port', (event, portList, _webContents, callback) => {
    event.preventDefault();
    const sorted = [...portList].sort((a, b) => vidRank(b.vendorId) - vidRank(a.vendorId));
    const pick = sorted[0];
    callback(pick ? pick.portId : '');
  });

  ses.setPermissionCheckHandler((_wc, permission) => permission === 'serial');
  ses.setDevicePermissionHandler((details) => details.deviceType === 'serial');

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
