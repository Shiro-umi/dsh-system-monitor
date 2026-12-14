/** 插件宿主端路径与阈值常量。 */
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PLUGIN_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
export const SRC = join(PLUGIN_ROOT, 'sampler.c');
export const LOCAL_BIN = join(PLUGIN_ROOT, 'bin', 'sampler');
export const TMP_BIN = join(
  tmpdir(),
  `dsh-system-monitor-${typeof process.getuid === 'function' ? process.getuid() : 0}-${process.arch}`,
  'sampler'
);
export const CHANNEL = '/system-monitor';
export const SAMPLE_MS = 200;
export const IDLE_STOP_MS = 5000;
export const FALLBACK_MS = 1000;
export const MAX_PROCESSES = 5;
export const GIB = 1024 ** 3;
export const MAX_BODY_BYTES = 64 * 1024;
export const MODEL_SPEED_FLUSH_MS = 1500;
export const MIN_STEP_DECODE_MS = 50;
export const MAX_RECENT_STEPS = 16;
export const MAX_SESSION_STATES = 256;
export const SESSION_STATE_TTL_MS = 2 * 60 * 60 * 1000;
export const DEFAULT_SPEED_STORE = join(
  process.env.DSH_HOME || join(homedir(), '.dsh'),
  'system-monitor',
  'model-speeds.json'
);
