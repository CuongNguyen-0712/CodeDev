'use client';

import { ImageWithFallback } from '@/components/ui/imageWithFallback';
import { imageSource } from '@/lib/media/imageSource';

const FALLBACK_LOGO = '/icons/devicon/devicon-original.svg';
const LEGACY_LOGO = '/image/static/default.svg';

export function LanguageLogo({ src, alt = '', size, loading, draggable, className }) {
    const logo = imageSource(src);

    return (
        <ImageWithFallback
            src={logo === LEGACY_LOGO ? undefined : logo}
            fallback={FALLBACK_LOGO}
            alt={alt}
            width={size}
            height={size}
            loading={loading}
            draggable={draggable}
            className={className}
        />
    );
}
