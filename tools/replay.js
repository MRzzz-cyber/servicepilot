import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { demo } from '../core/demo.js';

if (!process.argv[2]) {
  console.error('Usage: node tools/replay.js servicepilot-run.json');
  process.exitCode = 2;
} else {
  try {
    const { message, previous, lang, disabled, result } = JSON.parse(
      await readFile(process.argv[2], 'utf8'),
    );
    const replay = await demo.run({ message, previous, lang, disabled });
    const summary = (r) =>
      `${r.status} · ${r.sources.map((s) => `${s.id}@${s.version}`).join(', ') || 'no sources'}`;
    console.log('Recorded', summary(result));
    console.log('Replayed', summary(replay));
    // Undefined object fields disappear when the original run is exported to JSON.
    if (!isDeepStrictEqual(result, JSON.parse(JSON.stringify(replay)))) {
      console.error(
        'Run changed. Inspect the policy versions, answer and trace before accepting the change.',
      );
      process.exitCode = 1;
    } else console.log('Matched the complete recorded result.');
  } catch {
    console.error('Could not replay this file. Supply a JSON export from the playground.');
    process.exitCode = 2;
  }
}
