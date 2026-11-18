import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const dist = path.resolve('dist');

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await walk(full));
    else files.push(path.relative(dist, full).split(path.sep).join('/'));
  }
  return files;
}

const files = (await walk(dist)).filter((file) => {
  if (file.endsWith('.map')) return false;
  if (file === 'sw.js') return false;
  if (file === 'precache.json') return false;
  return true;
});

const hash = createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 10);
const precache = files.map((file) => './' + file);
await writeFile(path.join(dist, 'precache.json'), JSON.stringify(precache, null, 2) + '\n');

const swPath = path.join(dist, 'sw.js');
let sw = await readFile(swPath, 'utf8');
if (!sw.includes('__CACHE_VERSION__')) {
  throw new Error('dist/sw.js is missing the __CACHE_VERSION__ placeholder');
}
sw = sw.replaceAll('__CACHE_VERSION__', hash);
await writeFile(swPath, sw);
console.log(`precache: ${files.length} files, cache tirada-${hash}`);
