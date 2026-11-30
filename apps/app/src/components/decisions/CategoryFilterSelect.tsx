import { useTranslations } from '@/lib/i18n';

import { FilterBarSelect } from './FilterBar';
import { ALL_CATEGORIES } from './proposalFilterQuery';

/** Category filter dropdown shared by the decision lists. */
export const CategoryFilterSelect = ({
  categories,
  selectedCategory,
  onSelectCategory,
  className,
}: {
  decisionSlug: string | undefined;
  categories: { id: string; name: string }[];
  selectedCategory: string;
  onSelectCategory: (category: string) => void;
  className?: string;
}) => {
  const t = useTranslations('decisions.proposals');

  return (
    <FilterBarSelect
      value={selectedCategory}
      onChange={onSelectCategory}
      className={className}
      label={t('filterByCategoryLabel')}
      items={[
        {
          id: ALL_CATEGORIES,
          label: t('allCategoriesOption'),
        },
        ...categories.map((category) => ({
          id: category.id,
          label: category.name,
        })),
      ]}
    />
  );
};
