import { describe, expect, it } from 'vitest';

import { hasAboutText, hasViewableOverviewBody } from './aboutText';

const doc = (content: object[]) => ({ type: 'doc', content });

describe('hasViewableOverviewBody', () => {
  it('is false for a missing body', () => {
    expect(hasViewableOverviewBody(undefined)).toBe(false);
    expect(hasViewableOverviewBody('')).toBe(false);
  });

  it('treats a cleared doc of empty paragraphs as empty', () => {
    expect(hasViewableOverviewBody(doc([]))).toBe(false);
    expect(
      hasViewableOverviewBody(
        doc([{ type: 'paragraph' }, { type: 'paragraph' }]),
      ),
    ).toBe(false);
  });

  it.each([
    ['an empty heading', [{ type: 'heading', attrs: { level: 2 } }]],
    [
      'a whitespace-only paragraph',
      [{ type: 'paragraph', content: [{ type: 'text', text: '  \n ' }] }],
    ],
    [
      'a paragraph of line breaks',
      [{ type: 'paragraph', content: [{ type: 'hardBreak' }] }],
    ],
    [
      'an empty list',
      [
        {
          type: 'bulletList',
          content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }],
        },
      ],
    ],
  ])('treats a doc holding only %s as empty', (_label, content) => {
    expect(hasViewableOverviewBody(doc(content))).toBe(false);
  });

  it('keeps a list with text in it', () => {
    const body = doc([
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [
              { type: 'paragraph', content: [{ type: 'text', text: 'One' }] },
            ],
          },
        ],
      },
    ]);
    expect(hasViewableOverviewBody(body)).toBe(true);
  });

  it('treats an empty legacy HTML body as empty', () => {
    expect(hasViewableOverviewBody('  <p></p> ')).toBe(false);
    expect(hasViewableOverviewBody('<p><br></p><p>&nbsp;</p>')).toBe(false);
  });

  it('keeps a doc with text', () => {
    expect(
      hasViewableOverviewBody(
        doc([
          { type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] },
        ]),
      ),
    ).toBe(true);
  });

  it('keeps a doc whose only block is not a paragraph', () => {
    expect(hasViewableOverviewBody(doc([{ type: 'horizontalRule' }]))).toBe(
      true,
    );
  });

  it('keeps a legacy HTML body with content', () => {
    expect(hasViewableOverviewBody('<p>Hello</p>')).toBe(true);
  });

  it.each([
    ['entries that are not nodes', { type: 'doc', content: [null, 'text'] }],
    ['text that is not a string', doc([{ type: 'text', text: 42 }])],
  ])('treats a doc of %s as empty', (_label, body) => {
    expect(hasViewableOverviewBody(body)).toBe(false);
  });

  it('keeps text inside an unknown node, which the renderer sanitizes', () => {
    expect(
      hasViewableOverviewBody(
        doc([
          {
            type: 'notARealNode',
            content: [{ type: 'text', text: 'Kept' }],
          },
        ]),
      ),
    ).toBe(true);
  });
});

describe('hasAboutText', () => {
  const text = doc([
    { type: 'paragraph', content: [{ type: 'text', text: 'Grants' }] },
  ]);
  const cleared = doc([{ type: 'paragraph' }]);

  it.each([
    ['no body or description', undefined, null],
    ['a blank description', undefined, '  '],
    ['an encoded blank description', undefined, '&nbsp;&#160;'],
    ['a description of empty markup', undefined, '<p></p>'],
    ['a cleared body and no description', cleared, null],
    ['an HTML body of an encoded space', '<p>&#160;</p>', null],
    ['a body holding only a rule', doc([{ type: 'horizontalRule' }]), null],
    ['a body whose content is not a list', { type: 'doc', content: {} }, null],
    ['a body holding an empty entry', { type: 'doc', content: [null] }, null],
    [
      'a body whose text is not a string',
      doc([{ type: 'paragraph', content: [{ type: 'text', text: 42 }] }]),
      null,
    ],
  ])('is false for %s', (_label, body, description) => {
    expect(hasAboutText({ body, description })).toBe(false);
  });

  it.each([
    ['a body with text', text, null],
    ['a cleared body over a description', cleared, 'Grants'],
    ['an encoded description', undefined, 'Funds &amp; grants'],
    ['an HTML body with text', '<p>Grants</p>', null],
    [
      'a malformed body over a description',
      { type: 'doc', content: {} },
      'Grants',
    ],
    [
      'a body with an empty entry over a description',
      { type: 'doc', content: [null, 7] },
      'Grants',
    ],
  ])('is true for %s', (_label, body, description) => {
    expect(hasAboutText({ body, description })).toBe(true);
  });
});
