import { defineEnvVars } from '@sveltejs/kit/env';

const str = (fallback = '') => (v: string | undefined) => (v && v.trim() ? v.trim() : fallback);

export const variables = defineEnvVars({
	DATABASE_URL: { schema: str('./data/japa.db'), description: 'SQLite file path' },
	ADMIN_EMAILS: { schema: str(''), description: 'Comma-separated admin emails. Admin only once that address is verified.' },
	GOOGLE_CLIENT_ID: { schema: str(''), description: "\"Continue with Google\": the OAuth web client's id. With this or the secret missing the button is hidden and /auth/google answers 404." },
	GOOGLE_CLIENT_SECRET: { schema: str(''), description: "\"Continue with Google\": the OAuth web client's secret (server side only)." },
	VAPID_PUBLIC_KEY: { schema: str('') },
	VAPID_PRIVATE_KEY: { schema: str('') },
	VAPID_SUBJECT: { schema: str('mailto:admin@example.com') },
	RESEND_API_KEY: { schema: str('') },
	MAIL_FROM: { schema: str('Japa <noreply@example.com>') },
	ADMIN_NOTIFY_EMAIL: { schema: str('support@japa.example'), description: 'Where the note about a new /advertise request goes (at most 20 a day). Optional.' },
	ORIGIN: { schema: str('http://localhost:5173'), description: 'Public URL. Production refuses to boot on the localhost default.' },
	BET_SALT: { schema: str('change-me-in-production'), description: 'Secret that decides football results. Production refuses to boot on a placeholder.' },
	RATE_LIMIT: { schema: str('on'), description: "'off' disables per-IP rate limits (local tests only)" },
	TIME_SCALE: {
		schema: (v) => {
			const n = Number(v ?? 1);
			return Number.isFinite(n) && n >= 1 ? n : 1;
		},
		description: 'Divides every real-time wait. 1 in production.'
	}
});
