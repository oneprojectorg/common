'use client';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@op/sense/Select';

import { useTranslations } from '@/lib/i18n';

type ProjectStatusOption = {
  id: string;
  label: string;
};

/** Filters the projects list by status. */
export const ProjectStatusFilter = ({
  statuses,
  value,
  onChange,
}: {
  statuses: ProjectStatusOption[];
  value: string;
  onChange: (statusId: string) => void;
}) => {
  const t = useTranslations('projects.list');
  const items = statuses.map((status) => ({
    value: status.id,
    label: status.label,
  }));

  return (
    <Select
      items={items}
      value={value}
      onValueChange={(statusId) => {
        if (statusId) {
          onChange(statusId);
        }
      }}
    >
      <SelectTrigger size="sm" aria-label={t('statusFilterLabel')}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent size="sm" align="end">
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
};
