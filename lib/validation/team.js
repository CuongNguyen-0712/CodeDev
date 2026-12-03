import { z } from "zod";
import { NAME_CONTROLS } from "@/lib/chat/cleanFileName";
import { publicId } from "@/lib/validation/premium";

const userId = z.string().min(1, "Invalid user id").max(64, "Invalid user id");

export const teamIdSchema = z.string().regex(/^team_[0-9a-z]{26}$/, "Invalid team id");

// Controls stripped before trimming, so a name of spaces and bidi marks is empty; length in code points, as varchar(20) counts.
const teamName = (message) => z.string()
    .transform((name) => name.replace(NAME_CONTROLS, "").trim())
    .refine((name) => name.length > 0 && [...name].length <= 20, message);
const createTeam = (name, message) => z.object({ name, memberIds: z.array(userId).min(1, message).max(4, message) });

export const teamNameSchema = teamName("Team name must be 1 to 20 characters");
export const createTeamSchema = createTeam(teamNameSchema, "Invite 1 to 4 friends");

// The same rules for the team dialogs: messages are dictionary keys shown through translateIssue (the API keeps the English ones above).
export const teamNameFormSchema = teamName("validation.teamNameLength");   // i18n-ignore: validation key
export const createTeamFormSchema = createTeam(teamNameFormSchema, "validation.teamMembers");   // i18n-ignore: validation key

export const inviteSchema = z.object({ teamId: teamIdSchema, userIds: z.array(publicId).min(1, "Invite at least one friend").max(50, "Too many invitees") });
