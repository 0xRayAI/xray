/** Validate all bundled disciplines without executing their gates. */
import { loadDisciplines } from './loader.js';

try {
  const disciplines = loadDisciplines();
  for (const d of disciplines) {
    process.stdout.write('DISCIPLINE ' + d.manifest.id + ' version=' + d.manifest.version + ' sha256=' + d.digest + '\n');
  }
} catch (err) {
  process.stderr.write((err instanceof Error ? err.message : String(err)) + '\n');
  process.exitCode = 1;
}
