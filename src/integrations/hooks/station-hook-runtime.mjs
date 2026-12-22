/**
 * ESM face for station-hook-runtime.cjs — Grok hooks import this.
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const impl = require(join(dirname(fileURLToPath(import.meta.url)), 'station-hook-runtime.cjs'));

export const sessionBootPath = impl.sessionBootPath;
export const clipIntent = impl.clipIntent;
export const readExistingBoot = impl.readExistingBoot;
export const buildRepertoireResume = impl.buildRepertoireResume;
export const persistRepertoireWorking = impl.persistRepertoireWorking;
export const readRepertoireWorking = impl.readRepertoireWorking;
export const heatLiveMemory = impl.heatLiveMemory;
export const patternsFromGit = impl.patternsFromGit;
export const maybeCaptureSessionOnHeadMove = impl.maybeCaptureSessionOnHeadMove;
export const workingGrowSnapshot = impl.workingGrowSnapshot;
export const applyStationHeat = impl.applyStationHeat;
export const extractPreservedStationLines = impl.extractPreservedStationLines;
export const mergeStationMarkdown = impl.mergeStationMarkdown;
export const formatStationMarkdown = impl.formatStationMarkdown;
export const writeStationMarkdown = impl.writeStationMarkdown;
export const stationDurableHoldsNpm = impl.stationDurableHoldsNpm;
export const stationBootNeedsRefresh = impl.stationBootNeedsRefresh;
export const pruneKeywordDest = impl.pruneKeywordDest;
export const preferLawHits = impl.preferLawHits;
export const retainCompactFields = impl.retainCompactFields;
