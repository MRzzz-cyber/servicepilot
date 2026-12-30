import { mkdir, copyFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { files } from './public.js';
for (const file of files) {
  await mkdir(dirname('dist/' + file), { recursive: true });
  await copyFile(file, 'dist/' + file);
}
console.log(`Built ${files.length} public files in dist/`);
