import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth/auth";
import { apiError } from "@/lib/http/api-response";

const handler = auth ? toNextJsHandler(auth) : null;
const demoUnavailable = () => apiError("AUTH_UNAVAILABLE_IN_DEMO", 503);

export const GET = handler?.GET ?? demoUnavailable;
export const PATCH = handler?.PATCH ?? demoUnavailable;
export const PUT = handler?.PUT ?? demoUnavailable;
export const DELETE = handler?.DELETE ?? demoUnavailable;

export async function POST(request: Request) {
  if (!handler) return demoUnavailable();
  const isPublicSignup = new URL(request.url).pathname.endsWith(
    "/sign-up/email",
  );
  if (isPublicSignup && process.env.PUBLIC_REGISTRATION !== "true")
    return apiError("REGISTRATION_DISABLED", 403);
  return handler.POST(request);
}
