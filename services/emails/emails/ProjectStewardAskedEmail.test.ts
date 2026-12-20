import { render } from 'react-email';
import { describe, expect, it } from 'vitest';

import { ProjectStewardAskedEmail } from './ProjectStewardAskedEmail';

const props = {
  askerName: 'Jordan Rivera',
  organizationName: 'Tool Library',
  projectName: 'Shade trees',
  projectUrl: 'https://common.oneproject.org/projects/shade-trees',
};

describe('ProjectStewardAskedEmail', () => {
  it('renders identically for identical props', async () => {
    const first = await render(ProjectStewardAskedEmail(props));
    const second = await render(ProjectStewardAskedEmail(props));

    expect(second).toBe(first);
  });

  it('names the asker, the organization and the project, and links to the project page', async () => {
    const html = await render(ProjectStewardAskedEmail(props));

    expect(html).toContain('<bdi>Jordan Rivera</bdi>');
    expect(html).toContain('<bdi>Tool Library</bdi>');
    expect(html).toContain('<bdi>Shade trees</bdi>');
    expect(html).toContain(
      'href="https://common.oneproject.org/projects/shade-trees"',
    );
    expect(html).toContain('Accept or decline');
  });

  it('isolates right-to-left names so their punctuation stays with them', async () => {
    const html = await render(
      ProjectStewardAskedEmail({
        ...props,
        organizationName: 'مكتبة الأدوات!',
        projectName: 'أشجار الظل؟',
      }),
    );

    expect(html).toContain('<bdi>مكتبة الأدوات!</bdi>');
    expect(html).toContain('<bdi>أشجار الظل؟</bdi>');
  });

  it('renders markup in a name as escaped text', async () => {
    const html = await render(
      ProjectStewardAskedEmail({ ...props, projectName: '<b>Shade</b>' }),
    );

    expect(html).not.toContain('<b>Shade</b>');
    expect(html).toContain('<bdi>&lt;b&gt;Shade&lt;/b&gt;</bdi>');
  });

  it('writes a subject that names the asker, the organization and the project', () => {
    expect(ProjectStewardAskedEmail.subject(props)).toBe(
      'Jordan Rivera asked Tool Library to co-steward Shade trees',
    );
  });
});
