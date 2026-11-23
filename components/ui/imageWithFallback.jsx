'use client';

import { imageSource, NO_IMAGE } from '@/lib/media/imageSource';

export function ImageWithFallback({ src, srcSet, fallback = NO_IMAGE, alt = '', ...props }) {
    const source = imageSource(src);

    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            key={source}
            {...props}
            alt={alt}
            src={source || fallback}
            srcSet={source ? srcSet : undefined}
            onError={({ currentTarget }) => {
                if (currentTarget.getAttribute('src') === fallback && !currentTarget.hasAttribute('srcset')) return;
                currentTarget.removeAttribute('srcset');
                currentTarget.src = fallback;
            }}
        />
    );
}
