import { createMiddleware } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";

import { auth } from "#/lib/auth";

/**
 * Exige login em uma server function. As páginas já redirecionam para o
 * login, mas cada server function também é um endpoint HTTP que pode ser
 * chamado direto, então a checagem precisa estar nela.
 */
export const requireAuth = createMiddleware({ type: "function" }).server(
	async ({ next }) => {
		const session = await auth.api.getSession({
			headers: getRequestHeaders(),
		});
		if (!session) {
			throw new Error("Unauthorized");
		}
		return next({ context: { session } });
	},
);
