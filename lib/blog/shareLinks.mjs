/** Public share URLs for a post; both values are encoded. */
export function shareLinks(url, title) {
    const u = encodeURIComponent(url);
    return {
        x: `https://twitter.com/intent/tweet?url=${u}&text=${encodeURIComponent(title)}`,
        facebook: `https://www.facebook.com/sharer/sharer.php?u=${u}`,
        linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${u}`,
    };
}
