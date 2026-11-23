export const NO_IMAGE = '/image/static/no_image.png';

export function imageSource(value) {
    return typeof value === 'string' ? value.trim() || undefined : undefined;
}
