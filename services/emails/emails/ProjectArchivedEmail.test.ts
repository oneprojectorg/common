import { render } from 'react-email';
import { describe, expect, it } from 'vitest';

import { ProjectArchivedEmail } from './ProjectArchivedEmail';

const props = {
  stewardName: 'Tool Library',
  projectName: 'Shade trees',
  reason: 'The site closed for good.\n\nWe could not renew the lease.',
  projectUrl: 'https://common.oneproject.org/projects/shade-trees',
};

describe('ProjectArchivedEmail', () => {
  it('renders identically for identical props', async () => {
    const first = await render(ProjectArchivedEmail(props));
    const second = await render(ProjectArchivedEmail(props));

    expect(second).toBe(first);
  });

  it('names the steward organization and the project, shows the reason, and links to the project page', async () => {
    const html = await render(ProjectArchivedEmail(props));

    expect(html).toContain('<bdi>Tool Library</bdi>');
    expect(html).toContain('<bdi>Shade trees</bdi>');
    expect(html).toContain('archived');
    expect(html).toContain(
      'The site closed for good.\n\nWe could not renew the lease.',
    );
    expect(html).toContain(
      'href="https://common.oneproject.org/projects/shade-trees"',
    );
    expect(html).toContain('View project');
  });

  it('isolates right-to-left text so its punctuation stays with it', async () => {
    const html = await render(
      ProjectArchivedEmail({
        ...props,
        stewardName: 'مكتبة الأدوات!',
        projectName: 'أشجار الظل؟',
        reason: 'أُغلق الموقع نهائيًا.',
      }),
    );

    expect(html).toContain('<bdi>مكتبة الأدوات!</bdi>');
    expect(html).toContain('<bdi>أشجار الظل؟</bdi>');
    expect(html).toMatch(/<p[^>]*dir="auto"[^>]*>أُغلق الموقع نهائيًا.<\/p>/);
  });

  it('renders markup in user text as escaped text', async () => {
    const html = await render(
      ProjectArchivedEmail({
        ...props,
        projectName: '<b>Shade</b>',
        reason: '<script>x</script>',
      }),
    );

    expect(html).not.toContain('<b>Shade</b>');
    expect(html).not.toContain('<script>x</script>');
    expect(html).toContain('<bdi>&lt;b&gt;Shade&lt;/b&gt;</bdi>');
  });

  it('writes a subject that names the steward organization and the project', () => {
    expect(ProjectArchivedEmail.subject(props)).toBe(
      'Tool Library archived Shade trees',
    );
  });
});
