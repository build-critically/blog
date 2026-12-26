// Site-wide settings. Edit these to change the copy shown across the site.

export const SITE_TITLE = 'Build Critically';

// Used for the home page intro, meta description, RSS feed and social preview image.
export const SITE_DESCRIPTION = 'Notes on building software in the AI era, and what it means for people.';

// Big heading at the top of the home page.
export const HOME_HEADING = 'Hello, humans and others!';

export const AUTHOR = 'Alex Lobera';

// Shown on the home page and the social preview image. The posts are written with AI.
export const BYLINE = `Thoughts by ${AUTHOR}, written by AI`;

// Year the site was first published: the start of the footer's copyright range.
export const FIRST_PUBLISHED_YEAR = 2026;

export const SITE_LANG = 'en';

// Top-level navigation. Add /about, /consulting, /blog, etc. here as they're created.
export const NAV_LINKS: { href: string; label: string }[] = [
  { href: '/', label: 'Home' },
  { href: '/newsletter', label: 'Newsletter' },
  { href: '/contact', label: 'Contact' },
];
