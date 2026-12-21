import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';

import {
  type CollabFragments,
  encodeFragmentsAsUpdate,
  getFragmentsJson,
} from './fragmentsJson';

const FRAGMENTS: CollabFragments = {
  title: {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Garden plan' }] },
    ],
  },
  budget: {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text: '{"amount":5000,"currency":"USD"}' }],
      },
    ],
  },
  summary: {
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: 'Why' }],
      },
      {
        type: 'paragraph',
        attrs: { textAlign: 'center' },
        content: [
          { type: 'text', text: 'Grow ' },
          { type: 'text', text: 'food', marks: [{ type: 'bold' }] },
          { type: 'text', text: ' and ' },
          {
            type: 'text',
            text: 'share it',
            marks: [{ type: 'italic' }, { type: 'underline' }],
          },
          { type: 'text', text: ' with ' },
          {
            type: 'text',
            text: 'neighbours',
            marks: [
              {
                type: 'link',
                attrs: { href: 'https://example.com', target: '_blank' },
              },
            ],
          },
        ],
      },
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'First item' }],
              },
            ],
          },
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'Second item' }],
              },
            ],
          },
        ],
      },
      {
        type: 'orderedList',
        attrs: { start: 1 },
        content: [
          {
            type: 'listItem',
            content: [
              { type: 'paragraph', content: [{ type: 'text', text: 'One' }] },
            ],
          },
        ],
      },
      { type: 'horizontalRule' },
      {
        type: 'iframely',
        attrs: { src: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
      },
    ],
  },
};

describe('encodeFragmentsAsUpdate', () => {
  it('encodes fragments that getFragmentsJson reads back unchanged', () => {
    expect(getFragmentsJson(encodeFragmentsAsUpdate(FRAGMENTS))).toEqual(
      FRAGMENTS,
    );
  });

  it('stores nodes, attributes and marks as y-prosemirror does', () => {
    const ydoc = new Y.Doc();
    Y.applyUpdate(ydoc, encodeFragmentsAsUpdate(FRAGMENTS));

    expect(ydoc.getXmlFragment('title').toString()).toBe(
      '<paragraph>Garden plan</paragraph>',
    );
    const paragraph = ydoc.getXmlFragment('summary').get(1);
    if (!(paragraph instanceof Y.XmlElement)) {
      throw new Error('Expected the second summary node to be an element');
    }
    expect(paragraph.getAttribute('textAlign')).toBe('center');
    const text = paragraph.get(0);
    if (!(text instanceof Y.XmlText)) {
      throw new Error('Expected the paragraph to hold text');
    }
    expect(text.toDelta()).toContainEqual({
      insert: 'neighbours',
      attributes: {
        link: { href: 'https://example.com', target: '_blank' },
      },
    });
  });

  it('drops a null attribute and leaves an empty fragment out', () => {
    const update = encodeFragmentsAsUpdate({
      title: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { textAlign: null },
            content: [{ type: 'text', text: 'Plain' }],
          },
        ],
      },
      category: { type: 'doc', content: [] },
    });

    expect(getFragmentsJson(update)).toEqual({
      title: {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Plain' }] },
        ],
      },
    });
  });
});
