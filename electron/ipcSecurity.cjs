const path = require('node:path');
const { fileURLToPath } = require('node:url');

function isTrustedRendererUrl(candidateUrl, devServerUrl, appHtmlPath) {
  if (typeof candidateUrl !== 'string' || !candidateUrl) return false;

  if (devServerUrl) {
    try {
      const candidate = new URL(candidateUrl);
      const expected = new URL(devServerUrl);
      return candidate.origin === expected.origin && candidate.pathname === expected.pathname;
    } catch {
      return false;
    }
  }

  try {
    const candidatePath = path.resolve(fileURLToPath(candidateUrl));
    const expectedPath = path.resolve(appHtmlPath);
    return process.platform === 'win32'
      ? candidatePath.toLowerCase() === expectedPath.toLowerCase()
      : candidatePath === expectedPath;
  } catch {
    return false;
  }
}

function isTrustedRendererEvent(event, mainWindow, devServerUrl, appHtmlPath) {
  if (!mainWindow || mainWindow.isDestroyed?.()) return false;
  const webContents = mainWindow.webContents;
  if (!webContents || event?.sender !== webContents) return false;
  if (!event.senderFrame || event.senderFrame !== webContents.mainFrame) return false;
  return isTrustedRendererUrl(event.senderFrame.url, devServerUrl, appHtmlPath);
}

module.exports = { isTrustedRendererEvent, isTrustedRendererUrl };
