// The server builds these English tokens for a message without text (services/chat.service.js preview()); the
// client keeps the API text as is and swaps the known tokens for translated labels. `t` is the "chat" translator.
const KINDS = { "This message was unsent": "deleted", "[code]": "code", "[image]": "image", "[file]": "file" };

export const previewLabel = (text, t) => (Object.hasOwn(KINDS, text) ? t(`preview.${KINDS[text]}`) : text);
