/**
 * The task metric keys (WORK-SPEC §6.14; builder E), pure so scripts/task-rules.ts can check them without the DB:
 * metrics.ts metricKeyOk delegates every `task:` key here. Shapes: task:<op> · task:k<0-3>:<kind> · task:c3:<card> ·
 * task:cn:<card> (card ids up to 32 characters of [a-z0-9.]); at most 48 characters and three segments, as metricKeyOk.
 */
import { TASK_KINDS } from '../../game/tasks.ts';

export const TASK_OPS = ['open', 'answer', 'pass', 'retry', 'stale', 'capShift', 'capDay', 'on', 'off'] as const;
const CARD_ID = /^[a-z0-9.]{1,32}$/;
export function taskMetricOk(k: unknown): k is string {
	if (typeof k !== 'string' || k.length > 48) return false;
	const [a, b, c, extra] = k.split(':');
	if (a !== 'task' || b === undefined || extra !== undefined) return false;
	if (c === undefined) return (TASK_OPS as readonly string[]).includes(b);
	if (/^k[0-3]$/.test(b)) return (TASK_KINDS as readonly string[]).includes(c);
	return (b === 'c3' || b === 'cn') && CARD_ID.test(c);
}
