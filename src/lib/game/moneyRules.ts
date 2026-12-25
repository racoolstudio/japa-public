/**
 * Player-to-player money rules (security review, findings ECON-1, AUTHZ-2, ECON-4, ECON-7): the numbers in one place.
 * players.ts enforces them on ?/send, on money asks answered (social.ts answerMoney goes through transfer) and on the
 * party pot (?/social party and spray); ?/play newLife reads the quiet period. Every real-time wait is ÷ TIME_SCALE.
 *
 * The owner's decisions (pre-launch security pass):
 * - Money you were GIVEN stays with you: the starting cash (with the Hustler's LAPO loan), Uncle's one-time support, the
 *   daily blessing, the money hunt, Daddy's allowance, casino and football winnings, the governor's and the cabinet's
 *   stipends, and money picked up at a party. It spends like any money; it just cannot be sent to another player.
 *   This "gift lock" (PlayerState.giftLock, naira minor) shrinks when your net worth falls below it, so spending your
 *   starting cash uses it up, and what you EARN on top of it (shifts, rent, businesses, sales) is yours to send.
 * - Sending needs a verified email (in production; dev skips verification like the boards do) and an account at least
 *   `minAccountAgeMs` old, never from a finished life, and never while you owe old tenants their advance (PROP-1).
 * - At most `dailyCapNaira` leaves an account per rolling `capWindowMs` (transfers, money asks answered, party spray).
 *   ₦500,000 is about two top abroad shifts, three listed ₦150,000 black-tax asks, or 25 parties' minimum spray.
 * - A life that sent money cannot start over for `newLifeQuietMs` (the money would come back to the fresh start).
 * - Cross-currency P2P is priced at the worse rate of the last `fxWindowMs` for the sender (ECON-7): the FX path is
 *   public and predictable. With 5 days no round trip pays (best 0.987 after both fees, was 1.0375 at today's rate), and
 *   an honest one-way transfer gets about 1.8 % less on average, at most about 5 % (4 days: 0.999, too thin; 7 days: 0.979
 *   for 2.1 %; .qa/secfix/players-money-housing/probes/fx-cost.ts). sendHome (remittance to family) is not P2P: unchanged.
 * - Only sendHome counts toward "sent home" (sentHomeNaira, the Generous board) and its pressure relief (ECON-4).
 */
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const MONEY_RULES = {
	/** account age (users.createdAt) before you can send money to anyone, ÷ TIME_SCALE */
	minAccountAgeMs: 3 * DAY,
	/** the most (in naira) that can leave one account to other players in a rolling window, ÷ TIME_SCALE */
	dailyCapNaira: 500_000,
	capWindowMs: DAY,
	/** after a life sends money (a transfer or party spray), it cannot start over for this long, ÷ TIME_SCALE */
	newLifeQuietMs: 3 * DAY,
	/** cross-currency P2P: the sender gets the worse rate of this trailing window (sampled hourly) */
	fxWindowMs: 5 * DAY,
	fxSampleMs: HOUR,
	/** ?/act actions whose cash gain is a gift (locked): Uncle's support, the daily blessing, the hunt, the casino */
	giftActions: ['borrow', 'daily', 'hunt', 'casino'] as readonly string[]
} as const;
