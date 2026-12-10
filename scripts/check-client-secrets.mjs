import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const clientDir = path.resolve('.next/static');
const secretName = 'SUPABASE_SERVICE_ROLE_KEY';
const configuredSecret = process.env[secretName];

async function inspect(directory) {
  let files;
  try { files = await readdir(directory, { withFileTypes: true }); }
  catch { return []; }
  const results = [];
  for (const entry of files) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) results.push(...await inspect(target));
    else if (/\.(?:js|mjs|json|map)$/.test(entry.name)) {
      const contents = await readFile(target, 'utf8');
      if (contents.includes(secretName) || (configuredSecret && contents.includes(configuredSecret))) results.push(target);
    }
  }
  return results;
}

const leaks = await inspect(clientDir);
if (leaks.length) {
  console.error(`Refusing build: server-only ${secretName} reference/value found in browser assets:`, leaks);
  process.exit(1);
}
console.log('Client bundle secret scan passed.');
