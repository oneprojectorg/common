import type { XFormatPropertySchema } from '@op/common/client';
import type { ComponentType } from 'react';
import type { IconType } from 'react-icons';
import {
  LuAlignLeft,
  LuChevronDown,
  LuLetterText,
  LuMapPin,
} from 'react-icons/lu';

import type { TranslationKey } from '@/lib/i18n';

import type { FieldType, FieldView } from '../../../proposalTemplate';
import { FieldConfigDropdown } from './FieldConfigDropdown';
import { FieldConfigLocation } from './FieldConfigLocation';
import { FieldConfigText } from './FieldConfigText';

/**
 * Props passed to field config components.
 */
export interface FieldConfigProps {
  field: FieldView;
  fieldSchema: XFormatPropertySchema;
  /**
   * Set by an editor that reveals errors on a save attempt: `shown` holds the
   * field's errors once one has. Left out, the config checks its own values
   * as they are typed.
   */
  saveTimeErrors?: { shown: readonly TranslationKey[] | undefined };
  onUpdateJsonSchema: (updates: Partial<XFormatPropertySchema>) => void;
}

/**
 * Configuration for each field type including icon and labels.
 */
interface FieldTypeRegistryEntry {
  icon: IconType;
  labelKey: TranslationKey;
  placeholderKey: TranslationKey;
  ConfigComponent?: ComponentType<FieldConfigProps>;
}

/**
 * Registry mapping field types to their configuration.
 */
export const FIELD_TYPE_REGISTRY: Record<FieldType, FieldTypeRegistryEntry> = {
  short_text: {
    icon: LuAlignLeft,
    labelKey: 'Short text',
    placeholderKey: 'Short answer text',
    ConfigComponent: FieldConfigText,
  },
  long_text: {
    icon: LuLetterText,
    labelKey: 'Long text',
    placeholderKey: 'Long answer text',
    ConfigComponent: FieldConfigText,
  },
  dropdown: {
    icon: LuChevronDown,
    labelKey: 'Dropdown',
    placeholderKey: 'decisions.proposals.selectOptionPlaceholder',
    ConfigComponent: FieldConfigDropdown,
  },
  location: {
    icon: LuMapPin,
    labelKey: 'decisions.proposals.locationLabel',
    placeholderKey: 'decisions.proposals.locationLabel',
    ConfigComponent: FieldConfigLocation,
  },
};

/**
 * Categories for organizing field types in the add menu.
 */
export const FIELD_CATEGORIES: {
  id: string;
  labelKey: TranslationKey;
  types: FieldType[];
}[] = [
  {
    id: 'text_audio_video',
    labelKey: 'Text, audio and video',
    types: ['short_text', 'long_text'],
  },
  {
    id: 'choice',
    labelKey: 'Choice',
    types: ['dropdown'],
  },
  {
    id: 'map',
    labelKey: 'decisions.proposals.mapViewShortOption',
    types: ['location'],
  },
];

export function getFieldIcon(type: FieldType): IconType {
  return FIELD_TYPE_REGISTRY[type].icon;
}

export function getFieldLabelKey(type: FieldType): TranslationKey {
  return FIELD_TYPE_REGISTRY[type].labelKey;
}

export function getFieldPlaceholderKey(type: FieldType): TranslationKey {
  return FIELD_TYPE_REGISTRY[type].placeholderKey;
}

export function getFieldConfigComponent(
  type: FieldType,
): ComponentType<FieldConfigProps> | undefined {
  return FIELD_TYPE_REGISTRY[type].ConfigComponent;
}
