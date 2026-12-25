import type { PageServerLoad } from './$types';
import { worldCounts } from '../../api/world/stats.server.ts';
export { actions } from '../actions';

/** the world map: the same one-minute counts as GET /api/world; the player comes from the layout */
export const load: PageServerLoad = () => ({ stats: worldCounts() });
