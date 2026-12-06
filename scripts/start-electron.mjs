import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const electronDirectory = path.join(projectRoot, 'node_modules', 'electron', 'dist');
const executable = process.platform === 'win32'
  ? path.join(electronDirectory, 'electron.exe')
  : process.platform === 'darwin'
    ? path.join(electronDirectory, 'Electron.app', 'Contents', 'MacOS', 'Electron')
    : path.join(electronDirectory, 'electron');

if (!fs.existsSync(executable)) {
  console.error(`Electron executable was not found at ${executable}. Reinstall dependencies with npm install.`);
  process.exit(1);
}

const child = spawn(executable, [projectRoot], { cwd: projectRoot, stdio: 'inherit' });
child.on('error', (error) => {
  console.error(`Could not start OpenAccess Studio: ${error.message}`);
  process.exitCode = 1;
});
child.on('exit', (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
