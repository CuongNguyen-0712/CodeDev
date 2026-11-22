// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { LanguageLogo } from '@/components/ui/languageLogo';

const fallback = '/icons/devicon/devicon-original.svg';

afterEach(cleanup);

it.each([null, '', '  ', '/image/static/default.svg'])('uses the existing SVG for %j', (src) => {
    render(<LanguageLogo src={src} alt="Language" size={24} />);

    expect(screen.getByRole('img', { name: 'Language' }).getAttribute('src')).toBe(fallback);
});

it('preserves the language logo and switches to the fallback only once after an error', () => {
    const src = '/icons/typescript/typescript-original.svg';
    render(<LanguageLogo src={src} alt="TypeScript" size={24} />);
    const logo = screen.getByRole('img', { name: 'TypeScript' });
    expect(logo.getAttribute('src')).toBe(src);

    const setSource = vi.spyOn(logo, 'src', 'set');
    fireEvent.error(logo);
    expect(logo.getAttribute('src')).toBe(fallback);

    fireEvent.error(logo);
    expect(setSource).toHaveBeenCalledTimes(1);
    setSource.mockRestore();
});
