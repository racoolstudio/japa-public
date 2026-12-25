/**
 * The card registry (WORK-SPEC §3.4; builder E owns this file, W owns the family files). Every family file exports
 * `default` an array of CardDef. Add one import line per file as W's files land; _example.ts and _kit.ts are never dealt.
 * Families outside LAUNCH_FAMILIES (O7) are registered for task-rules but never live this round (deal.ts notLiveWhy).
 */
import type { CardDef } from '../types.ts';
import accountants from './accountants.ts';
import bankers from './bankers.ts';
import carers from './carers.ts';
import civil from './civil.ts';
import contract from './contract.ts';
import cooks from './cooks.ts';
import creator from './creator.ts';
import djs from './djs.ts';
import door from './door.ts';
import ferry from './ferry.ts';
import lawyer from './lawyer.ts';
import lifeguard from './lifeguard.ts';
import moments from './moments.ts';
import nurses from './nurses.ts';
import oil from './oil.ts';
import pos from './pos.ts';
import presenters from './presenters.ts';
import retail from './retail.ts';
import riders from './riders.ts';
import stylist from './stylist.ts';
import teacher from './teacher.ts';
import tech from './tech.ts';
import traders from './traders.ts';
import waiters from './waiters.ts';
import warehouse from './warehouse.ts';

export const CARDS: readonly CardDef[] = [...accountants, ...bankers, ...carers, ...civil, ...contract, ...cooks, ...creator, ...djs, ...door, ...ferry, ...lawyer, ...lifeguard, ...moments, ...nurses, ...oil, ...pos, ...presenters, ...retail, ...riders, ...stylist, ...teacher, ...tech, ...traders, ...waiters, ...warehouse];
