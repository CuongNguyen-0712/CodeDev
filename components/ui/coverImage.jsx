'use client';

import { ImageWithFallback } from '@/components/ui/imageWithFallback';
import { coverSrcSet, fitCover } from '@/lib/coverFit';
import { imageSource } from '@/lib/media/imageSource';

export function CoverImage({ src, ...props }) {
    const source = imageSource(src);

    return (
        <ImageWithFallback
            {...props}
            ref={fitCover}
            src={source}
            srcSet={coverSrcSet(source)}
            onLoad={({ currentTarget }) => fitCover(currentTarget)}
        />
    );
}
