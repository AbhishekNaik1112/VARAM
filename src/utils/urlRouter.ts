import type { SurfaceMode } from '../types/platform.ts';

export interface ParsedAppRoute {
  surface: SurfaceMode;
  weddingId: string | null;
}

export function parseAppRoute(
  pathname: string,
  weddings: ReadonlyArray<{ id: string; slug: string }>,
): ParsedAppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/') {
    return { surface: 'guest', weddingId: null };
  }

  const segments = clean.slice(1).split('/').filter(Boolean);
  if (segments[0] === 'admin') {
    return { surface: 'admin', weddingId: null };
  }
  if (segments[0] === 'couple') {
    const slug = segments[1];
    const match = slug ? weddings.find((w) => w.slug === slug) : undefined;
    return { surface: 'couple', weddingId: match?.id ?? null };
  }

  const match = weddings.find((w) => w.slug === segments[0]);
  return { surface: 'guest', weddingId: match?.id ?? null };
}

export function buildAppPath(surface: SurfaceMode, slug: string): string {
  if (surface === 'admin') {
    return '/admin';
  }
  if (surface === 'couple') {
    return `/couple/${encodeURIComponent(slug)}`;
  }
  return `/${encodeURIComponent(slug)}`;
}
