import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { isTrustedRendererEvent, isTrustedRendererUrl } = require('../electron/ipcSecurity.cjs');

describe('Electron renderer IPC boundary', () => {
  const appHtmlPath = process.platform === 'win32'
    ? 'C:/OpenAccessStudio/dist/index.html'
    : '/opt/OpenAccessStudio/dist/index.html';
  const appUrl = pathToFileURL(appHtmlPath).href;

  it('accepts the exact local renderer document', () => {
    expect(isTrustedRendererUrl(appUrl, '', appHtmlPath)).toBe(true);
  });

  it('rejects other local files and web origins', () => {
    expect(isTrustedRendererUrl('file:///C:/OpenAccessStudio/other.html', '', appHtmlPath)).toBe(false);
    expect(isTrustedRendererUrl('https://example.com/', '', appHtmlPath)).toBe(false);
  });

  it('allows only the configured development origin and path', () => {
    const devUrl = 'http://localhost:5173/';
    expect(isTrustedRendererUrl('http://localhost:5173/', devUrl, appHtmlPath)).toBe(true);
    expect(isTrustedRendererUrl('http://localhost:5173/other', devUrl, appHtmlPath)).toBe(false);
    expect(isTrustedRendererUrl('http://127.0.0.1:5173/', devUrl, appHtmlPath)).toBe(false);
  });

  it('requires the owning window and its top-level frame', () => {
    const mainFrame = { url: appUrl };
    const webContents = { mainFrame };
    const mainWindow = { webContents, isDestroyed: () => false };
    expect(isTrustedRendererEvent({ sender: webContents, senderFrame: mainFrame }, mainWindow, '', appHtmlPath)).toBe(true);
    expect(isTrustedRendererEvent({ sender: webContents, senderFrame: { url: appUrl } }, mainWindow, '', appHtmlPath)).toBe(false);
    expect(isTrustedRendererEvent({ sender: {}, senderFrame: mainFrame }, mainWindow, '', appHtmlPath)).toBe(false);
    expect(isTrustedRendererEvent({ sender: webContents, senderFrame: mainFrame }, { ...mainWindow, isDestroyed: () => true }, '', appHtmlPath)).toBe(false);
  });
});
