import { useTranslations } from '@/lib/i18n';

import { FilterBarSelect } from './FilterBar';
import { getCategoryTerm } from './categoryTerm';
import { ALL_CATEGORIES } from './proposalFilterQuery';

/** Category filter dropdown shared by the decision lists. */
export const CategoryFilterSelect = ({
  decisionSlug,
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

  const term = getCategoryTerm(decisionSlug);

  return (
    <FilterBarSelect
      value={selectedCategory}
      onChange={onSelectCategory}
      className={className}
      label={t('filterByCategoryLabel', { term })}
      items={[
        {
          id: ALL_CATEGORIES,
          label: t('allCategoriesOption', { term }),
        },
        ...categories.map((category) => ({
          id: category.id,
          label: category.name,
        })),
      ]}
    />
  );
};
