import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const executableName = process.platform === 'win32' ? 'java.exe' : 'java';
const jlinkName = process.platform === 'win32' ? 'jlink.exe' : 'jlink';
const javaHomeFromCommand = () => {
  const result = spawnSync('java', ['-XshowSettings:properties', '-version'], { encoding: 'utf8', windowsHide: true });
  const settings = `${result.stdout || ''}\n${result.stderr || ''}`;
  return settings.match(/^\s*java\.home\s*=\s*(.+)\s*$/m)?.[1]?.trim();
};
const javaHome = process.env.JAVA_HOME || javaHomeFromCommand();
if (!javaHome) throw new Error('A JDK is required to bundle the Java runtime. Set JAVA_HOME to Java 11 or newer.');

const jlink = path.join(javaHome, 'bin', jlinkName);
if (!fs.existsSync(jlink)) throw new Error(`Could not find jlink at ${jlink}. Set JAVA_HOME to a JDK, not a standalone JRE.`);
const output = path.join(root, 'build', 'java-runtime');
const existingJava = path.join(output, 'bin', executableName);
if (fs.existsSync(existingJava)) {
  const check = spawnSync(existingJava, ['-version'], { encoding: 'utf8', windowsHide: true });
  if (check.status === 0) {
    console.log(`Reusing the existing bundled Java runtime: ${output}`);
    process.exit(0);
  }
}
fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(path.dirname(output), { recursive: true });

console.log(`Bundling a Java runtime for ${process.platform}-${process.arch}…`);
const result = spawnSync(jlink, [
  '--add-modules', 'java.se,jdk.unsupported',
  '--strip-debug', '--no-header-files', '--no-man-pages', '--compress=2',
  '--output', output
], { cwd: root, stdio: 'inherit', windowsHide: true });
if (result.error) throw result.error;
if (result.status !== 0) throw new Error(`Could not create the bundled Java runtime (${result.status}).`);
const java = path.join(output, 'bin', executableName);
if (!fs.existsSync(java)) throw new Error('The bundled Java runtime is missing its Java executable.');
if (process.platform !== 'win32') fs.chmodSync(java, 0o755);
console.log(`Bundled Java runtime: ${output} (${os.platform()}-${os.arch()})`);
