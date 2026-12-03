import { NextResponse } from "next/server";

import { RateLimiter, rateLimiters } from "@/lib/rateLimit";
import { apiRoute } from "@/lib/routeHandler";
import { SignUpSchema } from "@/lib/definition";
import { validate } from "@/lib/validate";
import { readJson } from "@/lib/validation/premium";
import { userService } from "@/services/user.service";
import { emailVerificationService } from "@/services/emailVerification.service";
import { accountLinkService } from "@/services/accountLink.service";

/**
 * POST /api/user/signup: creates a credentials account and mails the verification link. A taken email gets the same
 * answer and the owner a "someone tried to sign up" notice instead (audit B3-2); a taken username is a 409.
 */
export const POST = apiRoute(async ({ req }) => {
    const body = await readJson(req);

    const { success, errors } = validate(SignUpSchema, body || {});
    if (!success) {
        return NextResponse.json(
            { success: false, message: "Please fix the highlighted fields.", errors },
            { status: 422, headers: { "Cache-Control": "no-store" } }
        );
    }

    const { surname, name, email, username, password } = body;
    const normalizedEmail = email.trim().toLowerCase();
    const response = await userService.signUp({
        surname: surname.trim(),
        name: name.trim(),
        email: normalizedEmail,
        username: username.trim(),
        password,
    });

    const verificationSent = response?.emailTaken
        ? await accountLinkService.notifySignUpAttempt({ email: normalizedEmail, ip: RateLimiter.getClientIp(req.headers) })
        : response?.public_id ? await emailVerificationService.request(response.public_id) : false;

    // No id: it would tell a new account from a taken email.
    return { username: username.trim(), verificationSent };
}, { context: "api/user/signup", auth: "none", csrf: true, limiter: rateLimiters.signup, status: 201 });
