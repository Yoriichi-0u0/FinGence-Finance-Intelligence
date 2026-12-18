/**
 * Runs a saved run's documents again with its stored readings: the one way a saved result is shown again, so the browser
 * (reopening a run, or reloading the page) and the server (the assistant) can never rebuild it differently. No model is
 * called: a layout proposal is replayed through the same gates.
 */
import { browserDemoRunner, type DocumentInput } from '../demo/pipeline';
import { replayInterpreter } from '../interpretation/client';
import type { Extractor } from '../interpretation/extract';
import { replayExtractor, type StoredExtraction } from '../processing/extractions';
import type { RestoreBundle } from './saved-run';

/** Only a server job's readings of PDFs and scans count: the browser reads its own documents itself, every time. */
export const storedReadings = (bundle: Partial<RestoreBundle>): Record<string, StoredExtraction> | undefined => bundle.job ? bundle.extractions : undefined;

/** `read` replaces the fresh reading of a PDF or scan that has no stored one (the default reads it again, as the browser does). */
export function replayRun(documents: DocumentInput[], bundle: Partial<RestoreBundle>, read?: Extractor) {
    const readings = storedReadings(bundle);
    return browserDemoRunner.run(documents, undefined, {
        interpreter: replayInterpreter(bundle.interpretations ?? {}, null),
        job: bundle.job ? { id: bundle.job.id, runner: 'BACKEND_JOB_RUNNER' } : null,
        extract: readings ? replayExtractor(readings, read) : read,
    });
}
