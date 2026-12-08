import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const extractZip = require('extract-zip');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = '3.9.11';
const cache = path.join(os.homedir(), '.openaccess-studio', 'build-tools');
const home = path.join(cache, `apache-maven-${version}`);
const executable = path.join(home, 'bin', process.platform === 'win32' ? 'mvn.cmd' : 'mvn');
fs.mkdirSync(cache, { recursive: true });

if (!fs.existsSync(executable)) {
  const archive = path.join(cache, `apache-maven-${version}-bin.zip`);
  const url = `https://repo.maven.apache.org/maven2/org/apache/maven/apache-maven/${version}/apache-maven-${version}-bin.zip`;
  console.log(`Downloading Apache Maven ${version} for the Access database adapter…`);
  if (process.platform === 'win32') {
    await new Promise((resolve, reject) => {
      const command = `$ProgressPreference='SilentlyContinue'; Invoke-WebRequest -UseBasicParsing -Uri '${url}' -OutFile '${archive.replace(/'/g, "''")}' -TimeoutSec 300`;
      const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { stdio: 'inherit', windowsHide: true });
      child.on('error', reject);
      child.on('exit', (code) => code === 0 ? resolve() : reject(new Error(`Maven download failed (${code}).`)));
    });
  } else {
    let response;
    for (let attempt = 0; attempt < 3; attempt++) {
      try { response = await fetch(url, { signal: AbortSignal.timeout(300_000) }); if (response.ok) break; }
      catch (error) { if (attempt === 2) throw error; }
    }
    if (!response?.ok) throw new Error(`Could not download Apache Maven (${response?.status || 'network error'}). Install Maven manually and retry.`);
    fs.writeFileSync(archive, Buffer.from(await response.arrayBuffer()));
  }
  if (!fs.existsSync(archive) || fs.statSync(archive).size < 1_000_000) throw new Error('The Maven download was incomplete. Retry the build when network access is available.');
  await extractZip(archive, { dir: cache });
  fs.rmSync(archive, { force: true });
}

await new Promise((resolve, reject) => {
  const isWindows = process.platform === 'win32';
  const child = isWindows
    ? spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `& '${executable.replace(/'/g, "''")}' -B -DskipTests package`], { cwd: path.join(root, 'access-engine'), stdio: 'inherit', windowsHide: true })
    : spawn(executable, ['-B', '-DskipTests', 'package'], { cwd: path.join(root, 'access-engine'), stdio: 'inherit' });
  child.on('error', reject);
  child.on('exit', (code) => code === 0 ? resolve() : reject(new Error(`Access database adapter build failed (${code}).`)));
});

const jar = path.join(root, 'access-engine', 'target', 'access-engine.jar');
if (!fs.existsSync(jar)) throw new Error('The Access database adapter build did not produce its runtime JAR.');
console.log(`Built Access database adapter: ${jar}`);
