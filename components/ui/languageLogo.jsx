'use client';

const FALLBACK_LOGO = '/icons/devicon/devicon-original.svg';
const LEGACY_LOGO = '/image/static/default.svg';

export function LanguageLogo({ src, alt = '', size, loading, draggable, className }) {
    const logo = src?.trim();

    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={logo && logo !== LEGACY_LOGO ? logo : FALLBACK_LOGO}
            alt={alt}
            width={size}
            height={size}
            loading={loading}
            draggable={draggable}
            className={className}
            onError={({ currentTarget }) => {
                if (currentTarget.getAttribute('src') !== FALLBACK_LOGO) {
                    currentTarget.src = FALLBACK_LOGO;
                }
            }}
        />
    );
}
