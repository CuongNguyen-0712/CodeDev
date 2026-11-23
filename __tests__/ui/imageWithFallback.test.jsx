// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import { CoverImage } from '@/components/ui/coverImage';
import { ImageWithFallback } from '@/components/ui/imageWithFallback';

const fallback = '/image/static/no_image.png';

afterEach(cleanup);

it.each([undefined, null, '', '  \t'])('renders a static image when the source is %j', (src) => {
    render(<ImageWithFallback src={src} srcSet="/old.png 320w" alt="Preview" />);
    const image = screen.getByRole('img', { name: 'Preview' });

    expect(image.getAttribute('src')).toBe(fallback);
    expect(image.hasAttribute('srcset')).toBe(false);
});

it('drops a failing cover srcset and retries the next cover source', () => {
    const src = 'https://res.cloudinary.com/demo/image/upload/c_limit,w_1600/courses/cover.png';
    const { rerender } = render(<CoverImage src={src} alt="Cover" />);
    const image = screen.getByRole('img', { name: 'Cover' });
    expect(image.getAttribute('src')).toBe(src);
    expect(image.getAttribute('srcset')).toContain('320w');

    fireEvent.error(image);
    expect(image.getAttribute('src')).toBe(fallback);
    expect(image.hasAttribute('srcset')).toBe(false);

    const next = '/covers/new.png';
    rerender(<CoverImage src={next} alt="Cover" />);
    expect(screen.getByRole('img', { name: 'Cover' }).getAttribute('src')).toBe(next);
});
