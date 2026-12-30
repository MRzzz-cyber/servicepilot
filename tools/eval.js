import { demo } from '../core/demo.js';
import { evaluate } from '../eval/cases.js';
const cases = await evaluate(demo);
const failed = cases.filter((c) => !c.pass);
for (const c of failed)
  console.error(
    c.message,
    c.status,
    c.topics,
    'received',
    c.actual.status,
    c.actual.sources.map((s) => s.topic),
  );
console.log(`${cases.length - failed.length}/${cases.length} synthetic support cases passed`);
if (failed.length) process.exitCode = 1;
