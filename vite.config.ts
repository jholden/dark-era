import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { defineConfig } from 'vite';

/** Names this version of the game by what is in it. Two players in a party must have the same one, however each of them got it. */
function buildName(): string {
  const hash = createHash('sha256');
  for (const folder of ['src', 'server']) for (const file of readdirSync(folder).sort()) hash.update(file + readFileSync(`${folder}/${file}`, 'utf8').replaceAll('\r\n', '\n'));
  return hash.digest('hex').slice(0, 12);
}
export default defineConfig({ define: { __BUILD__: JSON.stringify(buildName()) } });
