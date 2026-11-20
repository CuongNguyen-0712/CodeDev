// Tag normalizing shared by the server schema and the editor; free of the Markdown parser so the client can import it.
// The allowed tags are the majors (./majors.mjs).
export const normalizeTag = (tag) => tag.trim().toLowerCase().replace(/\s+/g, "-");
